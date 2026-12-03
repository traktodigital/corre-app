import { createDeleteHandler } from './handler.ts';
import {
  assert,
  assertEquals,
  type Call,
  fakeClock,
  fakeFetch,
  json,
  memoryLogger,
  type Route,
  sequentialIds,
} from '../_test/support.ts';
import {
  JWT,
  SUPABASE_URL,
  type SupabaseOptions,
  supabaseRoutes,
  UID,
} from '../_test/supabase_fake.ts';

const ARCHON_URL = 'https://archon.test';
const SERVICE_KEY = `ark_${'b'.repeat(64)}`;

function archonDelete(responses: (() => Response)[]): Route {
  let n = 0;
  return call => {
    if (!call.url.href.startsWith(ARCHON_URL)) {
      return undefined;
    }
    const next = responses[Math.min(n, responses.length - 1)];
    n++;
    return next();
  };
}

function setup(
  options: {
    supabase?: SupabaseOptions;
    archon?: (() => Response)[];
    config?: boolean;
  } = {},
) {
  const clock = fakeClock();
  const logger = memoryLogger();
  const net = fakeFetch(
    supabaseRoutes(options.supabase),
    archonDelete(
      options.archon ?? [
        () =>
          json(200, {
            status: 'deleted',
            user_id: UID,
            conversations: 2,
            memory: 'deleted',
            sessions: 'deleted',
          }),
      ],
    ),
  );
  const handler = createDeleteHandler({
    fetch: net.fetch,
    sleep: clock.sleep,
    randomUUID: sequentialIds(),
    log: logger.log,
    supabase:
      options.config === false
        ? null
        : { supabaseUrl: SUPABASE_URL, supabaseApiKey: 'anon' },
    archon: { archonUrl: ARCHON_URL, archonServiceKey: SERVICE_KEY },
  });
  return { handler, clock, logger, calls: net.calls };
}

function request(init: { method?: string; jwt?: string | null } = {}) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (init.jwt !== null) {
    headers.set('Authorization', `Bearer ${init.jwt ?? JWT}`);
  }
  return new Request('https://edge.test/ligeirin-excluir', {
    method: init.method ?? 'POST',
    headers,
    body: init.method === 'GET' ? undefined : JSON.stringify({ uid: 'outro' }),
  });
}

function archonCalls(calls: Call[]) {
  return calls.filter(c => c.url.href.startsWith(ARCHON_URL));
}

Deno.test(
  'excluir: apaga no Archon o uid do JWT, nunca o do corpo',
  async () => {
    const { handler, calls } = setup();
    const res = await handler(request());
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { conversas: 2 });
    const archon = archonCalls(calls);
    assertEquals(archon.length, 1);
    assertEquals(archon[0].method, 'DELETE');
    assertEquals(archon[0].url.pathname, `/api/v1/conversation/users/${UID}`);
    assertEquals(
      archon[0].headers.get('Authorization'),
      `Bearer ${SERVICE_KEY}`,
    );
  },
);

Deno.test('excluir: sem sessão não chama o Archon', async () => {
  for (const [init, supabase] of [
    [{ jwt: null }, {}],
    [{}, { user: 'invalid' }],
  ] as const) {
    const { handler, calls } = setup({ supabase });
    const res = await handler(request(init));
    assertEquals(res.status, 401);
    assertEquals(await res.json(), { erro: 'sem_sessao' });
    assertEquals(archonCalls(calls).length, 0);
  }
});

Deno.test('excluir: Supabase fora ou configuração ausente = 503', async () => {
  const down = setup({ supabase: { user: 'down' } });
  const res = await down.handler(request());
  assertEquals(res.status, 503);
  assertEquals(await res.json(), { erro: 'fora_do_ar' });
  assertEquals(archonCalls(down.calls).length, 0);

  const noConfig = setup({ config: false });
  const res2 = await noConfig.handler(request());
  assertEquals(res2.status, 503);
  assert(noConfig.logger.lines.some(l => l.event === 'config_ausente'));
});

Deno.test(
  'excluir: Archon fora repete uma vez, espera no máximo 1 s e loga a pendência com o uid',
  async () => {
    const { handler, calls, clock, logger } = setup({
      archon: [
        () =>
          json(503, { code: 'GRAPH_MEMORY_DISABLED' }, { 'Retry-After': '30' }),
      ],
    });
    const res = await handler(request());
    assertEquals(res.status, 503);
    assertEquals(await res.json(), { erro: 'fora_do_ar' });
    assertEquals(archonCalls(calls).length, 2);
    assertEquals(clock.sleeps, [1000]);
    const pending = logger.lines.find(
      l => l.event === 'archon_exclusao_pendente',
    );
    assert(pending, 'sem log de pendência');
    assertEquals(pending.fields.alerta, true);
    assertEquals(pending.fields.usuario_id, UID);
    assertEquals(pending.fields.codigo, 'GRAPH_MEMORY_DISABLED');
    assertEquals(pending.fields.tentar_de_novo, true);
  },
);

Deno.test(
  'excluir: credencial recusada no Archon para na 1ª tentativa',
  async () => {
    const { handler, calls, logger } = setup({
      archon: [() => json(403, { code: 'FORBIDDEN' })],
    });
    const res = await handler(request());
    assertEquals(res.status, 503);
    assertEquals(archonCalls(calls).length, 1);
    const pending = logger.lines.find(
      l => l.event === 'archon_exclusao_pendente',
    );
    assertEquals(pending?.fields.tentar_de_novo, false);
  },
);

Deno.test('excluir: método diferente de POST = 405', async () => {
  const { handler, calls } = setup();
  const res = await handler(request({ method: 'GET' }));
  assertEquals(res.status, 405);
  assertEquals(calls.length, 0);
});
