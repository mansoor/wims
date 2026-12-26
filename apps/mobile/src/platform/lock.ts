import * as Local from 'expo-local-authentication';

/** True if this phone has a face, finger or screen code set up. */
export const canLock = async () => (await Local.getEnrolledLevelAsync()) !== Local.SecurityLevel.NONE;
/** Asks for the face or finger, or for the phone's own code when that fails. */ // ACC-12
export const unlock = async (reason: string) => (await Local.authenticateAsync({ promptMessage: reason })).success;
