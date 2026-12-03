import { createLigeirinHandler } from './handler.ts';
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
  SECRET_MARKERS,
  SUPABASE_URL,
  type SupabaseOptions,
  supabaseRoutes,
  UID,
} from '../_test/supabase_fake.ts';

const ARCHON_URL = 'https://archon.test';
const SERVICE_KEY = `ark_${'a'.repeat(64)}`;
const TURN_ID = '8ee0eec4-6f5a-4e0e-b454-01e287056fdd';
const GOOD_REPLY =
  'R$ 312,40 hoje, {nome}: R$ 198,40 no iFood e R$ 114,00 na 99. Tirando os R$ 28,93 de combustível, sobraram R$ 283,47.';

type ArchonScript = {
  post?: () => Response;
  results?: (() => Response)[];
};

function archonRoutes(script: ArchonScript = {}): Route {
  let poll = 0;
  return call => {
    if (!call.url.href.startsWith(ARCHON_URL)) {
      return undefined;
    }
    if (
      call.method === 'POST' &&
      call.url.pathname === '/api/v1/conversation/turns'
    ) {
      return (
        script.post?.() ??
        json(202, { workflow_id: 'w1', turn_id: TURN_ID, status: 'spawning' })
      );
    }
    if (call.url.pathname === `/api/v1/conversation/turn-results/${TURN_ID}`) {
      const results = script.results ?? [
        () => json(200, { status: 'completed', done: true, reply: GOOD_REPLY }),
      ];
      const next = results[Math.min(poll, results.length - 1)];
      poll++;
      return next();
    }
    return undefined;
  };
}

