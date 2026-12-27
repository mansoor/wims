import {
  CATEGORIES,
  LIMITS,
  capitalized,
  colors,
  dateText,
  dayText,
  detailText,
  didText,
  dueText,
  lastLookSentence,
  fullWhenText,
  t,
  whenText,
  type ArgsOf,
  type ResultOf,
} from '@wims/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useAi } from '../ai';
import { Comments } from '../comments';
import { OutlineSheet } from '../draw';
import { newId } from '../ids';
import { LendSheet, MoveItems, PhotoBtn, PhotoStrip, PlaceField, SuggestField, type Picked } from '../parts';
import { app, canEdit, useAction, useApp, useRead, useSpace } from '../state';
import {
  Btn,
  Card,
  Code,
  DateField,
  Empty,
  Field,
  Foot,
  H2,
  Icon,
  Line,
  Muted,
  Note,
  Outcome,
  Outlined,
  Row,
  Rows,
  Screen,
  Section,
  Sheet,
  StatusText,
  Stepper,
  Tile,
  Txt,
  useForm,
} from '../ui';

type Item = ResultOf<'item.get'>;
type EventName = ArgsOf<'item.event'>['type'];

/** Says so when this phone may not know the latest. */ // AUD-9
export function MaybeOld() {
  const a = useApp();
  if (!a.problem && Date.now() - a.lastSync < 15 * 60_000) return null;
  return (
    <Muted size={14}>
      {a.lastSync ? t('This may be out of date. Last synced {when}.', { when: dayText(a.lastSync) }) : t('This may be out of date.')}
    </Muted>
  );
}
export function ItemPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useRead('item.get', { id });
  const ready = item.data?.id === id;
  // AUD-1: writes down that this person looked, once per visit.
  useEffect(() => {
    if (ready) void app.change('item.event', { id, type: 'looked' }).catch(() => undefined);
  }, [id, ready]);
  if (!item.data)
    return (
      <Screen title={t('Item')}>
        <Empty>{item.error?.message ?? ''}</Empty>
      </Screen>
    );
  return <ItemView key={id} item={item.data} />;
}
function ItemView({ item }: { item: Item }) {
  const { spaces } = useSpace();
  const router = useRouter();
  const act = useAction();
  const edits = canEdit(item.role);
  const here = edits && !item.transferId;
  const [open, setOpen] = useState<'move' | 'lend' | null>(null);
  const did = (type: EventName, text: string) =>
    void act.run(async () => (await app.change('item.event', { id: item.id, type }), app.say(text)));
  const [room, ...rest] = item.row.path.split(' › ');
  return (
    <Screen
      title={item.name}
      right={
        edits && (
          <Btn small to={`/item/${item.id}/edit`}>
            {t('Edit')}
          </Btn>
        )
      }
      sub={
        <Line wrap={false} style={{ justifyContent: 'space-between' }}>
          <Muted style={{ flex: 1 }}>
            {[item.row.workspace, item.directions.steps.length > 1 ? room : [room, ...rest].join(' › ')].join(' › ')}
          </Muted>
          <Code>{item.row.code}</Code>
        </Line>
      }
      foot={
        here && (
          <>
            {/* AUD-4, FND-7 */}
            <Foot>
              <Btn busy={act.busy} color={colors.primary} onPress={() => did('found', t('Good. Saved that it’s in its place.'))}>
                {t('Found it')}
              </Btn>
              {item.inUseBy ? (
                <Btn kind="primary" busy={act.busy} onPress={() => did('put_back', t('Saved that it’s back.'))}>
                  {t('Put back')}
                </Btn>
              ) : (
                <Btn kind="primary" busy={act.busy} onPress={() => did('took', t('Saved that you have it.'))}>
                  {t('Took it')}
                </Btn>
              )}
            </Foot>
            <Btn
              kind="text"
              color={colors.alert}
              onPress={() =>
                void act.run(
                  async () => (await app.change('item.event', { id: item.id, type: 'not_here' }), router.push(`/item/${item.id}/missing`)),
                )
              }
            >
              {t('It’s not here')}
            </Btn>
          </>
        )
      }
    >
      <Directions item={item} edits={edits} />
      {item.row.status.kind !== 'in_place' && <StatusText status={item.row.status} />}
      <Outcome act={act} />
      {/* FND-6 */}
      {item.openLoans.length > 0 && (
        <Rows>
          {item.openLoans.map((l) => {
            const due = dueText(l.dueOn);
            return (
              <Row
                key={l.id}
                left={<Icon name="swap" />}
                title={
                  l.direction === 'lent'
                    ? l.out < item.quantity
                      ? t('{n} lent to {name}', { n: l.out, name: l.person.name })
                      : t('Lent to {name}', { name: l.person.name })
                    : t('Borrowed from {name}', { name: l.person.name })
                }
                lines={
                  <>
                    <Muted>{t('Since {date}', { date: dateText(l.startOn) })}</Muted>
                    <Txt size={14.5} w={700} color={due.overdue ? colors.alert : colors.ink}>
                      {due.text}
                    </Txt>
                  </>
                }
                onPress={() => router.navigate('/loans')}
              />
            );
          })}
        </Rows>
      )}
      {item.lastFound && (
        <Line wrap={false}>
          <Icon name="check" size={20} color={colors.primary} />
          <Muted style={{ flex: 1 }}>
            {t('{name} found it here, {when}', { name: item.lastFound.actor, when: dayText(item.lastFound.at, undefined, true) })}
          </Muted>
        </Line>
      )}
      {here && (
        <Foot>
          <Btn onPress={() => setOpen('move')}>{t('Move')}</Btn>
          {item.free > 0 && <Btn onPress={() => setOpen('lend')}>{t('Lend')}</Btn>}
        </Foot>
      )}
      <Comments on={{ itemId: item.id }} edits={edits} />
      {edits && <History id={item.id} />}
      <Details item={item} edits={edits} />
      {here && spaces.filter((s) => canEdit(s.role)).length > 1 && (
        <Btn to={{ pathname: '/transfer/new', params: { items: item.id, from: item.workspaceId } }}>{t('Send to another property')}</Btn>
      )}
      {here && (
        <Btn
          kind="danger"
          busy={act.busy}
          onPress={() =>
            void act.run(async () => {
              await app.change('item.delete', { ids: [item.id] });
              app.say(
                t('Deleted. You can restore it for {n} days.', { n: LIMITS.restoreDays }),
                () => void app.change('item.restore', { id: item.id }),
              );
              if (router.canGoBack()) router.back();
              else router.replace('/');
            })
          }
        >
          {t('Delete')}
        </Btn>
      )}
      {open === 'move' && <MoveItems items={[item]} workspaceId={item.workspaceId} onClose={() => setOpen(null)} />}
      {open === 'lend' && <LendSheet itemId={item.id} workspaceId={item.workspaceId} onClose={() => setOpen(null)} />}
    </Screen>
  );
}
/** A photo and one sentence for each step, with the target outlined. */ // FND-3, FND-4, FND-5
function Directions({ item, edits }: { item: Item; edits: boolean }) {
  const { steps } = item.directions;
  const [at, setAt] = useState(0);
  const [outline, setOutline] = useState<{ photoId: string; placeId: string; name: string } | null>(null);
  const act = useAction();
  const now = steps[Math.min(at, steps.length - 1)];
  if (!now) return <Empty>{t('It has no place yet, so there are no directions.')}</Empty>;
  return (
    <View style={{ gap: 14 }}>
      {now.photo ? (
        <Outlined photoId={now.photo.id} alt={now.words} marks={now.photo.points ? [{ id: now.placeId, points: now.photo.points }] : []} />
      ) : (
        <Empty
          action={
            edits && (
              <PhotoBtn
                label={t('Add a photo')}
                busy={act.busy}
                onPhotos={([uri]) =>
                  void act.run(async () => {
                    const photoId = await app.addPhoto(item.workspaceId, 'place', now.photoPlaceId, uri!);
                    if (now.photoPlaceId !== now.placeId) setOutline({ photoId, placeId: now.placeId, name: now.label });
                  })
                }
              />
            )
          }
        >
          {t('No photo for this step yet.')}
        </Empty>
      )}
      <Txt size={20} w={700} accessibilityLiveRegion="polite">
        {now.words}
      </Txt>
      {steps.length > 1 && (
        <View style={{ flexDirection: 'row', gap: 8 }} accessibilityLabel={t('Steps')}>
          {steps.map((s, i) => (
            <Pressable
              key={s.placeId}
              accessibilityRole="button"
              accessibilityState={{ selected: s === now }}
              aria-selected={s === now}
              onPress={() => setAt(i)}
              style={{
                flex: 1,
                minHeight: 50,
                borderRadius: 12,
                borderWidth: 2,
                borderColor: s === now ? colors.ink : colors.line,
                backgroundColor: s === now ? colors.highlight : colors.surface,
                alignItems: 'center',
                justifyContent: 'center',
                paddingHorizontal: 4,
              }}
            >
              <Txt w={700} size={14.5} center numberOfLines={1}>
                {i + 1}. {s.label}
              </Txt>
            </Pressable>
          ))}
        </View>
      )}
      <Outcome act={act} />
      {outline && <OutlineSheet {...outline} onClose={() => setOutline(null)} />}
    </View>
  );
}
// AUD-6, AUD-8: shown to owners and members, never editable.
function History({ id }: { id: string }) {
  const list = useRead('item.history', { id }).data ?? [];
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, 5);
  return (
    <Section title={t('Who has looked for it')}>
      <MaybeOld />
      <Rows>
        {shown.map((e) => (
          <Row
            key={e.id}
            title={e.actor}
            lines={
              <>
                <Txt size={15}>{e.itemId ? capitalized(didText(e.type)) : t('moved {place}, with this inside', { place: e.subject })}</Txt>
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
function Details({ item, edits }: { item: Item; edits: boolean }) {
  const act = useAction();
  const [big, setBig] = useState<string | null>(null);
  const facts: [string, string][] = [
    [t('Category'), item.category],
    [t('Quantity'), String(item.quantity)],
    [t('Color'), item.color],
    [t('Brand'), item.brand],
    [t('Tags'), item.tags.join(', ')],
    [t('Notes'), item.notes],
    [t('Serial number'), item.serial],
    [t('Bought on'), item.purchasedOn ? dateText(item.purchasedOn) : ''],
    [t('Value'), item.value === null ? '' : String(item.value)],
  ];
  return (
    <Section title={t('Details')}>
      <Line>
        {item.photos.map((p, i) => (
          <Pressable
            key={p.id}
            accessibilityRole="button"
            accessibilityLabel={t('See photo {n} of {item}', { n: i + 1, item: item.name })}
            onPress={() => setBig(p.id)}
          >
            <Tile photoId={p.id} name={item.name} size={92} />
          </Pressable>
        ))}
        {edits && item.photos.length < LIMITS.itemPhotos && (
          <PhotoBtn
            many
            small
            kind="quiet"
            busy={act.busy}
            label={item.photos.length ? t('Add photos') : t('Add a photo')}
            onPhotos={(uris) =>
              void act.run(async () => {
                for (const uri of uris) await app.addPhoto(item.workspaceId, 'item', item.id, uri);
              })
            }
          />
        )}
      </Line>
      <Outcome act={act} />
      <Card pad style={{ gap: 10 }}>
        {facts
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <Line key={k} wrap={false} style={{ alignItems: 'flex-start' }}>
              <Muted style={{ width: 110 }}>{k}</Muted>
              <Txt style={{ flex: 1 }}>{v}</Txt>
            </Line>
          ))}
      </Card>
      {/* LON-8 */}
      {item.loanHistory.length > 0 && (
        <Section title={t('Earlier loans')}>
          <Rows>
            {item.loanHistory.map((l) => (
              <Row
                key={l.id}
                title={
                  l.direction === 'lent' ? t('Lent to {name}', { name: l.person.name }) : t('Borrowed from {name}', { name: l.person.name })
                }
                lines={[t('{from} to {to}', { from: dateText(l.startOn), to: dayText(l.closedAt!, undefined, true) }), l.conditionBack]
                  .filter(Boolean)
                  .join(' · ')}
              />
            ))}
          </Rows>
        </Section>
      )}
      {big && (
        <Sheet title={item.name} onClose={() => setBig(null)}>
          <Outlined free photoId={big} alt={item.name} />
          {edits && (
            <Btn kind="danger" onPress={() => void act.run(async () => (await app.change('photo.delete', { id: big }), setBig(null)))}>
              {t('Delete photo')}
            </Btn>
          )}
        </Sheet>
      )}
    </Section>
  );
}

// --- Adding and editing ---
const blank = { name: '', category: '', color: '', brand: '', tags: '', notes: '', serial: '', value: '' };
type Values = typeof blank;
function ItemFields({
  f,
  more,
  date,
  setDate,
}: {
  f: ReturnType<typeof useForm<Values>>;
  more: boolean;
  date: string;
  setDate: (d: string) => void;
}) {
  const [open, setOpen] = useState(more);
  return (
    <>
      <SuggestField label={t('Category')} options={CATEGORIES.map((c) => t(c))} {...f.bind('category')} />
      {open ? (
        <>
          <Field label={t('Color')} {...f.bind('color')} />
          <Field label={t('Brand')} {...f.bind('brand')} />
          <Field label={t('Tags')} hint={t('Separate them with commas.')} autoCapitalize="none" {...f.bind('tags')} />
          <Field label={t('Notes')} multiline {...f.bind('notes')} />
          <Field label={t('Serial number')} autoCapitalize="characters" autoCorrect={false} {...f.bind('serial')} />
          <DateField clear label={t('Bought on')} value={date} onChange={setDate} />
          <Field label={t('Value')} keyboardType="decimal-pad" {...f.bind('value')} />
        </>
      ) : (
        <Btn kind="text" onPress={() => setOpen(true)}>
          {t('More details')}
        </Btn>
      )}
    </>
  );
}
const pick = <T extends object, K extends keyof T>(from: T, keys: K[]) => Object.fromEntries(keys.map((k) => [k, from[k]])) as Pick<T, K>;
const toArgs = (v: Values, quantity: number, purchasedOn: string) => ({
  category: v.category,
  color: v.color,
  brand: v.brand,
  notes: v.notes,
  serial: v.serial,
  purchasedOn,
  quantity,
  tags: [
    ...new Set(
      v.tags
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ],
  // Some keyboards only offer a comma.
  value: v.value.trim() === '' ? null : Number(v.value.replace(',', '.')),
});
export function EditItem() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useRead('item.get', { id }).data;
  return item ? <EditForm item={item} /> : null;
}
function EditForm({ item }: { item: Item }) {
  const router = useRouter();
  const f = useForm<Values>({
    name: item.name,
    category: item.category,
    color: item.color,
    brand: item.brand,
    tags: item.tags.join(', '),
    notes: item.notes,
    serial: item.serial,
    value: item.value === null ? '' : String(item.value),
  });
  const [quantity, setQuantity] = useState(item.quantity);
  const [date, setDate] = useState(item.purchasedOn);
  const act = useAction();
  return (
    <Screen
      title={t('Edit {item}', { item: item.name })}
      foot={
        <Btn
          kind="primary"
          busy={act.busy}
          onPress={() =>
            void act.run(async () => {
              const next = { name: f.values.name.trim(), ...toArgs(f.values, quantity, date) };
              // Only what this person changed is sent, so others' edits to the rest stay.
              const changed = Object.fromEntries(
                Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(item[k as keyof Item])),
              );
              if (Object.keys(changed).length) await app.change('item.edit', { id: item.id, ...changed });
              router.back();
            })
          }
        >
          {t('Save')}
        </Btn>
      }
    >
      <Field label={t('Name')} maxLength={LIMITS.name} {...f.bind('name')} />
      <Stepper label={t('Quantity')} value={quantity} onChange={setQuantity} />
      <ItemFields more f={f} date={date} setDate={setDate} />
      <Outcome act={act} />
    </Screen>
  );
}
/** One new item, with or without photos. */ // ITM-2, ITM-5, ITM-6, ITM-7
export function AddOne() {
  const p = useLocalSearchParams<{ name?: string; place?: string; photo?: string }>();
  const { space, edits } = useSpace();
  const router = useRouter();
  const given = useRead('place.get', { id: p.place ?? '' }, !!p.place).data;
  const [place, setPlace] = useState<Picked | null>(() =>
    given && given.workspaceId === space.id ? { id: given.id, name: given.name, path: given.path } : null,
  );
  const f = useForm<Values>({ ...blank, name: p.name ?? '' });
  const [quantity, setQuantity] = useState(1);
  const [date, setDate] = useState('');
  const [photos, setPhotos] = useState<string[]>(p.photo ? [p.photo] : []);
  const [round, setRound] = useState(0);
  const act = useAction();
  const ai = useAi('items');
  const look = useAction();
  const [suggested, setSuggested] = useState<'' | 'yes' | 'nothing'>('');
  const keywords = useRef('');
  /** Fills in what the person hasn't typed. Nothing is saved until they press Save. */ // ITM-1
  const suggest = (uri: string) =>
    void look.run(async () => {
      if (!ai.on || !(await ai.allow())) return;
      const found = await app.askAbout(space.id, uri);
      setSuggested(found ? 'yes' : 'nothing');
      if (!found) return;
      keywords.current = found.keywords;
      const from: Partial<Values> = { ...pick(found, ['name', 'category', 'color', 'brand']), tags: found.tags.join(', ') };
      f.fill(from, blank);
      setQuantity((n) => (n === 1 ? found.quantity : n));
    });
  const changePhotos = (uris: string[]) => {
    if (!photos.length && uris[0]) suggest(uris[0]);
    setPhotos(uris);
  };
  const first = useRef(p.photo);
  useEffect(() => {
    if (first.current) suggest(first.current);
    first.current = undefined;
    // Only the photo this screen was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const name = f.values.name.trim();
  const twin = useRead('item.similar', { workspaceId: space.id, name }, name.length > 2).data;
  const save = (next: boolean) =>
    void act.run(async () => {
      const id = newId();
      await app.change('item.add', {
        id,
        workspaceId: space.id,
        name,
        placeId: place?.id ?? null,
        ...toArgs(f.values, quantity, date),
        keywords: keywords.current,
      });
      for (const uri of photos) await app.addPhoto(space.id, 'item', id, uri);
      app.say(t('{item} was added.', { item: name }));
      if (!next) return router.replace(`/item/${id}`);
      f.set(blank);
      setQuantity(1);
      setDate('');
      setPhotos([]);
      setSuggested('');
      keywords.current = '';
      setRound(round + 1);
    });
  if (!edits)
    return (
      <Screen title={t('New item')}>
        <Empty>{t('You can look at {name}, but not add to it.', { name: space.name })}</Empty>
      </Screen>
    );
  return (
    <Screen
      title={t('New item')}
      foot={
        <Foot>
          <Btn busy={act.busy} onPress={() => save(true)}>
            {t('Save, add next')}
          </Btn>
          <Btn kind="primary" busy={act.busy} onPress={() => save(false)}>
            {t('Save item')}
          </Btn>
        </Foot>
      }
    >
      <PhotoStrip uris={photos} onChange={changePhotos} />
      {(look.busy && !ai.asking) || suggested ? (
        <Muted accessibilityLiveRegion="polite">
          {look.busy
            ? t('Looking at your photo…')
            : suggested === 'yes'
              ? t('Suggested from your photo. Please check it.')
              : t('We couldn’t tell what this is. Please type its name.')}
        </Muted>
      ) : null}
      <Outcome act={look} />
      {ai.question}
      <Field label={t('Name')} maxLength={LIMITS.name} {...f.bind('name')} />
      {/* ITM-8 */}
      {twin && (
        <Note>
          <Txt>{t('You already have {n} × {item} in {place}.', { n: twin.quantity, item: twin.name, place: twin.place })}</Txt>
          <Btn small to={`/item/${twin.id}`}>
            {t('Open it')}
          </Btn>
        </Note>
      )}
      <Stepper label={t('Quantity')} value={quantity} onChange={setQuantity} />
      <PlaceField label={t('Where does it go?')} workspaceId={space.id} value={place} onChange={setPlace} none={t('Unsorted')} />
      <ItemFields key={round} more={false} f={f} date={date} setDate={setDate} />
      <Outcome act={act} />
    </Screen>
  );
}

/** Who looked last, what else is known, and what to do now. */ // AUD-2, AUD-3, FND-7
export function ItemMissing() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const m = useRead('item.missing', { id }).data;
  const act = useAction();
  const router = useRouter();
  const [move, setMove] = useState(false);
  const [asked, setAsked] = useState(false);
  if (!m) return null;
  const { row, lastLooker: last } = m;
  const missing = row.status.kind === 'missing';
  return (
    <Screen
      title={t('{item} is not in {place}', { item: row.name, place: m.placeName })}
      foot={
        <Foot>
          <Btn
            kind="quiet"
            busy={act.busy}
            disabled={missing}
            onPress={() =>
              void act.run(async () => {
                await app.change('item.event', { id, type: 'missing' });
                app.say(t('Marked missing. You’ll be told when someone finds it.'));
                router.back();
              })
            }
          >
            {missing ? t('Marked missing') : t('Mark missing')}
          </Btn>
          <Btn color={colors.primary} onPress={() => setMove(true)}>
            {t('Found it elsewhere')}
          </Btn>
        </Foot>
      }
    >
      <MaybeOld />
      {last ? (
        <View style={{ backgroundColor: colors.ink, borderRadius: 18, padding: 20, gap: 14 }}>
          <Line wrap={false} gap={14}>
            <View
              style={{
                width: 54,
                height: 54,
                borderRadius: 27,
                backgroundColor: colors.highlight,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Txt w={800} size={22}>
                {last.name[0]?.toUpperCase()}
              </Txt>
            </View>
            <View style={{ flex: 1 }}>
              <Txt size={14.5} color="#C9D4CF">
                {t('Last person to look for it')}
              </Txt>
              <H2 size={25} color="#fff">
                {last.name}
              </H2>
              <Txt w={700} color="#fff">
                {fullWhenText(last.at)}
              </Txt>
            </View>
          </Line>
          <Txt color="#fff">{lastLookSentence(last.name, last.did, row.name)}</Txt>
          {/* AUD-10 */}
          {m.asked ? (
            <Txt w={700} color="#fff">
              {m.asked.answer === 'yes'
                ? t('{name} answered: yes, I have it.', { name: m.asked.fromName ?? '' })
                : t('{name} answered: no.', { name: m.asked.fromName ?? '' })}
            </Txt>
          ) : asked ? (
            <Txt w={700} color="#fff" accessibilityLiveRegion="polite">
              {t('Asked. The question is in {name}’s app now.', { name: last.name })}
            </Txt>
          ) : (
            last.stillMember && (
              <Btn
                kind="highlight"
                busy={act.busy}
                onPress={() =>
                  void act.run(async () => (await app.change('ask.send', { itemId: id, userId: last.userId }), setAsked(true)))
                }
              >
                {t('Ask {name} “Do you have this?”', { name: last.name })}
              </Btn>
            )
          )}
        </View>
      ) : (
        <Empty>{t('Nobody else has looked for this.')}</Empty>
      )}
      <Section title={t('What else we know')}>
        <Rows>
          {m.lastFound && (
            <Row
              left={<Icon name="check" color={colors.primary} />}
              title={t('{name} found it here', { name: m.lastFound.name })}
              lines={whenText(m.lastFound.at)}
            />
          )}
          {m.lastMoved && (
            <Row
              left={<Icon name="truck" color={colors.primary} />}
              title={
                m.lastMoved.type === 'added'
                  ? t('{name} added it here', { name: m.lastMoved.name })
                  : t('{name} moved it here', { name: m.lastMoved.name })
              }
              lines={[
                capitalized(dayText(m.lastMoved.at, undefined, true)),
                m.lastMoved.from && t('from {place}', { place: m.lastMoved.from }),
              ]
                .filter(Boolean)
                .join(', ')}
            />
          )}
          {m.openLoan ? (
            <Row
              left={<Icon name="swap" color={colors.primary} />}
              title={t('Lent to {name}', { name: m.openLoan.person.name })}
              lines={dueText(m.openLoan.dueOn).text}
            />
          ) : row.transferId ? (
            <Row left={<Icon name="truck" color={colors.primary} />} title={row.status.text} />
          ) : (
            <Row
              left={<Icon name="swap" color={colors.primary} />}
              title={t('Not lent or in transit')}
              lines={t('No open loan or transfer')}
            />
          )}
        </Rows>
      </Section>
      {m.oldPlaces[0] && (
        <Note>
          <Line wrap={false}>
            <View style={{ flex: 1 }}>
              <Txt w={700}>{t('Try its old place next.')}</Txt>
              <Txt size={15}>{m.oldPlaces[0].path}</Txt>
            </View>
            <Btn kind="primary" small to={`/place/${m.oldPlaces[0].id}`}>
              {t('Show me')}
            </Btn>
          </Line>
        </Note>
      )}
      {m.oldPlaces.length > 1 && (
        <Section title={t('It has also been in:')}>
          <Rows>
            {m.oldPlaces.slice(1).map((p) => (
              <Row key={p.id} title={p.path} onPress={() => router.push(`/place/${p.id}`)} />
            ))}
          </Rows>
        </Section>
      )}
      <Outcome act={act} />
      {move && <MoveItems items={[row]} workspaceId={row.workspaceId} onClose={() => setMove(false)} onDone={() => router.back()} />}
    </Screen>
  );
}
