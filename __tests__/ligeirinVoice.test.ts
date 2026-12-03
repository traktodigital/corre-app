import {
  MAX_READING_AGE_MS,
  isMoving,
} from '../src/features/ligeirin/domain/movement';
import {
  narrateDay,
  openTripKmToday,
  spokenDuration,
  spokenKm,
  spokenMoney,
} from '../src/features/ligeirin/domain/narration';
import {
  hasSpeechModule,
  isSpeechAvailable,
  speak,
  speakTimeoutMs,
  stopSpeaking,
} from '../src/core/device/speech';
import { getLastLocation } from '../src/core/device/location';
import type { TripSummary } from '../src/features/trip';

jest.mock('react-native', () => ({ NativeModules: {} }));

const RN = jest.requireMock('react-native') as {
  NativeModules: Record<string, unknown>;
};

const EMOJI = /\p{Extended_Pictographic}/u;

function summary(overrides: Partial<TripSummary> = {}): TripSummary {
  return {
    trips: 1,
    km: 32.4,
    hours: 6 + 20 / 60,
    liters: 7,
    fuelCost: 45.5,
    totalEarnings: 180,
    profit: 134.5,
    costPerKm: 1.4,
    earningsPerKm: 5.56,
    earningsPerHour: 28.42,
    byApp: [],
    ...overrides,
  };
}

function expectPersona(text: string) {
  expect(text).toContain('rapaz');
  expect(text).not.toMatch(/!/);
  expect(text).not.toMatch(EMOJI);
}

describe('ligeirin: números falados', () => {
  it('km arredonda e concorda no singular', () => {
    expect(spokenKm(32.4)).toBe('32 quilômetros');
    expect(spokenKm(3.45)).toBe('3,5 quilômetros');
    expect(spokenKm(1)).toBe('1 quilômetro');
    expect(spokenKm(0)).toBe('0 quilômetros');
    expect(spokenKm(Number.NaN)).toBe('0 quilômetros');
  });

  it('tempo em horas e minutos', () => {
    expect(spokenDuration(0)).toBeNull();
    expect(spokenDuration(-2)).toBeNull();
    expect(spokenDuration(Number.NaN)).toBeNull();
    expect(spokenDuration(1)).toBe('1 hora');
    expect(spokenDuration(1.5)).toBe('1 hora e 30 minutos');
    expect(spokenDuration(0.75)).toBe('45 minutos');
    expect(spokenDuration(1 / 60)).toBe('1 minuto');
    expect(spokenDuration(6 + 20 / 60)).toBe('6 horas e 20 minutos');
  });

  it('dinheiro em reais e centavos, sem erro de ponto flutuante', () => {
    expect(spokenMoney(1)).toBe('1 real');
    expect(spokenMoney(0.01)).toBe('1 centavo');
    expect(spokenMoney(0.1 + 0.2)).toBe('30 centavos');
    expect(spokenMoney(2.5)).toBe('2 reais e 50 centavos');
    expect(spokenMoney(1234.56)).toBe('1234 reais e 56 centavos');
    expect(spokenMoney(-12.3)).toBe('12 reais e 30 centavos');
    expect(spokenMoney(0)).toBe('0 reais');
  });
});

