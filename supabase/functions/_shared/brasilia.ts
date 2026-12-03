const DAY_MS = 86_400_000;
const OFFSET_MS = 3 * 3_600_000;

function shifted(ms: number): Date {
  return new Date(ms - OFFSET_MS);
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function brasiliaDate(ms: number): string {
  const d = shifted(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(
    d.getUTCDate(),
  )}`;
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return brasiliaDate(Date.UTC(y, m - 1, d) + OFFSET_MS + days * DAY_MS);
}

export function startOfDay(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + OFFSET_MS).toISOString();
}

export function dayMonth(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (date) {
    return `${date[3]}/${date[2]}`;
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) {
    return null;
  }
  const d = shifted(ms);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}`;
}

export function dayMonthTime(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) {
    return null;
  }
  const d = shifted(ms);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)} ${pad(
    d.getUTCHours(),
  )}:${pad(d.getUTCMinutes())}`;
}
