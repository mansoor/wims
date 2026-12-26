import { boxPoints, cleanBox, pointsBox, t, type Box } from '@wims/core';
import { useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';
import { app, useAction, useRead } from './state';
import { Btn, Foot, Muted, Outcome, Outlined, Sheet, type Mark } from './ui';
import { Select } from './parts';

type Corner = 'nw' | 'ne' | 'sw' | 'se';
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se'];
const STEP = 0.02;
export function pull(b: Box, c: Corner, dx: number, dy: number): Box {
  let [x1, y1, x2, y2] = [b.x, b.y, b.x + b.w, b.y + b.h];
  if (c.includes('w')) x1 = Math.min(x1 + dx, x2 - STEP);
  else x2 = Math.max(x2 + dx, x1 + STEP);
  if (c.includes('n')) y1 = Math.min(y1 + dy, y2 - STEP);
  else y2 = Math.max(y2 + dy, y1 + STEP);
  return cleanBox({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
}
/** Drag on the photo to draw a box, or drag a corner to change it. */ // BLK-8
export function DrawBox(p: { photoId: string; box: Box | null; onChange: (b: Box) => void; others?: Mark[]; alt: string }) {
  const now = useRef({ ...p, w: 1, h: 1 });
  now.current = { ...now.current, ...p };
  const start = useRef<{ x: number; y: number; corner: Corner | null; box: Box | null }>({ x: 0, y: 0, corner: null, box: null });
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const { w, h, box } = now.current;
        const [x, y] = [e.nativeEvent.locationX / w, e.nativeEvent.locationY / h];
        const near = (c: Corner) =>
          !!box &&
          Math.abs(box.x + (c.includes('e') ? box.w : 0) - x) * w < 28 &&
          Math.abs(box.y + (c.includes('s') ? box.h : 0) - y) * h < 28;
        start.current = { x, y, corner: CORNERS.find(near) ?? null, box };
      },
      onPanResponderMove: (_e, g) => {
        const { w, h, onChange } = now.current;
        const { x, y, corner, box } = start.current;
        const [dx, dy] = [g.dx / w, g.dy / h];
        if (corner && box) onChange(pull(box, corner, dx, dy));
        else if (Math.abs(g.dx) > 6 && Math.abs(g.dy) > 6) {
          const fit = (n: number) => Math.min(1, Math.max(0, n));
          const [ex, ey] = [fit(x + dx), fit(y + dy)];
          onChange(cleanBox({ x, y, w: ex - x, h: ey - y }));
        }
      },
    }),
  );
  const { box } = p;
  return (
    <View style={{ gap: 8 }}>
      <Outlined
        free
        photoId={p.photoId}
        alt={p.alt}
        marks={[...(p.others ?? []).map((m) => ({ ...m, faint: true })), ...(box ? [{ id: 'mine', points: boxPoints(box) }] : [])]}
      >
        {({ w, h }) => {
          now.current.w = w;
          now.current.h = h;
          return (
            <View testID="draw" {...pan.panHandlers} style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }}>
              {box &&
                CORNERS.map((c) => (
                  <View
                    key={c}
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      left: (box.x + (c.includes('e') ? box.w : 0)) * w - 10,
                      top: (box.y + (c.includes('s') ? box.h : 0)) * h - 10,
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: '#fff',
                      borderWidth: 3,
                      borderColor: '#14201C',
                    }}
                  />
                ))}
            </View>
          );
        }}
      </Outlined>
      {box ? (
        <Nudge box={box} onChange={p.onChange} />
      ) : (
        <Btn kind="text" onPress={() => p.onChange({ x: 0.3, y: 0.3, w: 0.4, h: 0.4 })}>
          {t('Put a box in the middle instead')}
        </Btn>
      )}
    </View>
  );
}
/** The same without dragging, for people who use a screen reader or a switch. */
function Nudge({ box, onChange }: { box: Box; onChange: (b: Box) => void }) {
  const by = 0.05;
  const move = (dx: number, dy: number) =>
    onChange({ ...box, x: Math.min(1 - box.w, Math.max(0, box.x + dx)), y: Math.min(1 - box.h, Math.max(0, box.y + dy)) });
  const actions = [
    { name: 'left', label: t('Move left'), run: () => move(-by, 0) },
    { name: 'right', label: t('Move right'), run: () => move(by, 0) },
    { name: 'up', label: t('Move up'), run: () => move(0, -by) },
    { name: 'down', label: t('Move down'), run: () => move(0, by) },
    { name: 'bigger', label: t('Make it bigger'), run: () => onChange(pull(pull(box, 'nw', -by, -by), 'se', by, by)) },
    { name: 'smaller', label: t('Make it smaller'), run: () => onChange(pull(pull(box, 'nw', by, by), 'se', -by, -by)) },
  ];
  return (
    <View
      accessible
      accessibilityLabel={t('Box from {x} to {x2} percent across, {y} to {y2} percent down', {
        x: Math.round(box.x * 100),
        x2: Math.round((box.x + box.w) * 100),
        y: Math.round(box.y * 100),
        y2: Math.round((box.y + box.h) * 100),
      })}
      accessibilityActions={actions.map(({ name, label }) => ({ name, label }))}
      onAccessibilityAction={(e) => actions.find((a) => a.name === e.nativeEvent.actionName)?.run()}
    >
      <Muted size={14}>{t('Drag a corner to change it, or drag somewhere else to start again.')}</Muted>
    </View>
  );
}

