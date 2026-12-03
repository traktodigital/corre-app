import {
  dashboardPatch,
  earningsPatch,
  formatDecimal,
  hasSuggestion,
  normalizeCnpj,
  normalizeReceiptDate,
  receiptDateWarning,
  receiptPatch,
  sanitizeDashboard,
  sanitizeEarnings,
  sanitizeReceipt,
  snapTankLevel,
} from '../src/features/ligeirin/domain/photoSuggestion';
import {
  normalizeMessage,
  parseConsentVersion,
  splitLinks,
} from '../src/features/ligeirin/domain/chat';
import type {
  ReceiptSuggestion,
  RawReceiptReading,
} from '../src/features/ligeirin/domain/types';
import {
  askLigeirin,
  DB_TIMEOUT_MS,
  DELETE_TIMEOUT_MS,
  hasAiConsent,
  LIGEIRIN_TIMEOUT_MS,
  readPhoto,
  reportReply,
  requestAssistantDataDeletion,
} from '../src/features/ligeirin/data/ligeirinRepository';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  hasSeenIntro,
  introSeenKey,
  LEGACY_INTRO_SEEN_KEY,
  markIntroSeen,
} from '../src/features/ligeirin/ui/introStorage';

const mockInvoke = jest.fn();
const mockRpc = jest.fn();

jest.mock('../src/core/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'jwt-teste' } },
      }),
    },
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

type InvokeResult = {
  data?: unknown;
  error?: unknown;
  response?: { status: number; json: () => Promise<unknown> };
};

globalThis.fetch = jest.fn(async (url: string, init: { body: string }) => {
  const name = url.slice(url.lastIndexOf('/') + 1);
  const result: InvokeResult = await mockInvoke(name, {
    body: JSON.parse(init.body),
  });
  if (result.error) {
    if (!result.response) {
      throw new TypeError('Network request failed');
    }
    return { ok: false, ...result.response };
  }
  return {
    ok: true,
    status: 200,
    text: async () =>
      typeof result.data === 'string'
        ? result.data
        : JSON.stringify(result.data),
  };
}) as unknown as typeof fetch;

const TODAY = '2026-11-30';
const VALID_CNPJ = '11222333000181';

const emptyReceipt: RawReceiptReading = {
  liters: null,
  totalPrice: null,
  pricePerLiter: null,
  station: null,
  cnpj: null,
  date: null,
};

function httpError(status: number, body: unknown) {
  const response = {
    status,
    json: async () => {
      if (body instanceof Error) {
        throw body;
      }
      return body;
    },
  };
  return {
    data: null,
    error: { name: 'FunctionsHttpError', context: response },
    response,
  };
}

describe('ligeirin: leitura do painel', () => {
  it('aceita odômetro e tanque dentro da escala do banco', () => {
    expect(sanitizeDashboard({ odometer: 23450.8, tankLevel: 49.6 })).toEqual({
      kind: 'dashboard',
      odometer: 23450,
      tankLevel: 50,
    });
    expect(sanitizeDashboard({ odometer: 0, tankLevel: 0 })).toEqual({
      kind: 'dashboard',
      odometer: 0,
      tankLevel: 0,
    });
  });

  it('negativo, absurdo, texto e NaN viram null', () => {
    expect(sanitizeDashboard({ odometer: -1, tankLevel: 101 })).toEqual({
      kind: 'dashboard',
      odometer: null,
      tankLevel: null,
    });
    expect(
      sanitizeDashboard({ odometer: 1_000_000, tankLevel: '50' }).odometer,
    ).toBeNull();
    expect(sanitizeDashboard({ odometer: NaN, tankLevel: null })).toEqual({
      kind: 'dashboard',
      odometer: null,
      tankLevel: null,
    });
    expect(
      sanitizeDashboard({ odometer: '23450', tankLevel: Infinity }),
    ).toEqual({ kind: 'dashboard', odometer: null, tankLevel: null });
  });

  it('tanque encaixa no chip mais perto, empate vai pro menor', () => {
    const steps = [10, 25, 50, 75, 100];
    expect(snapTankLevel(48, steps)).toBe(50);
    expect(snapTankLevel(37.5, steps)).toBe(25);
    expect(snapTankLevel(0, steps)).toBe(10);
    expect(snapTankLevel(33, [])).toBe(33);
  });

  it('preenche só campo vazio', () => {
    const suggestion = sanitizeDashboard({ odometer: 23450, tankLevel: 60 });
    expect(
      dashboardPatch({ odometer: '', tankLevel: null }, suggestion, [50, 75]),
    ).toEqual({ odometer: '23450', tankLevel: 50 });
    expect(
      dashboardPatch({ odometer: '23400', tankLevel: 75 }, suggestion, [50]),
    ).toEqual({});
    expect(dashboardPatch({ odometer: '  ' }, suggestion)).toEqual({
      odometer: '23450',
    });
  });
});

