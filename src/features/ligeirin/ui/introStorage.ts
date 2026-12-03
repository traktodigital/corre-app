import AsyncStorage from '@react-native-async-storage/async-storage';

// Até a 1.2.0 a marcação era do aparelho: valia para qualquer conta que
// entrasse depois. Agora é por usuário.
export const LEGACY_INTRO_SEEN_KEY = 'corre:ligeirin-apresentado';

export function introSeenKey(userId: string): string {
  return `${LEGACY_INTRO_SEEN_KEY}:${userId}`;
}

export async function hasSeenIntro(userId: string): Promise<boolean> {
  try {
    if ((await AsyncStorage.getItem(introSeenKey(userId))) !== null) {
      return true;
    }
    // Quem já viu com a chave antiga não revê: a marcação passa para a conta
    // atual e a antiga sai, para não valer de novo numa próxima conta.
    const legacy = await AsyncStorage.getItem(LEGACY_INTRO_SEEN_KEY);
    if (legacy === null) {
      return false;
    }
    try {
      await AsyncStorage.setItem(introSeenKey(userId), legacy);
      await AsyncStorage.removeItem(LEGACY_INTRO_SEEN_KEY);
    } catch {
      // Falhou a migração, mas a apresentação já foi vista.
    }
    return true;
  } catch {
    return false;
  }
}

export async function markIntroSeen(userId: string): Promise<boolean> {
  try {
    await AsyncStorage.setItem(introSeenKey(userId), new Date().toISOString());
    return true;
  } catch {
    return false;
  }
}
