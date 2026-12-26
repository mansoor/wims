import * as Secure from 'expo-secure-store';

/** Kept in the iPhone keychain or the Android keystore. */
export const secret = {
  get: (key: string) => Secure.getItem(key),
  set: (key: string, value: string) => Secure.setItem(key, value, { keychainAccessible: Secure.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }),
  remove: (key: string) => void Secure.deleteItemAsync(key).catch(() => undefined),
};