function setup(
  options: {
    supabase?: SupabaseOptions;
    archon?: ArchonScript;
    config?: boolean;
  } = {},
) {
  const clock = fakeClock();
  const logger = memoryLogger();
  const net = fakeFetch(
    supabaseRoutes(options.supabase),
    archonRoutes(options.archon),
  );
  const handler = createLigeirinHandler({
    fetch: net.fetch,
    now: clock.now,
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

function request(
  body: unknown,
  init: { method?: string; jwt?: string | null } = {},
) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (init.jwt !== null) {
    headers.set('Authorization', `Bearer ${init.jwt ?? JWT}`);
  }
  return new Request('https://edge.test/ligeirin', {
    method: init.method ?? 'POST',
    headers,
    body:
      init.method === 'GET'
        ? undefined
        : typeof body === 'string'
        ? body
        : JSON.stringify(body),
  });
}

async function expectError(res: Response, status: number, code: string) {
  assertEquals(res.status, status, `status para ${code}`);
  assertEquals(await res.json(), { erro: code });
}

function archonPost(calls: Call[]) {
  return calls.find(
    c => c.method === 'POST' && c.url.pathname === '/api/v1/conversation/turns',
  );
}

function rpcCalled(calls: Call[], name: string) {
  return calls.some(c => c.url.pathname === `/rest/v1/rpc/${name}`);
}

Deno.test(
  'chat: caminho feliz devolve a resposta com o primeiro nome e o turn_id',
  async () => {
    const { handler, calls } = setup();
    const res = await handler(
      request({ tipo: 'chat', mensagem: 'quanto eu fiz hoje?' }),
    );
    assertEquals(res.status, 200);
    assertEquals(await res.json(), {
      resposta: GOOD_REPLY.replace('{nome}', 'Maria'),
      turno_id: TURN_ID,
    });
    const post = archonPost(calls)!;
    assertEquals(post.headers.get('Authorization'), `Bearer ${SERVICE_KEY}`);
    assertEquals(post.headers.get('Content-Type'), 'application/json');
    const body = JSON.parse(post.body!);
    assertEquals(Object.keys(body).sort(), [
      'context',
      'conversation_id',
      'message',
      'profile_id',
      'user_id',
    ]);
    assertEquals(body.profile_id, 'seu-ligeirin');
    assertEquals(body.user_id, UID);
    assertEquals(body.conversation_id, `ligeirin:${UID}`);
    assertEquals(body.message, 'quanto eu fiz hoje?');
    assertEquals(body.context.tipo, 'chat');
    assertEquals(body.context.hoje, '30/11');
  },
);

Deno.test('chat: uid vem do JWT, nunca do corpo', async () => {
  const { handler, calls } = setup();
  const res = await handler(
    request({
      tipo: 'chat',
      mensagem: 'oi',
      user_id: 'outro-usuario',
      usuario_id: 'outro-usuario',
      uid: 'outro-usuario',
    }),
  );
  assertEquals(res.status, 200);
  const body = JSON.parse(archonPost(calls)!.body!);
  assertEquals(body.user_id, UID);
  assert(!archonPost(calls)!.body!.includes('outro-usuario'));
});

Deno.test('chat: pacote e mensagem não levam dado pessoal', async () => {
  const { handler, calls } = setup();
  const res = await handler(
    request({
      tipo: 'chat',
      mensagem:
        'meu cpf é 123.456.789-09 e o zap (62) 99999-8888, placa ABC1D23',
    }),
  );
  assertEquals(res.status, 200);
  const body = JSON.parse(archonPost(calls)!.body!);
  const context = JSON.stringify(body.context);
  for (const marker of SECRET_MARKERS) {
    assert(!context.includes(marker), `vazou ${marker}`);
  }
  for (const raw of ['123.456.789-09', '99999-8888', 'ABC1D23']) {
    assert(!body.message.includes(raw), `mensagem com ${raw}`);
  }
  assert(body.message.includes('[cpf removido]'));
  assert(body.message.includes('[telefone removido]'));
  assert(body.message.includes('[placa removida]'));
});

Deno.test('resumo: conversa nova a cada pedido e instrução fixa', async () => {
  const { handler, calls } = setup();
  const res = await handler(request({ tipo: 'resumo', mensagem: 'ignorada' }));
  assertEquals(res.status, 200);
  const body = JSON.parse(archonPost(calls)!.body!);
  assertEquals(body.message, 'resumo do dia');
  assert(
    /^ligeirin-resumo:11111111-2222-4333-8444-555555555555:[0-9a-f-]{36}$/.test(
      body.conversation_id,
    ),
  );
  assertEquals(body.context.tipo, 'resumo');
});

Deno.test('sem nome no banco: tira o marcador da frase', async () => {
  const { handler } = setup({ supabase: { userName: null } });
  const res = await handler(request({ tipo: 'chat', mensagem: 'quanto fiz?' }));
  assertEquals(
    (await res.json()).resposta.startsWith('R$ 312,40 hoje: R$ 198,40'),
    true,
  );
});

Deno.test(
  'reprocessamento do guard: segue pelo mesmo turn_id até concluir',
  async () => {
    const { handler, calls, clock } = setup({
      archon: {
        results: [
          () =>
            json(200, { status: 'pending', done: false, workflow_id: 'w1' }),
          () => json(503, { code: 'TURN_LOOKUP_FAILED' }),
          () =>
            json(200, { status: 'running', done: false, workflow_id: 'w2' }),
          () =>
            json(200, { status: 'completed', done: true, reply: GOOD_REPLY }),
        ],
      },
    });
    const res = await handler(
      request({ tipo: 'chat', mensagem: 'quanto fiz?' }),
    );
    assertEquals(res.status, 200);
    const polls = calls.filter(c => c.url.pathname.includes('turn-results'));
    assertEquals(polls.length, 4);
    assertEquals(clock.sleeps, [1500, 1000, 1000, 1000]);
  },
);

Deno.test('405 para método diferente de POST', async () => {
  const { handler } = setup();
  const res = await handler(request(null, { method: 'GET' }));
  assertEquals(res.status, 405);
  assertEquals(await res.json(), { erro: 'entrada_invalida' });
});

Deno.test(
  '401 sem_sessao: sem header, JWT inválido ou expirado no meio',
  async () => {
    await expectError(
      await setup().handler(request({ tipo: 'resumo' }, { jwt: null })),
      401,
      'sem_sessao',
    );
    await expectError(
      await setup({ supabase: { user: 'invalid' } }).handler(
        request({ tipo: 'resumo' }),
      ),
      401,
      'sem_sessao',
    );
    await expectError(
      await setup({
        supabase: { rpcStatus: { ligeirin_consumir: 401 } },
      }).handler(request({ tipo: 'resumo' })),
      401,
      'sem_sessao',
    );
  },
);

Deno.test('400 entrada_invalida', async () => {
  const bodies = [
    'não é json',
    [],
    { tipo: 'outro' },
    { tipo: 'chat' },
    { tipo: 'chat', mensagem: '   ' },
    { tipo: 'chat', mensagem: 42 },
    { tipo: 'chat', mensagem: 'a'.repeat(501) },
    { tipo: 'chat', mensagem: 'a'.repeat(4100) },
  ];
  for (const body of bodies) {
    const { handler, calls } = setup();
    await expectError(await handler(request(body)), 400, 'entrada_invalida');
    assert(!rpcCalled(calls, 'ligeirin_consumir'));
  }
});

Deno.test('403 sem_consentimento e não consome a cota', async () => {
  const { handler, calls } = setup({ supabase: { consent: false } });
  await expectError(
    await handler(request({ tipo: 'resumo' })),
    403,
    'sem_consentimento',
  );
  assert(!rpcCalled(calls, 'ligeirin_consumir'));
  assert(!archonPost(calls));
});

Deno.test('429 limite_diario vem do ligeirin_consumir', async () => {
  const { handler, calls } = setup({ supabase: { consume: false } });
  await expectError(
    await handler(request({ tipo: 'resumo' })),
    429,
    'limite_diario',
  );
  assert(!archonPost(calls));
});

Deno.test('503 quando o Supabase falha', async () => {
  const cases: SupabaseOptions[] = [
    { user: 'down' },
    { rpcStatus: { ligeirin_tem_consentimento: 500 } },
    { rpcStatus: { comparar_apps: 500 } },
    { consume: 'talvez' },
  ];
  for (const supabase of cases) {
    await expectError(
      await setup({ supabase }).handler(request({ tipo: 'resumo' })),
      503,
      'fora_do_ar',
    );
  }
});

Deno.test('503 sem configuração', async () => {
  const { handler, logger } = setup({ config: false });
  await expectError(
    await handler(request({ tipo: 'resumo' })),
    503,
    'fora_do_ar',
  );
  assert(
    logger.lines.some(
      l => l.event === 'config_ausente' && l.fields.alerta === true,
    ),
  );
});

Deno.test('503 fora_do_ar para cada falha do Archon no POST', async () => {
  const cases: [() => Response, string][] = [
    [() => json(400, { code: 'USER_ID_REQUIRED' }), 'archon_bug_proxy'],
    [() => json(401, { code: 'UNAUTHORIZED' }), 'archon_credencial_ou_profile'],
    [() => json(403, { code: 'FORBIDDEN' }), 'archon_credencial_ou_profile'],
    [
      () => json(404, { code: 'PROFILE_NOT_FOUND' }),
      'archon_credencial_ou_profile',
    ],
    [
      () => json(429, { code: 'RATE_LIMITED' }, { 'Retry-After': '5' }),
      'archon_indisponivel',
    ],
    [() => json(500, { code: 'PUBLISH_FAILED' }), 'archon_indisponivel'],
    [() => json(503, { code: 'TURN_NOT_PERSISTED' }), 'archon_indisponivel'],
    [
      () => json(202, { workflow_id: 'w1', status: 'spawning' }),
      'archon_indisponivel',
    ],
    [
      () => {
        throw new TypeError('conexao recusada');
      },
      'archon_indisponivel',
    ],
  ];
  for (const [post, event] of cases) {
    const { handler, logger } = setup({ archon: { post } });
    await expectError(
      await handler(request({ tipo: 'resumo' })),
      503,
      'fora_do_ar',
    );
    assert(
      logger.lines.some(l => l.event === event),
      `log ${event}`,
    );
    const alert = logger.lines.some(l => l.fields.alerta === true);
    assertEquals(
      alert,
      event === 'archon_credencial_ou_profile',
      `alerta em ${event}`,
    );
  }
});

Deno.test(
  '503 fora_do_ar quando o turno falha, some ou estoura o prazo',
  async () => {
    const failures: (() => Response)[] = [
      () =>
        json(200, {
          status: 'failed',
          done: true,
          error_code: 'WORKFLOW_FAILED',
        }),
      () =>
        json(200, {
          status: 'failed',
          done: true,
          error_code: 'QUOTA_EXCEEDED',
        }),
      () => json(200, { status: 'completed', done: true, reply: '  ' }),
      () => json(404, { code: 'TURN_NOT_FOUND' }),
      () => json(401, { code: 'UNAUTHORIZED' }),
    ];
    for (const result of failures) {
      const { handler } = setup({ archon: { results: [result] } });
      await expectError(
        await handler(request({ tipo: 'resumo' })),
        503,
        'fora_do_ar',
      );
    }
  },
);

Deno.test(
  'prazo de 25 s desde o POST sem done=true vira fora_do_ar',
  async () => {
    const { handler, clock, calls } = setup({
      archon: {
        results: [() => json(200, { status: 'running', done: false })],
      },
    });
    const started = clock.now();
    await expectError(
      await handler(request({ tipo: 'resumo' })),
      503,
      'fora_do_ar',
    );
    const elapsed = clock.now() - started;
    assert(elapsed <= 25_000, `esperou ${elapsed} ms`);
    const polls = calls.filter(c =>
      c.url.pathname.includes('turn-results'),
    ).length;
    assert(polls >= 20 && polls <= 24, `${polls} consultas`);
  },
);

Deno.test('resposta reprovada pelo validador vira fora_do_ar', async () => {
  const replies = [
    'Hoje deu R$ 999,99, {nome}.',
    'R$ 312,40 hoje!! Beleza.',
    'R$ 312,40 hoje 🚀',
    'Rodou 148,6 km no dia 15/11.',
    'R$ 312,40 hoje, {cpf}.',
    'Não consegui montar a resposta agora. Quer que eu chame alguém do time?',
  ];
  for (const reply of replies) {
    const { handler, logger } = setup({
      archon: {
        results: [() => json(200, { status: 'completed', done: true, reply })],
      },
    });
    await expectError(
      await handler(request({ tipo: 'resumo' })),
      503,
      'fora_do_ar',
    );
    assert(
      logger.lines.some(l => l.event === 'resposta_reprovada'),
      reply,
    );
  }
});

Deno.test('logs não carregam JWT, uid, mensagem nem resposta', async () => {
  const { handler, logger } = setup();
  await handler(request({ tipo: 'chat', mensagem: 'segredo da mensagem' }));
  const text = JSON.stringify(logger.lines);
  for (const forbidden of [
    JWT,
    UID,
    'segredo da mensagem',
    '312,40',
    'Maria',
  ]) {
    assert(!text.includes(forbidden), `log com ${forbidden}`);
  }
});
