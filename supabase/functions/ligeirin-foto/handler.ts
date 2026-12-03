import { brasiliaDate } from '../_shared/brasilia.ts';
import type { SupabaseEnv, VisionEnv } from '../_shared/config.ts';
import {
  bearerToken,
  errorFields,
  errorResponse,
  isRecord,
  jsonResponse,
  type Logger,
  methodNotAllowed,
  readJsonObject,
} from '../_shared/http.ts';
import {
  createUserClient,
  SupabaseError,
  type UserClient,
} from '../_shared/supabase_rest.ts';
import {
  fetchBytes,
  type FetchFn,
  fetchText,
  TimeoutError,
} from '../_shared/timeout.ts';
import {
  acceptsFile,
  buildVisionRequest,
  type DeliveryApp,
  detectFileKind,
  isAllowedPhotoPath,
  MAX_FILE_BYTES,
  parsePhotoType,
  parseVisionAnswer,
  PHOTO_BUCKET,
  type PhotoType,
  sanitizeVision,
  SIGNED_URL_SECONDS,
} from '../_shared/vision.ts';

export const VISION_PATH = '/api/v1/conversation/vision';
export const TOTAL_BUDGET_MS = 27_000;
const SUPABASE_TIMEOUT_MS = 5_000;
const DOWNLOAD_TIMEOUT_MS = 8_000;
const VISION_TIMEOUT_MS = 22_000;
const UNREADABLE_IMAGE_CODES = new Set([
  'invalid_image',
  'invalid_image_format',
  'image_parse_error',
  'invalid_image_url',
  'unsupported_file',
]);

export type PhotoDeps = {
  fetch: FetchFn;
  now: () => number;
  randomUUID: () => string;
  log: Logger;
  supabase: SupabaseEnv | null;
  vision: VisionEnv | null;
};

async function deliveryApps(db: UserClient): Promise<DeliveryApp[]> {
  const rows = await db.select('apps_entrega', {
    select: 'id,nome',
    ativo: 'eq.true',
    order: 'ordem',
  });
  return rows
    .filter(isRecord)
    .flatMap(row =>
      typeof row.id === 'string' && typeof row.nome === 'string'
        ? [{ id: row.id, nome: row.nome }]
        : [],
    );
}

function openAiErrorCode(text: string): string | null {
  try {
    const body: unknown = JSON.parse(text);
    if (isRecord(body) && typeof body.code === 'string') {
      return body.code;
    }
    const error = isRecord(body) && isRecord(body.error) ? body.error : null;
    return error && typeof error.code === 'string' ? error.code : null;
  } catch {
    return null;
  }
}

export function createPhotoHandler(deps: PhotoDeps) {
  return async (req: Request): Promise<Response> => {
    const startedAt = deps.now();
    const requestId = deps.randomUUID();
    const log: Logger = (level, event, fields = {}) =>
      deps.log(level, event, {
        funcao: 'ligeirin-foto',
        req: requestId,
        ...fields,
      });
    const remaining = () => TOTAL_BUDGET_MS - (deps.now() - startedAt);

    if (req.method !== 'POST') {
      return methodNotAllowed();
    }
    if (!deps.supabase || !deps.vision) {
      log('error', 'config_ausente', { alerta: true });
      return errorResponse('fora_do_ar');
    }
    const jwt = bearerToken(req);
    if (!jwt) {
      return errorResponse('sem_sessao');
    }
    const db = createUserClient(
      { url: deps.supabase.supabaseUrl, apiKey: deps.supabase.supabaseApiKey },
      jwt,
      deps.fetch,
      () => Math.min(SUPABASE_TIMEOUT_MS, remaining()),
    );

    try {
      const uid = await db.getUserId();
      if (!uid) {
        return errorResponse('sem_sessao');
      }
      const body = await readJsonObject(req);
      const type = body ? parsePhotoType(body.tipo) : null;
      const path = body?.caminho;
      if (!type || !isAllowedPhotoPath(path, uid)) {
        return errorResponse('entrada_invalida');
      }
      if ((await db.rpc('ligeirin_tem_consentimento')) !== true) {
        return errorResponse('sem_consentimento');
      }
      const signedUrl = await db.createSignedUrl(
        PHOTO_BUCKET,
        path,
        SIGNED_URL_SECONDS,
      );
      if (!signedUrl) {
        log('warn', 'arquivo_nao_encontrado', { tipo: type });
        return errorResponse('entrada_invalida');
      }
      const allowed = await db.rpc('ligeirin_consumir', { _tipo: 'foto' });
      if (allowed === false) {
        return errorResponse('limite_diario');
      }
      if (allowed !== true) {
        log('error', 'consumo_resposta_invalida');
        return errorResponse('fora_do_ar');
      }
      const apps = type === 'comprovante' ? await deliveryApps(db) : [];
      if (type === 'comprovante' && apps.length === 0) {
        log('error', 'apps_entrega_vazio');
        return errorResponse('fora_do_ar');
      }
      return await readWithVision(
        deps,
        log,
        remaining,
        type,
        path,
        signedUrl,
        apps,
      );
    } catch (error) {
      if (error instanceof SupabaseError) {
        if (error.kind === 'unauthorized') {
          return errorResponse('sem_sessao');
        }
        log('error', 'supabase_indisponivel', {
          status: error.status,
          codigo: error.code,
        });
        return errorResponse('fora_do_ar');
      }
      if (error instanceof TimeoutError) {
        log('warn', 'tempo_esgotado');
        return errorResponse('fora_do_ar');
      }
      log('error', 'erro_inesperado', errorFields(error));
      return errorResponse('fora_do_ar');
    }
  };
}

