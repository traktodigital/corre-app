export type ErrorCode =
  | 'entrada_invalida'
  | 'sem_sessao'
  | 'sem_consentimento'
  | 'limite_diario'
  | 'fora_do_ar'
  | 'ilegivel';

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  entrada_invalida: 400,
  sem_sessao: 401,
  sem_consentimento: 403,
  ilegivel: 422,
  limite_diario: 429,
  fora_do_ar: 503,
};

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

export const MAX_REQUEST_BYTES = 4096;
const MAX_TOKEN_LENGTH = 8192;

export type LogLevel = 'info' | 'warn' | 'error';
export type LogFields = Record<string, string | number | boolean | null>;
export type Logger = (
  level: LogLevel,
  event: string,
  fields?: LogFields,
) => void;

export const consoleLogger: Logger = (level, event, fields = {}) => {
  const line = JSON.stringify({ nivel: level, evento: event, ...fields });
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

export function errorResponse(code: ErrorCode, status?: number): Response {
  return jsonResponse(status ?? STATUS_BY_CODE[code], { erro: code });
}

export function methodNotAllowed(): Response {
  return new Response(JSON.stringify({ erro: 'entrada_invalida' }), {
    status: 405,
    headers: { ...JSON_HEADERS, Allow: 'POST' },
  });
}

export function bearerToken(req: Request): string | null {
  const header = req.headers.get('Authorization');
  if (!header) {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match || match[1].length > MAX_TOKEN_LENGTH) {
    return null;
  }
  return match[1];
}

export async function readJsonObject(
  req: Request,
  maxBytes: number = MAX_REQUEST_BYTES,
): Promise<Record<string, unknown> | null> {
  let text: string;
  try {
    text = await req.text();
  } catch {
    return null;
  }
  if (new TextEncoder().encode(text).length > maxBytes) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  return isRecord(parsed) ? parsed : null;
}

const URL_IN_TEXT = /\b[a-z][a-z0-9+.-]*:\/\/[^\s'"<>]+/gi;
const UUID_IN_TEXT =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function redactForLog(text: string): string {
  return text.replace(URL_IN_TEXT, '<url>').replace(UUID_IN_TEXT, '<uuid>');
}

export function errorFields(error: unknown): LogFields {
  if (error instanceof Error) {
    return {
      erro_tipo: error.name,
      erro_msg: redactForLog(error.message).slice(0, 200),
    };
  }
  return { erro_tipo: typeof error };
}
