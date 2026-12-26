import { LIMITS, colors, isoDay, roleSentence, t, type ItemRow, type PlaceRow } from '@wims/core';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, Linking, Pressable, View } from 'react-native';
import { newId } from './ids';
import { pickContact } from './platform/contacts';
import { labelPlace, Scanner } from './scanner';
import { app, useAction, useApp, useRead, useSpace } from './state';
import {
  Btn,
  Check,
  DateField,
  Dot,
  Empty,
  Field,
  Foot,
  Icon,
  IconBtn,
  Line,
  Muted,
  Note,
  Outcome,
  Outlined,
  Row,
  Rows,
  Search,
  Section,
  Sheet,
  StatusText,
  Stepper,
  Tile,
  Txt,
  useForm,
} from './ui';

// --- Lists ---
/** One thing in a list: picture, workspace, path and status in words. */ // FND-2
export function ItemLine({ row, showSpace }: { row: ItemRow; showSpace?: boolean }) {
  const router = useRouter();
  const status = row.status.kind !== 'in_place' && row.status.kind !== 'unsorted';
  return (
    <Row
      left={<Tile photoId={row.photoId} name={row.name} category={row.category} />}
      title={row.quantity > 1 ? `${row.name} ×${row.quantity}` : row.name}
      lines={
        <>
          {showSpace ? (
            <Line gap={6}>
              <Dot color={row.workspaceColor} size={11} />
              <Muted style={{ flexShrink: 1 }}>
                {row.workspace} › {row.path}
              </Muted>
            </Line>
          ) : (
            <Muted>{row.path}</Muted>
          )}
          {status && <StatusText status={row.status} />}
        </>
      }
      onPress={() => router.push(`/item/${row.id}`)}
    />
  );
}
export function PlaceLine({ row, showSpace }: { row: PlaceRow; showSpace?: boolean }) {
  const router = useRouter();
  return (
    <Row
      left={<Tile photoId={row.photoId} name={row.name} icon={row.type === 'container' ? 'box' : 'home'} />}
      title={row.name}
      lines={[showSpace ? row.workspace : '', row.parentPath || t('Place')].filter(Boolean).join(' › ')}
      onPress={() => router.push(`/place/${row.id}`)}
    />
  );
}

// --- Top of the main screens ---
/** Shows where you are, and changes it in two taps. */ // WS-2
export function TopBar() {
  const { space, spaces, me } = useSpace();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <Line wrap={false} style={{ justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 10 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Switch workspace. Now in {name}', { name: space.name })}
        onPress={() => setOpen(true)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          borderWidth: 1,
          borderColor: colors.line,
          backgroundColor: colors.surface,
          borderRadius: 14,
          paddingHorizontal: 14,
          minHeight: 46,
          flexShrink: 1,
        }}
      >
        <Dot color={space.color} />
        <Txt w={600} numberOfLines={1} style={{ flexShrink: 1 }}>
          {space.name}
        </Txt>
        <Icon name="updown" size={18} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Your account, {name}', { name: me.name })}
        onPress={() => router.push('/account')}
        style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}
      >
        <Txt w={700} color="#fff" size={17}>
          {me.name[0]?.toUpperCase()}
        </Txt>
      </Pressable>
      {open && (
        <Sheet title={t('Switch workspace')} onClose={() => setOpen(false)}>
          {spaces.map((s) => (
            <Pressable
              key={s.id}
              accessibilityRole="button"
              accessibilityLabel={`${s.name}. ${roleSentence(s.role)}`}
              accessibilityState={{ selected: s.id === space.id }}
              onPress={() => {
                app.switchTo(s.id);
                setOpen(false);
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 14,
                borderWidth: 2,
                borderColor: s.id === space.id ? colors.primary : colors.line,
                borderRadius: 14,
                paddingHorizontal: 16,
                paddingVertical: 12,
              }}
            >
              <Dot color={s.color} size={16} />
              <View style={{ flex: 1 }}>
                <Txt w={700} size={17}>
                  {s.name}
                </Txt>
                <Muted>{roleSentence(s.role)}</Muted>
              </View>
            </Pressable>
          ))}
          <Btn
            kind="text"
            onPress={() => {
              setOpen(false);
              router.push('/workspace/new');
            }}
          >
            {t('Add a workspace')}
          </Btn>
          <Btn kind="quiet" onPress={() => setOpen(false)}>
            {t('Close')}
          </Btn>
        </Sheet>
      )}
    </Line>
  );
}
/** Says when changes are waiting, and when the server needs attention. */ // NET-8
export function OfflineBar() {
  const a = useApp();
  if (!a.store || (!a.problem && !a.signedOut)) return null;
  const waiting = a.store.waiting();
  const text =
    a.problem === 'offline'
      ? t('Offline. Changes will be sent later.')
      : a.problem === 'unauthorized' || a.signedOut
        ? t('You were signed out. Sign in again to send your changes.')
        : t('The server had a problem. Changes will be sent later.');
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: colors.ink, paddingHorizontal: 20, paddingVertical: 9 }}>
      <Txt size={14.5} w={600} color="#fff" center>
        {text}
        {waiting > 0 && ` ${waiting === 1 ? t('1 waiting.') : t('{n} waiting.', { n: waiting })}`}
      </Txt>
    </View>
  );
}

