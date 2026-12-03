import { stripAccents } from './message.ts';

export type ReplyRejection =
  | 'vazia'
  | 'longa'
  | 'fallback'
  | 'emoji'
  | 'exclamacao'
  | 'marcador'
  | 'tratamento'
  | 'data_sem_fonte'
  | 'numero_sem_fonte';

export type ReplyCheck = { ok: true } | { ok: false; reason: ReplyRejection };

export const MAX_REPLY_CHARS = 1000;

const ARCHON_FALLBACKS = new Set([
  'Não consegui montar a resposta agora. Quer que eu chame alguém do time?',
  'Não consegui concluir agora. Pode tentar de novo em instantes, ou prefere que eu chame alguém do time?',
  'Acho que já te enviei essa mesma resposta e ela não resolveu. Prefere falar com uma pessoa do time?',
  'Ainda não abri nenhum chamado. Posso abrir agora para a equipe cuidar disso — quer que eu abra?',
  'Não consigo abrir esse link para conferir se é o documento certo. Me diga qual requisito você precisa atender que eu te explico o que ele exige — ou posso chamar alguém do time para confirmar com você.',
  'Desculpa, não consegui processar direito. Pode repetir o que você precisa?',
]);

const EMOJI =
  /[\p{Extended_Pictographic}\p{Regional_Indicator}\u{FE0F}\u{20E3}]/u;
const REPEATED_EXCLAMATION = /[!¡]\s*[!¡]/;
const NAME_MARKER = /\{\s*nome\s*\}/gi;
const FORBIDDEN_TREATMENT = /\b(querida|querido|moca|meu bem)\b/i;
const EMERGENCY_NUMBERS = new Set(['192', '193']);
const DATE_IN_REPLY =
  /(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?![\d/])/g;
const TIME_IN_REPLY = /(?<![\d:])(\d{1,2})(?::|h)(\d{2})(?![\d:])/g;
const NUMBER_IN_REPLY = /\d[\d.]*(?:,\d+)?/g;
const NUMBER_IN_PACKAGE = /-?\d+(?:\.\d+)?/g;
const DATE_IN_PACKAGE = /\b(\d{2})\/(\d{2})\b/g;
const TIME_IN_PACKAGE = /\b(\d{2}):(\d{2})\b/g;

function key(value: number): string {
  return String(Math.round(Math.abs(value) * 10_000) / 10_000);
}

function pad(text: string): string {
  return text.padStart(2, '0');
}

export function spokenNumberCandidates(token: string): number[] {
  const clean = token.replace(/\.+$/, '');
  if (clean.includes(',')) {
    const value = Number(clean.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(value) ? [value] : [];
  }
  const dots = (clean.match(/\./g) ?? []).length;
  if (dots === 0) {
    return [Number(clean)];
  }
  if (dots > 1) {
    const value = Number(clean.replace(/\./g, ''));
    return Number.isFinite(value) ? [value] : [];
  }
  const decimal = Number(clean);
  const [, fraction] = clean.split('.');
  if (fraction.length === 3) {
    return [Number(clean.replace('.', '')), decimal];
  }
  return Number.isFinite(decimal) ? [decimal] : [];
}

type Sources = { numbers: Set<string>; dates: Set<string>; times: Set<string> };

function packageSources(pkg: unknown): Sources {
  const text = JSON.stringify(pkg) ?? '';
  const numbers = new Set<string>();
  for (const match of text.matchAll(NUMBER_IN_PACKAGE)) {
    numbers.add(key(Number(match[0])));
  }
  const dates = new Set<string>();
  for (const match of text.matchAll(DATE_IN_PACKAGE)) {
    dates.add(`${match[1]}/${match[2]}`);
  }
  const times = new Set<string>();
  for (const match of text.matchAll(TIME_IN_PACKAGE)) {
    times.add(`${match[1]}:${match[2]}`);
  }
  return { numbers, dates, times };
}

function checkNumbers(reply: string, sources: Sources): ReplyCheck {
  let rest = reply;
  for (const match of reply.matchAll(DATE_IN_REPLY)) {
    const date = `${pad(match[1])}/${pad(match[2])}`;
    const year = match[3];
    if (
      !sources.dates.has(date) ||
      (year && !sources.numbers.has(key(Number(year))))
    ) {
      return { ok: false, reason: 'data_sem_fonte' };
    }
    rest = rest.replace(match[0], ' ');
  }
  for (const match of reply.matchAll(TIME_IN_REPLY)) {
    if (!sources.times.has(`${pad(match[1])}:${match[2]}`)) {
      return { ok: false, reason: 'data_sem_fonte' };
    }
    rest = rest.replace(match[0], ' ');
  }
  for (const match of rest.matchAll(NUMBER_IN_REPLY)) {
    const token = match[0].replace(/\.+$/, '');
    if (EMERGENCY_NUMBERS.has(token)) {
      continue;
    }
    const known = spokenNumberCandidates(token).some(value =>
      sources.numbers.has(key(value)),
    );
    if (!known) {
      return { ok: false, reason: 'numero_sem_fonte' };
    }
  }
  return { ok: true };
}

function withUserNumbers(sources: Sources, userMessage: string): Sources {
  for (const match of userMessage.matchAll(NUMBER_IN_REPLY)) {
    for (const value of spokenNumberCandidates(match[0])) {
      sources.numbers.add(key(value));
    }
  }
  return sources;
}

export function validateReply(
  reply: string,
  pkg: unknown,
  userMessage = '',
): ReplyCheck {
  const text = reply.trim();
  if (!text) {
    return { ok: false, reason: 'vazia' };
  }
  if ([...text].length > MAX_REPLY_CHARS) {
    return { ok: false, reason: 'longa' };
  }
  if (ARCHON_FALLBACKS.has(text)) {
    return { ok: false, reason: 'fallback' };
  }
  if (EMOJI.test(text)) {
    return { ok: false, reason: 'emoji' };
  }
  if (REPEATED_EXCLAMATION.test(text)) {
    return { ok: false, reason: 'exclamacao' };
  }
  if (/[{}]/.test(text.replace(NAME_MARKER, ''))) {
    return { ok: false, reason: 'marcador' };
  }
  if (FORBIDDEN_TREATMENT.test(stripAccents(text))) {
    return { ok: false, reason: 'tratamento' };
  }
  return checkNumbers(
    text.replace(NAME_MARKER, ' '),
    withUserNumbers(packageSources(pkg), userMessage),
  );
}
