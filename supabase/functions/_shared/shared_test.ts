import { apagarUsuarioNoArchon } from './archon.ts';
import { buildContextPackage } from './context_package.ts';
import { applyName, firstName } from './first_name.ts';
import {
  isSeriousTopic,
  maskPersonalData,
  parseChatMessage,
} from './message.ts';
import { spokenNumberCandidates, validateReply } from './reply_validator.ts';
import { assert, assertEquals, fakeFetch, json } from '../_test/support.ts';

const NOW = Date.UTC(2026, 10, 30, 20, 0, 0);
const NAMES = new Map([
  ['ifood', 'iFood'],
  ['99', '99'],
]);
const PERIOD = {
  jornadas: 1,
  km: 148.6,
  horas: 9.5,
  litros: 4.6,
  gasto_combustivel: 28.93,
  ganho_total: 1742.3,
  lucro: -11.9,
  custo_km: 0.19,
  ganho_km: 12.5,
  ganho_hora: 32.88,
  por_app: [{ app: 'ifood', valor: 198.4, corridas: 14, por_corrida: 14.17 }],
};

function pkg(overrides: Record<string, unknown> = {}) {
  return buildContextPackage({
    kind: 'chat',
    nowMs: NOW,
    seriousTopic: false,
    appNames: NAMES,
    trip: {
      id: 't1',
      status: 'encerrada',
      iniciada_em: '2026-11-30T10:40:00Z',
      encerrada_em: '2026-11-30T20:10:00Z',
      celula: 'SEGREDO',
      foto_painel_inicio: 'SEGREDO',
      odometro_inicio: 45000,
      jornada_ganhos: [{ app_id: 'ifood', valor: 1 }, { app_id: '99' }],
    },
    tripSummary: PERIOD,
    today: { ...PERIOD, cpf: 'SEGREDO' },
    last7: PERIOD,
    last30: PERIOD,
    comparison: {
      jornadas_multi_app: 2,
      apps: [{ app: '99', ganho: 50, km: 10, placa: 'SEGREDO' }],
    },
    refuels: [
      {
        data: '2026-11-28',
        combustivel: 'gasolina',
        litros: 8.2,
        preco_litro: 6.3,
        valor_total: 51.66,
        posto: '  Posto   Avenida T-63 ',
        sem_cupom: false,
        posto_cnpj: 'SEGREDO',
        foto_cupom: 'SEGREDO',
        celula: 'SEGREDO',
      },
    ],
    ...overrides,
  });
}

Deno.test('pacote: só campos da lista fechada', () => {
  const p = pkg();
  assertEquals(Object.keys(p).sort(), [
    'abastecimentos',
    'comparativo_apps',
    'hoje',
    'jornada',
    'modo_serio',
    'periodos',
    'tipo',
    'versao',
  ]);
  assertEquals(Object.keys(p.jornada!).sort(), [
    'apps',
    'encerrada_em',
    'iniciada_em',
    'resumo',
    'status',
  ]);
  assertEquals(Object.keys(p.periodos.hoje).sort(), [
    'custo_km',
    'ganho_hora',
    'ganho_km',
    'ganho_total',
    'gasto_combustivel',
    'horas',
    'jornadas',
    'km',
    'litros',
    'lucro',
    'por_app',
  ]);
  assertEquals(Object.keys(p.abastecimentos[0]).sort(), [
    'combustivel',
    'data',
    'litros',
    'posto',
    'preco_litro',
    'sem_cupom',
    'valor_total',
  ]);
  const text = JSON.stringify(p);
  for (const forbidden of [
    'SEGREDO',
    'celula',
    'foto',
    'cpf',
    'placa',
    'cnpj',
    'odometro',
    '45000',
    '"id"',
  ]) {
    assert(!text.includes(forbidden), `vazou ${forbidden}`);
  }
});

Deno.test(
  'pacote: datas de Brasília, nomes de app e modo sério por dinheiro curto',
  () => {
    const p = pkg();
    assertEquals(p.hoje, '30/11');
    assertEquals(p.jornada!.iniciada_em, '30/11 07:40');
    assertEquals(p.jornada!.encerrada_em, '30/11 17:10');
    assertEquals(p.jornada!.apps, ['iFood', '99']);
    assertEquals(p.periodos.hoje.por_app[0].app, 'iFood');
    assertEquals(p.abastecimentos[0].data, '28/11');
    assertEquals(p.abastecimentos[0].posto, 'Posto Avenida T-63');
    assertEquals(p.comparativo_apps!.apps[0].ganho_total, 50);
    assertEquals(p.modo_serio, true);
    assertEquals(pkg({ trip: null, tripSummary: null }).jornada, null);
    assertEquals(pkg({ comparison: { apps: [] } }).comparativo_apps, null);
  },
);