describe('ligeirin: frase do dia sem LLM', () => {
  it('dia completo: número primeiro, ganho, gasto, sobra e custo por km', () => {
    const text = narrateDay({ summary: summary(), openTripKm: null });
    expect(text).toBe(
      '32 quilômetros rodados hoje, rapaz, em 6 horas e 20 minutos. ' +
        'Fez 180 reais e gastou 45 reais e 50 centavos de combustível. ' +
        'Sobrou 134 reais e 50 centavos. ' +
        'O quilômetro saiu a 1 real e 40 centavos de combustível.',
    );
    expect(text).toMatch(/^32/);
    expectPersona(text);
  });

  it('sem jornada no dia', () => {
    const text = narrateDay({
      summary: summary({ trips: 0, km: 0, hours: 0 }),
      openTripKm: null,
    });
    expect(text).toContain('Nenhuma jornada hoje');
    expectPersona(text);
  });

  it('sem resumo (banco fora) e sem GPS', () => {
    const text = narrateDay({ summary: null, openTripKm: null });
    expect(text).toContain('Não consegui buscar a conta do dia');
    expectPersona(text);
  });

  it('sem resumo, mas com o km do GPS da jornada aberta', () => {
    const text = narrateDay({ summary: null, openTripKm: 12.34 });
    expect(text).toMatch(/^12 quilômetros na jornada aberta, pelo GPS/);
    expectPersona(text);
  });

  it('tudo zerado: não inventa número nem custo por km', () => {
    const text = narrateDay({
      summary: summary({
        km: 0,
        hours: 0,
        liters: 0,
        fuelCost: 0,
        totalEarnings: 0,
        profit: 0,
        costPerKm: null,
        earningsPerKm: null,
        earningsPerHour: null,
      }),
      openTripKm: null,
    });
    expect(text).toBe(
      'Nenhum quilômetro na conta hoje, rapaz. Nenhum ganho nem abastecimento lançado hoje.',
    );
    expect(text).not.toMatch(/quilômetro saiu/);
    expectPersona(text);
  });

  it('valores inválidos viram zero', () => {
    const text = narrateDay({
      summary: summary({
        km: Number.NaN,
        hours: Number.POSITIVE_INFINITY,
        fuelCost: Number.NaN,
        totalEarnings: Number.NaN,
        profit: Number.NaN,
        costPerKm: Number.NaN,
      }),
      openTripKm: null,
    });
    expect(text).not.toMatch(/NaN|Infinity/);
    expectPersona(text);
  });

  it('prejuízo é dito sem humor', () => {
    const text = narrateDay({
      summary: summary({ totalEarnings: 20, fuelCost: 45.5, profit: -25.5 }),
      openTripKm: null,
    });
    expect(text).toContain('Ficou 25 reais e 50 centavos no vermelho.');
    expectPersona(text);
  });

  it('sobra zero', () => {
    const text = narrateDay({
      summary: summary({ totalEarnings: 45.5, fuelCost: 45.5, profit: 0 }),
      openTripKm: null,
    });
    expect(text).toContain('Não sobrou nada.');
  });

  it('só ganho, sem abastecimento', () => {
    const text = narrateDay({
      summary: summary({ fuelCost: 0, profit: 180, costPerKm: 0 }),
      openTripKm: null,
    });
    expect(text).toContain('Fez 180 reais. Nenhum abastecimento lançado hoje.');
    expect(text).not.toMatch(/quilômetro saiu/);
  });

  it('só gasto, sem ganho lançado', () => {
    const text = narrateDay({
      summary: summary({ totalEarnings: 0, profit: -45.5 }),
      openTripKm: null,
    });
    expect(text).toContain('Gastou 45 reais e 50 centavos de combustível.');
    expect(text).toContain('Nenhum ganho lançado hoje.');
  });

  it('jornada aberta soma o km do GPS e recalcula o custo por km', () => {
    const text = narrateDay({
      summary: summary({
        km: 0,
        hours: 2,
        totalEarnings: 0,
        fuelCost: 20,
        profit: -20,
        costPerKm: null,
      }),
      openTripKm: 40,
    });
    expect(text).toMatch(/^40 quilômetros rodados hoje, rapaz, em 2 horas\./);
    expect(text).toContain('O ganho da jornada aberta entra na conta');
    expect(text).toContain('O quilômetro saiu a 50 centavos de combustível.');
    expect(text).not.toContain('Nenhum ganho lançado');
    expectPersona(text);
  });

  it('jornada aberta sem km ainda', () => {
    const text = narrateDay({
      summary: summary({
        km: 0,
        hours: 0.5,
        totalEarnings: 0,
        fuelCost: 0,
        profit: 0,
        costPerKm: null,
      }),
      openTripKm: 0,
    });
    expect(text).toMatch(
      /^30 minutos de jornada hoje, rapaz, e nenhum quilômetro na conta ainda\./,
    );
  });

  it('1 km concorda no singular', () => {
    const text = narrateDay({
      summary: summary({ km: 1, hours: 0, costPerKm: null }),
      openTripKm: null,
    });
    expect(text).toMatch(/^1 quilômetro rodado hoje, rapaz\./);
  });
});

