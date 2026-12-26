import type { Box, Point } from './schema';

const clamp = (n: number) => Math.min(1, Math.max(0, n));
export const cleanBox = (b: Box): Box => {
  const x = clamp(Math.min(b.x, b.x + b.w));
  const y = clamp(Math.min(b.y, b.y + b.h));
  return { x, y, w: clamp(Math.abs(b.w) + x) - x, h: clamp(Math.abs(b.h) + y) - y };
};
export const area = (b: Box) => b.w * b.h;
export const center = (b: Box): Point => [b.x + b.w / 2, b.y + b.h / 2];
export const contains = (b: Box, [x, y]: Point) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
export function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (area(a) + area(b) - w * h);
}
export const boxPoints = (b: Box): Point[] => [
  [b.x, b.y],
  [b.x + b.w, b.y],
  [b.x + b.w, b.y + b.h],
  [b.x, b.y + b.h],
];
export function pointsBox(points: Point[]): Box {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
/** A box on the whole photo, as a box on a cut-out of it. */
export const within = (inner: Box, outer: Box): Box =>
  cleanBox({
    x: (inner.x - outer.x) / (outer.w || 1),
    y: (inner.y - outer.y) / (outer.h || 1),
    w: inner.w / (outer.w || 1),
    h: inner.h / (outer.h || 1),
  });
/** A cut-out of a cut-out, as a box on the original. */
export const compose = (outer: Box, inner: Box): Box => ({
  x: outer.x + inner.x * outer.w,
  y: outer.y + inner.y * outer.h,
  w: inner.w * outer.w,
  h: inner.h * outer.h,
});
/** Even bands from top to bottom, or left to right for doors. */
export const bands = (count: number, across = false): Box[] =>
  Array.from({ length: count }, (_, i) =>
    across ? { x: i / count, y: 0, w: 1 / count, h: 1 } : { x: 0, y: i / count, w: 1, h: 1 / count },
  );
/** Adds a little room around an item so its picture isn't cut tight. */
export const padded = (b: Box, by = 0.06): Box =>
  cleanBox({ x: Math.max(0, b.x - b.w * by), y: Math.max(0, b.y - b.h * by), w: b.w * (1 + 2 * by), h: b.h * (1 + 2 * by) });
