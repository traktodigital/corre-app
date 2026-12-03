import { NativeModules } from 'react-native';

export type SpeakerNativeModule = {
  isAvailable: () => Promise<unknown>;
  speak: (text: string) => Promise<unknown>;
  stop: () => Promise<unknown>;
};

export function getSpeakerModule(): SpeakerNativeModule | null {
  try {
    const native = NativeModules.Speaker as
      | Partial<SpeakerNativeModule>
      | undefined;
    if (
      native &&
      typeof native.isAvailable === 'function' &&
      typeof native.speak === 'function' &&
      typeof native.stop === 'function'
    ) {
      return native as SpeakerNativeModule;
    }
    return null;
  } catch {
    return null;
  }
}