describe('ligeirin: leitura do cupom', () => {
  it('CNPJ fica só com dígitos e precisa fechar o dígito verificador', () => {
    expect(normalizeCnpj('11.222.333/0001-81')).toBe(VALID_CNPJ);
    expect(normalizeCnpj('11.222.333/0001-82')).toBeNull();
    expect(normalizeCnpj('1122233300018')).toBeNull();
    expect(normalizeCnpj('00000000000000')).toBeNull();
    expect(normalizeCnpj(11222333000181)).toBeNull();
  });

  it('data inválida, futura ou em outro formato vira null', () => {
    expect(normalizeReceiptDate('2026-11-29', TODAY)).toBe('2026-11-29');
    expect(normalizeReceiptDate('2026-11-30', TODAY)).toBe('2026-11-30');
    expect(normalizeReceiptDate('2026-12-01', TODAY)).toBeNull();
    expect(normalizeReceiptDate('2026-02-30', TODAY)).toBeNull();
    expect(normalizeReceiptDate('29/11/2026', TODAY)).toBeNull();
    expect(normalizeReceiptDate('1999-01-01', TODAY)).toBeNull();
    expect(normalizeReceiptDate(null, TODAY)).toBeNull();
  });

  it('valores fora dos limites da jornada viram null', () => {
    const s = sanitizeReceipt(
      { ...emptyReceipt, liters: 150, totalPrice: -30, pricePerLiter: 0 },
      TODAY,
    );
    expect(s.liters).toBeNull();
    expect(s.totalPrice).toBeNull();
    expect(s.pricePerLiter).toBeNull();
    expect(hasSuggestion(s)).toBe(false);
  });

  it('completa litros ou valor a partir do preço por litro', () => {
    expect(
      sanitizeReceipt(
        { ...emptyReceipt, totalPrice: 30, pricePerLiter: 6.29 },
        TODAY,
      ).liters,
    ).toBe(4.769);
    expect(
      sanitizeReceipt(
        { ...emptyReceipt, liters: 5, pricePerLiter: 6.29 },
        TODAY,
      ).totalPrice,
    ).toBe(31.45);
  });

  it('se litros x preço não bate com o valor, fica só o valor', () => {
    const s = sanitizeReceipt(
      { ...emptyReceipt, liters: 50, totalPrice: 30, pricePerLiter: 6 },
      TODAY,
    );
    expect(s.totalPrice).toBe(30);
    expect(s.liters).toBeNull();
    expect(s.pricePerLiter).toBeNull();
  });

  it('posto aparado e cortado em 120 letras', () => {
    const s = sanitizeReceipt(
      { ...emptyReceipt, station: `  Posto   ${'X'.repeat(200)} ` },
      TODAY,
    );
    expect(s.station).toHaveLength(120);
    expect(s.station?.startsWith('Posto X')).toBe(true);
    expect(
      sanitizeReceipt({ ...emptyReceipt, station: '   ' }, TODAY).station,
    ).toBeNull();
  });

  it('preenche valor, litros e posto só nos campos vazios, no formato do app', () => {
    const s: ReceiptSuggestion = {
      kind: 'receipt',
      liters: 5.12,
      totalPrice: 30,
      pricePerLiter: 5.859,
      station: 'Posto Cerrado',
      cnpj: VALID_CNPJ,
      date: TODAY,
    };
    expect(receiptPatch({ price: '', liters: '', station: '' }, s)).toEqual({
      price: '30,00',
      liters: '5,12',
      station: 'Posto Cerrado',
    });
    expect(
      receiptPatch({ price: '28,00', liters: '', station: 'Meu posto' }, s),
    ).toEqual({ liters: '5,12' });
  });

  it('avisa quando o cupom não é de hoje', () => {
    const s = sanitizeReceipt({ ...emptyReceipt, date: '2026-11-12' }, TODAY);
    expect(receiptDateWarning(s, TODAY)).toBe(
      'O cupom é de 12/11. Confere se é deste abastecimento.',
    );
    expect(receiptDateWarning({ ...s, date: TODAY }, TODAY)).toBeNull();
  });

  it('formata decimal brasileiro sem zero sobrando', () => {
    expect(formatDecimal(5.12, 3)).toBe('5,12');
    expect(formatDecimal(5, 3)).toBe('5');
    expect(formatDecimal(10, 0)).toBe('10');
  });
});

