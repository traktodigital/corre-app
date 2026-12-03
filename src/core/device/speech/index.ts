import { getSpeakerModule } from './nativeModule';

export type SpeakResult = 'spoken' | 'stopped' | 'unavailable' | 'failed';

const NATIVE_DONE = 'done';
const NATIVE_STOPPED = 'stopped';
const NATIVE_UNAVAILABLE = 'unavailable';
const AVAILABILITY_TIMEOUT_MS = 10_000;
const MIN_SPEAK_WAIT_MS = 20_000;
const SPEAK_WAIT_PER_CHAR_MS = 150;
// Folga para a voz começar: subir o motor de TTS leva até 8 s no nativo e,
// no emulador, a fala levou ~7 s para sair. Sem ela, essa demora comia o
// prazo da fala e o fim era cortado. O prazo total segue sendo o teto.
const SPEAK_START_WAIT_MS = 15_000;
const TIMED_OUT = Symbol('timed_out');

export function speakTimeoutMs(text: string): number {
  return (
    SPEAK_START_WAIT_MS +
    Math.max(MIN_SPEAK_WAIT_MS, text.length * SPEAK_WAIT_PER_CHAR_MS)
  );
}

function errorCode(error: unknown): string | null {
  if (error && typeof error === 'object' && 'code' in error) {
    const { code } = error as { code: unknown };
    return typeof code === 'string' ? code : null;
  }
  return null;
}

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>(resolve => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function hasSpeechModule(): boolean {
  return getSpeakerModule() !== null;
}

export async function isSpeechAvailable(): Promise<boolean> {
  const native = getSpeakerModule();
  if (!native) {
    return false;
  }
  try {
    const available = await withTimeout(
      native.isAvailable(),
      AVAILABILITY_TIMEOUT_MS,
    );
    return available === true;
  } catch {
    return false;
  }
}

export async function stopSpeaking(): Promise<boolean> {
  const native = getSpeakerModule();
  if (!native) {
    return false;
  }
  try {
    await native.stop();
    return true;
  } catch {
    return false;
  }
}

export async function speak(text: string): Promise<SpeakResult> {
  const native = getSpeakerModule();
  if (!native) {
    return 'unavailable';
  }
  const clean = text.trim();
  if (!clean) {
    return 'failed';
  }
  try {
    const outcome = await withTimeout(
      native.speak(clean),
      speakTimeoutMs(clean),
    );
    if (outcome === TIMED_OUT) {
      await stopSpeaking();
      return 'failed';
    }
    if (outcome === NATIVE_DONE) {
      return 'spoken';
    }
    return outcome === NATIVE_STOPPED ? 'stopped' : 'failed';
  } catch (error) {
    return errorCode(error) === NATIVE_UNAVAILABLE ? 'unavailable' : 'failed';
  }
}
