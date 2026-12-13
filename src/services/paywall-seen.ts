import AsyncStorage from '@react-native-async-storage/async-storage';

const FIRST_PAYWALL = 'talktray.paywall.firstSeen';

/** First paywall view on this device (ms), or null when the paywall was never shown. */
export async function readFirstPaywallSeen(): Promise<number | null> {
  try {
    const value = Number(await AsyncStorage.getItem(FIRST_PAYWALL));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

/** Remembers the first paywall view on this device and returns it (ms). */
export async function notePaywallSeen(now = Date.now()): Promise<number | null> {
  try {
    const existing = Number(await AsyncStorage.getItem(FIRST_PAYWALL));
    if (Number.isFinite(existing) && existing > 0) return existing;
    await AsyncStorage.setItem(FIRST_PAYWALL, String(now));
    return now;
  } catch {
    return null;
  }
}
