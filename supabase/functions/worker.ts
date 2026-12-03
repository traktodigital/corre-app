import {
  readArchonEnv,
  readSupabaseEnv,
  readVisionEnv,
} from './_shared/config.ts';
import { consoleLogger, errorResponse } from './_shared/http.ts';
import { createLigeirinHandler } from './ligeirin/handler.ts';
import { createPhotoHandler } from './ligeirin-foto/handler.ts';
import { createDeleteHandler } from './ligeirin-excluir/handler.ts';

type Env = Record<string, unknown>;
type Handler = (req: Request) => Promise<Response>;

function routes(env: Env): Record<string, Handler> {
  const get = (name: string) =>
    typeof env[name] === 'string' ? (env[name] as string) : undefined;
  const common = {
    fetch: (input: string, init?: RequestInit) => fetch(input, init),
    randomUUID: () => crypto.randomUUID(),
    log: consoleLogger,
    supabase: readSupabaseEnv(get),
  };
  const sleep = (ms: number) =>
    new Promise<void>(resolve => setTimeout(resolve, ms));
  const now = () => Date.now();
  return {
    '/ligeirin': createLigeirinHandler({
      ...common,
      now,
      sleep,
      archon: readArchonEnv(get),
    }),
    '/ligeirin-foto': createPhotoHandler({
      ...common,
      now,
      vision: readVisionEnv(get),
    }),
    '/ligeirin-excluir': createDeleteHandler({
      ...common,
      sleep,
      archon: readArchonEnv(get),
    }),
  };
}

export default {
  fetch(req: Request, env: Env): Promise<Response> | Response {
    const handler = routes(env)[new URL(req.url).pathname];
    return handler ? handler(req) : errorResponse('entrada_invalida', 404);
  },
};