async function readWithVision(
  deps: PhotoDeps,
  log: Logger,
  remaining: () => number,
  type: PhotoType,
  path: string,
  signedUrl: string,
  apps: DeliveryApp[],
): Promise<Response> {
  const vision = deps.vision!;
  const download = await fetchBytes(
    deps.fetch,
    signedUrl,
    Math.min(DOWNLOAD_TIMEOUT_MS, remaining()),
    MAX_FILE_BYTES,
  );
  if (!download.ok) {
    if (download.reason === 'grande') {
      log('warn', 'arquivo_grande', { tipo: type });
      return errorResponse('ilegivel');
    }
    log('error', 'download_falhou', { tipo: type, status: download.status });
    return errorResponse('fora_do_ar');
  }
  const file = detectFileKind(download.bytes, path);
  if (!file || !acceptsFile(type, file)) {
    log('warn', 'formato_nao_suportado', { tipo: type });
    return errorResponse('ilegivel');
  }

  const res = await fetchText(
    deps.fetch,
    `${vision.archonUrl}${VISION_PATH}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${vision.archonServiceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(
        buildVisionRequest(
          vision.visionModel,
          type,
          apps,
          file,
          download.bytes,
          signedUrl,
        ),
      ),
    },
    Math.min(VISION_TIMEOUT_MS, remaining()),
  );

  if (res.status !== 200) {
    const code = openAiErrorCode(res.text);
    const fields = { tipo: type, status: res.status, codigo: code };
    if (
      res.status === 400 &&
      code !== null &&
      UNREADABLE_IMAGE_CODES.has(code)
    ) {
      log('warn', 'visao_arquivo_recusado', fields);
      return errorResponse('ilegivel');
    }
    if (
      res.status === 401 ||
      res.status === 403 ||
      res.status === 404 ||
      code === 'LLM_NOT_CONFIGURED'
    ) {
      log('error', 'visao_credencial_ou_modelo', { ...fields, alerta: true });
    } else if (res.status === 400) {
      log('error', 'visao_bug_proxy', fields);
    } else {
      log('warn', 'visao_indisponivel', fields);
    }
    return errorResponse('fora_do_ar');
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(res.text);
  } catch {
    log('error', 'visao_resposta_invalida', { tipo: type });
    return errorResponse('fora_do_ar');
  }
  const answer = parseVisionAnswer(parsedBody);
  if (!answer.ok) {
    if (answer.reason === 'json_invalido') {
      log('error', 'visao_resposta_invalida', { tipo: type });
      return errorResponse('fora_do_ar');
    }
    log('warn', 'visao_ilegivel', { tipo: type, motivo: answer.reason });
    return errorResponse('ilegivel');
  }
  const suggestion = sanitizeVision(type, answer.data, {
    appIds: new Set(apps.map(app => app.id)),
    today: brasiliaDate(deps.now()),
  });
  if (!suggestion) {
    log('info', 'visao_ilegivel', { tipo: type, motivo: 'sem_valor' });
    return errorResponse('ilegivel');
  }
  log('info', 'foto_ok', { tipo: type, ms: TOTAL_BUDGET_MS - remaining() });
  return jsonResponse(200, { sugestao: suggestion });
}
