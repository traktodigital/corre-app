import { bindings, defineConfig } from 'cf/config';
import { env } from '../../src/core/config/env.ts';

export default defineConfig({
  worker: {
    name: 'corre-ligeirin',
    entrypoint: '../functions/worker.ts',
    compatibilityDate: '2026-11-30',
    // Conta Trakto sem subdomínio workers.dev: o Worker responde só em ligeirin.soucorre.com.br
    // (Custom Domain, ligado pela API PUT /accounts/{id}/workers/domains; o cf beta ainda não tem campo para isso).
    workersDev: false,
    observability: { enabled: true },
    env: {
      SUPABASE_URL: bindings.text(env.SUPABASE_URL),
      SUPABASE_PUBLISHABLE_KEY: bindings.text(env.SUPABASE_PUBLISHABLE_KEY),
      ARCHON_URL: bindings.text('https://api.almexa.com.br'),
      ARCHON_SERVICE_KEY: bindings.secret(),
    },
  },
});
