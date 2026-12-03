import AsyncStorage from '@react-native-async-storage/async-storage';

export const INTRO_SEEN_KEY = 'corre:ligeirin-apresentado';

export async function hasSeenIntro(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(INTRO_SEEN_KEY)) !== null;
  } catch {
    return false;
  }
}

export async function markIntroSeen(): Promise<boolean> {
  try {
    await AsyncStorage.setItem(INTRO_SEEN_KEY, new Date().toISOString());
    return true;
  } catch {
    return false;
  }
}
