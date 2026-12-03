import type { LogFields, Logger } from '../_shared/http.ts';

export function assert(
  condition: unknown,
  message = 'falhou',
): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map(key => [key, canonical((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

export function assertEquals(actual: unknown, expected: unknown, message = '') {
  const a = JSON.stringify(canonical(actual));
  const b = JSON.stringify(canonical(expected));
  if (a !== b) {
    throw new Error(`${message}\n  recebido: ${a}\n  esperado: ${b}`);
  }
}

export type Call = {
  method: string;
  url: URL;
  headers: Headers;
  body: string | null;
};

export type Route = (call: Call) => Response | Promise<Response> | undefined;

export function fakeFetch(...routes: Route[]) {
  const calls: Call[] = [];
  const fetch = async (input: string, init: RequestInit = {}) => {
    const call: Call = {
      method: init.method ?? 'GET',
      url: new URL(input),
      headers: new Headers(init.headers),
      body: typeof init.body === 'string' ? init.body : null,
    };
    calls.push(call);
    for (const route of routes) {
      const response = await route(call);
      if (response) {
        return response;
      }
    }
    throw new TypeError(`rota nao simulada: ${call.method} ${call.url}`);
  };
  return { fetch, calls };
}

export function json(status: number, body: unknown, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export function fakeClock(start = Date.UTC(2026, 10, 30, 20, 0, 0)) {
  let current = start;
  const sleeps: number[] = [];
  return {
    now: () => current,
    sleep: (ms: number) => {
      sleeps.push(ms);
      current += ms;
      return Promise.resolve();
    },
    advance: (ms: number) => {
      current += ms;
    },
    sleeps,
  };
}

export type LogLine = { level: string; event: string; fields: LogFields };

export function memoryLogger(): { log: Logger; lines: LogLine[] } {
  const lines: LogLine[] = [];
  return {
    lines,
    log: (level, event, fields = {}) => lines.push({ level, event, fields }),
  };
}

export function sequentialIds(prefix = '00000000-0000-4000-8000-') {
  let n = 0;
  return () => `${prefix}${String(++n).padStart(12, '0')}`;
}