// --- Fields ---
/** One choice from a list that opens over the form. */
export function Select<V extends string>(p: {
  label: string;
  value: V | '';
  options: { value: V; label: string; hint?: string }[];
  onChange: (v: V) => void;
  none?: string;
  bare?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const now = p.options.find((o) => o.value === p.value)?.label ?? p.none ?? '';
  return (
    <View style={{ gap: 6 }}>
      {!p.bare && (
        <Txt size={15} w={600}>
          {p.label}
        </Txt>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${p.label}: ${now}`}
        onPress={() => setOpen(true)}
        style={{
          minHeight: 50,
          borderWidth: 1.5,
          borderColor: colors.lineInput,
          borderRadius: 13,
          paddingHorizontal: 14,
          backgroundColor: colors.surface,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <Txt style={{ flexShrink: 1 }}>{now}</Txt>
        <Icon name="updown" size={18} />
      </Pressable>
      {open && (
        <Sheet title={p.label} onClose={() => setOpen(false)}>
          <Rows>
            {p.options.map((o) => (
              <Row
                key={o.value}
                title={o.label}
                lines={o.hint}
                arrow={false}
                right={o.value === p.value ? <Icon name="check" color={colors.primary} /> : null}
                onPress={() => {
                  p.onChange(o.value);
                  setOpen(false);
                }}
              />
            ))}
          </Rows>
        </Sheet>
      )}
    </View>
  );
}
/** Free text, with the usual answers one tap away. */
export const SuggestField = ({
  options,
  value,
  onChangeText,
  label,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  options: string[];
}) => {
  const near = options.filter(
    (o) => o.toLowerCase() !== value.toLowerCase() && (!value || o.toLowerCase().startsWith(value.toLowerCase())),
  );
  return (
    <View style={{ gap: 8 }}>
      <Field label={label} value={value} onChangeText={onChangeText} />
      {near.length > 0 && (
        <Line gap={8}>
          {near.slice(0, 5).map((o) => (
            <Chip key={o} label={o} onPress={() => onChangeText(o)} />
          ))}
        </Line>
      )}
    </View>
  );
};
export const Chip = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <Pressable
    accessibilityRole="button"
    onPress={onPress}
    hitSlop={4}
    style={{ backgroundColor: colors.tint, borderRadius: 20, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center' }}
  >
    <Txt size={14.5} w={600}>
      {label}
    </Txt>
  </Pressable>
);
/** Takes pictures or picks saved ones. */ // ITM-5
export function PhotoBtn(p: {
  label: string;
  many?: boolean;
  busy?: boolean;
  kind?: 'primary' | 'outline' | 'quiet';
  small?: boolean;
  onPhotos: (uris: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [refused, setRefused] = useState(false);
  const take = async () => {
    setRefused(false);
    if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) return setRefused(true);
    done(await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9, exif: false }));
  };
  const choose = async () =>
    done(
      await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: !!p.many,
        selectionLimit: p.many ? 10 : 1,
        quality: 1,
        exif: false,
      }),
    );
  const done = (r: ImagePicker.ImagePickerResult) => {
    if (r.canceled) return;
    setOpen(false);
    p.onPhotos(r.assets.map((a) => a.uri));
  };
  return (
    <>
      <Btn icon="camera" kind={p.kind} busy={p.busy} small={p.small} onPress={() => setOpen(true)}>
        {p.label}
      </Btn>
      {open && (
        <Sheet title={p.label} onClose={() => setOpen(false)}>
          <Btn kind="primary" icon="camera" onPress={() => void take()}>
            {t('Take a photo')}
          </Btn>
          <Btn onPress={() => void choose()}>{p.many ? t('Choose from your photos') : t('Choose a saved photo')}</Btn>
          {refused && <NoCamera />}
        </Sheet>
      )}
    </>
  );
}
export const NoCamera = () => (
  <Note>
    <Txt>{t('The camera is turned off for this app. You can turn it on in your phone’s settings.')}</Txt>
    <Btn onPress={() => void Linking.openSettings()}>{t('Open settings')}</Btn>
  </Note>
);
/** Photos that aren't saved yet, each with a button to take it out. */
export const PhotoStrip = ({ uris, onChange, label }: { uris: string[]; onChange: (uris: string[]) => void; label?: string }) => (
  <Line>
    {uris.map((uri, i) => (
      <View key={uri}>
        <Image
          source={{ uri }}
          accessible
          accessibilityLabel={t('Photo {n}', { n: i + 1 })}
          alt={t('Photo {n}', { n: i + 1 })}
          style={{ width: 92, height: 92, borderRadius: 14 }}
        />
        <View style={{ position: 'absolute', right: -6, top: -6, backgroundColor: colors.surface, borderRadius: 22 }}>
          <IconBtn icon="x" label={t('Remove photo {n}', { n: i + 1 })} onPress={() => onChange(uris.filter((x) => x !== uri))} />
        </View>
      </View>
    ))}
    <PhotoBtn
      many
      small
      kind="quiet"
      label={label ?? (uris.length ? t('Add another photo') : t('Add a photo'))}
      onPhotos={(x) => onChange([...uris, ...x].slice(0, LIMITS.itemPhotos))}
    />
  </Line>
);

// --- Places ---
export type Picked = { id: string | null; name: string; path: string };
/** Choose a place from recent ones, by searching, by browsing, on a photo, or by scanning its label. */ // ITM-3, LOC-4, LOC-7
export function PlacePicker(p: {
  workspaceId: string;
  title: string;
  onPick: (place: Picked) => void;
  onClose: () => void;
  none?: string;
  without?: string;
}) {
  const [at, setAt] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const places = useRead('place.tree', { workspaceId: p.workspaceId }).data?.places ?? [];
  const recent = useRead('place.recent', { workspaceId: p.workspaceId }).data ?? [];
  const here = useRead('place.get', { id: at ?? '' }, !!at).data;
  const found = useRead('search', { q, workspaceId: p.workspaceId }, q.trim().length > 0).data;
  const [scan, setScan] = useState(false);
  const blocked = new Set<string>();
  for (const x of places) if (x.id === p.without || (x.parentId && blocked.has(x.parentId))) blocked.add(x.id);
  const ok = (id: string) => !blocked.has(id);
  const byId = (id: string | null) => places.find((y) => y.id === id);
  const pathOf = (id: string): string => {
    const x = byId(id);
    return x ? (x.parentId ? `${pathOf(x.parentId)} › ${x.name}` : x.name) : '';
  };
  const pick = (id: string, name: string) => p.onPick({ id, name, path: pathOf(id) });
  const chain: typeof places = [];
  for (let x = byId(at); x; x = byId(x.parentId)) chain.unshift(x);
  const kids = places.filter((x) => x.parentId === at && ok(x.id));
  const photo = here?.photos.find((f) => here.outlines.some((o) => o.photoId === f.id));
  const matches = found?.places.filter((x) => ok(x.id)) ?? [];
  return (
    <Sheet title={p.title} onClose={p.onClose}>
      <Search label={t('Search places')} placeholder={t('Search places')} value={q} onChangeText={setQ} />
      {q.trim() ? (
        matches.length ? (
          <Rows>
            {matches.map((x) => (
              <Row key={x.id} title={x.name} lines={x.parentPath} arrow={false} onPress={() => pick(x.id, x.name)} />
            ))}
          </Rows>
        ) : (
          <Empty>{t('No place matches that.')}</Empty>
        )
      ) : (
        <>
          {at ? (
            <Line gap={2}>
              <Btn kind="text" small onPress={() => setAt(null)}>
                {t('All places')}
              </Btn>
              {chain.map((x) => (
                <Line key={x.id} gap={2}>
                  <Muted>›</Muted>
                  <Btn kind="text" small onPress={() => setAt(x.id)}>
                    {x.name}
                  </Btn>
                </Line>
              ))}
            </Line>
          ) : (
            <>
              <Btn icon="qr" onPress={() => setScan(true)}>
                {t('Scan a label')}
              </Btn>
              {recent.some((x) => ok(x.id)) && (
                <Section title={t('Used recently')}>
                  <Line gap={8}>
                    {recent
                      .filter((x) => ok(x.id))
                      .map((x) => (
                        <Chip key={x.id} label={x.path} onPress={() => pick(x.id, x.name)} />
                      ))}
                  </Line>
                </Section>
              )}
            </>
          )}
          {photo && here && (
            <Outlined
              photoId={photo.id}
              alt={t('Photo of {place}', { place: here.name })}
              marks={here.outlines
                .filter((o) => o.photoId === photo.id && ok(o.placeId))
                .map((o, i) => ({
                  id: o.placeId,
                  points: o.points,
                  n: i + 1,
                  label: here.children.find((c) => c.id === o.placeId)?.name ?? '',
                }))}
              onPick={setAt}
            />
          )}
          {kids.length > 0 ? (
            <Section title={at ? t('Inside') : t('All places')}>
              <Rows>
                {kids.map((x) => (
                  <Line key={x.id} wrap={false} gap={0} style={{ paddingRight: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Row title={x.name} lines={x.code} arrow={false} onPress={() => pick(x.id, x.name)} />
                    </View>
                    {places.some((y) => y.parentId === x.id && ok(y.id)) && (
                      <Btn kind="quiet" small label={t('Look inside {place}', { place: x.name })} onPress={() => setAt(x.id)}>
                        {t('Look inside')}
                      </Btn>
                    )}
                  </Line>
                ))}
              </Rows>
            </Section>
          ) : (
            !at && <Empty>{t('There are no places yet. Add a room first.')}</Empty>
          )}
          {at && (
            <Btn kind="primary" onPress={() => pick(at, chain.at(-1)!.name)}>
              {t('Choose {place}', { place: chain.at(-1)!.name })}
            </Btn>
          )}
          {!at && p.none && <Btn onPress={() => p.onPick({ id: null, name: p.none!, path: p.none! })}>{p.none}</Btn>}
        </>
      )}
      {scan && (
        <Scanner
          title={t('Scan a label')}
          hint={t('Point the camera at the square code on the label.')}
          onClose={() => setScan(false)}
          onCode={(text) => {
            const x = byId(labelPlace(text));
            if (!x || !ok(x.id)) return t('That code isn’t a place you can choose here.');
            setScan(false);
            pick(x.id, x.name);
          }}
        />
      )}
    </Sheet>
  );
}
export function PlaceField(p: { label: string; workspaceId: string; value: Picked | null; onChange: (v: Picked) => void; none?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt size={15} w={600}>
        {p.label}
      </Txt>
      <Rows>
        <Row
          left={<Tile name="" icon="home" />}
          title={p.value?.id ? p.value.name : (p.none ?? t('Not chosen yet'))}
          lines={p.value?.id && p.value.path !== p.value.name ? p.value.path : ''}
          right={
            <Btn kind="quiet" small label={p.value?.id ? t('Change place') : t('Choose place')} onPress={() => setOpen(true)}>
              {p.value?.id ? t('Change') : t('Choose')}
            </Btn>
          }
        />
      </Rows>
      {open && (
        <PlacePicker
          workspaceId={p.workspaceId}
          title={p.label}
          none={p.none}
          onClose={() => setOpen(false)}
          onPick={(v) => {
            p.onChange(v);
            setOpen(false);
          }}
        />
      )}
    </View>
  );
}

// --- Items ---
export function ChooseItem(p: {
  workspaceId: string;
  title: string;
  onPick: (i: { id: string; name: string }) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const items = useRead('item.list', { workspaceId: p.workspaceId, q, limit: 30 }).data?.items ?? [];
  return (
    <Sheet title={p.title} onClose={p.onClose}>
      <Search label={t('Search items')} placeholder={t('Search items')} value={q} onChangeText={setQ} />
      {items.length ? (
        <Rows>
          {items.map((i) => (
            <Row
              key={i.id}
              left={<Tile photoId={i.photoId} name={i.name} category={i.category} />}
              title={i.name}
              lines={i.path}
              arrow={false}
              onPress={() => p.onPick(i)}
            />
          ))}
        </Rows>
      ) : (
        <Empty>{t('Nothing matches.')}</Empty>
      )}
    </Sheet>
  );
}
/** One item or many to another place here. */ // MOV-1
export function MoveItems(p: {
  items: { id: string; name: string; placeId: string | null }[];
  workspaceId: string;
  onClose: () => void;
  onDone?: () => void;
}) {
  const act = useAction();
  if (act.error)
    return (
      <Sheet title={t('Move')} onClose={p.onClose}>
        <Outcome act={act} />
      </Sheet>
    );
  return (
    <PlacePicker
      workspaceId={p.workspaceId}
      title={
        p.items.length === 1
          ? t('Where is {item} going?', { item: p.items[0]!.name })
          : t('Where are {n} items going?', { n: p.items.length })
      }
      none={t('Unsorted')}
      onClose={p.onClose}
      onPick={(place) =>
        void act.run(async () => {
          await app.change('item.move', {
            ids: p.items.map((i) => i.id),
            placeId: place.id,
            from: Object.fromEntries(p.items.map((i) => [i.id, i.placeId])),
          });
          p.onClose();
          p.onDone?.();
          app.say(t('Moved to {place}.', { place: place.name }));
        })
      }
    />
  );
}

// --- Lending ---
type Who = { id: string; name?: string; phone?: string; email?: string };
/** A saved person, or a new one, typed or picked from the phone's contacts. */ // LON-3
function usePersonField(workspaceId: string, label: string) {
  const known = useRead('person.list', { workspaceId }).data ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const [id] = useState(newId);
  const f = useForm({ name: '', phone: '', email: '' });
  const value = chosen ?? known[0]?.id ?? 'new';
  const field = (
    <>
      {known.length > 0 && (
        <Select
          label={label}
          value={value}
          onChange={setChosen}
          options={[...known.map((p) => ({ value: p.id, label: p.name })), { value: 'new', label: t('Someone new') }]}
        />
      )}
      {value === 'new' && (
        <>
          <Field label={known.length ? t('Name') : label} maxLength={LIMITS.name} autoComplete="off" {...f.bind('name')} />
          <Btn
            icon="user"
            kind="quiet"
            small
            onPress={() =>
              void pickContact().then(
                (c) => c && f.set(c),
                () => app.say(t('Contacts can’t be opened.')),
              )
            }
          >
            {t('Pick from contacts')}
          </Btn>
          <Field label={t('Phone (optional)')} keyboardType="phone-pad" autoComplete="off" {...f.bind('phone')} />
          <Field label={t('Email (optional)')} keyboardType="email-address" autoCapitalize="none" autoComplete="off" {...f.bind('email')} />
        </>
      )}
    </>
  );
  return { field, person: (): Who => (value === 'new' ? { id, ...f.values } : { id: value }) };
}
export const daysBefore = (extra?: number) =>
  [...new Set([0, 1, 3, 7, ...(extra === undefined ? [] : [extra])])]
    .sort((a, b) => a - b)
    .map((n) => ({ value: String(n), label: n === 0 ? t('On the day') : n === 1 ? t('1 day before') : t('{n} days before', { n }) }));
function useTerms() {
  const f = useForm({ startOn: isoDay(), dueOn: '', condition: '', note: '', daysBefore: '1' });
  const [remind, setRemind] = useState(true);
  const [photos, setPhotos] = useState<string[]>([]);
  const v = f.values;
  const fields = (
    <>
      <DateField label={t('Since')} value={v.startOn} onChange={(startOn) => f.set({ startOn })} />
      <DateField clear label={t('Due back (optional)')} value={v.dueOn} min={v.startOn} onChange={(dueOn) => f.set({ dueOn })} />
      {/* LON-7 */}
      {v.dueOn ? <Check label={t('Remind me on my phone')} checked={remind} onChange={setRemind} /> : null}
      {v.dueOn && remind ? (
        <Select label={t('First reminder')} value={v.daysBefore} options={daysBefore()} onChange={(d) => f.set({ daysBefore: d })} />
      ) : null}
      <Field label={t('Condition (optional)')} placeholder={t('Small scratch on the side')} {...f.bind('condition')} />
      <PhotoStrip uris={photos} onChange={setPhotos} label={t('Add a photo of its condition')} />
      <Field label={t('Note (optional)')} multiline {...f.bind('note')} />
    </>
  );
  const terms = () => ({
    startOn: v.startOn,
    dueOn: v.dueOn || null,
    condition: v.condition,
    note: v.note,
    remind: { on: remind, daysBefore: Number(v.daysBefore) },
  });
  return { fields, terms, photos };
}
// LON-1, LON-11
export function LendSheet({ workspaceId, itemId, onClose }: { workspaceId: string; itemId: string; onClose: () => void }) {
  const item = useRead('item.get', { id: itemId }).data;
  const who = usePersonField(workspaceId, t('Who is borrowing it?'));
  const terms = useTerms();
  const [quantity, setQuantity] = useState(1);
  const act = useAction();
  if (!item) return null;
  return (
    <Sheet title={t('Lend {item}', { item: item.name })} onClose={onClose}>
      {who.field}
      {item.free > 1 && <Stepper label={t('How many')} value={quantity} max={item.free} onChange={setQuantity} />}
      {terms.fields}
      <Outcome act={act} yes={t('Lend it anyway')} />
      <Foot>
        <Btn kind="quiet" onPress={onClose}>
          {t('Cancel')}
        </Btn>
        <Btn
          kind="primary"
          busy={act.busy}
          onPress={() =>
            void act.run(async (confirmBorrowed) => {
              const id = newId();
              await app.change('loan.lend', { id, itemId, person: who.person(), quantity, confirmBorrowed, ...terms.terms() });
              for (const uri of terms.photos) await app.addPhoto(workspaceId, 'loan', id, uri);
              onClose();
              app.say(t('Lent.'));
            })
          }
        >
          {t('Lend it')}
        </Btn>
      </Foot>
    </Sheet>
  );
}
// LON-2
export function BorrowSheet({ workspaceId, onClose }: { workspaceId: string; onClose: () => void }) {
  const who = usePersonField(workspaceId, t('Who does it belong to?'));
  const terms = useTerms();
  const f = useForm({ name: '' });
  const [quantity, setQuantity] = useState(1);
  const [place, setPlace] = useState<Picked | null>(null);
  const act = useAction();
  return (
    <Sheet title={t('Borrow something')} onClose={onClose}>
      <Field label={t('What did you borrow?')} maxLength={LIMITS.name} {...f.bind('name')} />
      {who.field}
      <Stepper label={t('How many')} value={quantity} onChange={setQuantity} />
      <PlaceField label={t('Where will you keep it?')} workspaceId={workspaceId} value={place} onChange={setPlace} none={t('Unsorted')} />
      {terms.fields}
      <Outcome act={act} />
      <Foot>
        <Btn kind="quiet" onPress={onClose}>
          {t('Cancel')}
        </Btn>
        <Btn
          kind="primary"
          busy={act.busy}
          onPress={() =>
            void act.run(async () => {
              const id = newId();
              await app.change('loan.borrow', {
                id,
                workspaceId,
                item: { id: newId(), name: f.values.name, placeId: place?.id ?? null, quantity },
                person: who.person(),
                ...terms.terms(),
              });
              for (const uri of terms.photos) await app.addPhoto(workspaceId, 'loan', id, uri);
              onClose();
              app.say(t('Saved. It shows up in search with the owner’s name.'));
            })
          }
        >
          {t('Save')}
        </Btn>
      </Foot>
    </Sheet>
  );
}
