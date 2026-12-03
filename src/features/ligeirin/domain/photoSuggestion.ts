import {
  MAX_APP_EARNING,
  MAX_ODOMETER,
  MAX_REFUEL_LITERS,
  MAX_REFUEL_PRICE,
} from '../../trip/domain';
import type {
  DashboardSuggestion,
  EarningsSuggestion,
  PhotoSuggestion,
  RawDashboardReading,
  RawEarningsReading,
  RawReceiptReading,
  ReceiptSuggestion,
} from './types';

const MAX_TANK_LEVEL = 100;
const MAX_STATION_LENGTH = 120;
const CNPJ_LENGTH = 14;
const MIN_RECEIPT_YEAR = 2000;
const PRICE_TOLERANCE = 0.05;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function between(value: unknown, min: number, max: number): number | null {
  const n = finiteNumber(value);
  return n !== null && n >= min && n <= max ? n : null;
}

function positiveUpTo(value: unknown, max: number): number | null {
  const n = finiteNumber(value);
  return n !== null && n > 0 && n <= max ? n : null;
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function cnpjCheckDigit(digits: string, length: number): number {
  let sum = 0;
  let weight = length - 7;
  for (let i = 0; i < length; i++) {
    sum += Number(digits[i]) * weight;
    weight = weight === 2 ? 9 : weight - 1;
  }
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

export function normalizeCnpj(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const digits = value.replace(/\D/g, '');
  if (digits.length !== CNPJ_LENGTH || /^(\d)\1+$/.test(digits)) {
    return null;
  }
  const valid =
    cnpjCheckDigit(digits, 12) === Number(digits[12]) &&
    cnpjCheckDigit(digits, 13) === Number(digits[13]);
  return valid ? digits : null;
}

export function normalizeReceiptDate(
  value: unknown,
  today: string,
): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const match = ISO_DATE.exec(value.trim());
  if (!match) {
    return null;
  }
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const exists =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
  if (!exists || year < MIN_RECEIPT_YEAR) {
    return null;
  }
  const iso = match[0];
  return iso > today ? null : iso;
}

function normalizeStation(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const text = value.replace(/\s+/g, ' ').trim().slice(0, MAX_STATION_LENGTH);
  return text.trim() || null;
}

export function sanitizeDashboard(
  raw: RawDashboardReading,
): DashboardSuggestion {
  const odometer = between(raw.odometer, 0, MAX_ODOMETER);
  const tankLevel = between(raw.tankLevel, 0, MAX_TANK_LEVEL);
  return {
    kind: 'dashboard',
    odometer: odometer === null ? null : Math.floor(odometer),
    tankLevel: tankLevel === null ? null : Math.round(tankLevel),
  };
}

export function sanitizeReceipt(
  raw: RawReceiptReading,
  today: string,
): ReceiptSuggestion {
  let liters = positiveUpTo(raw.liters, MAX_REFUEL_LITERS);
  let totalPrice = positiveUpTo(raw.totalPrice, MAX_REFUEL_PRICE);
  let pricePerLiter = positiveUpTo(raw.pricePerLiter, MAX_REFUEL_PRICE);

  if (liters !== null && totalPrice !== null && pricePerLiter !== null) {
    const expected = liters * pricePerLiter;
    if (Math.abs(expected - totalPrice) / totalPrice > PRICE_TOLERANCE) {
      liters = null;
      pricePerLiter = null;
    }
  } else if (liters === null && totalPrice !== null && pricePerLiter !== null) {
    liters = positiveUpTo(
      round(totalPrice / pricePerLiter, 3),
      MAX_REFUEL_LITERS,
    );
  } else if (totalPrice === null && liters !== null && pricePerLiter !== null) {
    totalPrice = positiveUpTo(
      round(liters * pricePerLiter, 2),
      MAX_REFUEL_PRICE,
    );
  }

  return {
    kind: 'receipt',
    liters: liters === null ? null : round(liters, 3),
    totalPrice: totalPrice === null ? null : round(totalPrice, 2),
    pricePerLiter: pricePerLiter === null ? null : round(pricePerLiter, 3),
    station: normalizeStation(raw.station),
    cnpj: normalizeCnpj(raw.cnpj),
    date: normalizeReceiptDate(raw.date, today),
  };
}

export function sanitizeEarnings(raw: RawEarningsReading): EarningsSuggestion {
  const byApp = new Map<string, number | null>();
  for (const item of raw.earnings ?? []) {
    const appId = typeof item.appId === 'string' ? item.appId.trim() : '';
    const amount = between(item.amount, 0, MAX_APP_EARNING);
    if (!appId || amount === null) {
      continue;
    }
    const value = round(amount, 2);
    const previous = byApp.get(appId);
    byApp.set(
      appId,
      previous === undefined || previous === value ? value : null,
    );
  }
  const earnings: EarningsSuggestion['earnings'] = [];
  byApp.forEach((amount, appId) => {
    if (amount !== null) {
      earnings.push({ appId, amount });
    }
  });
  return { kind: 'earnings', earnings };
}

export function hasSuggestion(suggestion: PhotoSuggestion): boolean {
  switch (suggestion.kind) {
    case 'dashboard':
      return suggestion.odometer !== null || suggestion.tankLevel !== null;
    case 'receipt':
      return (
        suggestion.liters !== null ||
        suggestion.totalPrice !== null ||
        suggestion.station !== null
      );
    case 'earnings':
      return suggestion.earnings.length > 0;
  }
}

export function formatDecimal(value: number, decimals: number): string {
  const fixed = value.toFixed(decimals);
  const trimmed = fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
  return trimmed.replace('.', ',');
}

export function formatMoney(value: number): string {
  return value.toFixed(2).replace('.', ',');
}

export function snapTankLevel(level: number, steps: readonly number[]): number {
  let best: number | null = null;
  for (const step of steps) {
    if (
      best === null ||
      Math.abs(step - level) < Math.abs(best - level) ||
      (Math.abs(step - level) === Math.abs(best - level) && step < best)
    ) {
      best = step;
    }
  }
  return best ?? level;
}

const isEmpty = (text: string) => text.trim() === '';

export type DashboardFields = { odometer: string; tankLevel?: number | null };

export type DashboardPatch = { odometer?: string; tankLevel?: number };

export function dashboardPatch(
  current: DashboardFields,
  suggestion: DashboardSuggestion,
  tankSteps: readonly number[] = [],
): DashboardPatch {
  const patch: DashboardPatch = {};
  if (isEmpty(current.odometer) && suggestion.odometer !== null) {
    patch.odometer = String(suggestion.odometer);
  }
  if (current.tankLevel === null && suggestion.tankLevel !== null) {
    patch.tankLevel = snapTankLevel(suggestion.tankLevel, tankSteps);
  }
  return patch;
}

export type ReceiptFields = { price: string; liters: string; station: string };

export function receiptPatch(
  current: ReceiptFields,
  suggestion: ReceiptSuggestion,
): Partial<ReceiptFields> {
  const patch: Partial<ReceiptFields> = {};
  if (isEmpty(current.price) && suggestion.totalPrice !== null) {
    patch.price = formatMoney(suggestion.totalPrice);
  }
  if (isEmpty(current.liters) && suggestion.liters !== null) {
    patch.liters = formatDecimal(suggestion.liters, 3);
  }
  if (isEmpty(current.station) && suggestion.station !== null) {
    patch.station = suggestion.station;
  }
  return patch;
}

export function earningsPatch(
  current: Record<string, string>,
  suggestion: EarningsSuggestion,
  appIds: readonly string[],
): Record<string, string> {
  const patch: Record<string, string> = {};
  for (const { appId, amount } of suggestion.earnings) {
    if (appIds.includes(appId) && isEmpty(current[appId] ?? '')) {
      patch[appId] = formatMoney(amount);
    }
  }
  return patch;
}

export function receiptDateWarning(
  suggestion: ReceiptSuggestion,
  today: string,
): string | null {
  if (suggestion.date === null || suggestion.date === today) {
    return null;
  }
  const [, month, day] = suggestion.date.split('-');
  return `O cupom é de ${day}/${month}. Confere se é deste abastecimento.`;
}
