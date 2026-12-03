export type ArchonFetch = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export type ArchonConfig = { baseUrl: string; serviceKey: string };

export type ArchonFailure = {
  ok: false;
  reason: 'rede' | 'timeout' | 'http' | 'resposta_invalida';
  status: number;
  code: string | null;
  retryAfterMs: number | null;
};

export type TurnRequest = {
  profileId: string;
  conversationId: string;
  userId: string;
  message: string;
  context: Record<string, unknown>;
};

export type TurnStatus = 'pending' | 'running' | 'completed' | 'failed';

export type TurnResult = {
  ok: true;
  status: TurnStatus;
  done: boolean;
  reply: string | null;
  errorCode: string | null;
};

export type WaitOutcome =
  | { ok: true; reply: string }
  | {
      ok: false;
      reason: 'falhou' | 'prazo' | 'credencial' | 'nao_encontrado';
      status: number;
      code: string | null;
    };

export type DeleteOutcome =
  | { ok: true; conversas: number }
  | { ok: false; codigo: string; status: number; tentarDeNovo: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TURN_STATUSES: readonly TurnStatus[] = [
  'pending',
  'running',
  'completed',
  'failed',
];
const MAX_RETRY_AFTER_MS = 30_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeArchonUrl(raw: string | undefined): string | null {
  if (!raw) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const local = ['localhost', '127.0.0.1', 'host.docker.internal'].includes(
    url.hostname,
  );
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    return null;
  }
  if (url.search || url.hash || url.username || url.password) {
    return null;
  }
  return url.toString().replace(/\/+$/, '');
}

export function isServiceKey(raw: string | undefined): raw is string {
  return typeof raw === 'string' && /^ark_[A-Za-z0-9]{16,200}$/.test(raw);
}

function parseRetryAfter(headers: Headers): number | null {
  const raw = headers.get('Retry-After');
  if (!raw || !/^\d{1,5}$/.test(raw.trim())) {
    return null;
  }
  return Math.min(Number(raw.trim()) * 1000, MAX_RETRY_AFTER_MS);
}

function readCode(text: string): string | null {
  try {
    const body: unknown = JSON.parse(text);
    if (isRecord(body) && typeof body.code === 'string') {
      return body.code.slice(0, 80);
    }
  } catch {
    return null;
  }
  return null;
}

