// The browser build has no video recording. Rooms are scanned with photos there.
export const framesFrom = async (_uri: string, _max: number): Promise<string[]> => [];
export const keepVideo = async (_uri: string, name: string) => name;
export const videoFile = (name: string) => name;
export const dropVideo = (_name: string) => undefined;
