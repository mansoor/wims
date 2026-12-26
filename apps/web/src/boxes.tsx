import { boxPoints, cleanBox, t, type Box } from '@wims/core';
import { useRef, useState, type PointerEvent } from 'react';
import { Button, Outlined, type Mark } from './ui';

type Corner = 'nw' | 'ne' | 'sw' | 'se';
const STEP = 0.02;
const corners: Record<Corner, () => string> = {
  nw: () => t('Top left corner'),
  ne: () => t('Top right corner'),
  sw: () => t('Bottom left corner'),
  se: () => t('Bottom right corner'),
};
function pull(b: Box, c: Corner, dx: number, dy: number): Box {
  let [x1, y1, x2, y2] = [b.x, b.y, b.x + b.w, b.y + b.h];
  if (c.includes('w')) x1 = Math.min(x1 + dx, x2 - STEP);
  else x2 = Math.max(x2 + dx, x1 + STEP);
  if (c.includes('n')) y1 = Math.min(y1 + dy, y2 - STEP);
  else y2 = Math.max(y2 + dy, y1 + STEP);
  return cleanBox({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
}

/** Drag on the photo to draw a box. The corners are also buttons that move with the arrow keys. */ // BLK-8
export function DrawBox({
  photoId,
  box,
  onChange,
  others = [],
  alt,
}: {
  photoId: string;
  box: Box | null;
  onChange: (b: Box) => void;
  others?: Mark[];
  alt: string;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: [number, number]; corner: Corner | null; start: Box | null } | null>(null);
  const at = (e: PointerEvent): [number, number] => {
    const r = layer.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    const [x, y] = at(e);
    if (drag.corner && drag.start) onChange(pull(drag.start, drag.corner, x - drag.from[0], y - drag.from[1]));
    else if (Math.abs(x - drag.from[0]) > 0.01 && Math.abs(y - drag.from[1]) > 0.01)
      onChange(cleanBox({ x: drag.from[0], y: drag.from[1], w: x - drag.from[0], h: y - drag.from[1] }));
  };
  return (
    <div className="drawbox">
      <Outlined
        free
        photoId={photoId}
        alt={alt}
        marks={[...others.map((m) => ({ ...m, faint: true })), ...(box ? [{ id: 'mine', points: boxPoints(box) }] : [])]}
      >
        <div
          ref={layer}
          className="draw-layer"
          data-testid="draw"
          onPointerDown={(e) => {
            if (e.button) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            const corner = (e.target as HTMLElement).dataset.corner as Corner | undefined;
            setDrag({ from: at(e), corner: corner ?? null, start: box });
          }}
          onPointerMove={move}
          onPointerUp={() => setDrag(null)}
          onPointerCancel={() => setDrag(null)}
        >
          {box &&
            (Object.keys(corners) as Corner[]).map((c) => (
              <button
                key={c}
                type="button"
                className="corner"
                data-corner={c}
                aria-label={`${corners[c]()}. ${t('Move it with the arrow keys.')}`}
                style={{
                  left: `${(box.x + (c.includes('e') ? box.w : 0)) * 100}%`,
                  top: `${(box.y + (c.includes('s') ? box.h : 0)) * 100}%`,
                }}
                onKeyDown={(e) => {
                  const by = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key];
                  if (!by) return;
                  e.preventDefault();
                  onChange(pull(box, c, by[0]!, by[1]!));
                }}
              />
            ))}
        </div>
      </Outlined>
      {!box && (
        <Button kind="text" onClick={() => onChange({ x: 0.3, y: 0.3, w: 0.4, h: 0.4 })}>
          {t('Put a box in the middle instead')}
        </Button>
      )}
    </div>
  );
}