describe('ligeirin: km da jornada aberta hoje', () => {
  const now = Date.UTC(2026, 10, 30, 15, 0);

  it('sem rastreador não há jornada aberta', () => {
    expect(openTripKmToday(null, now)).toBeNull();
  });

  it('jornada começada hoje em Brasília conta', () => {
    expect(
      openTripKmToday({ km: 12.5, startedAt: Date.UTC(2026, 10, 30, 10) }, now),
    ).toBe(12.5);
  });

  it('jornada de ontem (23h em Brasília) não entra no dia', () => {
    expect(
      openTripKmToday({ km: 12.5, startedAt: Date.UTC(2026, 10, 30, 2) }, now),
    ).toBeNull();
  });

  it('início desconhecido ou km inválido', () => {
    expect(openTripKmToday({ km: 5, startedAt: 0 }, now)).toBeNull();
    expect(
      openTripKmToday(
        { km: Number.NaN, startedAt: Date.UTC(2026, 10, 30, 10) },
        now,
      ),
    ).toBe(0);
  });
});

describe('ligeirin: regra de movimento', () => {
  const now = 1_800_000_000_000;

  it('sem leitura, sem velocidade ou sem hora: parado', () => {
    expect(isMoving(null, now)).toBe(false);
    expect(isMoving({ speed: null, time: now }, now)).toBe(false);
    expect(isMoving({ speed: 10, time: null }, now)).toBe(false);
    expect(isMoving({ speed: Number.NaN, time: now }, now)).toBe(false);
  });

  it('acima de 10 km/h com leitura recente: andando', () => {
    expect(isMoving({ speed: 5, time: now - 2_000 }, now)).toBe(true);
    expect(isMoving({ speed: 11 / 3.6, time: now }, now)).toBe(true);
  });

  it('10 km/h ou menos: parado', () => {
    expect(isMoving({ speed: 10 / 3.6, time: now }, now)).toBe(false);
    expect(isMoving({ speed: 2, time: now }, now)).toBe(false);
    expect(isMoving({ speed: 0, time: now }, now)).toBe(false);
  });

  it('leitura velha não vale', () => {
    expect(
      isMoving({ speed: 15, time: now - MAX_READING_AGE_MS - 1 }, now),
    ).toBe(false);
    expect(isMoving({ speed: 15, time: now - MAX_READING_AGE_MS }, now)).toBe(
      true,
    );
  });

  it('relógio do GPS um pouco adiantado ainda vale; muito adiantado não', () => {
    expect(isMoving({ speed: 15, time: now + 5_000 }, now)).toBe(true);
    expect(isMoving({ speed: 15, time: now + 60_000 }, now)).toBe(false);
  });
});

describe('fala: sem o módulo nativo', () => {
  beforeEach(() => {
    delete RN.NativeModules.Speaker;
  });

  it('tudo vira indisponível, sem lançar', async () => {
    expect(hasSpeechModule()).toBe(false);
    await expect(isSpeechAvailable()).resolves.toBe(false);
    await expect(speak('Oi, rapaz.')).resolves.toBe('unavailable');
    await expect(stopSpeaking()).resolves.toBe(false);
  });
});

