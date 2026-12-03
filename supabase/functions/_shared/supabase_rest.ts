import { isRecord } from './http.ts';
import { type FetchFn, fetchText, TimeoutError } from './timeout.ts';

export type SupabaseConfig = { url: string; apiKey: string };

export type SupabaseErrorKind = 'unauthorized' | 'unavailable';

export class SupabaseError extends Error {
  constructor(
    readonly kind: SupabaseErrorKind,
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`supabase ${kind} status=${status} code=${code ?? '-'}`);
    this.name = 'SupabaseError';
  }
}

export type UserClient = {
  getUserId(): Promise<string | null>;
  rpc(name: string, args?: Record<string, unknown>): Promise<unknown>;
  select(table: string, query: Record<string, string>): Promise<unknown[]>;
  createSignedUrl(
    bucket: string,
    path: string,
    expiresIn: number,
  ): Promise<string | null>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

function errorCode(text: string): string | null {
  try {
    const body: unknown = JSON.parse(text);
    if (isRecord(body)) {
      for (const key of ['code', 'error_code', 'error']) {
        const value = body[key];
        if (typeof value === 'string' && value.length <= 80) {
          return value;
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

function parseJson(text: string, status: number): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new SupabaseError('unavailable', status, 'resposta_invalida');
  }
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

export function createUserClient(
  config: SupabaseConfig,
  jwt: string,
  fetchFn: FetchFn,
  timeoutMs: () => number,
): UserClient {
  const base = config.url.replace(/\/+$/, '');
  const headers = {
    apikey: config.apiKey,
    Authorization: `Bearer ${jwt}`,
  };

  async function send(url: string, init: RequestInit) {
    try {
      return await fetchText(fetchFn, url, init, timeoutMs());
    } catch (error) {
      const code = error instanceof TimeoutError ? 'timeout' : 'rede';
      throw new SupabaseError('unavailable', 0, code);
    }
  }

  function failure(status: number, text: string): SupabaseError {
    const kind = status === 401 ? 'unauthorized' : 'unavailable';
    return new SupabaseError(kind, status, errorCode(text));
  }

  return {
    async getUserId() {
      const res = await send(`${base}/auth/v1/user`, {
        method: 'GET',
        headers,
      });
      if ([400, 401, 403, 404].includes(res.status)) {
        return null;
      }
      if (res.status !== 200) {
        throw failure(res.status, res.text);
      }
      const body = parseJson(res.text, res.status);
      if (!isRecord(body) || !isUuid(body.id)) {
        throw new SupabaseError('unavailable', res.status, 'usuario_invalido');
      }
      const bannedUntil =
        typeof body.banned_until === 'string'
          ? Date.parse(body.banned_until)
          : NaN;
      if (Number.isFinite(bannedUntil) && bannedUntil > Date.now()) {
        return null;
      }
      return body.id.toLowerCase();
    },

    async rpc(name, args = {}) {
      if (!IDENTIFIER.test(name)) {
        throw new SupabaseError('unavailable', 0, 'rpc_invalida');
      }
      const res = await send(`${base}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      if (res.status !== 200) {
        throw failure(res.status, res.text);
      }
      return parseJson(res.text, res.status);
    },

    async select(table, query) {
      if (!IDENTIFIER.test(table)) {
        throw new SupabaseError('unavailable', 0, 'tabela_invalida');
      }
      const params = new URLSearchParams(query);
      const res = await send(`${base}/rest/v1/${table}?${params}`, {
        method: 'GET',
        headers: { ...headers, Accept: 'application/json' },
      });
      if (res.status !== 200) {
        throw failure(res.status, res.text);
      }
      const body = parseJson(res.text, res.status);
      if (!Array.isArray(body)) {
        throw new SupabaseError('unavailable', res.status, 'resposta_invalida');
      }
      return body;
    },

    async createSignedUrl(bucket, path, expiresIn) {
      const res = await send(
        `${base}/storage/v1/object/sign/${encodeURIComponent(
          bucket,
        )}/${encodePath(path)}`,
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ expiresIn }),
        },
      );
      if ([400, 403, 404].includes(res.status)) {
        return null;
      }
      if (res.status !== 200) {
        throw failure(res.status, res.text);
      }
      const body = parseJson(res.text, res.status);
      const signed = isRecord(body) ? body.signedURL ?? body.signedUrl : null;
      if (typeof signed !== 'string' || !signed.startsWith('/')) {
        throw new SupabaseError('unavailable', res.status, 'resposta_invalida');
      }
      return `${base}/storage/v1${signed}`;
    },
  };
}
