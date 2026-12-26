import { getRandomBytes } from 'expo-crypto';
/** Made on the phone, so that sending something twice never makes two of it. */
export const newId = () => Array.from(getRandomBytes(16), (b) => b.toString(16).padStart(2, '0')).join('');