describe('ligeirin: leitura do comprovante', () => {
  it('ignora app sem id, valor negativo ou acima do limite', () => {
    expect(
      sanitizeEarnings({
        earnings: [
          { appId: 'ifood', amount: 182.456 },
          { appId: '', amount: 10 },
          { appId: '99', amount: -5 },
          { appId: 'uber', amount: 999_999 },
          { appId: 7, amount: 10 },
        ],
      }),
    ).toEqual({
      kind: 'earnings',
      earnings: [{ appId: 'ifood', amount: 182.46 }],
    });
  });

  it('app repetido com valores diferentes sai da sugestão', () => {
    expect(
      sanitizeEarnings({
        earnings: [
          { appId: 'ifood', amount: 100 },
          { appId: 'ifood', amount: 120 },
          { appId: '99', amount: 50 },
          { appId: '99', amount: 50 },
        ],
      }).earnings,
    ).toEqual([{ appId: '99', amount: 50 }]);
    expect(sanitizeEarnings({ earnings: null }).earnings).toEqual([]);
  });

  it('só preenche app da jornada com ganho vazio', () => {
    const s = sanitizeEarnings({
      earnings: [
        { appId: 'ifood', amount: 150 },
        { appId: '99', amount: 80.5 },
        { appId: 'rappi', amount: 40 },
      ],
    });
    expect(
      earningsPatch({ ifood: '', '99': '70,00' }, s, ['ifood', '99']),
    ).toEqual({ ifood: '150,00' });
  });
});

describe('ligeirin: chat', () => {
  it('mensagem vazia ou acima de 500 letras é recusada', () => {
    expect(normalizeMessage('  oi  ')).toBe('oi');
    expect(normalizeMessage('   ')).toBeNull();
    expect(normalizeMessage('a'.repeat(500))).toHaveLength(500);
    expect(normalizeMessage('a'.repeat(501))).toBeNull();
  });

  it('versão do consentimento vem do texto do banco', () => {
    expect(parseConsentVersion('1')).toBe(1);
    expect(parseConsentVersion(2)).toBe(2);
    expect(parseConsentVersion('0')).toBeNull();
    expect(parseConsentVersion('provisorio')).toBeNull();
    expect(parseConsentVersion(1.5)).toBeNull();
  });
});

