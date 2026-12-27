import {
  LIMITS,
  colors,
  detailText,
  didText,
  fullWhenText,
  nItems,
  suggestPlaceName,
  t,
  whenText,
  type PlaceType,
  type ResultOf,
} from '@wims/core';
import * as Print from 'expo-print';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { VideoView, useVideoPlayer } from 'expo-video';
import { create } from 'qrcode';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Comments } from '../comments';
import { FixOutlines, OutlineSheet } from '../draw';
import { newId } from '../ids';
import { Chip, ItemLine, PhotoBtn, PlaceField, PlacePicker, Select, SuggestField, type Picked } from '../parts';
import { dropVideo, videoFile } from '../platform/video';
import { app, canEdit, useAction, useApp, useRead, useSpace } from '../state';
import {
  Btn,
  Check,
  Choice,
  Code,
  Empty,
  Field,
  Foot,
  Icon,
  Line,
  Muted,
  Outcome,
  Outlined,
  Row,
  Rows,
  Screen,
  Section,
  Sheet,
  Stepper,
  Txt,
  useForm,
} from '../ui';
import { videoKey, type KeptVideo } from './capture';

export type Place = ResultOf<'place.get'>;

export function PlacePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const unsorted = id === 'unsorted';
  const place = useRead('place.get', { id }, !unsorted);
  useEffect(() => {
    if (!unsorted) void app.change('place.looked', { id }).catch(() => undefined);
  }, [id, unsorted]);
  if (unsorted) return <Unsorted />;
  if (!place.data)
    return (
      <Screen title={t('Place')}>
        <Empty>{place.error?.message ?? ''}</Empty>
      </Screen>
    );
  return <PlaceView key={id} place={place.data} />;
}
// ITM-7
function Unsorted() {
  const { space } = useSpace();
  const items = useRead('item.list', { workspaceId: space.id, status: 'unsorted', limit: 200 }).data?.items ?? [];
  return (
    <Screen title={t('Unsorted')} sub={t('{items} without a place', { items: nItems(items.length) })}>
      {items.length ? (
        <Rows>
          {items.map((i) => (
            <ItemLine key={i.id} row={i} />
          ))}
        </Rows>
      ) : (
        <Empty>{t('Everything has a place.')}</Empty>
      )}
    </Screen>
  );
}
function PlaceView({ place }: { place: Place }) {
  const { spaces } = useSpace();
  const router = useRouter();
  const role = spaces.find((s) => s.id === place.workspaceId)?.role;
  const edits = canEdit(role) && !place.transferId;
  const canSend = edits && spaces.filter((s) => canEdit(s.role)).length > 1 && (place.type === 'container' || place.type === 'unit');
  const [photoAt, setPhotoAt] = useState(0);
  const [open, setOpen] = useState<'move' | 'delete' | 'fix' | 'label' | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const act = useAction();
  const photo = place.photos[Math.min(photoAt, place.photos.length - 1)];
  const number = (id: string) => place.children.findIndex((c) => c.id === id) + 1;
  const marks = place.outlines
    .filter((o) => o.photoId === photo?.id && number(o.placeId) > 0)
    .map((o) => ({ id: o.placeId, points: o.points, n: number(o.placeId), label: place.children[number(o.placeId) - 1]!.name }));
  const above = place.chain.slice(0, -1);
  return (
    <Screen
      title={place.name}
      right={<Code>{place.code}</Code>}
      sub={
        above.length > 0 && (
          <Line gap={2}>
            {above.map((c) => (
              <Line key={c.id} gap={4}>
                <Btn kind="text" small onPress={() => router.push(`/place/${c.id}`)}>
                  {c.name}
                </Btn>
                <Muted>›</Muted>
              </Line>
            ))}
          </Line>
        )
      }
    >
      {photo ? (
        <>
          <Outlined
            photoId={photo.id}
            alt={t('Photo of {place}', { place: place.name })}
            marks={marks}
            onPick={(id) => router.push(`/place/${id}`)}
          />
          {place.photos.length > 1 && (
            <Line style={{ justifyContent: 'space-between' }}>
              <Muted>{t('Photo {n} of {all}.', { n: photoAt + 1, all: place.photos.length })}</Muted>
              <Btn small onPress={() => setPhotoAt((photoAt + 1) % place.photos.length)}>
                {t('Next photo')}
              </Btn>
            </Line>
          )}
        </>
      ) : (
        <Empty>{t('No photo of this place yet.')}</Empty>
      )}
      {place.position ? <Txt>{place.position}</Txt> : null}
      {place.notes ? <Txt>{place.notes}</Txt> : null}
      {place.private && (
        <Line>
          <Icon name="lock" size={18} />
          <Muted>{t('Private: only chosen people see it')}</Muted>
        </Line>
      )}
      <Outcome act={act} />
      {(place.children.length > 0 || edits) && (
        <Section title={t('Inside')}>
          {place.children.length > 0 && (
            <Rows>
              {place.children.map((c, i) => (
                <Row
                  key={c.id}
                  left={
                    <Txt w={800} style={{ minWidth: 20 }}>
                      {i + 1}
                    </Txt>
                  }
                  title={c.name}
                  lines={[nItems(c.itemCount), c.contents.map((x) => x.name).join(', ')].filter(Boolean).join(' · ')}
                  right={<Code>{c.code}</Code>}
                  onPress={() => router.push(`/place/${c.id}`)}
                />
              ))}
            </Rows>
          )}
          {edits && <Btn to={{ pathname: '/place/new', params: { parent: place.id } }}>{t('Add a place')}</Btn>}
        </Section>
      )}
      <Section title={place.children.length ? t('Directly in here') : t('Items')}>
        {place.items.length ? (
          <Rows>
            {place.items.map((i) => (
              <ItemLine key={i.id} row={i} />
            ))}
          </Rows>
        ) : (
          <Empty>{t('Nothing here yet.')}</Empty>
        )}
        {edits && (
          <Btn kind="primary" to={{ pathname: '/add/shelf', params: { place: place.id } }}>
            {t('Add items here')}
          </Btn>
        )}
      </Section>
      <Comments on={{ placeId: place.id }} edits={canEdit(role)} />
      {canEdit(role) && <PlaceHistory id={place.id} />}
      <Btn icon="qr" onPress={() => setOpen('label')}>
        {t('Label')}
      </Btn>
      {open === 'label' && <LabelSheet place={place} onClose={() => setOpen(null)} />}
      {edits && (
        <Section title={t('Change this place')}>
          <Foot>
            <Btn to={{ pathname: '/place/new', params: { edit: place.id } }}>{t('Edit')}</Btn>
            <Btn onPress={() => setOpen('move')}>{t('Move')}</Btn>
          </Foot>
          {place.type === 'room' && (
            <Btn icon="camera" to={{ pathname: '/scan/room', params: { place: place.id } }}>
              {t('Scan this room')}
            </Btn>
          )}
          <PhotoBtn
            many
            label={t('Add a photo')}
            busy={act.busy}
            onPhotos={(uris) =>
              void act.run(async () => {
                let last = '';
                for (const uri of uris) last = await app.addPhoto(place.workspaceId, 'place', place.id, uri);
                setPhotoAt(place.photos.length + uris.length - 1);
                if (place.children.length) setFresh(last);
              })
            }
          />
          {photo && (
            <Foot>
              <Btn onPress={() => setOpen('fix')}>{t('Fix outlines')}</Btn>
              <Btn
                kind="danger"
                busy={act.busy}
                onPress={() => void act.run(async () => (await app.change('photo.delete', { id: photo.id }), setPhotoAt(0)))}
              >
                {t('Delete photo')}
              </Btn>
            </Foot>
          )}
          {canSend && (
            <Btn to={{ pathname: '/transfer/new', params: { places: place.id, from: place.workspaceId } }}>
              {t('Send to another property')}
            </Btn>
          )}
          <Btn kind="danger" onPress={() => setOpen('delete')}>
            {t('Delete')}
          </Btn>
        </Section>
      )}
      {place.type === 'room' && <RoomVideo roomId={place.id} />}
      {(open === 'fix' || fresh) && photo && (
        <FixOutlines placeId={place.id} photoId={fresh ?? photo.id} onClose={() => (setOpen(null), setFresh(null))} />
      )}
      {open === 'move' && (
        <PlacePicker
          workspaceId={place.workspaceId}
          title={t('Where is {item} going?', { item: place.name })}
          without={place.id}
          none={t('Top level')}
          onClose={() => setOpen(null)}
          onPick={(to) =>
            void act.run(async () => {
              setOpen(null);
              await app.change('place.move', { id: place.id, parentId: to.id, from: place.parentId });
              app.say(t('Moved to {place}.', { place: to.name }));
            })
          }
        />
      )}
      {open === 'delete' && (
        <DeletePlace
          place={place}
          onClose={() => setOpen(null)}
          onDone={() => (router.canGoBack() ? router.back() : router.replace('/places'))}
        />
      )}
    </Screen>
  );
}
/** The dark squares of a QR code, as one SVG path. */
function squares(text: string) {
  const { size, data } = create(text, { errorCorrectionLevel: 'M' }).modules;
  let path = '';
  for (let i = 0; i < size * size; i++) if (data[i]) path += `M${(i % size) + 2} ${Math.floor(i / size) + 2}h1v1h-1z`;
  return { size: size + 4, path };
}
const plain = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** One label to print or to show to another phone. It holds only the permanent place ID. */ // LOC-7, NET-7
function LabelSheet({ place, onClose }: { place: Place; onClose: () => void }) {
  const act = useAction();
  const { size, path } = squares(place.id);
  const above = place.chain
    .slice(0, -1)
    .map((c) => c.name)
    .join(' › ');
  const print = () =>
    act.run(async () => {
      const html = `<body style="font-family:sans-serif;display:flex;gap:6mm;align-items:center"><svg width="36mm" height="36mm" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path d="${path}"/></svg><div><b style="font-size:20pt">${plain(place.name)}</b><br><code style="font-size:14pt">${plain(place.code)}</code><br><small>${plain(above)}</small></div></body>`;
      // Closing the print window is not a mistake.
      await Print.printAsync({ html }).catch(() => undefined);
    });
  return (
    <Sheet title={place.name} onClose={onClose}>
      <View
        accessible
        role="img"
        aria-label={t('Label of {place}', { place: place.name })}
        testID={`label-${place.id}`}
        style={{ alignSelf: 'center', backgroundColor: '#FFFFFF', padding: 8, borderRadius: 12 }}
      >
        <Svg width={220} height={220} viewBox={`0 0 ${size} ${size}`}>
          <Path d={path} fill="#000000" />
        </Svg>
      </View>
      <Muted center>{t('Scan it with this app, on any phone in the family, to see what’s inside.')}</Muted>
      <Outcome act={act} />
      <Btn kind="primary" busy={act.busy} onPress={() => void print()}>
        {t('Print or save')}
      </Btn>
      <Muted center>{t('Whole sheets of labels are in the web app.')}</Muted>
    </Sheet>
  );
}
/** Everything that happened to this place and to what is in it. */ // AUD-6
function PlaceHistory({ id }: { id: string }) {
  const list = useRead('place.history', { id }).data ?? [];
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, 5);
  if (!list.length) return null;
  return (
    <Section title={t('What happened here')}>
      <Rows>
        {shown.map((e) => (
          <Row
            key={e.id}
            title={e.subject}
            lines={
              <>
                <Txt size={15}>
                  {e.actor}: {didText(e.type)}
                </Txt>
                <Muted accessibilityLabel={fullWhenText(e.at)}>{[whenText(e.at), detailText(e)].filter(Boolean).join(' · ')}</Muted>
              </>
            }
          />
        ))}
      </Rows>
      {list.length > shown.length && (
        <Btn kind="text" onPress={() => setAll(true)}>
          {t('Show all {n}', { n: list.length })}
        </Btn>
      )}
    </Section>
  );
}
/** The video of a room scan, if someone chose to keep it on this phone. */ // SCN-9
function RoomVideo({ roomId }: { roomId: string }) {
  const a = useApp();
  const video = a.store!.getMeta<KeptVideo | null>(videoKey(roomId), null);
  return video && <VideoCard key={video.file} roomId={roomId} file={video.file} />;
}
function VideoCard({ roomId, file }: { roomId: string; file: string }) {
  const player = useVideoPlayer(videoFile(file));
  return (
    <Section title={t('Video of this room')}>
      <VideoView
        player={player}
        nativeControls
        style={{ width: '100%', aspectRatio: 9 / 12, borderRadius: 18, backgroundColor: colors.ink }}
      />
      <Btn
        kind="danger"
        onPress={() => {
          dropVideo(file);
          app.store!.setMeta(videoKey(roomId), null);
          app.bump();
        }}
      >
        {t('Delete the video')}
      </Btn>
    </Section>
  );
}
// LOC-5
function DeletePlace({ place, onClose, onDone }: { place: Place; onClose: () => void; onDone: () => void }) {
  const [where, setWhere] = useState<'unsorted' | 'move'>('unsorted');
  const [to, setTo] = useState<Picked | null>(null);
  const act = useAction();
  const full = place.itemCount > 0 || place.children.length > 0;
  return (
    <Sheet title={t('Delete {place}?', { place: place.name })} onClose={onClose}>
      {full ? (
        <>
          <Txt>
            {t('The shelves and drawers in it are deleted too. What’s inside ({items}), and any bins, are kept.', {
              items: nItems(place.itemCount),
            })}
          </Txt>
          <Choice
            label={t('Where should the things in it go?')}
            value={where}
            onChange={setWhere}
            options={[
              { value: 'unsorted', label: t('To Unsorted') },
              { value: 'move', label: t('To another place') },
            ]}
          />
          {where === 'move' && <PlaceField label={t('New place')} workspaceId={place.workspaceId} value={to} onChange={setTo} />}
        </>
      ) : (
        <Txt>{t('It’s empty.')}</Txt>
      )}
      <Outcome act={act} />
      <Foot>
        <Btn kind="quiet" onPress={onClose}>
          {t('Cancel')}
        </Btn>
        <Btn
          kind="danger"
          busy={act.busy}
          disabled={full && where === 'move' && !to?.id}
          onPress={() =>
            void act.run(async () => {
              onDone();
              await app.change('place.delete', { id: place.id, contents: where === 'move' ? to!.id! : 'unsorted' });
              app.say(t('{place} was deleted.', { place: place.name }));
              onClose();
            })
          }
        >
          {t('Delete')}
        </Btn>
      </Foot>
    </Sheet>
  );
}
export const placeTypes = (): { value: PlaceType; label: string; hint: string; kinds: string[] }[] => [
  { value: 'area', label: t('Area'), hint: t('A floor or the yard'), kinds: ['floor', 'yard', 'shed'] },
  {
    value: 'room',
    label: t('Room'),
    hint: t('Garage, kitchen'),
    kinds: ['garage', 'kitchen', 'bedroom', 'study', 'bathroom', 'closet', 'laundry room', 'hall', 'basement', 'attic'],
  },
  {
    value: 'unit',
    label: t('Furniture'),
    hint: t('Rack, cabinet, desk'),
    kinds: ['metal rack', 'cabinet', 'bookshelf', 'dresser', 'desk', 'closet', 'wall', 'workbench'],
  },
  { value: 'section', label: t('Shelf or drawer'), hint: t('Part of furniture'), kinds: ['shelf', 'drawer', 'door', 'hook'] },
  { value: 'container', label: t('Bin or box'), hint: t('Can be carried'), kinds: ['bin', 'box', 'bag', 'basket', 'case'] },
];
const childType = (type?: PlaceType): PlaceType =>
  type === undefined
    ? 'room'
    : ({ area: 'room', room: 'unit', unit: 'section', section: 'container', container: 'container' } as const)[type];

