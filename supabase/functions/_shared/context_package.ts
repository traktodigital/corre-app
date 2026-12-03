import {
  addDays,
  brasiliaDate,
  dayMonth,
  dayMonthTime,
  startOfDay,
} from './brasilia.ts';
import { isRecord } from './http.ts';
import type { UserClient } from './supabase_rest.ts';

export const PACKAGE_VERSION = 1;
export const REFUEL_LIMIT = 5;
const MAX_STATION_CHARS = 120;
const MAX_APP_NAME_CHARS = 40;

export type PackageKind = 'chat' | 'resumo';

export type AppEarning = {
  app: string;
  valor: number | null;
  corridas: number | null;
  por_corrida: number | null;
};

export type PeriodSummary = {
  jornadas: number | null;
  km: number | null;
  horas: number | null;
  litros: number | null;
  gasto_combustivel: number | null;
  ganho_total: number | null;
  lucro: number | null;
  custo_km: number | null;
  ganho_km: number | null;
  ganho_hora: number | null;
  por_app: AppEarning[];
};

export type TripInfo = {
  status: 'em_andamento' | 'encerrada';
  iniciada_em: string | null;
  encerrada_em: string | null;
  apps: string[];
  resumo: PeriodSummary;
};

export type AppComparison = {
  app: string;
  jornadas: number | null;
  km: number | null;
  horas: number | null;
  ganho_total: number | null;
  corridas: number | null;
  ganho_km: number | null;
  ganho_hora: number | null;
  por_corrida: number | null;
};

export type Refuel = {
  data: string | null;
  combustivel: 'gasolina' | 'etanol' | null;
  litros: number | null;
  preco_litro: number | null;
  valor_total: number | null;
  posto: string | null;
  sem_cupom: boolean;
};

export type ContextPackage = {
  versao: number;
  tipo: PackageKind;
  modo_serio: boolean;
  hoje: string;
  jornada: TripInfo | null;
  periodos: {
    hoje: PeriodSummary;
    ultimos_7_dias: PeriodSummary;
    ultimos_30_dias: PeriodSummary;
  };
  comparativo_apps: {
    periodo: 'ultimos_30_dias';
    jornadas_multi_app: number | null;
    apps: AppComparison[];
  } | null;
  abastecimentos: Refuel[];
};

export type PackageSources = {
  kind: PackageKind;
  nowMs: number;
  seriousTopic: boolean;
  appNames: Map<string, string>;
  trip: unknown;
  tripSummary: unknown;
  today: unknown;
  last7: unknown;
  last30: unknown;
  comparison: unknown;
  refuels: unknown;
};

export class PackageError extends Error {
  constructor(readonly source: string) {
    super(`pacote: fonte invalida (${source})`);
    this.name = 'PackageError';
  }
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function appName(id: unknown, names: Map<string, string>): string | null {
  if (typeof id !== 'string' || !id) {
    return null;
  }
  return (names.get(id) ?? id).slice(0, MAX_APP_NAME_CHARS);
}

function record(value: unknown, source: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new PackageError(source);
  }
  return value;
}

function list(value: unknown, source: string): unknown[] {
  if (value === null || value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new PackageError(source);
  }
  return value;
}

function summary(
  value: unknown,
  names: Map<string, string>,
  source: string,
): PeriodSummary {
  const row = record(value, source);
  const byApp: AppEarning[] = [];
  for (const item of list(row.por_app, source)) {
    if (!isRecord(item)) {
      continue;
    }
    const app = appName(item.app, names);
    if (app) {
      byApp.push({
        app,
        valor: num(item.valor),
        corridas: num(item.corridas),
        por_corrida: num(item.por_corrida),
      });
    }
  }
  return {
    jornadas: num(row.jornadas),
    km: num(row.km),
    horas: num(row.horas),
    litros: num(row.litros),
    gasto_combustivel: num(row.gasto_combustivel),
    ganho_total: num(row.ganho_total),
    lucro: num(row.lucro),
    custo_km: num(row.custo_km),
    ganho_km: num(row.ganho_km),
    ganho_hora: num(row.ganho_hora),
    por_app: byApp,
  };
}

function trip(
  value: unknown,
  tripSummary: unknown,
  names: Map<string, string>,
): TripInfo | null {
  if (value === null || value === undefined) {
    return null;
  }
  const row = record(value, 'jornada');
  const status = row.status === 'encerrada' ? 'encerrada' : 'em_andamento';
  const apps = list(row.jornada_ganhos, 'jornada')
    .map(item => (isRecord(item) ? appName(item.app_id, names) : null))
    .filter((name): name is string => name !== null);
  return {
    status,
    iniciada_em: dayMonthTime(row.iniciada_em),
    encerrada_em:
      status === 'encerrada' ? dayMonthTime(row.encerrada_em) : null,
    apps,
    resumo: summary(tripSummary, names, 'resumo_jornada'),
  };
}

