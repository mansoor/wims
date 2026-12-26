import { boxPoints, pointsBox, t, type Box } from '@wims/core';
import { useState } from 'react';
import { change, useAction, useRead } from './api';
import { DrawBox } from './boxes';
import { Button, Dialog, Load, Outcome, Select } from './ui';

/** Draw where one place is on a photo. */ // LOC-4
export function OutlineDialog({
  photoId,
  placeId,
  name,
  onClose,
}: {
  photoId: string;
  placeId: string;
  name: string;
  onClose: () => void;
}) {
  const [box, setBox] = useState<Box | null>(null);
  const act = useAction();
  return (
    <Dialog wide title={t('Where is {place} on the photo?', { place: name })} onClose={onClose}>
      <p className="muted">{t('Drag a box around it.')}</p>
      <DrawBox photoId={photoId} box={box} onChange={setBox} alt={t('Photo to draw on')} />
      <Outcome act={act} />
      <div className="foot">
        <Button kind="quiet" onClick={onClose}>
          {t('Skip')}
        </Button>
        <Button
          kind="primary"
          saves
          busy={act.busy}
          disabled={!box}
          onClick={() =>
            void act.run(async () => {
              await change('outline.set', { placeId, photoId, points: boxPoints(box!) });
              onClose();
            })
          }
        >
          {t('Save')}
        </Button>
      </div>
    </Dialog>
  );
}
/** Adds, moves or removes the outlines on a place's photo. */
export function FixOutlines({ placeId, photoId, onClose }: { placeId: string; photoId: string; onClose: () => void }) {
  const q = useRead('place.get', { id: placeId });
  const [chosen, setChosen] = useState('');
  const [box, setBox] = useState<Box | null>(null);
  const act = useAction();
  return (
    <Dialog wide title={t('Fix outlines')} onClose={onClose}>
      <Load q={q}>
        {(place) => {
          const here = place.outlines.filter((o) => o.photoId === photoId);
          const pick = (id: string) => {
            setChosen(id);
            const old = here.find((o) => o.placeId === id);
            setBox(old ? pointsBox(old.points) : null);
          };
          const save = (points: ReturnType<typeof boxPoints> | null) =>
            void act.run(async () => {
              await change('outline.set', { placeId: chosen, photoId, points });
              setChosen('');
              setBox(null);
            });
          return (
            <>
              <Select label={t('Which place?')} value={chosen} onChange={(e) => pick(e.target.value)}>
                <option value="">{t('Choose one')}</option>
                {place.children.map((c) => (
                  <option key={c.id} value={c.id}>
                    {here.some((o) => o.placeId === c.id) ? c.name : t('{place} (not outlined yet)', { place: c.name })}
                  </option>
                ))}
              </Select>
              {chosen ? (
                <DrawBox
                  photoId={photoId}
                  box={box}
                  onChange={setBox}
                  alt={t('Photo of {place}', { place: place.name })}
                  others={here.filter((o) => o.placeId !== chosen).map((o) => ({ id: o.placeId, points: o.points }))}
                />
              ) : (
                <p className="muted">
                  {place.children.length
                    ? t('Choose a place, then drag a box around it on the photo.')
                    : t('Add the racks, shelves or bins inside first.')}
                </p>
              )}
              <Outcome act={act} />
              <div className="foot">
                {here.some((o) => o.placeId === chosen) && (
                  <Button kind="danger" saves busy={act.busy} onClick={() => save(null)}>
                    {t('Remove outline')}
                  </Button>
                )}
                {chosen ? (
                  <Button kind="primary" saves busy={act.busy} disabled={!box} onClick={() => save(boxPoints(box!))}>
                    {t('Save outline')}
                  </Button>
                ) : (
                  <Button kind="primary" onClick={onClose}>
                    {t('Done')}
                  </Button>
                )}
              </div>
            </>
          );
        }}
      </Load>
    </Dialog>
  );
}