Deno.test('pacote: fonte com formato errado derruba a montagem', () => {
  let failed = false;
  try {
    pkg({ today: [] });
  } catch (error) {
    failed = (error as Error).name === 'PackageError';
  }
  assert(failed);
});

Deno.test('validador: aceita números do pacote em pt-BR e en', () => {
  const p = pkg();
  const ok = [
    'R$ 1.742,30 na semana, {nome}. Ganho por km de 12,5 e 12.5 também.',
    'Rodou 148,6 km em 9,5 horas e ficou R$ 11,90 no negativo.',
    'Saiu às 07:40 e encerrou 17h10 do dia 30/11. Nos últimos 7 dias e 30 dias.',
    'Em acidente, aperta o SOS ou liga 192 ou 193.',
    'Abasteceu 8,2 litros a R$ 6,30 no Posto Avenida T-63.',
    'Abasteceu 8.200 litros?',
  ];
  for (const reply of ok) {
    assertEquals(validateReply(reply, p), { ok: true }, reply);
  }
});

Deno.test(
  'validador: reprova emoji, exclamação em série, número e data sem fonte',
  () => {
    const p = pkg();
    const cases: [string, string][] = [
      ['', 'vazia'],
      ['a'.repeat(1001), 'longa'],
      ['Fechou o dia 👍', 'emoji'],
      ['Fechou o dia 🇧🇷', 'emoji'],
      ['Boa!! Fechou.', 'exclamacao'],
      ['Boa! ! Fechou.', 'exclamacao'],
      ['Fez R$ 1.742,31 na semana.', 'numero_sem_fonte'],
      ['Amanhã você faz R$ 200,00.', 'numero_sem_fonte'],
      ['Liga 190 agora.', 'numero_sem_fonte'],
      ['Foi no dia 15/11.', 'data_sem_fonte'],
      ['Foi dia 30/11/2025.', 'data_sem_fonte'],
      ['Saiu às 08:15.', 'data_sem_fonte'],
      ['Seu CPF {cpf} está ok.', 'marcador'],
      ['Olha, querida, o dia foi bom.', 'tratamento'],
      ['Olha, moça, o dia foi bom.', 'tratamento'],
      [
        'Acho que já te enviei essa mesma resposta e ela não resolveu. Prefere falar com uma pessoa do time?',
        'fallback',
      ],
    ];
    for (const [reply, reason] of cases) {
      assertEquals(validateReply(reply, p), { ok: false, reason }, reply);
    }
  },
);

Deno.test('validador: número da pergunta do entregador vale como fonte', () => {
  const reply = 'Rodando 50 km, rapaz, o combustível sai por R$ 1.234,56.';
  assertEquals(validateReply(reply, {}), {
    ok: false,
    reason: 'numero_sem_fonte',
  });
  assertEquals(
    validateReply(reply, {}, 'e se eu rodar 50 km e gastar 1.234,56?'),
    { ok: true },
  );
  assertEquals(
    validateReply(
      'Desculpa, não consegui processar direito. Pode repetir o que você precisa?',
      {},
    ),
    { ok: false, reason: 'fallback' },
  );
});

Deno.test('validador: normalização de número falado', () => {
  assertEquals(spokenNumberCandidates('1.234,56'), [1234.56]);
  assertEquals(spokenNumberCandidates('12,5'), [12.5]);
  assertEquals(spokenNumberCandidates('12.5'), [12.5]);
  assertEquals(spokenNumberCandidates('1.234'), [1234, 1.234]);
  assertEquals(spokenNumberCandidates('1.234.567'), [1234567]);
  assertEquals(spokenNumberCandidates('312.'), [312]);
});

