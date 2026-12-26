/** Moments in a video, in seconds, to look at before choosing. */
export const momentsIn = (seconds: number, every = 0.5): number[] => {
  const n = Math.max(1, Math.floor(seconds / every));
  // The very first and last pictures are often shaky, so each moment is in the middle of its part.
  return Array.from({ length: n }, (_, i) => ((i + 0.5) * seconds) / n);
};
/** Picks the clearest picture from each part of a video. `detail` is how much fine detail a picture has: blur removes it. */ // SCN-3
export function clearFrames(frames: { at: number; detail: number }[], seconds: number, max: number): number[] {
  if (!frames.length || max < 1) return [];
  const parts = Math.min(max, Math.max(1, Math.ceil(seconds / 4)));
  const best = new Map<number, { at: number; detail: number }>();
  for (const f of frames) {
    const part = Math.min(parts - 1, Math.floor((f.at / (seconds || 1)) * parts));
    const old = best.get(part);
    if (!old || f.detail > old.detail) best.set(part, f);
  }
  const chosen = [...best.values()].sort((a, b) => a.at - b.at);
  // A part with nothing but blur, such as a quick turn, only costs time and money.
  const usual = chosen.map((f) => f.detail).sort((a, b) => a - b)[Math.floor(chosen.length / 2)]!;
  return chosen.filter((f) => f.detail >= usual * 0.4).map((f) => f.at);
}