async function call(
  fetchFn: ArchonFetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<
  { ok: true; status: number; headers: Headers; text: string } | ArchonFailure
> {
  if (timeoutMs <= 0) {
    return {
      ok: false,
      reason: 'timeout',
      status: 0,
      code: null,
      retryAfterMs: null,
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(url, { ...init, signal: controller.signal });
    const text = await response.text();
    return {
      ok: true,
      status: response.status,
      headers: response.headers,
      text,
    };
  } catch {
    return {
      ok: false,
      reason: controller.signal.aborted ? 'timeout' : 'rede',
      status: 0,
      code: null,
      retryAfterMs: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

function httpFailure(
  status: number,
  headers: Headers,
  text: string,
): ArchonFailure {
  return {
    ok: false,
    reason: 'http',
    status,
    code: readCode(text),
    retryAfterMs: parseRetryAfter(headers),
  };
}

function invalid(status: number): ArchonFailure {
  return {
    ok: false,
    reason: 'resposta_invalida',
    status,
    code: null,
    retryAfterMs: null,
  };
}

function parseBody(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function createArchonClient(config: ArchonConfig, fetchFn: ArchonFetch) {
  const base = config.baseUrl.replace(/\/+$/, '');
  const auth = { Authorization: `Bearer ${config.serviceKey}` };

  return {
    async createTurn(
      req: TurnRequest,
      timeoutMs: number,
    ): Promise<{ ok: true; turnId: string } | ArchonFailure> {
      const res = await call(
        fetchFn,
        `${base}/api/v1/conversation/turns`,
        {
          method: 'POST',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profile_id: req.profileId,
            conversation_id: req.conversationId,
            user_id: req.userId,
            message: req.message,
            context: req.context,
          }),
        },
        timeoutMs,
      );
      if (!res.ok) {
        return res;
      }
      if (res.status < 200 || res.status > 299) {
        return httpFailure(res.status, res.headers, res.text);
      }
      const body = parseBody(res.text);
      if (
        !isRecord(body) ||
        typeof body.turn_id !== 'string' ||
        !UUID.test(body.turn_id)
      ) {
        return invalid(res.status);
      }
      return { ok: true, turnId: body.turn_id };
    },

    async getTurnResult(
      turnId: string,
      timeoutMs: number,
    ): Promise<TurnResult | ArchonFailure> {
      const res = await call(
        fetchFn,
        `${base}/api/v1/conversation/turn-results/${encodeURIComponent(
          turnId,
        )}`,
        { method: 'GET', headers: auth },
        timeoutMs,
      );
      if (!res.ok) {
        return res;
      }
      if (res.status !== 200) {
        return httpFailure(res.status, res.headers, res.text);
      }
      const body = parseBody(res.text);
      if (
        !isRecord(body) ||
        typeof body.done !== 'boolean' ||
        !TURN_STATUSES.includes(body.status as TurnStatus)
      ) {
        return invalid(res.status);
      }
      return {
        ok: true,
        status: body.status as TurnStatus,
        done: body.done,
        reply: typeof body.reply === 'string' ? body.reply : null,
        errorCode:
          typeof body.error_code === 'string'
            ? body.error_code.slice(0, 80)
            : null,
      };
    },

    async deleteUser(
      userId: string,
      timeoutMs: number,
    ): Promise<{ ok: true; conversas: number } | ArchonFailure> {
      const id = UUID.test(userId) ? userId : encodeURIComponent(userId);
      const res = await call(
        fetchFn,
        `${base}/api/v1/conversation/users/${id}`,
        { method: 'DELETE', headers: auth },
        timeoutMs,
      );
      if (!res.ok) {
        return res;
      }
      if (res.status !== 200) {
        return httpFailure(res.status, res.headers, res.text);
      }
      const body = parseBody(res.text);
      if (!isRecord(body) || body.status !== 'deleted') {
        return invalid(res.status);
      }
      const conversas =
        typeof body.conversations === 'number' ? body.conversations : 0;
      return { ok: true, conversas };
    },
  };
}

export type ArchonClient = ReturnType<typeof createArchonClient>;

export type WaitOptions = {
  postedAt: number;
  deadlineAt: number;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  firstDelayMs?: number;
  intervalMs?: number;
  requestTimeoutMs?: number;
  onTransientFailure?: (failure: ArchonFailure) => void;
};

export async function waitForTurn(
  client: ArchonClient,
  turnId: string,
  options: WaitOptions,
): Promise<WaitOutcome> {
  const firstDelay = options.firstDelayMs ?? 1500;
  const interval = options.intervalMs ?? 1000;
  const requestTimeout = options.requestTimeoutMs ?? 5000;
  let last: { status: number; code: string | null } = {
    status: 0,
    code: null,
  };
  let next = options.postedAt + firstDelay;

  while (true) {
    if (next >= options.deadlineAt) {
      return { ok: false, reason: 'prazo', ...last };
    }
    const wait = next - options.now();
    if (wait > 0) {
      await options.sleep(wait);
    }
    const remaining = options.deadlineAt - options.now();
    if (remaining <= 0) {
      return { ok: false, reason: 'prazo', ...last };
    }
    const result = await client.getTurnResult(
      turnId,
      Math.min(requestTimeout, remaining),
    );
    if (!result.ok) {
      if (result.status === 401 || result.status === 403) {
        return {
          ok: false,
          reason: 'credencial',
          status: result.status,
          code: result.code,
        };
      }
      if (result.status === 404) {
        return {
          ok: false,
          reason: 'nao_encontrado',
          status: result.status,
          code: result.code,
        };
      }
      last = { status: result.status, code: result.code ?? result.reason };
      options.onTransientFailure?.(result);
    } else if (result.done) {
      if (result.status === 'completed' && result.reply?.trim()) {
        return { ok: true, reply: result.reply };
      }
      return {
        ok: false,
        reason: 'falhou',
        status: 200,
        code:
          result.errorCode ??
          (result.status === 'completed' ? 'SEM_TEXTO' : result.status),
      };
    }
    next = options.now() + interval;
  }
}

export type ApagarOptions = {
  baseUrl?: string;
  serviceKey?: string;
  fetch?: ArchonFetch;
  sleep?: (ms: number) => Promise<void>;
  attempts?: number;
  timeoutMs?: number;
};

function envValue(name: string): string | undefined {
  const deno = (
    globalThis as {
      Deno?: { env?: { get(key: string): string | undefined } };
    }
  ).Deno;
  try {
    return deno?.env?.get(name);
  } catch {
    return undefined;
  }
}

export async function apagarUsuarioNoArchon(
  userId: string,
  options: ApagarOptions = {},
): Promise<DeleteOutcome> {
  const baseUrl = normalizeArchonUrl(options.baseUrl ?? envValue('ARCHON_URL'));
  const serviceKey = options.serviceKey ?? envValue('ARCHON_SERVICE_KEY');
  if (!baseUrl || !isServiceKey(serviceKey)) {
    return {
      ok: false,
      codigo: 'CONFIG_AUSENTE',
      status: 0,
      tentarDeNovo: false,
    };
  }
  const id = typeof userId === 'string' ? userId.trim() : '';
  if (id.length === 0 || [...id].length > 200) {
    return {
      ok: false,
      codigo: 'INVALID_USER_ID',
      status: 0,
      tentarDeNovo: false,
    };
  }
  const client = createArchonClient(
    { baseUrl, serviceKey },
    options.fetch ?? ((input, init) => fetch(input, init)),
  );
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const attempts = Math.max(1, options.attempts ?? 4);
  const timeoutMs = options.timeoutMs ?? 10_000;

  let last: DeleteOutcome = {
    ok: false,
    codigo: 'SEM_TENTATIVA',
    status: 0,
    tentarDeNovo: true,
  };
  for (let attempt = 0; attempt < attempts; attempt++) {
    const result = await client.deleteUser(id, timeoutMs);
    if (result.ok) {
      return result;
    }
    const codigo = result.code ?? result.reason.toUpperCase();
    const permanent =
      result.status === 400 || result.status === 401 || result.status === 403;
    last = {
      ok: false,
      codigo,
      status: result.status,
      tentarDeNovo: !permanent,
    };
    if (permanent || attempt === attempts - 1) {
      break;
    }
    await sleep(result.retryAfterMs ?? Math.min(1000 * 2 ** attempt, 10_000));
  }
  return last;
}