/** A new place, or changes to one. */
export function PlaceFormPage() {
  const p = useLocalSearchParams<{ parent?: string; edit?: string }>();
  const id = p.edit ?? p.parent ?? '';
  const place = useRead('place.get', { id }, !!id).data ?? null;
  if (id && !place) return null;
  return <PlaceForm parent={p.edit ? null : place} edit={p.edit ? place! : undefined} />;
}
// LOC-1, LOC-2, LOC-8
function PlaceForm({ parent, edit }: { parent: Place | null; edit?: Place }) {
  const { me, space } = useSpace();
  const router = useRouter();
  const workspaceId = edit?.workspaceId ?? parent?.workspaceId ?? space.id;
  const [type, setType] = useState<PlaceType>(edit?.type ?? childType(parent?.type));
  const info = placeTypes().find((x) => x.value === type)!;
  const f = useForm({
    name: edit?.name ?? '',
    kind: edit?.kind ?? info.kinds[0]!,
    color: edit?.color ?? '',
    wall: edit?.wall ?? '',
    side: edit?.side ?? '',
    landmark: edit?.landmark ?? '',
    notes: edit?.notes ?? '',
  });
  const [sections, setSections] = useState(0);
  const [sectionKind, setSectionKind] = useState<'shelf' | 'drawer' | 'door'>('shelf');
  const [hidden, setHidden] = useState(edit?.private ?? false);
  const [allowed, setAllowed] = useState<string[]>(edit?.allowedUserIds ?? []);
  const [help, setHelp] = useState(!!edit);
  const members = useRead('member.list', { workspaceId }).data ?? [];
  const act = useAction();
  const [placed, setPlaced] = useState<{ id: string; name: string } | null>(null);
  const v = f.values;
  const suggested = suggestPlaceName({ type, kind: v.kind, color: v.color }, parent?.children.map((c) => c.name) ?? []);
  const save = () =>
    void act.run(async () => {
      const base = {
        kind: v.kind,
        color: v.color,
        wall: v.wall,
        side: v.side,
        landmark: v.landmark,
        notes: v.notes,
        private: hidden,
        allowedUserIds: hidden ? allowed : [],
      };
      if (edit) {
        const next = { type, name: v.name.trim(), ...base };
        // Only what this person changed is sent, so others' edits to the rest stay.
        const changed = Object.fromEntries(
          Object.entries(next).filter(([k, x]) => JSON.stringify(x) !== JSON.stringify(edit[k as keyof Place])),
        );
        if (Object.keys(changed).length) await app.change('place.edit', { id: edit.id, ...changed });
        return router.back();
      }
      const id = newId();
      await app.change('place.add', {
        id,
        workspaceId,
        parentId: parent?.id ?? null,
        type,
        ...(v.name.trim() ? { name: v.name } : {}),
        ...base,
        ...(type === 'unit' && sections ? { sections: { kind: sectionKind, count: sections } } : {}),
      });
      // Showing it on the photo of the room makes the directions work.
      if (parent?.photos[0]) setPlaced({ id, name: v.name.trim() || suggested });
      else router.replace(`/place/${id}`);
    });
  return (
    <Screen
      title={
        edit ? t('Edit {place}', { place: edit.name }) : parent ? t('Add a place in {place}', { place: parent.name }) : t('Add a place')
      }
      foot={
        <Btn kind="primary" busy={act.busy} onPress={save}>
          {edit ? t('Save') : t('Add')}
        </Btn>
      }
    >
      <Choice
        big
        label={t('What is it?')}
        value={type}
        options={placeTypes()}
        onChange={(x) => {
          setType(x);
          f.set({ kind: placeTypes().find((y) => y.value === x)!.kinds[0]! });
        }}
      />
      <SuggestField label={t('Kind')} options={info.kinds.map((k) => t(k))} {...f.bind('kind')} />
      <Field
        label={t('Name')}
        maxLength={LIMITS.name}
        placeholder={edit ? '' : suggested}
        hint={edit ? undefined : t('Leave empty to call it “{name}”.', { name: suggested })}
        {...f.bind('name')}
      />
      {type === 'unit' && !edit && (
        <>
          <Stepper label={t('How many inside?')} value={sections} min={0} max={30} onChange={setSections} />
          {sections > 0 && (
            <Select
              label={t('Of what?')}
              value={sectionKind}
              onChange={setSectionKind}
              options={[
                { value: 'shelf', label: t('Shelves') },
                { value: 'drawer', label: t('Drawers') },
                { value: 'door', label: t('Doors') },
              ]}
            />
          )}
        </>
      )}
      {help ? (
        <Section title={t('Help people find it')}>
          <Field label={t('Which wall?')} placeholder={t('left wall')} {...f.bind('wall')} />
          <Field label={t('Which side?')} placeholder={t('on the right')} {...f.bind('side')} />
          <Field label={t('Next to what?')} placeholder={t('left of the water heater')} {...f.bind('landmark')} />
          <Field label={t('Color')} {...f.bind('color')} />
          <Field label={t('Notes')} multiline {...f.bind('notes')} />
        </Section>
      ) : (
        <Line>
          <Chip label={t('Help people find it')} onPress={() => setHelp(true)} />
        </Line>
      )}
      <Check
        label={t('Private')}
        hint={t('Only you and the people you tick can see it and what’s in it.')}
        checked={hidden}
        onChange={setHidden}
      />
      {hidden && (
        <View style={{ paddingLeft: 20, gap: 4 }}>
          {members
            .filter((m) => m.userId !== me.id && m.userId !== edit?.createdBy)
            .map((m) => (
              <Check
                key={m.userId}
                label={m.name}
                checked={allowed.includes(m.userId)}
                onChange={(on) => setAllowed(on ? [...allowed, m.userId] : allowed.filter((x) => x !== m.userId))}
              />
            ))}
        </View>
      )}
      <Outcome act={act} />
      {placed && parent && (
        <OutlineSheet
          photoId={parent.photos[0]!.id}
          placeId={placed.id}
          name={placed.name}
          onClose={() => (setPlaced(null), router.replace(`/place/${placed.id}`))}
        />
      )}
    </Screen>
  );
}
