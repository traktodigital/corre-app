import { isServiceKey, normalizeArchonUrl } from './archon.ts';
import { DEFAULT_VISION_MODEL } from './vision.ts';

export type EnvGetter = (name: string) => string | undefined;

export type SupabaseEnv = { supabaseUrl: string; supabaseApiKey: string };
export type ArchonEnv = { archonUrl: string; archonServiceKey: string };
export type VisionEnv = ArchonEnv & { visionModel: string };

function present(value: string | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

export function readSupabaseEnv(get: EnvGetter): SupabaseEnv | null {
  const url = present(get('SUPABASE_URL'));
  const apiKey =
    present(get('SUPABASE_ANON_KEY')) ??
    present(get('SUPABASE_PUBLISHABLE_KEY'));
  if (!url || !apiKey || !/^https?:\/\//.test(url)) {
    return null;
  }
  return { supabaseUrl: url.replace(/\/+$/, ''), supabaseApiKey: apiKey };
}

export function readArchonEnv(get: EnvGetter): ArchonEnv | null {
  const archonUrl = normalizeArchonUrl(get('ARCHON_URL'));
  const key = present(get('ARCHON_SERVICE_KEY')) ?? undefined;
  if (!archonUrl || !isServiceKey(key)) {
    return null;
  }
  return { archonUrl, archonServiceKey: key };
}

export function readVisionEnv(get: EnvGetter): VisionEnv | null {
  const archon = readArchonEnv(get);
  if (!archon) {
    return null;
  }
  const visionModel =
    present(get('LIGEIRIN_VISAO_MODELO')) ?? DEFAULT_VISION_MODEL;
  return { ...archon, visionModel };
}
