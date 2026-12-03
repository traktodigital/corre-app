import { createPhotoHandler, VISION_PATH } from './handler.ts';
import {
  detectFileKind,
  isAllowedPhotoPath,
  normalizeCnpj,
  normalizeIsoDate,
  sanitizeVision,
} from '../_shared/vision.ts';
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

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3]);
const PDF = new TextEncoder().encode('%PDF-1.7 comprovante');
const PATH = `${UID}/99999999-8888-4777-8666-555555555555/cupom-1732999999999.jpg`;
const VALID_CNPJ = '11222333000181';

function vision(content: unknown, extra: Record<string, unknown> = {}) {
  return () =>
    json(200, {
      choices: [
        {
          message: {
            content: JSON.stringify(content),
            refusal: null,
            ...extra,
          },
          finish_reason: 'stop',
        },
      ],
    });
}

const ARCHON = {
  archonUrl: 'https://archon.test',
  archonServiceKey: `ark_${'a'.repeat(64)}`,
};
const VISION_URL = `${ARCHON.archonUrl}${VISION_PATH}`;

function openAiRoute(respond: () => Response): Route {
  return call => (call.url.href === VISION_URL ? respond() : undefined);
}

function setup(
  options: {
    supabase?: SupabaseOptions;
    respond?: () => Response;
    model?: string;
  } = {},
) {
  const clock = fakeClock();
  const logger = memoryLogger();
  const net = fakeFetch(
    supabaseRoutes(options.supabase),
    openAiRoute(
      options.respond ??
        vision({ legivel: true, odometro: 45210.7, nivel_tanque: 49 }),
    ),
  );
  const handler = createPhotoHandler({
    fetch: net.fetch,
    now: clock.now,
    randomUUID: sequentialIds(),
    log: logger.log,
    supabase: { supabaseUrl: SUPABASE_URL, supabaseApiKey: 'anon' },
    vision: { ...ARCHON, visionModel: options.model ?? 'gpt-4o' },
  });
  return { handler, logger, calls: net.calls };
}

