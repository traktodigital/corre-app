import { readArchonEnv, readSupabaseEnv } from '../_shared/config.ts';
import { consoleLogger } from '../_shared/http.ts';
import { createLigeirinHandler } from './handler.ts';

const env = (name: string) => Deno.env.get(name);

Deno.serve(
  createLigeirinHandler({
    fetch: (input, init) => fetch(input, init),
    now: () => Date.now(),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    randomUUID: () => crypto.randomUUID(),
    log: consoleLogger,
    supabase: readSupabaseEnv(env),
    archon: readArchonEnv(env),
  }),
);
