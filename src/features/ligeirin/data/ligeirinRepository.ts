import { env } from '../../../core/config/env';
import { supabase } from '../../../core/supabase/client';
import { todayInBrasilia } from '../../../shared/date';
import {
  normalizeMessage,
  parseConsentVersion,
  type AiConsentText,
  type ReportReason,
} from '../domain/chat';
import {
  hasSuggestion,
  sanitizeDashboard,
  sanitizeEarnings,
  sanitizeReceipt,
} from '../domain/photoSuggestion';
import type {
  LigeirinFailure,
  LigeirinRequest,
  LigeirinResult,
  PhotoFailure,
  PhotoKind,
  PhotoReadResult,
  PhotoSuggestion,
  RawEarningReading,
} from '../domain/types';

export const LIGEIRIN_TIMEOUT_MS = 30_000;
export const DB_TIMEOUT_MS = 15_000;
export const DELETE_TIMEOUT_MS = 10_000;

const CHAT_FUNCTION = 'ligeirin';
const PHOTO_FUNCTION = 'ligeirin-foto';
const DELETE_FUNCTION = 'ligeirin-excluir';
const CONSENT_PURPOSE = 'ligeirin_ia';
const MAX_REPORTED_REPLY = 2000;

const PHOTO_KIND_TO_DB: Record<PhotoKind, string> = {
  dashboard: 'painel',
  receipt: 'cupom',
  earnings: 'comprovante',
};

const REASON_TO_DB: Record<ReportReason, string> = {
  offensive: 'ofensiva',
  wrong: 'errada',
  dangerous: 'perigosa',
  other: 'outro',
};

const ERROR_CODE_TO_FAILURE: Record<string, PhotoFailure> = {
  entrada_invalida: 'invalid',
  sem_sessao: 'unauthenticated',
  sem_consentimento: 'no_consent',
  limite_diario: 'limit',
  fora_do_ar: 'offline',
  ilegivel: 'unreadable',
};

const HTTP_STATUS_TO_FAILURE: Record<number, PhotoFailure> = {
  400: 'invalid',
  401: 'unauthenticated',
  403: 'no_consent',
  422: 'unreadable',
  429: 'limit',
};

type ErrorResponse = { status: number; json: () => Promise<unknown> };

type CallOutcome =
  | { ok: true; data: unknown }
  | { ok: false; failure: PhotoFailure };

export function withTimeout<T>(
  work: PromiseLike<T>,
  ms: number = DB_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('ligeirin_timeout')), ms);
  });
  return Promise.race([Promise.resolve(work), deadline]).finally(() =>
    clearTimeout(timer),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asErrorResponse(value: unknown): ErrorResponse | null {
  if (
    isRecord(value) &&
    typeof value.status === 'number' &&
    typeof value.json === 'function'
  ) {
    return value as unknown as ErrorResponse;
  }
  return null;
}

async function readErrorCode(response: ErrorResponse): Promise<string | null> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  return isRecord(body) && typeof body.erro === 'string' ? body.erro : null;
}

async function failureFrom(
  error: unknown,
  response: unknown,
): Promise<PhotoFailure> {
  const http =
    asErrorResponse(response) ??
    asErrorResponse(isRecord(error) ? error.context : null);
  if (!http) {
    return 'offline';
  }
  const code = await readErrorCode(http);
  if (code !== null && code in ERROR_CODE_TO_FAILURE) {
    return ERROR_CODE_TO_FAILURE[code];
  }
  return HTTP_STATUS_TO_FAILURE[http.status] ?? 'offline';
}

function parseBody(data: unknown): unknown {
  if (typeof data !== 'string') {
    return data;
  }
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
}

async function invoke(
  name: string,
  body: object,
  timeoutMs: number,
): Promise<CallOutcome> {
  const { data: auth } = await supabase.auth.getSession();
  const token = auth.session?.access_token;
  if (!token) {
    return { ok: false, failure: 'unauthenticated' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${env.LIGEIRIN_URL}/${name}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      return { ok: false, failure: await failureFrom(null, response) };
    }
    return { ok: true, data: parseBody(await response.text()) };
  } finally {
    clearTimeout(timer);
  }
}

