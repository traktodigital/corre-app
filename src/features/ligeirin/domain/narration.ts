import { todayInBrasilia } from '../../../shared/date';
import type { TripSummary } from '../../trip';

export type DayNarrationInput = {
  summary: TripSummary | null;
  openTripKm: number | null;
};

export type TrackerSnapshot = {
  km: number;
  startedAt: number;
};

const NO_DATA =
  'Não consegui buscar a conta do dia agora, rapaz. Tenta de novo daqui a pouco.';
const NO_TRIP =
  'Nenhuma jornada hoje, rapaz. Quando abrir a jornada na aba Entregas, eu faço a conta do dia.';
const PENDING_EARNINGS =
  'O ganho da jornada aberta entra na conta quando você encerrar.';

function finite(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function roundKm(km: number): number {
  return km >= 10 ? Math.round(km) : Math.round(km * 10) / 10;
}

export function spokenKm(km: number): string {
  const rounded = roundKm(Math.max(0, finite(km)));
  const unit = rounded === 1 ? 'quilômetro' : 'quilômetros';
  return `${String(rounded).replace('.', ',')} ${unit}`;
}

export function spokenDuration(hours: number): string | null {
  const total = Math.round(Math.max(0, finite(hours)) * 60);
  if (total <= 0) {
    return null;
  }
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hoursText = `${h} ${h === 1 ? 'hora' : 'horas'}`;
  const minutesText = `${m} ${m === 1 ? 'minuto' : 'minutos'}`;
  if (h > 0 && m > 0) {
    return `${hoursText} e ${minutesText}`;
  }
  return h > 0 ? hoursText : minutesText;
}

export function spokenMoney(value: number): string {
  const cents = Math.round(Math.abs(finite(value)) * 100);
  const reais = Math.floor(cents / 100);
  const rest = cents % 100;
  const reaisText = `${reais} ${reais === 1 ? 'real' : 'reais'}`;
  const centsText = `${rest} ${rest === 1 ? 'centavo' : 'centavos'}`;
  if (reais > 0 && rest > 0) {
    return `${reaisText} e ${centsText}`;
  }
  return rest > 0 ? centsText : reaisText;
}

function hasCents(value: number): boolean {
  return Math.round(Math.abs(value) * 100) > 0;
}

export function openTripKmToday(
  tracker: TrackerSnapshot | null,
  now: number,
): number | null {
  if (
    !tracker ||
    !Number.isFinite(tracker.startedAt) ||
    tracker.startedAt <= 0
  ) {
    return null;
  }
  if (todayInBrasilia(tracker.startedAt) !== todayInBrasilia(now)) {
    return null;
  }
  return Math.max(0, finite(tracker.km));
}

function opening(km: number, duration: string | null): string {
  if (roundKm(km) > 0) {
    const verb = roundKm(km) === 1 ? 'rodado' : 'rodados';
    return duration
      ? `${spokenKm(km)} ${verb} hoje, rapaz, em ${duration}.`
      : `${spokenKm(km)} ${verb} hoje, rapaz.`;
  }
  return duration
    ? `${duration} de jornada hoje, rapaz, e nenhum quilômetro na conta ainda.`
    : 'Nenhum quilômetro na conta hoje, rapaz.';
}

function profitSentence(profit: number): string {
  if (!hasCents(profit)) {
    return 'Não sobrou nada.';
  }
  return profit > 0
    ? `Sobrou ${spokenMoney(profit)}.`
    : `Ficou ${spokenMoney(profit)} no vermelho.`;
}

function moneySentences(
  earnings: number,
  fuel: number,
  profit: number,
  tripOpen: boolean,
): string[] {
  const parts: string[] = [];
  const earned = hasCents(earnings);
  const spent = hasCents(fuel);
  if (earned && spent) {
    parts.push(
      `Fez ${spokenMoney(earnings)} e gastou ${spokenMoney(
        fuel,
      )} de combustível.`,
    );
    parts.push(profitSentence(profit));
  } else if (earned) {
    parts.push(
      `Fez ${spokenMoney(earnings)}. Nenhum abastecimento lançado hoje.`,
    );
  } else if (spent) {
    parts.push(`Gastou ${spokenMoney(fuel)} de combustível.`);
  }
  if (tripOpen) {
    parts.push(PENDING_EARNINGS);
  } else if (!earned) {
    parts.push(
      spent
        ? 'Nenhum ganho lançado hoje.'
        : 'Nenhum ganho nem abastecimento lançado hoje.',
    );
  }
  return parts;
}

export function narrateDay({ summary, openTripKm }: DayNarrationInput): string {
  const tripOpen = openTripKm !== null;
  const liveKm = Math.max(0, finite(openTripKm));
  if (!summary) {
    return roundKm(liveKm) > 0
      ? `${spokenKm(
          liveKm,
        )} na jornada aberta, pelo GPS, rapaz. O resto da conta eu não consegui buscar agora.`
      : NO_DATA;
  }
  if (finite(summary.trips) <= 0 && !tripOpen) {
    return NO_TRIP;
  }
  const km = Math.max(0, finite(summary.km)) + liveKm;
  const fuel = finite(summary.fuelCost);
  const earnings = finite(summary.totalEarnings);
  const profit = finite(summary.profit);
  const costPerKm =
    liveKm > 0 ? (km > 0 && fuel > 0 ? fuel / km : null) : summary.costPerKm;
  const parts = [
    opening(km, spokenDuration(summary.hours)),
    ...moneySentences(earnings, fuel, profit, tripOpen),
  ];
  if (
    typeof costPerKm === 'number' &&
    Number.isFinite(costPerKm) &&
    hasCents(costPerKm) &&
    costPerKm > 0
  ) {
    parts.push(`O quilômetro saiu a ${spokenMoney(costPerKm)} de combustível.`);
  }
  return parts.join(' ');
}
