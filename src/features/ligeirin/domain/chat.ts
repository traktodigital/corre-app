import type { LigeirinFailure, PhotoFailure } from './types';

export const MAX_MESSAGE_LENGTH = 500;

export type ChatAuthor = 'user' | 'ligeirin';

export type ChatMessage = {
  id: string;
  author: ChatAuthor;
  text: string;
  turnId: string | null;
};

export type AiConsentText = { version: number; text: string };

export type TextPart = { text: string; url: string | null };

const HTTPS_LINK = /https:\/\/[^\s]*[^\s).,;:]/g;

export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(HTTPS_LINK)) {
    const start = match.index ?? 0;
    if (start > last) {
      parts.push({ text: text.slice(last, start), url: null });
    }
    parts.push({ text: match[0], url: match[0] });
    last = start + match[0].length;
  }
  if (last < text.length) {
    parts.push({ text: text.slice(last), url: null });
  }
  return parts;
}

export type ReportReason = 'offensive' | 'wrong' | 'dangerous' | 'other';

export const REPORT_REASONS: { reason: ReportReason; label: string }[] = [
  { reason: 'offensive', label: 'Ofensiva ou desrespeitosa' },
  { reason: 'wrong', label: 'Informação errada' },
  { reason: 'dangerous', label: 'Perigosa ou incentiva risco' },
  { reason: 'other', label: 'Outro motivo' },
];

export const CHAT_FAILURE_TEXT: Record<LigeirinFailure, string> = {
  invalid: 'Não entendi a mensagem. Escreve de novo, com até 500 letras.',
  unauthenticated: 'Sua sessão expirou. Entra de novo na sua conta.',
  no_consent: 'O Seu Ligeirin está desligado. Ativa de novo pra conversar.',
  limit: 'Limite de hoje atingido. Amanhã o Ligeirin volta a responder.',
  offline: 'Ligeirin fora do ar agora. Seus números continuam no resumo.',
};

export const PHOTO_FAILURE_TEXT: Record<PhotoFailure, string> = {
  invalid: 'Não deu pra ler essa foto. Preenche à mão.',
  unauthenticated: 'Sua sessão expirou. Entra de novo pra usar o Ligeirin.',
  no_consent: 'Pra ler a foto, ativa o Seu Ligeirin primeiro.',
  limit: 'Limite de leituras de hoje atingido. Preenche à mão.',
  offline: 'Ligeirin fora do ar agora. Preenche à mão que dá certo.',
  unreadable: 'Não deu pra ler essa foto. Confere e preenche à mão.',
};

export function normalizeMessage(text: string): string | null {
  const message = text.trim();
  if (!message || message.length > MAX_MESSAGE_LENGTH) {
    return null;
  }
  return message;
}

export function parseConsentVersion(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value !== 'string') {
    return null;
  }
  const match = /(\d+)\s*$/.exec(value);
  const version = match ? Number(match[1]) : NaN;
  return Number.isSafeInteger(version) && version > 0 ? version : null;
}
