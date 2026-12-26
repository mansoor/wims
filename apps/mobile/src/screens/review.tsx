import {
  CATEGORIES,
  LIMITS,
  PLACE_KINDS,
  boxPoints,
  colors,
  confirmItem,
  drawnItem,
  drawnPlace,
  isContainerKind,
  itemNote,
  mergeItems,
  moveAll,
  placeGroups,
  placeNote,
  renumber,
  reviewGroups,
  samePlace,
  splitItemSuggestion,
  t,
  tickAll,
  tickedCount,
  tn,
  type Box,
  type ItemSuggestion,
  type PlaceSuggestion,
  type ResultOf,
  type ScanSuggestions,
} from '@wims/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, Pressable, View } from 'react-native';
import { useAi } from '../ai';
import { DrawBox } from '../draw';
import { newId } from '../ids';
import { PlacePicker, Select, type Picked } from '../parts';
import { usePhoto } from '../photo';
import { app, useAction, useApp, useRead } from '../state';
import {
  Btn,
  Check,
  Choice,
  Empty,
  ErrorNote,
  Field,
  Foot,
  H1,
  Icon,
  IconBtn,
  Line,
  Muted,
  Note,
  Outcome,
  Outlined,
  Rows,
  Screen,
  Section,
  Sheet,
  Stepper,
  Tick,
  Tile,
  Txt,
  type Mark,
} from '../ui';
import { settleVideo } from './capture';

type Scan = ResultOf<'scan.get'>;
type Done = { added: number; roomId?: string; containers?: { id: string; name: string }[] };