function comparison(
  value: unknown,
  names: Map<string, string>,
): ContextPackage['comparativo_apps'] {
  if (value === null || value === undefined) {
    return null;
  }
  const row = record(value, 'comparar_apps');
  const apps: AppComparison[] = [];
  for (const item of list(row.apps, 'comparar_apps')) {
    if (!isRecord(item)) {
      continue;
    }
    const app = appName(item.app, names);
    if (app) {
      apps.push({
        app,
        jornadas: num(item.jornadas),
        km: num(item.km),
        horas: num(item.horas),
        ganho_total: num(item.ganho),
        corridas: num(item.corridas),
        ganho_km: num(item.ganho_km),
        ganho_hora: num(item.ganho_hora),
        por_corrida: num(item.por_corrida),
      });
    }
  }
  if (apps.length === 0) {
    return null;
  }
  return {
    periodo: 'ultimos_30_dias',
    jornadas_multi_app: num(row.jornadas_multi_app),
    apps,
  };
}

function station(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.replace(/\s+/g, ' ').trim().slice(0, MAX_STATION_CHARS);
  return text || null;
}

function refuels(value: unknown): Refuel[] {
  return list(value, 'listar_abastecimentos')
    .filter(isRecord)
    .slice(0, REFUEL_LIMIT)
    .map(item => ({
      data: dayMonth(item.data),
      combustivel:
        item.combustivel === 'gasolina' || item.combustivel === 'etanol'
          ? item.combustivel
          : null,
      litros: num(item.litros),
      preco_litro: num(item.preco_litro),
      valor_total: num(item.valor_total),
      posto: station(item.posto),
      sem_cupom: item.sem_cupom === true,
    }));
}

export function buildContextPackage(src: PackageSources): ContextPackage {
  const jornada = trip(src.trip, src.tripSummary, src.appNames);
  const hoje = summary(src.today, src.appNames, 'hoje');
  const shortMoney =
    jornada?.status === 'encerrada' &&
    (hoje.jornadas ?? 0) > 0 &&
    hoje.lucro !== null &&
    hoje.lucro <= 0;
  return {
    versao: PACKAGE_VERSION,
    tipo: src.kind,
    modo_serio: src.seriousTopic || shortMoney,
    hoje: dayMonth(brasiliaDate(src.nowMs)) ?? '',
    jornada,
    periodos: {
      hoje,
      ultimos_7_dias: summary(src.last7, src.appNames, 'ultimos_7_dias'),
      ultimos_30_dias: summary(src.last30, src.appNames, 'ultimos_30_dias'),
    },
    comparativo_apps: comparison(src.comparison, src.appNames),
    abastecimentos: refuels(src.refuels),
  };
}

async function appNames(db: UserClient): Promise<Map<string, string>> {
  const rows = await db.select('apps_entrega', { select: 'id,nome' });
  const names = new Map<string, string>();
  for (const row of rows) {
    if (
      isRecord(row) &&
      typeof row.id === 'string' &&
      typeof row.nome === 'string'
    ) {
      names.set(row.id, row.nome);
    }
  }
  return names;
}

export async function collectContextPackage(
  db: UserClient,
  uid: string,
  kind: PackageKind,
  nowMs: number,
  seriousTopic: boolean,
): Promise<ContextPackage> {
  const today = brasiliaDate(nowMs);
  const tomorrow = startOfDay(addDays(today, 1));
  const period = (days: number) =>
    db.rpc('resumo_jornadas', {
      _inicio: startOfDay(addDays(today, -(days - 1))),
      _fim: tomorrow,
    });
  const [names, trips, todaySummary, last7, last30, compared, refuelRows] =
    await Promise.all([
      appNames(db),
      db.select('jornadas', {
        select: 'id,status,iniciada_em,encerrada_em,jornada_ganhos(app_id)',
        usuario_id: `eq.${uid}`,
        order: 'iniciada_em.desc',
        limit: '1',
      }),
      period(1),
      period(7),
      period(30),
      db.rpc('comparar_apps', { _inicio: addDays(today, -29), _fim: today }),
      db.rpc('listar_abastecimentos', { _limite: REFUEL_LIMIT }),
    ]);
  const lastTrip = trips[0] ?? null;
  const tripId =
    isRecord(lastTrip) && typeof lastTrip.id === 'string' ? lastTrip.id : null;
  if (lastTrip !== null && tripId === null) {
    throw new PackageError('jornada');
  }
  const tripSummary = tripId
    ? await db.rpc('resumo_jornadas', { _jornada_id: tripId })
    : null;
  return buildContextPackage({
    kind,
    nowMs,
    seriousTopic,
    appNames: names,
    trip: lastTrip,
    tripSummary,
    today: todaySummary,
    last7,
    last30,
    comparison: compared,
    refuels: refuelRows,
  });
}