describe('fala: com o módulo nativo', () => {
  const native = {
    isAvailable: jest.fn(),
    speak: jest.fn(),
    stop: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    native.stop.mockResolvedValue(null);
    RN.NativeModules.Speaker = native;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('traduz o resultado nativo', async () => {
    native.speak.mockResolvedValueOnce('done');
    await expect(speak('  Oi, rapaz.  ')).resolves.toBe('spoken');
    expect(native.speak).toHaveBeenCalledWith('Oi, rapaz.');

    native.speak.mockResolvedValueOnce('stopped');
    await expect(speak('Oi')).resolves.toBe('stopped');

    native.speak.mockResolvedValueOnce('outra coisa');
    await expect(speak('Oi')).resolves.toBe('failed');
  });

  it('erro nativo vira resultado tipado', async () => {
    native.speak.mockRejectedValueOnce(
      Object.assign(new Error('x'), { code: 'unavailable' }),
    );
    await expect(speak('Oi')).resolves.toBe('unavailable');

    native.speak.mockRejectedValueOnce(
      Object.assign(new Error('x'), { code: 'speak_failed' }),
    );
    await expect(speak('Oi')).resolves.toBe('failed');
  });

  it('texto vazio não chama o nativo', async () => {
    await expect(speak('   ')).resolves.toBe('failed');
    expect(native.speak).not.toHaveBeenCalled();
  });

  it('disponibilidade', async () => {
    native.isAvailable.mockResolvedValueOnce(true);
    await expect(isSpeechAvailable()).resolves.toBe(true);
    native.isAvailable.mockResolvedValueOnce(false);
    await expect(isSpeechAvailable()).resolves.toBe(false);
    native.isAvailable.mockRejectedValueOnce(new Error('x'));
    await expect(isSpeechAvailable()).resolves.toBe(false);
  });

  it('fala que nunca termina vira falha e para o TTS', async () => {
    jest.useFakeTimers();
    native.speak.mockReturnValueOnce(new Promise(() => {}));
    const result = speak('Oi, rapaz.');
    await jest.advanceTimersByTimeAsync(speakTimeoutMs('Oi, rapaz.'));
    await expect(result).resolves.toBe('failed');
    expect(native.stop).toHaveBeenCalled();
  });

  it('TTS que demora a começar não corta a fala', async () => {
    // Emulador: ~7 s até a voz sair e o resto falando 139 caracteres. O prazo
    // antigo (20,85 s, contado antes da voz começar) cortava o fim.
    jest.useFakeTimers();
    native.speak.mockReturnValueOnce(
      new Promise(resolve => setTimeout(() => resolve('done'), 22_000)),
    );
    const result = speak('x'.repeat(139));
    await jest.advanceTimersByTimeAsync(22_000);
    await expect(result).resolves.toBe('spoken');
    expect(native.stop).not.toHaveBeenCalled();
  });

  it('o prazo tem folga para a voz começar e cresce com o texto', () => {
    expect(speakTimeoutMs('curto')).toBe(35_000);
    expect(speakTimeoutMs('x'.repeat(500))).toBe(90_000);
  });
});

describe('localização: velocidade da última posição', () => {
  afterEach(() => {
    delete RN.NativeModules.TripTracker;
  });

  function withLocation(raw: Record<string, unknown>) {
    RN.NativeModules.TripTracker = {
      start: jest.fn(),
      getState: jest.fn(),
      stop: jest.fn(),
      getLastLocation: jest.fn(async () => raw),
    };
  }

  it('expõe speed em m/s', async () => {
    withLocation({ lat: -16.6, lng: -49.2, accuracy: 8, time: 1000, speed: 4 });
    await expect(getLastLocation()).resolves.toEqual({
      lat: -16.6,
      lng: -49.2,
      accuracy: 8,
      time: 1000,
      speed: 4,
    });
  });

  it('speed ausente ou negativo (iOS sem leitura) vira null', async () => {
    withLocation({ lat: -16.6, lng: -49.2, accuracy: 8, time: 1000 });
    expect((await getLastLocation())?.speed).toBeNull();
    withLocation({
      lat: -16.6,
      lng: -49.2,
      accuracy: 8,
      time: 1000,
      speed: -1,
    });
    expect((await getLastLocation())?.speed).toBeNull();
  });
});