export function ScanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const a = useApp();
  const scan = useRead('scan.get', { id });
  const [done, setDone] = useState<Done | null>(null);
  const s = scan.data;
  if (!s)
    return (
      <Screen title={t('Nothing here')}>
        <Empty>{scan.error?.message ?? t('This review isn’t on this phone.')}</Empty>
      </Screen>
    );
  if (s.status === 'accepted') return <Added scan={s} done={done} onUndone={() => setDone(null)} />;
  if (s.status === 'discarded')
    return (
      <Screen title={t('Nothing here')}>
        <Empty action={<Btn to="/add/shelf">{t('Take new photos')}</Btn>}>{t('This review was thrown away.')}</Empty>
      </Screen>
    );
  if (s.status === 'queued' || s.status === 'working' || a.store!.isWaiting(id)) return <Looking scan={s} />;
  const Review = s.purpose === 'room' ? PlacesReview : ItemsReview;
  return <Review key={`${s.id}${s.status}`} scan={s} onDone={setDone} />;
}
// BLK-13
function Looking({ scan }: { scan: Scan }) {
  const a = useApp();
  const here = a.store!.isWaiting(scan.id);
  const away = here && !!a.problem;
  return (
    <Screen title={away ? t('Waiting for a connection') : t('Looking at your photos')}>
      {scan.photos[0] && <Outlined free photoId={scan.photos[0].id} alt={t('The photo being looked at')} />}
      <Txt accessibilityLiveRegion="polite">
        {away
          ? t('Your photos are safe on this phone. They’ll be looked at as soon as it reaches your server.')
          : t('This takes up to a minute. You can leave and come back.')}
      </Txt>
      <Btn kind="primary" to={scan.purpose === 'room' ? '/scan/room' : '/add/shelf'}>
        {scan.purpose === 'room' ? t('Scan the next room') : t('Photograph the next shelf')}
      </Btn>
      {away && <Btn onPress={() => (a.store!.stopWaiting(scan.id), a.bump())}>{t('Don’t wait. I’ll type the names.')}</Btn>}
    </Screen>
  );
}
// BLK-10, BLK-15, BLK-16
function Added({ scan, done, onUndone }: { scan: Scan; done: Done | null; onUndone: () => void }) {
  const act = useAction();
  const router = useRouter();
  const room = scan.purpose === 'room';
  if (!done)
    return (
      <Screen title={t('This review is finished')}>
        <Empty action={<Btn to={scan.placeId ? `/place/${scan.placeId}` : '/items'}>{t('See what was added')}</Btn>}>
          {t('Everything in it was saved.')}
        </Empty>
      </Screen>
    );
  const count = done.added;
  return (
    <Screen title="">
      <View style={{ paddingTop: 40, gap: 14 }}>
        <View
          style={{
            width: 76,
            height: 76,
            borderRadius: 38,
            backgroundColor: colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="check" size={40} color="#fff" />
        </View>
        <H1 size={32}>{room ? t('{room} is saved', { room: scan.placeName }) : tn(count, '1 item added', '{count} items added')}</H1>
        <Muted size={17}>
          {room
            ? tn(count, 'It has {count} new place. Now fill it.', 'It has {count} new places. Now fill them.')
            : scan.path
              ? t('They’re in {place}, and your family can find them now.', { place: scan.path })
              : t('They’re in Unsorted. Your family can find them, but not where they are yet.')}
        </Muted>
      </View>
      {done.containers?.map((c) => (
        <Btn key={c.id} onPress={() => router.replace({ pathname: '/add/shelf', params: { place: c.id } })}>
          {t('Photograph what’s inside {place}', { place: c.name })}
        </Btn>
      ))}
      {room ? (
        <>
          <Btn kind="primary" onPress={() => router.replace(`/place/${done.roomId}`)}>
            {t('Open {place}', { place: scan.placeName })}
          </Btn>
          <Btn onPress={() => router.replace('/scan/room')}>{t('Scan the next room')}</Btn>
        </>
      ) : (
        <>
          <Btn kind="primary" onPress={() => router.replace('/add/shelf')}>
            {t('Photograph the next shelf')}
          </Btn>
          <Btn
            busy={act.busy}
            onPress={() =>
              void act.run(async () => {
                await app.change('scan.undo', { id: scan.id });
                onUndone();
              })
            }
          >
            {t('Undo all')}
          </Btn>
        </>
      )}
      <Outcome act={act} />
    </Screen>
  );
}

/** Keeps the review after every change. A quick row of changes is saved once. */ // BLK-13
function useDraft(scan: Scan) {
  const [all, setAll] = useState<ScanSuggestions>(scan.suggestions);
  const waiting = useRef<{ next: ScanSuggestions | null; timer?: ReturnType<typeof setTimeout> }>({ next: null });
  const id = scan.id;
  const [save] = useState(() => () => {
    const w = waiting.current;
    clearTimeout(w.timer);
    if (!w.next) return;
    const suggestions = w.next;
    w.next = null;
    // Someone else may have finished this review in the meantime. The screen then shows that.
    void app.change('scan.save', { id, suggestions }).catch(() => undefined);
  });
  useEffect(() => save, [save]);
  const set = (more: Partial<ScanSuggestions>) => {
    const next = { ...all, ...more };
    setAll(next);
    waiting.current.next = next;
    clearTimeout(waiting.current.timer);
    waiting.current.timer = setTimeout(save, 700);
  };
  const stop = () => {
    clearTimeout(waiting.current.timer);
    waiting.current.next = null;
  };
  return { all, set, stop };
}
function Photos(p: {
  scan: Scan;
  photoId: string;
  onPhoto: (id: string) => void;
  marks: (Mark & { photoId: string })[];
  onPick: (id: string) => void;
}) {
  if (!p.photoId) return null;
  return (
    <View style={{ gap: 10 }}>
      <Outlined
        free
        photoId={p.photoId}
        alt={t('Your photo, with numbered outlines')}
        marks={p.marks.filter((m) => m.photoId === p.photoId)}
        onPick={p.onPick}
      />
      {p.scan.photos.length > 1 && (
        <Line gap={8}>
          {p.scan.photos.map((x, i) => (
            <Pressable
              key={x.id}
              accessibilityRole="button"
              accessibilityLabel={t('Photo {n}', { n: i + 1 })}
              accessibilityState={{ selected: x.id === p.photoId }}
              onPress={() => p.onPhoto(x.id)}
              style={{ borderWidth: 3, borderRadius: 15, borderColor: x.id === p.photoId ? colors.primary : 'transparent' }}
            >
              <Tile photoId={x.id} name="" icon="camera" size={56} />
            </Pressable>
          ))}
        </Line>
      )}
    </View>
  );
}
/** The part of a photo inside a box. */
function Crop({ scan, photoId, box, size = 96 }: { scan: Scan; photoId: string; box: Box; size?: number }) {
  const uri = usePhoto(photoId, 'large');
  const known = scan.photos.find((p) => p.id === photoId);
  const [ratio, setRatio] = useState(known?.width && known.height ? known.width / known.height : 0);
  useEffect(() => {
    if (uri && !ratio) Image.getSize(uri, (w, h) => h && setRatio(w / h));
  }, [uri, ratio]);
  if (!uri || !ratio) return null;
  // The box fills the square, in the photo's own proportions.
  const h = size / Math.max(box.w * ratio, box.h);
  const w = h * ratio;
  return (
    <View aria-hidden style={{ width: size, height: size, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.tint }}>
      <Image
        source={{ uri }}
        accessible={false}
        alt=""
        style={{
          position: 'absolute',
          width: w,
          height: h,
          left: size / 2 - (box.x + box.w / 2) * w,
          top: size / 2 - (box.y + box.h / 2) * h,
        }}
      />
    </View>
  );
}
/** Says why there are no suggestions, and offers to ask (again). */ // SCN-6
function AskAgain({ scan, kind, mine }: { scan: Scan; kind: 'items' | 'rooms'; mine: number }) {
  const ai = useAi(kind);
  const act = useAction();
  if (scan.status === 'ready') return mine ? null : <Note>{t('We found nothing in this photo. Draw around the things yourself.')}</Note>;
  return (
    <>
      {scan.status === 'failed' && <ErrorNote error={{ message: scan.error }} />}
      {ai.on ? (
        <Btn
          kind={scan.status === 'failed' ? 'outline' : 'highlight'}
          busy={act.busy && !ai.asking}
          onPress={() => void act.run(async () => void ((await ai.allow()) && app.identify(scan.id)))}
        >
          {scan.status === 'failed' ? t('Try again') : t('Suggest names')}
        </Btn>
      ) : (
        <Muted>{t('Draw around each thing and type its name.')}</Muted>
      )}
      <Outcome act={act} />
      {ai.question}
    </>
  );
}
function Discard({ scan, draft }: { scan: Scan; draft: { stop: () => void } }) {
  const [open, setOpen] = useState(false);
  const act = useAction();
  const router = useRouter();
  return (
    <>
      <IconBtn icon="trash" label={t('Throw away')} onPress={() => setOpen(true)} />
      {open && (
        <Sheet title={t('Throw this review away?')} onClose={() => setOpen(false)}>
          <Txt>{t('Its photos and suggestions go. Nothing has been added yet.')}</Txt>
          <Outcome act={act} />
          <Foot>
            <Btn kind="quiet" onPress={() => setOpen(false)}>
              {t('Keep it')}
            </Btn>
            <Btn
              kind="danger"
              busy={act.busy}
              onPress={() =>
                void act.run(async () => {
                  draft.stop();
                  await app.change('scan.discard', { id: scan.id });
                  settleVideo(scan.id, null);
                  setOpen(false);
                  if (router.canGoBack()) router.back();
                  else router.replace('/');
                })
              }
            >
              {t('Throw away')}
            </Btn>
          </Foot>
        </Sheet>
      )}
    </>
  );
}
const Num = ({ n, on }: { n: number; on: boolean }) => (
  <View
    style={{
      minWidth: 30,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: on ? colors.highlight : 'transparent',
    }}
  >
    <Txt w={800} size={15}>
      {n}
    </Txt>
  </View>
);
/** One suggestion: something before it, its number, its name and note, and what can be done with it. */
function Line1(p: {
  n: number;
  on: boolean;
  name: string;
  note: { text: string; alert: boolean };
  chosen: boolean;
  before?: ReactNode;
  after?: ReactNode;
  onSelect: () => void;
  onEdit: () => void;
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingLeft: 14,
        paddingRight: 8,
        minHeight: 68,
        backgroundColor: p.chosen ? colors.selected : undefined,
      }}
    >
      {p.before}
      <Num n={p.n} on={p.on} />
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: p.chosen }}
        onPress={p.onSelect}
        style={{ flex: 1, minHeight: 48, justifyContent: 'center' }}
      >
        <Txt w={700}>{p.name}</Txt>
        {p.note.text ? (
          <Txt size={14.5} color={p.note.alert ? colors.alert : colors.muted}>
            {p.note.text}
          </Txt>
        ) : null}
      </Pressable>
      <IconBtn icon="pencil" label={t('Change {item}', { item: p.name })} onPress={p.onEdit} />
      {p.after}
    </View>
  );
}

