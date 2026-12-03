import { readSupabaseEnv, readVisionEnv } from '../_shared/config.ts';
import { consoleLogger } from '../_shared/http.ts';
import { createPhotoHandler } from './handler.ts';

const env = (name: string) => Deno.env.get(name);

Deno.serve(
  createPhotoHandler({
    fetch: (input, init) => fetch(input, init),
    now: () => Date.now(),
    randomUUID: () => crypto.randomUUID(),
    log: consoleLogger,
    supabase: readSupabaseEnv(env),
    vision: readVisionEnv(env),
  }),
);