/** Draw where one place is on a photo. */ // LOC-4
export function OutlineSheet(p: { photoId: string; placeId: string; name: string; onClose: () => void }) {
  const [box, setBox] = useState<Box | null>(null);
  const act = useAction();
  return (
    <Sheet title={t('Where is {place} on the photo?', { place: p.name })} onClose={p.onClose}>
      <Muted>{t('Drag a box around it.')}</Muted>
      <DrawBox photoId={p.photoId} box={box} onChange={setBox} alt={t('Photo to draw on')} />
      <Outcome act={act} />
      <Foot>
        <Btn kind="quiet" onPress={p.onClose}>
          {t('Skip')}
        </Btn>
        <Btn
          kind="primary"
          busy={act.busy}
          disabled={!box}
          onPress={() =>
            void act.run(async () => {
              await app.change('outline.set', { placeId: p.placeId, photoId: p.photoId, points: boxPoints(box!) });
              p.onClose();
            })
          }
        >
          {t('Save')}
        </Btn>
      </Foot>
    </Sheet>
  );
}
/** Adds, moves or removes the outlines on a place's photo. */
export function FixOutlines({ placeId, photoId, onClose }: { placeId: string; photoId: string; onClose: () => void }) {
  const place = useRead('place.get', { id: placeId }).data;
  const [chosen, setChosen] = useState('');
  const [box, setBox] = useState<Box | null>(null);
  const act = useAction();
  if (!place) return null;
  const here = place.outlines.filter((o) => o.photoId === photoId);
  const pick = (id: string) => {
    setChosen(id);
    const old = here.find((o) => o.placeId === id);
    setBox(old ? pointsBox(old.points) : null);
  };
  const save = (points: ReturnType<typeof boxPoints> | null) =>
    void act.run(async () => {
      await app.change('outline.set', { placeId: chosen, photoId, points });
      setChosen('');
      setBox(null);
    });
  return (
    <Sheet title={t('Fix outlines')} onClose={onClose}>
      <Select
        label={t('Which place?')}
        value={chosen}
        onChange={pick}
        none={t('Choose one')}
        options={place.children.map((c) => ({
          value: c.id,
          label: here.some((o) => o.placeId === c.id) ? c.name : t('{place} (not outlined yet)', { place: c.name }),
        }))}
      />
      {chosen ? (
        <DrawBox
          key={chosen}
          photoId={photoId}
          box={box}
          onChange={setBox}
          alt={t('Photo of {place}', { place: place.name })}
          others={here.filter((o) => o.placeId !== chosen).map((o) => ({ id: o.placeId, points: o.points }))}
        />
      ) : (
        <Muted>
          {place.children.length
            ? t('Choose a place, then drag a box around it on the photo.')
            : t('Add the racks, shelves or bins inside first.')}
        </Muted>
      )}
      <Outcome act={act} />
      <Foot>
        {here.some((o) => o.placeId === chosen) && (
          <Btn kind="danger" busy={act.busy} onPress={() => save(null)}>
            {t('Remove outline')}
          </Btn>
        )}
        {chosen ? (
          <Btn kind="primary" busy={act.busy} disabled={!box} onPress={() => save(boxPoints(box!))}>
            {t('Save outline')}
          </Btn>
        ) : (
          <Btn kind="primary" onPress={onClose}>
            {t('Done')}
          </Btn>
        )}
      </Foot>
    </Sheet>
  );
}