function request(body: unknown, jwt: string | null = JWT) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (jwt) {
    headers.set('Authorization', `Bearer ${jwt}`);
  }
  return new Request('https://edge.test/ligeirin-foto', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

async function expectError(res: Response, status: number, code: string) {
  assertEquals(res.status, status, `status para ${code}`);
  assertEquals(await res.json(), { erro: code });
}

function openAiBody(calls: Call[]) {
  return JSON.parse(calls.find(c => c.url.href === VISION_URL)!.body!);
}

Deno.test(
  'painel: devolve odômetro inteiro e nível do tanque na escala 0-100',
  async () => {
    const { handler, calls } = setup();
    const res = await handler(request({ tipo: 'painel', caminho: PATH }));
    assertEquals(res.status, 200);
    assertEquals(await res.json(), {
      sugestao: { odometro: 45210, nivel_tanque: 49 },
    });
    const sign = calls.find(
      c =>
        c.url.pathname.startsWith('/storage/v1/object/sign/') &&
        c.method === 'POST',
    )!;
    assertEquals(JSON.parse(sign.body!), { expiresIn: 60 });
    assertEquals(sign.headers.get('Authorization'), `Bearer ${JWT}`);
    const body = openAiBody(calls);
    assertEquals(body.model, 'gpt-4o');
    assertEquals(body.temperature, 0);
    assertEquals(body.response_format.json_schema.strict, true);
    assertEquals(body.response_format.json_schema.schema.required, [
      'legivel',
      'odometro',
      'nivel_tanque',
    ]);
    const imageUrl = body.messages[1].content[1].image_url.url;
    assert(imageUrl.startsWith('https://') && imageUrl.includes('token='));
    assert(!imageUrl.startsWith('data:'));
    assertEquals(
      calls.find(c => c.url.href === VISION_URL)!.headers.get('Authorization'),
      `Bearer ${ARCHON.archonServiceKey}`,
    );
    const consume = calls.find(
      c => c.url.pathname === '/rest/v1/rpc/ligeirin_consumir',
    )!;
    assertEquals(JSON.parse(consume.body!), { _tipo: 'foto' });
  },
);

Deno.test(
  'cupom: valida CNPJ, data e coerência de litros x preço',
  async () => {
    const { handler } = setup({
      respond: vision({
        legivel: true,
        litros: 4.6,
        valor: 28.93,
        preco_litro: 6.29,
        posto: '  Posto  Avenida T-63 ',
        cnpj: '11.222.333/0001-81',
        data: '2026-11-30',
      }),
    });
    const res = await handler(request({ tipo: 'cupom', caminho: PATH }));
    assertEquals(await res.json(), {
      sugestao: {
        litros: 4.6,
        valor: 28.93,
        preco_litro: 6.29,
        posto: 'Posto Avenida T-63',
        cnpj: VALID_CNPJ,
        data: '2026-11-30',
      },
    });
  },
);

Deno.test(
  'comprovante: PDF vai como arquivo e app fica no enum do banco',
  async () => {
    const { handler, calls } = setup({
      supabase: { file: { bytes: PDF } },
      respond: vision({
        legivel: true,
        ganhos: [
          { app: 'ifood', valor: 198.4 },
          { app: 'uber', valor: 50 },
          { app: '99', valor: 114 },
          { app: '99', valor: 115 },
        ],
      }),
    });
    const res = await handler(
      request({ tipo: 'comprovante', caminho: PATH.replace('.jpg', '.pdf') }),
    );
    assertEquals(await res.json(), {
      sugestao: { ganhos: [{ app: 'ifood', valor: 198.4 }] },
    });
    const body = openAiBody(calls);
    assertEquals(
      body.response_format.json_schema.schema.properties.ganhos.items.properties
        .app.enum,
      ['ifood', '99', 'outro'],
    );
    assert(
      body.messages[1].content[1].file.file_data.startsWith(
        'data:application/pdf;base64,',
      ),
    );
  },
);

Deno.test(
  "400 entrada_invalida: tipo, caminho de outro usuário, '..' e arquivo inexistente",
  async () => {
    const bodies = [
      { tipo: 'selfie', caminho: PATH },
      { tipo: 'painel' },
      {
        tipo: 'painel',
        caminho: `00000000-0000-4000-8000-000000000000/x/painel.jpg`,
      },
      { tipo: 'painel', caminho: `${UID}/../outro/painel.jpg` },
      { tipo: 'painel', caminho: `/${PATH}` },
      { tipo: 'painel', caminho: `${UID}/x/painel?.jpg` },
    ];
    for (const body of bodies) {
      const { handler, calls } = setup();
      await expectError(await handler(request(body)), 400, 'entrada_invalida');
      assert(!calls.some(c => c.url.pathname.includes('ligeirin_consumir')));
    }
    const { handler, calls } = setup({ supabase: { signed: 'missing' } });
    await expectError(
      await handler(request({ tipo: 'painel', caminho: PATH })),
      400,
      'entrada_invalida',
    );
    assert(!calls.some(c => c.url.pathname.includes('ligeirin_consumir')));
  },
);

Deno.test('401, 403 e 429 do contrato', async () => {
  await expectError(
    await setup().handler(request({ tipo: 'painel', caminho: PATH }, null)),
    401,
    'sem_sessao',
  );
  await expectError(
    await setup({ supabase: { user: 'invalid' } }).handler(
      request({ tipo: 'painel', caminho: PATH }),
    ),
    401,
    'sem_sessao',
  );
  await expectError(
    await setup({ supabase: { consent: false } }).handler(
      request({ tipo: 'painel', caminho: PATH }),
    ),
    403,
    'sem_consentimento',
  );
  const limited = setup({ supabase: { consume: false } });
  await expectError(
    await limited.handler(request({ tipo: 'painel', caminho: PATH })),
    429,
    'limite_diario',
  );
  assert(!limited.calls.some(c => c.url.href === VISION_URL));
});

Deno.test('422 ilegivel', async () => {
  const cases: {
    supabase?: SupabaseOptions;
    respond?: () => Response;
    tipo?: string;
  }[] = [
    { respond: vision({ legivel: false, odometro: null, nivel_tanque: null }) },
    { respond: vision({ legivel: true, odometro: null, nivel_tanque: 250 }) },
    { respond: vision(null, { refusal: 'não posso', content: null }) },
    { supabase: { file: { bytes: new TextEncoder().encode('GIF89a') } } },
    { supabase: { file: { bytes: PDF } }, tipo: 'painel' },
    { respond: () => json(400, { error: { code: 'invalid_image_format' } }) },
  ];
  for (const c of cases) {
    const { handler } = setup({ supabase: c.supabase, respond: c.respond });
    await expectError(
      await handler(request({ tipo: c.tipo ?? 'painel', caminho: PATH })),
      422,
      'ilegivel',
    );
  }
});

Deno.test(
  '503 fora_do_ar: visão fora, chave errada, resposta quebrada, Supabase fora',
  async () => {
    const cases: {
      supabase?: SupabaseOptions;
      respond?: () => Response;
      alert?: boolean;
    }[] = [
      { respond: () => json(500, { error: { code: 'server_error' } }) },
      { respond: () => json(429, { error: { code: 'rate_limit_exceeded' } }) },
      {
        respond: () => json(401, { error: { code: 'invalid_api_key' } }),
        alert: true,
      },
      {
        respond: () =>
          json(503, { error: 'sem chave', code: 'LLM_NOT_CONFIGURED' }),
        alert: true,
      },
      {
        respond: () => json(400, { error: { code: 'invalid_request_error' } }),
      },
      { respond: () => json(200, { choices: [] }) },
      {
        respond: () => {
          throw new TypeError('rede');
        },
      },
      { supabase: { rpcStatus: { ligeirin_tem_consentimento: 500 } } },
      { supabase: { file: { bytes: JPEG, status: 500 } } },
    ];
    for (const c of cases) {
      const { handler, logger } = setup({
        supabase: c.supabase,
        respond: c.respond,
      });
      await expectError(
        await handler(request({ tipo: 'painel', caminho: PATH })),
        503,
        'fora_do_ar',
      );
      assertEquals(
        logger.lines.some(l => l.fields.alerta === true),
        c.alert === true,
      );
    }
  },
);

Deno.test(
  'falha de rede no download não leva uid, caminho nem token para o log',
  async () => {
    const logger = memoryLogger();
    const net = fakeFetch(
      call => {
        if (
          call.method === 'GET' &&
          call.url.pathname.startsWith('/storage/v1/object/sign/')
        ) {
          throw new TypeError(
            `error sending request for url (${call.url.href}): client error (Connect)`,
          );
        }
        return undefined;
      },
      supabaseRoutes(),
      openAiRoute(vision({ legivel: true, odometro: 1, nivel_tanque: 1 })),
    );
    const handler = createPhotoHandler({
      fetch: net.fetch,
      now: fakeClock().now,
      randomUUID: sequentialIds(),
      log: logger.log,
      supabase: { supabaseUrl: SUPABASE_URL, supabaseApiKey: 'anon' },
      vision: { ...ARCHON, visionModel: 'gpt-4o' },
    });
    await expectError(
      await handler(request({ tipo: 'painel', caminho: PATH })),
      503,
      'fora_do_ar',
    );
    assert(logger.lines.some(l => l.event === 'erro_inesperado'));
    const text = JSON.stringify(logger.lines);
    for (const forbidden of [JWT, UID, PATH, 'token=abc', 'cupom-1732']) {
      assert(!text.includes(forbidden), `log com ${forbidden}`);
    }
  },
);

Deno.test('modelo de raciocínio não recebe temperature', async () => {
  const { handler, calls } = setup({ model: 'gpt-5-mini' });
  assertEquals(
    (await handler(request({ tipo: 'painel', caminho: PATH }))).status,
    200,
  );
  assertEquals('temperature' in openAiBody(calls), false);
});

Deno.test('validações puras da foto', () => {
  assert(isAllowedPhotoPath(PATH, UID));
  assert(isAllowedPhotoPath(`${UID}/nova-jornada/painel-inicio-1.jpg`, UID));
  assert(!isAllowedPhotoPath(`${UID}/`, UID));
  assert(!isAllowedPhotoPath(`${UID}x/a.jpg`, UID));
  assert(!isAllowedPhotoPath(`${UID}//a.jpg`, UID));
  assert(!isAllowedPhotoPath(`${UID}/${'a'.repeat(300)}`, UID));
  assertEquals(normalizeCnpj('11.222.333/0001-81'), VALID_CNPJ);
  assertEquals(normalizeCnpj('11.222.333/0001-82'), null);
  assertEquals(normalizeCnpj('00000000000000'), null);
  assertEquals(normalizeIsoDate('2026-02-30', '2026-11-30'), null);
  assertEquals(normalizeIsoDate('2026-12-01', '2026-11-30'), null);
  assertEquals(normalizeIsoDate('30/11/2026', '2026-11-30'), null);
  assertEquals(normalizeIsoDate('2026-11-29', '2026-11-30'), '2026-11-29');
  assertEquals(detectFileKind(JPEG, 'a.jpg'), {
    kind: 'image',
    mime: 'image/jpeg',
  });
  assertEquals(detectFileKind(PDF, 'a.pdf'), { kind: 'pdf' });
  assertEquals(detectFileKind(new TextEncoder().encode('app;valor'), 'a.csv'), {
    kind: 'csv',
  });
  assertEquals(
    detectFileKind(new TextEncoder().encode('app;valor'), 'a.jpg'),
    null,
  );
  const ctx = { appIds: new Set(['ifood']), today: '2026-11-30' };
  assertEquals(
    sanitizeVision(
      'cupom',
      {
        legivel: true,
        litros: 10,
        valor: 28.93,
        preco_litro: 6.29,
        posto: '123',
        cnpj: 'x',
        data: null,
      },
      ctx,
    ),
    {
      litros: null,
      valor: 28.93,
      preco_litro: null,
      posto: null,
      cnpj: null,
      data: null,
    },
  );
  assertEquals(
    sanitizeVision(
      'cupom',
      {
        legivel: true,
        litros: 0,
        valor: 5000,
        preco_litro: 0.5,
        posto: null,
        cnpj: null,
        data: null,
      },
      ctx,
    ),
    null,
  );
  assertEquals(
    sanitizeVision(
      'comprovante',
      { legivel: true, ganhos: [{ app: 'ifood', valor: 9999 }] },
      ctx,
    ),
    null,
  );
  assertEquals(
    sanitizeVision(
      'painel',
      { legivel: true, odometro: -1, nivel_tanque: 100 },
      ctx,
    ),
    {
      odometro: null,
      nivel_tanque: 100,
    },
  );
});