// --- Many items from one photo --- // BLK-3 to BLK-12
function ItemsReview({ scan, onDone }: { scan: Scan; onDone: (d: Done) => void }) {
  const draft = useDraft(scan);
  const list = draft.all.items;
  const setList = (items: ItemSuggestion[]) => draft.set({ items });
  const [photo, setPhoto] = useState('');
  const photoId = photo || (scan.photos[0]?.id ?? '');
  const [chosen, setChosen] = useState('');
  const [editing, setEditing] = useState('');
  const [open, setOpen] = useState<'draw' | 'place' | null>(null);
  const [several, setSeveral] = useState<string[] | null>(null);
  const [place, setPlace] = useState<Picked>({ id: scan.placeId, name: scan.placeName, path: scan.path });
  const [shelves, setShelves] = useState(scan.shelves);
  const [gone, setGone] = useState<string[]>([]);
  const act = useAction();
  const count = tickedCount(list);
  const groups = reviewGroups(list);
  const item = list.find((i) => i.id === editing);
  const select = (id: string) => {
    setChosen(id);
    const i = list.find((x) => x.id === id);
    if (i) setPhoto(i.photoId);
  };
  const moveTo = (p: Picked) =>
    void act.run(async () => {
      await app.change('scan.save', { id: scan.id, placeId: p.id });
      const inside = p.id ? app.store!.read('place.get', { id: p.id }).children.filter((c) => c.type === 'section') : [];
      setShelves(inside.map((c) => ({ id: c.id, name: c.name })));
      setList(moveAll(list, p.id));
      setPlace(p);
      setOpen(null);
    });
  const marks = list
    .filter((i) => i.box)
    .map((i) => ({
      id: i.id,
      photoId: i.photoId,
      points: boxPoints(i.box!),
      n: i.n,
      faint: !i.on,
      selected: i.id === chosen,
      label: `${i.n}. ${i.name || t('No name yet')}`,
    }));
  const toggle = (i: ItemSuggestion) => {
    if (several) return setSeveral(several.includes(i.id) ? several.filter((x) => x !== i.id) : [...several, i.id]);
    if (!i.name.trim()) return setEditing(i.id);
    setList(
      list.map((x) =>
        x.id === i.id ? { ...x, on: !x.on, duplicateChoice: x.duplicateChoice === 'skip' ? ('new' as const) : x.duplicateChoice } : x,
      ),
    );
  };
  const row = (i: ItemSuggestion) => {
    const name = i.name || t('Item {n}', { n: i.n });
    const on = several ? several.includes(i.id) : i.on;
    return (
      <Line1
        key={i.id}
        n={i.n}
        on={i.on}
        name={name}
        note={itemNote(i, shelves)}
        chosen={i.id === chosen}
        onSelect={() => select(i.id)}
        onEdit={() => setEditing(i.id)}
        before={
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={several ? t('Choose {item}', { item: name }) : t('Add {item}', { item: name })}
            accessibilityState={{ checked: on }}
            aria-checked={on}
            hitSlop={8}
            onPress={() => toggle(i)}
            style={{ minHeight: 48, minWidth: 30, justifyContent: 'center' }}
          >
            <Tick on={on} />
          </Pressable>
        }
        after={i.quantity > 1 ? <Txt w={700} style={{ marginRight: 6 }}>{`×${i.quantity}`}</Txt> : undefined}
      />
    );
  };
  return (
    <Screen
      title={list.length ? tn(list.length, 'We found {count} thing', 'We found {count} things') : t('Mark the items')}
      right={<Discard scan={scan} draft={draft} />}
      foot={
        several ? (
          <SeveralBar
            list={list}
            ids={several}
            shelves={shelves}
            onChange={(next) => {
              setList(next);
              setSeveral(null);
            }}
          />
        ) : (
          <>
            <Line wrap={false} style={{ justifyContent: 'space-between' }}>
              <Muted style={{ flex: 1 }}>{place.id ? t('Saving to {place}', { place: place.path }) : t('Saving to Unsorted')}</Muted>
              <Btn kind="text" small label={t('Change place')} onPress={() => setOpen('place')}>
                {t('Change')}
              </Btn>
            </Line>
            <Outcome act={act} />
            <Btn
              kind="primary"
              busy={act.busy}
              disabled={!count && !gone.length}
              onPress={() =>
                void act.run(async () => {
                  draft.stop();
                  // Only things the person ticked as gone are marked missing. (BLK-17)
                  onDone(await app.change('scan.accept', { id: scan.id, suggestions: { ...draft.all, goneItemIds: gone } }));
                })
              }
            >
              {count || !gone.length ? tn(count, 'Add 1 item', 'Add {count} items') : t('Save')}
            </Btn>
          </>
        )
      }
    >
      <Photos scan={scan} photoId={photoId} onPhoto={setPhoto} marks={marks} onPick={select} />
      <Line style={{ justifyContent: 'space-between' }}>
        <Btn kind="text" small disabled={!photoId} onPress={() => setOpen('draw')}>
          {t('Draw one it missed')}
        </Btn>
        {list.length > 1 && (
          <Btn kind="text" small onPress={() => setSeveral(several ? null : [])}>
            {several ? t('Stop choosing') : t('Change several')}
          </Btn>
        )}
        {list.length > 0 && !several && (
          <Btn kind="text" small onPress={() => setList(tickAll(list))}>
            {list.every((i) => i.on || !i.name.trim()) ? t('Untick all') : t('Tick all')}
          </Btn>
        )}
      </Line>
      <AskAgain scan={scan} kind="items" mine={list.length} />
      {groups.check.length > 0 && (
        <Section alert title={t('Check these first')}>
          <Rows>{groups.check.map(row)}</Rows>
        </Section>
      )}
      {groups.fine.length > 0 && (
        <Section title={t('Looks right')}>
          <Rows>{groups.fine.map(row)}</Rows>
        </Section>
      )}
      {scan.gone.length > 0 && (
        <Section title={t('Not seen here any more')}>
          <Muted>{t('Tick the ones that are really gone. They’ll be marked as missing.')}</Muted>
          {scan.gone.map((g) => (
            <Check
              key={g.id}
              label={g.name}
              checked={gone.includes(g.id)}
              onChange={(on) => setGone(on ? [...gone, g.id] : gone.filter((x) => x !== g.id))}
            />
          ))}
        </Section>
      )}
      {open === 'place' && (
        <PlacePicker
          workspaceId={scan.workspaceId}
          title={t('Where are these things?')}
          none={t('Unsorted')}
          onClose={() => setOpen(null)}
          onPick={moveTo}
        />
      )}
      {open === 'draw' && (
        <DrawSheet
          title={t('Draw around the item')}
          photoId={photoId}
          others={marks.filter((m) => m.photoId === photoId)}
          onClose={() => setOpen(null)}
          onSave={(box, name) => {
            const id = newId();
            setList([...list, drawnItem({ id, n: list.length + 1, photoId, box, name, placeId: place.id })]);
            setChosen(id);
            setOpen(null);
          }}
        />
      )}
      {item && (
        <EditItem
          key={item.id}
          scan={scan}
          item={item}
          shelves={shelves}
          onClose={() => setEditing('')}
          onChange={(set) => {
            setList(confirmItem(list, item.id, set));
            setEditing('');
          }}
          onSplit={(names) => {
            setList(
              splitItemSuggestion(
                list,
                item.id,
                names.map((name) => ({ id: newId(), name })),
              ),
            );
            setEditing('');
          }}
          onRemove={() => {
            setList(renumber(list.filter((i) => i.id !== item.id)));
            setEditing('');
            app.say(t('Taken off the list.'), () => setList(list));
          }}
        />
      )}
    </Screen>
  );
}
/** What can be done with several suggestions at once. */ // BLK-8, BLK-9
function SeveralBar(p: { list: ItemSuggestion[]; ids: string[]; shelves: Scan['shelves']; onChange: (l: ItemSuggestion[]) => void }) {
  const { list, ids } = p;
  const [merging, setMerging] = useState<string | null>(null);
  return (
    <>
      <Txt w={700} accessibilityLiveRegion="polite">
        {tn(ids.length, '{count} chosen', '{count} chosen')}
      </Txt>
      {p.shelves.length > 0 && ids.length > 0 && (
        <Select
          bare
          label={t('Shelf')}
          value=""
          none={t('Put them on…')}
          options={p.shelves.map((s) => ({ value: s.id, label: s.name }))}
          onChange={(placeId) => p.onChange(list.map((i) => (ids.includes(i.id) ? { ...i, placeId } : i)))}
        />
      )}
      <Foot>
        <Btn disabled={ids.length < 2} onPress={() => setMerging(list.find((i) => ids.includes(i.id))?.name ?? '')}>
          {t('Merge into one')}
        </Btn>
        <Btn kind="danger" disabled={!ids.length} onPress={() => p.onChange(renumber(list.filter((i) => !ids.includes(i.id))))}>
          {t('Take off the list')}
        </Btn>
      </Foot>
      {merging !== null && (
        <Sheet title={t('What is it together?')} onClose={() => setMerging(null)}>
          <Field label={t('Name')} maxLength={LIMITS.name} value={merging} onChangeText={setMerging} />
          <Btn kind="primary" disabled={!merging.trim()} onPress={() => p.onChange(mergeItems(list, ids, merging.trim()))}>
            {t('Merge')}
          </Btn>
        </Sheet>
      )}
    </>
  );
}
/** Draw a box, then say what it is. */ // BLK-8, BLK-14
function DrawSheet(p: {
  title: string;
  photoId: string;
  others: Mark[];
  onClose: () => void;
  onSave: (box: Box, name: string) => void;
  children?: ReactNode;
}) {
  const [box, setBox] = useState<Box | null>(null);
  const [name, setName] = useState('');
  return (
    <Sheet title={p.title} onClose={p.onClose}>
      <Muted>{t('Drag a box around it.')}</Muted>
      <DrawBox photoId={p.photoId} box={box} onChange={setBox} others={p.others} alt={t('Photo to draw on')} />
      <Field label={t('Name')} maxLength={LIMITS.name} value={name} onChangeText={setName} />
      {p.children}
      <Btn kind="primary" disabled={!box || !name.trim()} onPress={() => p.onSave(box!, name.trim())}>
        {t('Add to the list')}
      </Btn>
    </Sheet>
  );
}
function EditItem(p: {
  scan: Scan;
  item: ItemSuggestion;
  shelves: Scan['shelves'];
  onClose: () => void;
  onChange: (set: Partial<ItemSuggestion>) => void;
  onSplit: (names: string[]) => void;
  onRemove: () => void;
}) {
  const { item } = p;
  const [v, setV] = useState(item);
  const [parts, setParts] = useState<string[] | null>(null);
  const set = (more: Partial<ItemSuggestion>) => setV({ ...v, ...more });
  const names = parts?.map((x) => x.trim()).filter(Boolean) ?? [];
  const dup = item.duplicateOf;
  return (
    <Sheet title={t('Item {n}', { n: item.n })} onClose={p.onClose}>
      <Line wrap={false} gap={14}>
        {item.box && <Crop scan={p.scan} photoId={item.photoId} box={item.box} />}
        <Txt color={item.flag ? colors.alert : colors.muted} style={{ flex: 1 }}>
          {item.flag === 'unsure'
            ? t('We’re not sure what this is. Please check the name.')
            : dup
              ? t('You already have {n} × {item} in {place}.', { n: dup.quantity, item: dup.name, place: dup.place })
              : t('Change anything that isn’t right.')}
        </Txt>
      </Line>
      {parts ? (
        <>
          <Muted>{t('Name each thing. Each one gets its share of the outline.')}</Muted>
          {parts.map((x, i) => (
            <Field
              key={i}
              label={t('Thing {n}', { n: i + 1 })}
              maxLength={LIMITS.name}
              value={x}
              onChangeText={(text) => setParts(parts.map((y, k) => (k === i ? text : y)))}
            />
          ))}
          <Btn kind="text" disabled={parts.length >= 12} onPress={() => setParts([...parts, ''])}>
            {t('One more')}
          </Btn>
          <Foot>
            <Btn kind="quiet" onPress={() => setParts(null)}>
              {t('Go back')}
            </Btn>
            <Btn kind="primary" disabled={names.length < 2} onPress={() => p.onSplit(names)}>
              {t('Split')}
            </Btn>
          </Foot>
        </>
      ) : (
        <>
          <Field label={t('Name')} maxLength={LIMITS.name} value={v.name} onChangeText={(name) => set({ name })} />
          {/* BLK-11 */}
          {dup && (
            <Choice
              label={t('What should we do?')}
              value={v.duplicateChoice}
              options={[
                { value: 'skip', label: t('Skip it') },
                { value: 'add', label: t('Add to the {n} I have', { n: dup.quantity }) },
                { value: 'new', label: t('It’s a different one') },
              ]}
              onChange={(duplicateChoice) => set({ duplicateChoice })}
            />
          )}
          <Stepper label={t('How many')} value={v.quantity} onChange={(quantity) => set({ quantity })} />
          {p.shelves.length > 0 && (
            <Choice
              label={t('Shelf')}
              value={v.placeId ?? ''}
              options={p.shelves.map((s) => ({ value: s.id, label: s.name }))}
              onChange={(placeId) => set({ placeId })}
            />
          )}
          <Select
            label={t('Category')}
            value={v.category || 'none'}
            options={[
              { value: 'none', label: t('None') },
              ...[...new Set<string>([...CATEGORIES, ...(v.category ? [v.category] : [])])].map((c) => ({ value: c, label: t(c) })),
            ]}
            onChange={(c) => set({ category: c === 'none' ? '' : c })}
          />
          <Check
            label={t('It’s a box or bin that holds other things')}
            checked={v.container}
            onChange={(container) => set({ container })}
          />
          <Foot>
            <Btn kind="quiet" onPress={() => setParts([item.name, ''])}>
              {t('Split into several')}
            </Btn>
            <Btn kind="quiet" color={colors.alert} onPress={p.onRemove}>
              {t('Not an item')}
            </Btn>
          </Foot>
          <Btn
            kind="primary"
            disabled={!v.name.trim()}
            onPress={() =>
              p.onChange({
                name: v.name.trim(),
                quantity: v.quantity,
                category: v.category,
                placeId: v.placeId,
                container: v.container,
                duplicateChoice: v.duplicateChoice,
              })
            }
          >
            {t('Looks right')}
          </Btn>
        </>
      )}
    </Sheet>
  );
}