Deno.test('nome: primeiro nome e troca do marcador', () => {
  assertEquals(firstName('MARIA DA SILVA'), 'Maria');
  assertEquals(firstName('  joão-pedro souza'), 'João-Pedro');
  assertEquals(firstName('Conta excluída'), null);
  assertEquals(firstName('123'), null);
  assertEquals(firstName(null), null);
  assertEquals(applyName('Boa, {nome}. Fechou.', 'Ana'), 'Boa, Ana. Fechou.');
  assertEquals(applyName('Boa, { Nome }. Fechou.', 'Ana'), 'Boa, Ana. Fechou.');
  assertEquals(applyName('R$ 10 hoje, {nome}.', null), 'R$ 10 hoje.');
  assertEquals(applyName('{nome}, hoje deu R$ 10.', null), 'Hoje deu R$ 10.');
  assertEquals(
    applyName('Fechou. {nome}, amanhã tem mais.', null),
    'Fechou. Amanhã tem mais.',
  );
  assertEquals(applyName('Olha {nome} o dia.', null), 'Olha rapaz o dia.');
});

Deno.test('mensagem: limites, dados pessoais e assunto sério', () => {
  assertEquals(parseChatMessage('  oi  '), 'oi');
  assertEquals(parseChatMessage(''), null);
  assertEquals(parseChatMessage('a'.repeat(501)), null);
  assertEquals(parseChatMessage('ç'.repeat(500)), 'ç'.repeat(500));
  assertEquals(
    maskPersonalData(
      'cpf 123.456.789-09, 12345678909, fulano@x.com.br, 62 99999-8888, placa ABC-1234',
    ),
    'cpf [cpf removido], [documento removido], [email removido], [telefone removido], placa [placa removida]',
  );
  assertEquals(
    maskPersonalData('rodei 148,6 km e fiz R$ 1.742,30'),
    'rodei 148,6 km e fiz R$ 1.742,30',
  );
  assert(isSeriousTopic('sofri um ACIDENTE agora'));
  assert(isSeriousTopic('to com dor no braço'));
  assert(!isSeriousTopic('o vendedor do posto'));
  assert(!isSeriousTopic('quanto fiz hoje?'));
});

Deno.test(
  'apagarUsuarioNoArchon: apaga, repete em falha temporária e para em credencial',
  async () => {
    const key = `ark_${'b'.repeat(64)}`;
    const sleeps: number[] = [];
    const sleep = (ms: number) => {
      sleeps.push(ms);
      return Promise.resolve();
    };
    let n = 0;
    const flaky = fakeFetch(() => {
      n++;
      if (n === 1) {
        return json(
          503,
          { code: 'USER_PURGE_LOOKUP_FAILED' },
          { 'Retry-After': '5' },
        );
      }
      if (n === 2) return json(500, { code: 'PURGE_PARTIAL' });
      return json(200, {
        status: 'deleted',
        user_id: 'u',
        conversations: 3,
        memory: 'deleted',
      });
    });
    const uid = '11111111-2222-4333-8444-555555555555';
    const ok = await apagarUsuarioNoArchon(uid, {
      baseUrl: 'https://archon.test/',
      serviceKey: key,
      fetch: flaky.fetch,
      sleep,
    });
    assertEquals(ok, { ok: true, conversas: 3 });
    assertEquals(sleeps, [5000, 2000]);
    assertEquals(flaky.calls[0].method, 'DELETE');
    assertEquals(
      flaky.calls[0].url.href,
      `https://archon.test/api/v1/conversation/users/${uid}`,
    );
    assertEquals(flaky.calls[0].headers.get('Authorization'), `Bearer ${key}`);

    const denied = fakeFetch(() => json(401, { code: 'UNAUTHORIZED' }));
    assertEquals(
      await apagarUsuarioNoArchon('a b', {
        baseUrl: 'https://archon.test',
        serviceKey: key,
        fetch: denied.fetch,
        sleep,
      }),
      { ok: false, codigo: 'UNAUTHORIZED', status: 401, tentarDeNovo: false },
    );
    assertEquals(denied.calls.length, 1);
    assertEquals(
      denied.calls[0].url.pathname,
      '/api/v1/conversation/users/a%20b',
    );

    const down = fakeFetch(() => json(503, { code: 'GRAPH_MEMORY_DISABLED' }));
    const failed = await apagarUsuarioNoArchon(uid, {
      baseUrl: 'https://archon.test',
      serviceKey: key,
      fetch: down.fetch,
      sleep,
      attempts: 2,
    });
    assertEquals(failed, {
      ok: false,
      codigo: 'GRAPH_MEMORY_DISABLED',
      status: 503,
      tentarDeNovo: true,
    });

    assertEquals(
      await apagarUsuarioNoArchon(uid, {
        baseUrl: 'http://archon.test',
        serviceKey: key,
      }),
      { ok: false, codigo: 'CONFIG_AUSENTE', status: 0, tentarDeNovo: false },
    );
  },
);
