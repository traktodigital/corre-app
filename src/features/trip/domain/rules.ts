import type { Fuel } from './types';

export const MAX_ODOMETER = 999_999;
export const MAX_REFUEL_PRICE = 2000;
export const MAX_REFUEL_LITERS = 100;
const MAX_DAILY_KM = 1500;
export const MAX_APP_EARNING = 5000;

const CELL_DEGREES = 0.01; // ~1,1 km de lado em Goiás (ADR-0002 §6b)
const CELL_MAX_AGE_MS = 30 * 60_000;
const CELL_MAX_ACCURACY_M = 500;

// Região aproximada para a inteligência coletiva: só a célula, nunca a coordenada.
// Posição velha ou imprecisa vira null: célula errada é pior que célula vazia.
export function locationCell(
  location: {
    lat: number;
    lng: number;
    accuracy: number | null;
    time: number | null;
  } | null,
  now: number,
): string | null {
  if (
    !location ||
    location.time === null ||
    now - location.time > CELL_MAX_AGE_MS ||
    (location.accuracy !== null && location.accuracy > CELL_MAX_ACCURACY_M)
  ) {
    return null;
  }
  const snap = (degrees: number) =>
    (Math.floor(degrees / CELL_DEGREES) * CELL_DEGREES).toFixed(2);
  return `${snap(location.lat)},${snap(location.lng)}`;
}

function digitsToNumber(text: string): number | null {
  const digits = text.replace(/\D/g, '');
  return digits ? Number(digits) : null;
}

export function parseBrazilianNumber(text: string): number | null {
  const compact = text.trim().replace(/\s/g, '');
  if (!compact) {
    return null;
  }
  const normalized = compact.includes(',')
    ? compact.replace(/\./g, '').replace(',', '.')
    : compact;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

export function parseOdometer(text: string): number | null {
  return digitsToNumber(text);
}

export function parseRideCount(text: string): number | null {
  return digitsToNumber(text);
}

export function validateStart(input: {
  appIds: string[];
  hasPhoto: boolean;
  fuel: Fuel | null;
  odometer: string;
}): string | null {
  if (input.appIds.length === 0) {
    return 'Marca pelo menos um app que você vai rodar.';
  }
  if (!input.hasPhoto) {
    return 'Falta a foto do painel. É ela que mostra o km e o tanque.';
  }
  if (!input.fuel) {
    return 'Gasolina ou etanol?';
  }
  const km = parseOdometer(input.odometer);
  if (km === null || km > MAX_ODOMETER) {
    return 'Confere o km do odômetro.';
  }
  return null;
}

export function validateRefuel(input: {
  liters: string;
  price: string;
  odometer: string;
  fuel: Fuel | null;
  hasOdometerPhoto: boolean;
  hasGaugePhoto: boolean;
}): string | null {
  const price = parseBrazilianNumber(input.price);
  if (price === null || price <= 0 || price > MAX_REFUEL_PRICE) {
    return 'Confere o valor pago.';
  }
  const liters = parseBrazilianNumber(input.liters);
  if (liters === null || liters <= 0 || liters > MAX_REFUEL_LITERS) {
    return 'Confere quantos litros.';
  }
  if (!input.fuel) {
    return 'Gasolina ou etanol?';
  }
  if (parseOdometer(input.odometer) === null) {
    return 'Falta o km do odômetro.';
  }
  if (!input.hasOdometerPhoto || !input.hasGaugePhoto) {
    return 'Faltam as fotos do odômetro e do marcador.';
  }
  return null;
}

export function validateEnd(input: {
  hasPhoto: boolean;
  startOdometer: number | null;
  endOdometer: string;
  earnings: { app: string; amount: string }[];
}): string | null {
  if (!input.hasPhoto) {
    return 'Falta a foto do painel.';
  }
  const end = parseOdometer(input.endOdometer);
  if (end === null) {
    return 'Falta o km do odômetro.';
  }
  if (input.startOdometer !== null) {
    if (end < input.startOdometer) {
      return `O odômetro não pode ser menor que na abertura (${input.startOdometer} km).`;
    }
    if (end - input.startOdometer > MAX_DAILY_KM) {
      return 'Mais de 1.500 km num dia? Confere o odômetro.';
    }
  }
  for (const earning of input.earnings) {
    const amount = parseBrazilianNumber(earning.amount);
    if (amount === null || amount < 0 || amount > MAX_APP_EARNING) {
      return `Quanto o ${earning.app} pagou hoje? Se não rodou nele, coloca 0.`;
    }
  }
  return null;
}

// Arredonda como o banco (round(km, 1), metade pra cima): 2,55 vira 2,6. Só o
// toFixed dava 2,5, porque 2.55 em ponto flutuante é 2,5499…
export function formatKmValue(km: number | null | undefined): string {
  return (Math.round((km ?? 0) * 10) / 10).toFixed(1).replace('.', ',');
}

export function formatKm(km: number | null | undefined): string {
  return `${formatKmValue(km)} km`;
}

export function formatDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0
    ? `${hours}h ${String(minutes).padStart(2, '0')}min`
    : `${minutes}min`;
}

export function appendPage<T extends { id: string }>(
  current: T[],
  page: T[],
): T[] {
  const seen = new Set(current.map(item => item.id));
  return [...current, ...page.filter(item => !seen.has(item.id))];
}

export function groupByMonth<T extends { startedAt: string }>(
  items: T[],
): { month: string; items: T[] }[] {
  const groups: { month: string; items: T[] }[] = [];
  for (const item of items) {
    const label = new Date(item.startedAt).toLocaleDateString('pt-BR', {
      month: 'long',
      year: 'numeric',
    });
    const month = label.charAt(0).toUpperCase() + label.slice(1);
    const last = groups[groups.length - 1];
    if (last?.month === month) {
      last.items.push(item);
    } else {
      groups.push({ month, items: [item] });
    }
  }
  return groups;
}

export function formatClock(hours: number): string {
  const totalMinutes = Math.max(0, Math.round(hours * 60));
  return `${Math.floor(totalMinutes / 60)}:${String(totalMinutes % 60).padStart(
    2,
    '0',
  )}`;
}

export function trackerNeedsStart(
  tripId: string,
  tracker: { active: boolean; tripId: string } | null | undefined,
): boolean {
  return !tracker || !tracker.active || tracker.tripId !== tripId;
}
