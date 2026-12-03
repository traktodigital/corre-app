import {
  type ArchonFailure,
  createArchonClient,
  waitForTurn,
} from '../_shared/archon.ts';
import type { ArchonEnv, SupabaseEnv } from '../_shared/config.ts';
import {
  collectContextPackage,
  type ContextPackage,
  type PackageKind,
} from '../_shared/context_package.ts';
import { applyName, firstName } from '../_shared/first_name.ts';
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
  isSeriousTopic,
  maskPersonalData,
  parseChatMessage,
} from '../_shared/message.ts';
import { validateReply } from '../_shared/reply_validator.ts';
import {
  createUserClient,
  SupabaseError,
  type UserClient,
} from '../_shared/supabase_rest.ts';
import type { FetchFn } from '../_shared/timeout.ts';

export const PROFILE_ID = 'seu-ligeirin';
export const SUMMARY_MESSAGE = 'resumo do dia';
export const TOTAL_BUDGET_MS = 27_000;
export const ARCHON_WAIT_MS = 25_000;
const SUPABASE_TIMEOUT_MS = 5_000;
const ARCHON_POST_TIMEOUT_MS = 8_000;

export type LigeirinDeps = {
  fetch: FetchFn;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  randomUUID: () => string;
  log: Logger;
  supabase: SupabaseEnv | null;
  archon: ArchonEnv | null;
};

type ParsedRequest = { kind: PackageKind; message: string; serious: boolean };

function parseRequest(body: Record<string, unknown>): ParsedRequest | null {
  if (body.tipo === 'resumo') {
    return { kind: 'resumo', message: SUMMARY_MESSAGE, serious: false };
  }
  if (body.tipo !== 'chat') {
    return null;
  }
  const message = parseChatMessage(body.mensagem);
  if (message === null) {
    return null;
  }
  return {
    kind: 'chat',
    message: maskPersonalData(message),
    serious: isSeriousTopic(message),
  };
}

async function readFirstName(
  db: UserClient,
  uid: string,
): Promise<string | null> {
  const rows = await db.select('usuarios', {
    select: 'nome',
    id: `eq.${uid}`,
    limit: '1',
  });
  const row = rows[0];
  return isRecord(row) ? firstName(row.nome) : null;
}

export function createLigeirinHandler(deps: LigeirinDeps) {
  return async (req: Request): Promise<Response> => {
    const startedAt = deps.now();
    const requestId = deps.randomUUID();
    const log: Logger = (level, event, fields = {}) =>
      deps.log(level, event, { funcao: 'ligeirin', req: requestId, ...fields });
    const remaining = () => TOTAL_BUDGET_MS - (deps.now() - startedAt);

    if (req.method !== 'POST') {
      return methodNotAllowed();
    }
    if (!deps.supabase || !deps.archon) {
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
      const parsed = body ? parseRequest(body) : null;
      if (!parsed) {
        return errorResponse('entrada_invalida');
      }
      if ((await db.rpc('ligeirin_tem_consentimento')) !== true) {
        return errorResponse('sem_consentimento');
      }
      const allowed = await db.rpc('ligeirin_consumir', { _tipo: 'turno' });
      if (allowed === false) {
        return errorResponse('limite_diario');
      }
      if (allowed !== true) {
        log('error', 'consumo_resposta_invalida');
        return errorResponse('fora_do_ar');
      }

      const [pkg, name] = await Promise.all([
        collectContextPackage(db, uid, parsed.kind, deps.now(), parsed.serious),
        readFirstName(db, uid).catch(error => {
          log('warn', 'nome_indisponivel', errorFields(error));
          return null;
        }),
      ]);

      return await askArchon(deps, log, remaining, uid, parsed, pkg, name);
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
      log('error', 'erro_inesperado', errorFields(error));
      return errorResponse('fora_do_ar');
    }
  };
}

function logArchonFailure(log: Logger, step: string, failure: ArchonFailure) {
  const fields = {
    etapa: step,
    status: failure.status,
    codigo: failure.code ?? failure.reason,
  };
  if (failure.status === 400) {
    log('error', 'archon_bug_proxy', fields);
  } else if ([401, 403, 404].includes(failure.status)) {
    log('error', 'archon_credencial_ou_profile', { ...fields, alerta: true });
  } else {
    log('warn', 'archon_indisponivel', fields);
  }
}

async function askArchon(
  deps: LigeirinDeps,
  log: Logger,
  remaining: () => number,
  uid: string,
  parsed: ParsedRequest,
  pkg: ContextPackage,
  name: string | null,
): Promise<Response> {
  const archon = deps.archon!;
  const client = createArchonClient(
    { baseUrl: archon.archonUrl, serviceKey: archon.archonServiceKey },
    deps.fetch,
  );
  const conversationId =
    parsed.kind === 'resumo'
      ? `ligeirin-resumo:${uid}:${deps.randomUUID()}`
      : `ligeirin:${uid}`;
  const postedAt = deps.now();
  const created = await client.createTurn(
    {
      profileId: PROFILE_ID,
      conversationId,
      userId: uid,
      message: parsed.message,
      context: pkg as unknown as Record<string, unknown>,
    },
    Math.min(ARCHON_POST_TIMEOUT_MS, remaining()),
  );
  if (!created.ok) {
    logArchonFailure(log, 'criar_turno', created);
    return errorResponse('fora_do_ar');
  }

  const outcome = await waitForTurn(client, created.turnId, {
    postedAt,
    deadlineAt: Math.min(postedAt + ARCHON_WAIT_MS, deps.now() + remaining()),
    now: deps.now,
    sleep: deps.sleep,
  });
  if (!outcome.ok) {
    const fields = {
      turno: created.turnId,
      motivo: outcome.reason,
      status: outcome.status,
      codigo: outcome.code,
    };
    if (
      outcome.reason === 'credencial' ||
      outcome.reason === 'nao_encontrado'
    ) {
      log('error', 'archon_credencial_ou_profile', { ...fields, alerta: true });
    } else {
      log('warn', 'archon_sem_resposta', fields);
    }
    return errorResponse('fora_do_ar');
  }

  const check = validateReply(
    outcome.reply,
    pkg,
    parsed.kind === 'chat' ? parsed.message : '',
  );
  if (!check.ok) {
    log('warn', 'resposta_reprovada', {
      turno: created.turnId,
      motivo: check.reason,
    });
    return errorResponse('fora_do_ar');
  }
  const reply = applyName(outcome.reply.trim(), name);
  if (/[{}]/.test(reply)) {
    log('warn', 'resposta_reprovada', {
      turno: created.turnId,
      motivo: 'marcador',
    });
    return errorResponse('fora_do_ar');
  }
  log('info', 'turno_ok', {
    turno: created.turnId,
    tipo: parsed.kind,
    ms: TOTAL_BUDGET_MS - remaining(),
  });
  return jsonResponse(200, { resposta: reply, turno_id: created.turnId });
}