async function callFunction(
  name: string,
  body: object,
  timeoutMs: number = LIGEIRIN_TIMEOUT_MS,
): Promise<CallOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<CallOutcome>(resolve => {
    timer = setTimeout(
      () => resolve({ ok: false, failure: 'offline' }),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([invoke(name, body, timeoutMs), timeout]);
  } catch {
    return { ok: false, failure: 'offline' };
  } finally {
    clearTimeout(timer);
  }
}

function chatFailure(failure: PhotoFailure): LigeirinFailure {
  return failure === 'unreadable' ? 'offline' : failure;
}

export async function askLigeirin(
  req: LigeirinRequest,
): Promise<LigeirinResult> {
  let body: object;
  if (req.kind === 'chat') {
    const message = normalizeMessage(req.message);
    if (message === null) {
      return { status: 'invalid' };
    }
    body = { tipo: 'chat', mensagem: message };
  } else {
    body = { tipo: 'resumo' };
  }
  const outcome = await callFunction(CHAT_FUNCTION, body);
  if (!outcome.ok) {
    return { status: chatFailure(outcome.failure) };
  }
  const data = outcome.data;
  if (
    !isRecord(data) ||
    typeof data.resposta !== 'string' ||
    !data.resposta.trim() ||
    typeof data.turno_id !== 'string' ||
    !data.turno_id
  ) {
    return { status: 'offline' };
  }
  return { status: 'ok', reply: data.resposta.trim(), turnId: data.turno_id };
}

function toEarningReading(item: unknown): RawEarningReading | null {
  return isRecord(item) ? { appId: item.app, amount: item.valor } : null;
}

function toSuggestion(
  kind: PhotoKind,
  raw: Record<string, unknown>,
): PhotoSuggestion {
  switch (kind) {
    case 'dashboard':
      return sanitizeDashboard({
        odometer: raw.odometro,
        tankLevel: raw.nivel_tanque,
      });
    case 'receipt':
      return sanitizeReceipt(
        {
          liters: raw.litros,
          totalPrice: raw.valor,
          pricePerLiter: raw.preco_litro,
          station: raw.posto,
          cnpj: raw.cnpj,
          date: raw.data,
        },
        todayInBrasilia(),
      );
    case 'earnings':
      return sanitizeEarnings({
        earnings: Array.isArray(raw.ganhos)
          ? raw.ganhos
              .map(toEarningReading)
              .filter((item): item is RawEarningReading => item !== null)
          : null,
      });
  }
}

export function isStoragePathAllowed(path: string): boolean {
  return (
    path.length > 0 &&
    !path.startsWith('/') &&
    !path.includes('..') &&
    path.includes('/')
  );
}

export async function readPhoto(
  kind: PhotoKind,
  storagePath: string,
): Promise<PhotoReadResult> {
  if (!isStoragePathAllowed(storagePath)) {
    return { status: 'invalid' };
  }
  const outcome = await callFunction(PHOTO_FUNCTION, {
    tipo: PHOTO_KIND_TO_DB[kind],
    caminho: storagePath,
  });
  if (!outcome.ok) {
    return { status: outcome.failure };
  }
  const data = outcome.data;
  if (!isRecord(data) || !isRecord(data.sugestao)) {
    return { status: 'offline' };
  }
  const suggestion = toSuggestion(kind, data.sugestao);
  return hasSuggestion(suggestion)
    ? { status: 'ok', suggestion }
    : { status: 'unreadable' };
}

export async function fetchAiConsentText(): Promise<AiConsentText> {
  const { data, error } = await withTimeout(
    supabase
      .from('textos_consentimento')
      .select('versao, texto')
      .eq('finalidade', CONSENT_PURPOSE)
      .order('criado_em', { ascending: false })
      .order('versao', { ascending: false })
      .limit(1)
      .maybeSingle<{ versao: string | number; texto: string }>(),
  );
  if (error) {
    throw error;
  }
  if (!data) {
    throw new Error('ligeirin_consent_text_missing');
  }
  const version = parseConsentVersion(data.versao);
  if (version === null) {
    throw new Error('ligeirin_consent_version_invalid');
  }
  return { version, text: data.texto };
}

export async function hasAiConsent(): Promise<boolean> {
  const { data, error } = await withTimeout(
    supabase.rpc('ligeirin_tem_consentimento'),
  );
  if (error) {
    throw error;
  }
  return data === true;
}

export async function giveAiConsent(version: number): Promise<void> {
  const { error } = await withTimeout(
    supabase.rpc('ligeirin_consentir', { _versao: version }),
  );
  if (error) {
    throw error;
  }
}

export async function revokeAiConsent(): Promise<void> {
  const { error } = await withTimeout(
    supabase.rpc('ligeirin_revogar_consentimento'),
  );
  if (error) {
    throw error;
  }
}

export async function reportReply(
  turnId: string,
  reply: string,
  reason: ReportReason,
): Promise<void> {
  const { error } = await withTimeout(
    supabase.rpc('ligeirin_denunciar', {
      _turno_id: turnId,
      _resposta: reply.slice(0, MAX_REPORTED_REPLY),
      _motivo: REASON_TO_DB[reason],
    }),
  );
  if (error) {
    throw error;
  }
}

export async function requestAssistantDataDeletion(): Promise<boolean> {
  const outcome = await callFunction(DELETE_FUNCTION, {}, DELETE_TIMEOUT_MS);
  return outcome.ok;
}
