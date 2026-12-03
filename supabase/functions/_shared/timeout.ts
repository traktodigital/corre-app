export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export type TextResponse = { status: number; headers: Headers; text: string };

export class TimeoutError extends Error {
  constructor() {
    super('tempo esgotado');
    this.name = 'TimeoutError';
  }
}

export async function fetchText(
  fetchFn: FetchFn,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<TextResponse> {
  if (timeoutMs <= 0) {
    throw new TimeoutError();
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(url, {
      ...init,
      signal: controller.signal,
    });
    const text = await response.text();
    return { status: response.status, headers: response.headers, text };
  } catch (error) {
    if (controller.signal.aborted) {
      throw new TimeoutError();
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchBytes(
  fetchFn: FetchFn,
  url: string,
  timeoutMs: number,
  maxBytes: number,
): Promise<
  | { ok: true; bytes: Uint8Array; contentType: string | null }
  | { ok: false; reason: 'http'; status: number }
  | { ok: false; reason: 'grande' }
> {
  if (timeoutMs <= 0) {
    throw new TimeoutError();
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(url, {
      method: 'GET',
      signal: controller.signal,
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      return { ok: false, reason: 'http', status: response.status };
    }
    const declared = Number(response.headers.get('Content-Length'));
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel();
      return { ok: false, reason: 'grande' };
    }
    const bytes = await readCapped(response, maxBytes);
    if (bytes === null) {
      return { ok: false, reason: 'grande' };
    }
    return {
      ok: true,
      bytes,
      contentType: response.headers.get('Content-Type'),
    };
  } catch (error) {
    if (controller.signal.aborted) {
      throw new TimeoutError();
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function readCapped(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array | null> {
  if (!response.body) {
    return new Uint8Array(0);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