// --- The places in a room --- // SCN-4, SCN-5, SCN-6
function PlacesReview({ scan, onDone }: { scan: Scan; onDone: (d: Done) => void }) {
  const draft = useDraft(scan);
  const list = draft.all.places;
  const setList = (places: PlaceSuggestion[]) => draft.set({ places });
  const [photo, setPhoto] = useState('');
  const photoId = photo || (scan.photos[0]?.id ?? '');
  const [chosen, setChosen] = useState('');
  const [editing, setEditing] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [showSame, setShowSame] = useState(false);
  const act = useAction();
  // SCN-8: after a rescan, only what is new or different asks for attention.
  const { news, same } = placeGroups(list);
  const shown = showSame ? list : news;
  const router = useRouter();
  const typed = draft.all.roomType || scan.title;
  const room = scan.placeName || typed;
  const inText = scan.placeId ? room : room.toLowerCase();
  const place = list.find((p) => p.id === editing);
  const marks = shown
    .filter((p) => p.box)
    .map((p) => ({
      id: p.id,
      photoId: p.photoId,
      points: boxPoints(p.box!),
      n: p.n,
      faint: !p.accepted,
      selected: p.id === chosen,
      label: `${p.n}. ${p.name}`,
    }));
  return (
    <Screen
      title={room ? t('Check the {room}', { room: inText }) : t('Check the room')}
      right={<Discard scan={scan} draft={draft} />}
      sub={
        list.length > 0 &&
        (news.length
          ? tn(
              news.length,
              'We found {count} place. Rename it, or fix its outline.',
              'We found {count} places. Rename any of them, or fix an outline.',
            )
          : t('Nothing new here. Everything we saw is already saved.'))
      }
      foot={
        <>
          <Outcome act={act} />
          <Foot>
            <Btn kind="quiet" disabled={!photoId} onPress={() => setDrawing(true)}>
              {t('Add a missed one')}
            </Btn>
            <Btn
              kind="primary"
              busy={act.busy}
              onPress={() =>
                void act.run(async () => {
                  draft.stop();
                  const done = await app.change('scan.accept', { id: scan.id, suggestions: draft.all });
                  settleVideo(scan.id, done.roomId ?? null);
                  onDone(done);
                })
              }
            >
              {room ? t('Save {room}', { room: inText }) : t('Save room')}
            </Btn>
          </Foot>
        </>
      }
    >
      <Photos scan={scan} photoId={photoId} onPhoto={setPhoto} marks={marks} onPick={setChosen} />
      <AskAgain scan={scan} kind="rooms" mine={list.length} />
      {!scan.placeId && (
        <Field label={t('What room is this?')} maxLength={LIMITS.name} value={typed} onChangeText={(roomType) => draft.set({ roomType })} />
      )}
      {shown.length > 0 && (
        <Rows>
          {shown.map((p) => (
            <Line1
              key={p.id}
              n={p.n}
              on={p.accepted}
              name={p.name}
              note={placeNote(p)}
              chosen={p.id === chosen}
              onSelect={() => {
                setChosen(p.id);
                setPhoto(p.photoId);
              }}
              onEdit={() => setEditing(p.id)}
              after={
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={t('Accept {item}', { item: p.name })}
                  accessibilityState={{ checked: p.accepted }}
                  aria-checked={p.accepted}
                  onPress={() => setList(list.map((x) => (x.id === p.id ? { ...x, accepted: !x.accepted } : x)))}
                  style={{
                    minWidth: 46,
                    height: 46,
                    borderRadius: p.accepted ? 23 : 12,
                    paddingHorizontal: p.accepted ? 0 : 14,
                    backgroundColor: colors.primary,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {p.accepted ? (
                    <Icon name="check" color="#fff" />
                  ) : (
                    <Txt w={700} color="#fff">
                      {t('Accept')}
                    </Txt>
                  )}
                </Pressable>
              }
            />
          ))}
        </Rows>
      )}
      {same.length > 0 && (
        <Btn kind="text" onPress={() => setShowSame(!showSame)}>
          {showSame
            ? t('Hide what is already saved')
            : tn(same.length, 'Show {count} place that is already saved', 'Show {count} places that are already saved')}
        </Btn>
      )}
      {scan.photos.length < LIMITS.scanPhotos && scan.status !== 'ready' && (
        <Btn onPress={() => router.push({ pathname: '/scan/room', params: { scan: scan.id } })}>{t('Go on scanning this room')}</Btn>
      )}
      {drawing && (
        <DrawPlace
          photoId={photoId}
          others={marks.filter((m) => m.photoId === photoId)}
          onClose={() => setDrawing(false)}
          onSave={(p) => {
            setList([...list, { ...p, n: list.length + 1 }]);
            setChosen(p.id);
            setDrawing(false);
          }}
        />
      )}
      {place && (
        <EditPlace
          key={place.id}
          scan={scan}
          place={place}
          others={list.filter((p) => p.id !== place.id)}
          onClose={() => setEditing('')}
          onChange={(set) => {
            setList(list.map((p) => (p.id === place.id ? { ...p, ...set, accepted: true, flag: p.flag === 'unsure' ? '' : p.flag } : p)));
            setEditing('');
          }}
          onSame={(keep) => {
            setList(samePlace(list, keep, place.id));
            setEditing('');
          }}
          onRemove={() => {
            setList(renumber(list.filter((p) => p.id !== place.id)));
            setEditing('');
            app.say(t('Taken off the list.'), () => setList(list));
          }}
        />
      )}
    </Screen>
  );
}
const KindSelect = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <Select
    label={t('What is it?')}
    value={value}
    options={[...new Set<string>([...PLACE_KINDS, value])].map((k) => ({ value: k, label: t(k[0]!.toUpperCase() + k.slice(1)) }))}
    onChange={onChange}
  />
);
function DrawPlace(p: { photoId: string; others: Mark[]; onClose: () => void; onSave: (p: PlaceSuggestion) => void }) {
  const [kind, setKind] = useState<string>('metal rack');
  const [count, setCount] = useState(4);
  const bin = isContainerKind(kind);
  return (
    <DrawSheet
      title={t('Draw around the place')}
      photoId={p.photoId}
      others={p.others}
      onClose={p.onClose}
      onSave={(box, name) =>
        p.onSave(
          drawnPlace({
            id: newId(),
            n: 0,
            photoId: p.photoId,
            box,
            name,
            type: bin ? 'container' : 'unit',
            kind,
            sections: bin ? 0 : count,
          }),
        )
      }
    >
      <KindSelect value={kind} onChange={setKind} />
      {!bin && <Stepper label={t('Shelves or drawers')} value={count} min={0} max={30} onChange={setCount} />}
    </DrawSheet>
  );
}
function EditPlace(p: {
  scan: Scan;
  place: PlaceSuggestion;
  others: PlaceSuggestion[];
  onClose: () => void;
  onChange: (set: Partial<PlaceSuggestion>) => void;
  onSame: (keep: string) => void;
  onRemove: () => void;
}) {
  const [v, setV] = useState(p.place);
  const set = (more: Partial<PlaceSuggestion>) => setV({ ...v, ...more });
  const [fixing, setFixing] = useState(false);
  const bin = isContainerKind(v.kind);
  return (
    <Sheet title={p.place.name} onClose={p.onClose}>
      {fixing ? (
        <DrawBox photoId={v.photoId} box={v.box} onChange={(box) => set({ box })} alt={t('Photo to draw on')} />
      ) : (
        v.box && <Crop scan={p.scan} photoId={v.photoId} box={v.box} />
      )}
      <Btn kind="text" onPress={() => setFixing(!fixing)}>
        {fixing ? t('Done with the outline') : t('Fix the outline')}
      </Btn>
      <Field label={t('Name')} maxLength={LIMITS.name} value={v.name} onChangeText={(name) => set({ name })} />
      <KindSelect value={v.kind} onChange={(kind) => set({ kind })} />
      {!bin && (
        <Stepper
          label={t('Shelves or drawers')}
          value={v.sections.count}
          min={0}
          max={30}
          onChange={(count) => set({ sections: { ...v.sections, count } })}
        />
      )}
      <Field
        label={t('Where in the room?')}
        hint={t('Such as “left of the water heater”. It is read out in directions.')}
        value={v.landmark}
        onChangeText={(landmark) => set({ landmark })}
      />
      {p.others.length > 0 && (
        <Select
          label={t('Is it the same as another one?')}
          value=""
          none={t('No')}
          options={p.others.map((o) => ({ value: o.id, label: `${o.n}. ${o.name}` }))}
          onChange={p.onSame}
        />
      )}
      <Foot>
        <Btn kind="danger" onPress={p.onRemove}>
          {t('Not a place')}
        </Btn>
        <Btn
          kind="primary"
          disabled={!v.name.trim()}
          onPress={() =>
            p.onChange({
              ...v,
              name: v.name.trim(),
              type: bin ? 'container' : 'unit',
              // The shelves' own outlines only fit while their number and the box stay the same.
              sections: bin
                ? { ...v.sections, count: 0, boxes: [] }
                : { ...v.sections, boxes: v.sections.count === p.place.sections.count && v.box === p.place.box ? v.sections.boxes : [] },
            })
          }
        >
          {t('Looks right')}
        </Btn>
      </Foot>
    </Sheet>
  );
}
