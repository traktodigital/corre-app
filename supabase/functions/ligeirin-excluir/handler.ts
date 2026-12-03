import { apagarUsuarioNoArchon } from '../_shared/archon.ts';
import type { ArchonEnv, SupabaseEnv } from '../_shared/config.ts';
import {
  bearerToken,
  errorFields,
  errorResponse,
  jsonResponse,
  type Logger,
  methodNotAllowed,
} from '../_shared/http.ts';
import { createUserClient, SupabaseError } from '../_shared/supabase_rest.ts';
import type { FetchFn } from '../_shared/timeout.ts';

export const SUPABASE_TIMEOUT_MS = 5_000;
export const ARCHON_ATTEMPTS = 2;
export const ARCHON_TIMEOUT_MS = 4_000;
export const MAX_RETRY_WAIT_MS = 1_000;

export type DeleteDeps = {
  fetch: FetchFn;
  sleep: (ms: number) => Promise<void>;
  randomUUID: () => string;
  log: Logger;
  supabase: SupabaseEnv | null;
  archon: ArchonEnv | null;
};

export function createDeleteHandler(deps: DeleteDeps) {
  return async (req: Request): Promise<Response> => {
    const requestId = deps.randomUUID();
    const log: Logger = (level, event, fields = {}) =>
      deps.log(level, event, {
        funcao: 'ligeirin-excluir',
        req: requestId,
        ...fields,
      });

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
      () => SUPABASE_TIMEOUT_MS,
    );

    let uid: string | null;
    try {
      uid = await db.getUserId();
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
    if (!uid) {
      return errorResponse('sem_sessao');
    }

    const result = await apagarUsuarioNoArchon(uid, {
      baseUrl: deps.archon.archonUrl,
      serviceKey: deps.archon.archonServiceKey,
      fetch: deps.fetch,
      sleep: ms => deps.sleep(Math.min(ms, MAX_RETRY_WAIT_MS)),
      attempts: ARCHON_ATTEMPTS,
      timeoutMs: ARCHON_TIMEOUT_MS,
    });
    if (!result.ok) {
      log('error', 'archon_exclusao_pendente', {
        alerta: true,
        usuario_id: uid,
        codigo: result.codigo,
        status: result.status,
        tentar_de_novo: result.tentarDeNovo,
      });
      return errorResponse('fora_do_ar');
    }
    log('info', 'archon_exclusao_ok', { conversas: result.conversas });
    return jsonResponse(200, { conversas: result.conversas });
  };
}
