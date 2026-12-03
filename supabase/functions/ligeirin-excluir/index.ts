import { readArchonEnv, readSupabaseEnv } from '../_shared/config.ts';
import { consoleLogger } from '../_shared/http.ts';
import { createDeleteHandler } from './handler.ts';

const env = (name: string) => Deno.env.get(name);

Deno.serve(
  createDeleteHandler({
    fetch: (input, init) => fetch(input, init),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    randomUUID: () => crypto.randomUUID(),
    log: consoleLogger,
    supabase: readSupabaseEnv(env),
    archon: readArchonEnv(env),
  }),
);