describe('ligeirin: askLigeirin', () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    mockRpc.mockReset();
  });

  it('200 devolve a resposta e o turno', async () => {
    mockInvoke.mockResolvedValue({
      data: { resposta: '  Rodou 82 km hoje, rapaz. ', turno_id: 't-1' },
      error: null,
    });
    await expect(
      askLigeirin({ kind: 'chat', message: ' quanto rodei? ' }),
    ).resolves.toEqual({
      status: 'ok',
      reply: 'Rodou 82 km hoje, rapaz.',
      turnId: 't-1',
    });
    expect(mockInvoke).toHaveBeenCalledWith('ligeirin', {
      body: { tipo: 'chat', mensagem: 'quanto rodei?' },
    });
  });

  it('resumo manda só o tipo', async () => {
    mockInvoke.mockResolvedValue({
      data: JSON.stringify({ resposta: 'Fez R$ 180.', turno_id: 't-2' }),
      error: null,
    });
    await expect(askLigeirin({ kind: 'summary' })).resolves.toEqual({
      status: 'ok',
      reply: 'Fez R$ 180.',
      turnId: 't-2',
    });
    expect(mockInvoke.mock.calls[0][1].body).toEqual({ tipo: 'resumo' });
  });

  it.each([
    [400, 'entrada_invalida', 'invalid'],
    [401, 'sem_sessao', 'unauthenticated'],
    [403, 'sem_consentimento', 'no_consent'],
    [429, 'limite_diario', 'limit'],
    [503, 'fora_do_ar', 'offline'],
  ])('%i {erro: %s} vira %s', async (status, erro, expected) => {
    mockInvoke.mockResolvedValue(httpError(status, { erro }));
    await expect(askLigeirin({ kind: 'chat', message: 'oi' })).resolves.toEqual(
      { status: expected },
    );
  });

  it('401 do gateway sem {erro} vira sessão expirada', async () => {
    mockInvoke.mockResolvedValue(
      httpError(401, { code: 401, message: 'Invalid JWT' }),
    );
    await expect(askLigeirin({ kind: 'summary' })).resolves.toEqual({
      status: 'unauthenticated',
    });
  });

  it('500 com corpo que não é JSON vira fora do ar', async () => {
    mockInvoke.mockResolvedValue(httpError(500, new SyntaxError('html')));
    await expect(askLigeirin({ kind: 'summary' })).resolves.toEqual({
      status: 'offline',
    });
  });

  it('erro de rede sem resposta vira fora do ar', async () => {
    mockInvoke.mockResolvedValue({
      data: null,
      error: { name: 'FunctionsFetchError', context: new TypeError('net') },
    });
    await expect(askLigeirin({ kind: 'summary' })).resolves.toEqual({
      status: 'offline',
    });
  });

  it('exceção do cliente não escapa', async () => {
    mockInvoke.mockRejectedValue(new Error('boom'));
    await expect(askLigeirin({ kind: 'chat', message: 'oi' })).resolves.toEqual(
      { status: 'offline' },
    );
  });

  it('200 sem resposta ou sem turno vira fora do ar', async () => {
    mockInvoke.mockResolvedValue({ data: { resposta: 'oi' }, error: null });
    await expect(askLigeirin({ kind: 'summary' })).resolves.toEqual({
      status: 'offline',
    });
    mockInvoke.mockResolvedValue({ data: 'não é json', error: null });
    await expect(askLigeirin({ kind: 'summary' })).resolves.toEqual({
      status: 'offline',
    });
  });

  it('mensagem inválida nem chama a função', async () => {
    await expect(
      askLigeirin({ kind: 'chat', message: 'a'.repeat(501) }),
    ).resolves.toEqual({ status: 'invalid' });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('timeout de 30 s vira fora do ar', async () => {
    jest.useFakeTimers();
    try {
      mockInvoke.mockReturnValue(new Promise(() => {}));
      const pending = askLigeirin({ kind: 'summary' });
      jest.advanceTimersByTime(LIGEIRIN_TIMEOUT_MS - 1);
      let settled = false;
      pending.then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);
      jest.advanceTimersByTime(1);
      await expect(pending).resolves.toEqual({ status: 'offline' });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('ligeirin: readPhoto', () => {
  beforeEach(() => {
    mockInvoke.mockReset();
  });

  it('traduz o cupom do banco para a sugestão do app', async () => {
    mockInvoke.mockResolvedValue({
      data: {
        sugestao: {
          litros: 5.12,
          valor: 30,
          preco_litro: 5.859,
          posto: 'Posto Cerrado',
          cnpj: '11.222.333/0001-81',
          data: '2026-11-31',
        },
      },
      error: null,
    });
    const result = await readPhoto('receipt', 'u1/j1/cupom-1.jpg');
    expect(mockInvoke).toHaveBeenCalledWith('ligeirin-foto', {
      body: { tipo: 'cupom', caminho: 'u1/j1/cupom-1.jpg' },
    });
    expect(result).toEqual({
      status: 'ok',
      suggestion: {
        kind: 'receipt',
        liters: 5.12,
        totalPrice: 30,
        pricePerLiter: 5.859,
        station: 'Posto Cerrado',
        cnpj: VALID_CNPJ,
        date: null,
      },
    });
  });

  it('comprovante usa o id do app do banco', async () => {
    mockInvoke.mockResolvedValue({
      data: { sugestao: { ganhos: [{ app: 'ifood', valor: 120 }, 'lixo'] } },
      error: null,
    });
    await expect(readPhoto('earnings', 'u1/j1/c.jpg')).resolves.toEqual({
      status: 'ok',
      suggestion: {
        kind: 'earnings',
        earnings: [{ appId: 'ifood', amount: 120 }],
      },
    });
    expect(mockInvoke.mock.calls[0][1].body.tipo).toBe('comprovante');
  });

  it('nada aproveitável vira ilegível; 422 também', async () => {
    mockInvoke.mockResolvedValue({
      data: { sugestao: { odometro: -3, nivel_tanque: null } },
      error: null,
    });
    await expect(readPhoto('dashboard', 'u1/j1/p.jpg')).resolves.toEqual({
      status: 'unreadable',
    });
    mockInvoke.mockResolvedValue(httpError(422, { erro: 'ilegivel' }));
    await expect(readPhoto('dashboard', 'u1/j1/p.jpg')).resolves.toEqual({
      status: 'unreadable',
    });
  });

  it('caminho com .. nem sai do aparelho', async () => {
    await expect(readPhoto('dashboard', 'u1/../u2/p.jpg')).resolves.toEqual({
      status: 'invalid',
    });
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('sem consentimento e limite vêm tipados', async () => {
    mockInvoke.mockResolvedValue(httpError(403, { erro: 'sem_consentimento' }));
    await expect(readPhoto('receipt', 'u1/j1/c.jpg')).resolves.toEqual({
      status: 'no_consent',
    });
    mockInvoke.mockResolvedValue(httpError(429, { erro: 'limite_diario' }));
    await expect(readPhoto('receipt', 'u1/j1/c.jpg')).resolves.toEqual({
      status: 'limit',
    });
  });
});

describe('ligeirin: denúncia', () => {
  it('manda turno, resposta e motivo em português', async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });
    await reportReply('t-9', 'Resposta ruim', 'offensive');
    expect(mockRpc).toHaveBeenCalledWith('ligeirin_denunciar', {
      _turno_id: 't-9',
      _resposta: 'Resposta ruim',
      _motivo: 'ofensiva',
    });
  });

  it('erro do banco sobe para a tela tratar', async () => {
    mockRpc.mockResolvedValue({ data: null, error: new Error('limite') });
    await expect(reportReply('t-9', 'x', 'other')).rejects.toThrow('limite');
  });

  it('banco que não responde vira erro no prazo, sem prender a tela', async () => {
    jest.useFakeTimers();
    try {
      mockRpc.mockReturnValue(new Promise(() => {}));
      const settled = jest.fn();
      const report = reportReply('t-9', 'x', 'other').then(
        () => null,
        (error: Error) => {
          settled();
          return error.message;
        },
      );
      const consent = hasAiConsent().then(
        () => null,
        (error: Error) => error.message,
      );
      await jest.advanceTimersByTimeAsync(DB_TIMEOUT_MS - 1);
      expect(settled).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await expect(report).resolves.toBe('ligeirin_timeout');
      await expect(consent).resolves.toBe('ligeirin_timeout');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('ligeirin: apagar dados no Archon antes de excluir a conta', () => {
  beforeEach(() => {
    mockInvoke.mockReset();
  });

  it('chama ligeirin-excluir com o prazo próprio e devolve true no 200', async () => {
    mockInvoke.mockResolvedValue({ data: { conversas: 2 }, error: null });
    await expect(requestAssistantDataDeletion()).resolves.toBe(true);
    expect(mockInvoke).toHaveBeenCalledWith('ligeirin-excluir', {
      body: {},
    });
  });

  it('falha do proxy, rede ou exceção devolve false sem lançar', async () => {
    mockInvoke.mockResolvedValue(httpError(503, { erro: 'fora_do_ar' }));
    await expect(requestAssistantDataDeletion()).resolves.toBe(false);
    mockInvoke.mockResolvedValue(httpError(404, new SyntaxError('html')));
    await expect(requestAssistantDataDeletion()).resolves.toBe(false);
    mockInvoke.mockRejectedValue(new Error('rede'));
    await expect(requestAssistantDataDeletion()).resolves.toBe(false);
  });

  it('proxy que não responde libera a exclusão no prazo', async () => {
    jest.useFakeTimers();
    try {
      mockInvoke.mockReturnValue(new Promise(() => {}));
      const settled = jest.fn();
      const result = requestAssistantDataDeletion().then(value => {
        settled();
        return value;
      });
      await jest.advanceTimersByTimeAsync(DELETE_TIMEOUT_MS - 1);
      expect(settled).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await expect(result).resolves.toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('ligeirin: links do consentimento', () => {
  it('separa só links https, sem a pontuação do fim', () => {
    expect(
      splitLinks(
        'Leia https://soucorre.com.br/privacidade. Veja (https://www.anthropic.com/legal/privacy) e http://x.test ok',
      ),
    ).toEqual([
      { text: 'Leia ', url: null },
      {
        text: 'https://soucorre.com.br/privacidade',
        url: 'https://soucorre.com.br/privacidade',
      },
      { text: '. Veja (', url: null },
      {
        text: 'https://www.anthropic.com/legal/privacy',
        url: 'https://www.anthropic.com/legal/privacy',
      },
      { text: ') e http://x.test ok', url: null },
    ]);
  });

  it('texto sem link volta inteiro', () => {
    expect(splitLinks('sem link')).toEqual([{ text: 'sem link', url: null }]);
  });
});

describe('ligeirin: apresentação marcada por conta', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('a conta que viu não vale para outra no mesmo aparelho', async () => {
    expect(await hasSeenIntro('conta-a')).toBe(false);
    expect(await markIntroSeen('conta-a')).toBe(true);
    expect(await hasSeenIntro('conta-a')).toBe(true);
    expect(await hasSeenIntro('conta-b')).toBe(false);
  });

  it('a chave antiga do aparelho passa para a conta atual e sai', async () => {
    await AsyncStorage.setItem(LEGACY_INTRO_SEEN_KEY, '2026-11-01T10:00:00Z');
    expect(await hasSeenIntro('conta-a')).toBe(true);
    expect(await AsyncStorage.getItem(introSeenKey('conta-a'))).toBe(
      '2026-11-01T10:00:00Z',
    );
    expect(await AsyncStorage.getItem(LEGACY_INTRO_SEEN_KEY)).toBeNull();
    expect(await hasSeenIntro('conta-b')).toBe(false);
  });
});
