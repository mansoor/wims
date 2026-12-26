import { capitalized, colors, dateText, dayText, dueText, reminderMessage, t, type LoanRow } from '@wims/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, Share, View } from 'react-native';
import { BorrowSheet, Chip, ChooseItem, LendSheet, PhotoStrip, PlaceField, Select, TopBar, daysBefore, type Picked } from '../parts';
import { app, canEdit, useAction, useRead, useSpace } from '../state';
import {
  Btn,
  Check,
  DateField,
  Empty,
  Field,
  Foot,
  IconBtn,
  Line,
  Muted,
  Outcome,
  Rows,
  Screen,
  Section,
  Sheet,
  Stepper,
  Tabs,
  Tile,
  Txt,
  useForm,
} from '../ui';

// LON-4, WS-5
export function Loans() {
  const { space, spaces, edits } = useSpace();
  const [tab, setTab] = useState<'lent' | 'borrowed'>('lent');
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<'choose' | 'borrow' | 'lend' | null>(null);
  const [details, setDetails] = useState<LoanRow | null>(null);
  const [closing, setClosing] = useState<LoanRow | null>(null);
  const [itemId, setItemId] = useState<string | null>(null);
  const d = useRead('loan.list', { workspaceId: all ? undefined : space.id }).data ?? { lent: [], borrowed: [] };
  const people = useRead('person.list', { workspaceId: space.id }, edits).data ?? [];
  const router = useRouter();
  const now = d[tab];
  const late = now.filter((l) => dueText(l.dueOn).overdue);
  const rest = now.filter((l) => !dueText(l.dueOn).overdue);
  const rows = (loans: LoanRow[]) => (
    <Rows>
      {loans.map((l) => (
        <LoanLine
          key={l.id}
          loan={l}
          showSpace={all}
          edits={canEdit(spaces.find((s) => s.id === l.workspaceId)?.role)}
          onOpen={() => setDetails(l)}
          onClose={() => setClosing(l)}
        />
      ))}
    </Rows>
  );
  return (
    <Screen
      title={t('Loans')}
      back={false}
      top={<TopBar />}
      foot={
        edits && (
          <Btn kind="primary" onPress={() => setOpen('choose')}>
            {t('Lend or borrow something')}
          </Btn>
        )
      }
    >
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: 'lent', label: t('Lent out, {n}', { n: d.lent.length }) },
          { value: 'borrowed', label: t('Borrowed, {n}', { n: d.borrowed.length }) },
        ]}
      />
      {spaces.length > 1 && <Check label={t('All workspaces')} checked={all} onChange={setAll} />}
      {late.length > 0 && (
        <Section title={t('Overdue')} alert>
          {rows(late)}
        </Section>
      )}
      {rest.length > 0 &&
        (late.length > 0 ? <Section title={tab === 'lent' ? t('Still out') : t('Still here')}>{rows(rest)}</Section> : rows(rest))}
      {!now.length && <Empty>{tab === 'lent' ? t('Nothing is lent out.') : t('Nothing is borrowed.')}</Empty>}
      {tab === 'borrowed' && <Muted>{t('Borrowed things show up in search like your own, with the owner’s name.')}</Muted>}
      {people.length > 0 && (
        <Section title={t('People')}>
          <Line gap={8}>
            {people.map((p) => (
              <Chip key={p.id} label={p.name} onPress={() => router.push(`/person/${p.id}`)} />
            ))}
          </Line>
        </Section>
      )}
      {open === 'choose' && (
        <Sheet title={t('Lend or borrow something')} onClose={() => setOpen(null)}>
          <Foot>
            <Btn kind="primary" onPress={() => setOpen('lend')}>
              {t('Lend')}
            </Btn>
            <Btn onPress={() => setOpen('borrow')}>{t('Borrow')}</Btn>
          </Foot>
        </Sheet>
      )}
      {open === 'borrow' && <BorrowSheet workspaceId={space.id} onClose={() => (setOpen(null), setTab('borrowed'))} />}
      {open === 'lend' && !itemId && (
        <ChooseItem
          workspaceId={space.id}
          title={t('What are you lending?')}
          onClose={() => setOpen(null)}
          onPick={(i) => setItemId(i.id)}
        />
      )}
      {open === 'lend' && itemId && <LendSheet workspaceId={space.id} itemId={itemId} onClose={() => (setOpen(null), setItemId(null))} />}
      {details && <LoanDetails loan={details} onClose={() => setDetails(null)} />}
      {closing?.direction === 'lent' && <Returned loan={closing} onClose={() => setClosing(null)} />}
      {closing?.direction === 'borrowed' && <GaveBack loan={closing} onClose={() => setClosing(null)} />}
    </Screen>
  );
}
function LoanLine({
  loan: l,
  showSpace,
  edits,
  onOpen,
  onClose,
}: {
  loan: LoanRow;
  showSpace: boolean;
  edits: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const due = dueText(l.dueOn);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, paddingRight: 8, paddingVertical: 12 }}>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push(`/item/${l.itemId}`)}
        style={{ flex: 1, flexDirection: 'row', gap: 12, alignItems: 'center' }}
      >
        <Tile photoId={l.photoId} name={l.itemName} category={l.itemCategory} />
        <View style={{ flex: 1 }}>
          <Txt w={700}>{l.out > 1 ? `${l.out} × ${l.itemName}` : l.itemName}</Txt>
          <Muted>
            {showSpace ? `${l.workspace} · ` : ''}
            {l.direction === 'lent'
              ? t('{name}, since {date}', { name: l.person.name, date: dateText(l.startOn, false) })
              : t('From {name}, stored in {place}', { name: l.person.name, place: l.path })}
          </Muted>
          <Txt size={14.5} w={700} color={due.overdue ? colors.alert : colors.ink}>
            {l.direction === 'borrowed' && l.dueOn && !due.overdue ? t('Give back by {date}', { date: dateText(l.dueOn) }) : due.text}
          </Txt>
        </View>
      </Pressable>
      {edits && (
        <View style={{ alignItems: 'flex-end' }}>
          <Btn
            small
            color={colors.primary}
            label={l.direction === 'lent' ? t('Returned: {item}', { item: l.itemName }) : t('Gave back: {item}', { item: l.itemName })}
            onPress={onClose}
          >
            {l.direction === 'lent' ? t('Returned') : t('Gave back')}
          </Btn>
          <IconBtn icon="more" label={t('Details of the loan of {item}', { item: l.itemName })} onPress={onOpen} />
        </View>
      )}
    </View>
  );
}
// LON-5, LON-9
function Returned({ loan, onClose }: { loan: LoanRow; onClose: () => void }) {
  const [quantity, setQuantity] = useState(loan.out);
  const [place, setPlace] = useState<Picked>({ id: loan.placeId, name: loan.path.split(' › ').pop()!, path: loan.path });
  const [photos, setPhotos] = useState<string[]>([]);
  const f = useForm({ condition: '' });
  const act = useAction();
  return (
    <Sheet title={t('{item} is back', { item: loan.itemName })} onClose={onClose}>
      {loan.out > 1 && <Stepper label={t('How many came back?')} value={quantity} max={loan.out} onChange={setQuantity} />}
      <Field
        label={t('What condition is it in?')}
        placeholder={loan.conditionOut || t('Good')}
        hint={loan.conditionOut ? t('When it left: {text}', { text: loan.conditionOut }) : undefined}
        {...f.bind('condition')}
      />
      <PhotoStrip uris={photos} onChange={setPhotos} label={t('Add a photo of its condition')} />
      <PlaceField label={t('Where does it go?')} workspaceId={loan.workspaceId} value={place} onChange={setPlace} none={t('Unsorted')} />
      <Outcome act={act} />
      <Btn
        kind="primary"
        busy={act.busy}
        onPress={() =>
          void act.run(async () => {
            await app.change('loan.return', { id: loan.id, quantity, condition: f.values.condition, placeId: place.id });
            for (const uri of photos) await app.addPhoto(loan.workspaceId, 'loan', loan.id, uri);
            onClose();
            app.say(t('Saved that it’s back.'));
          })
        }
      >
        {t('Save')}
      </Btn>
    </Sheet>
  );
}
// LON-6
function GaveBack({ loan, onClose }: { loan: LoanRow; onClose: () => void }) {
  const f = useForm({ condition: '' });
  const act = useAction();
  return (
    <Sheet title={t('Gave back {item}?', { item: loan.itemName })} onClose={onClose}>
      <Txt>{t('It leaves your items. The loan stays in the history of {name}.', { name: loan.person.name })}</Txt>
      <Field label={t('Condition (optional)')} {...f.bind('condition')} />
      <Outcome act={act} />
      <Btn
        kind="primary"
        busy={act.busy}
        onPress={() =>
          void act.run(async () => {
            await app.change('loan.give_back', { id: loan.id, condition: f.values.condition });
            onClose();
            app.say(t('Saved that you gave it back.'));
          })
        }
      >
        {t('Yes, I gave it back')}
      </Btn>
    </Sheet>
  );
}
// LON-7, LON-10
function LoanDetails({ loan, onClose }: { loan: LoanRow; onClose: () => void }) {
  const f = useForm({ dueOn: loan.dueOn ?? '', note: loan.note, daysBefore: String(loan.remind.daysBefore) });
  const [remind, setRemind] = useState(loan.remind.on);
  const act = useAction();
  const text = reminderMessage(loan, loan.person.name);
  const open = (url: string) => void Linking.openURL(url).catch(() => app.say(t('No app here can send that.')));
  return (
    <Sheet title={loan.itemName} onClose={onClose}>
      <Txt>
        {loan.direction === 'lent'
          ? t('Lent to {name}', { name: loan.person.name })
          : t('Borrowed from {name}', { name: loan.person.name })}
        , {t('since {date}', { date: dateText(loan.startOn) })}
      </Txt>
      {loan.conditionOut ? <Txt>{t('Condition: {text}', { text: loan.conditionOut })}</Txt> : null}
      {loan.conditionPhotos.length > 0 && (
        <Line>
          {loan.conditionPhotos.map((id) => (
            <Tile key={id} photoId={id} name={loan.itemName} size={92} />
          ))}
        </Line>
      )}
      {loan.direction === 'lent' && (
        <>
          {loan.person.phone ? (
            <Btn kind="quiet" onPress={() => open(`sms:${loan.person.phone.replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(text)}`)}>
              {t('Send a reminder by message')}
            </Btn>
          ) : null}
          {loan.person.email ? (
            <Btn
              kind="quiet"
              onPress={() =>
                open(
                  `mailto:${encodeURIComponent(loan.person.email)}?subject=${encodeURIComponent(loan.itemName)}&body=${encodeURIComponent(text)}`,
                )
              }
            >
              {t('Send a reminder by email')}
            </Btn>
          ) : null}
          <Btn kind="quiet" onPress={() => void Share.share({ message: text }).catch(() => undefined)}>
            {t('Share a reminder')}
          </Btn>
        </>
      )}
      <DateField clear label={t('Due back')} value={f.values.dueOn} min={loan.startOn} onChange={(dueOn) => f.set({ dueOn })} />
      <Check label={t('Reminders on phones')} checked={remind} onChange={setRemind} />
      {remind && (
        <Select
          label={t('First reminder')}
          value={f.values.daysBefore}
          options={daysBefore(loan.remind.daysBefore)}
          onChange={(x) => f.set({ daysBefore: x })}
        />
      )}
      <Field label={t('Note')} multiline {...f.bind('note')} />
      <Outcome act={act} />
      <Btn
        kind="primary"
        busy={act.busy}
        onPress={() =>
          void act.run(async () => {
            await app.change('loan.edit', {
              id: loan.id,
              dueOn: f.values.dueOn || null,
              note: f.values.note,
              remind: { on: remind, daysBefore: Number(f.values.daysBefore) },
            });
            onClose();
          })
        }
      >
        {t('Save')}
      </Btn>
    </Sheet>
  );
}
// LON-8
export function PersonPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const d = useRead('person.loans', { id }).data;
  const [edit, setEdit] = useState(false);
  const router = useRouter();
  if (!d) return null;
  const { person, loans } = d;
  return (
    <Screen
      title={person.name}
      sub={[person.phone, person.email].filter(Boolean).join(' · ')}
      right={
        <Btn small onPress={() => setEdit(true)}>
          {t('Edit')}
        </Btn>
      }
    >
      {loans.length ? (
        <Rows>
          {loans.map((l) => (
            <Pressable
              key={l.id}
              accessibilityRole="button"
              onPress={() => router.push(`/item/${l.itemId}`)}
              style={{ flexDirection: 'row', gap: 12, padding: 14, alignItems: 'center' }}
            >
              <Tile photoId={l.photoId} name={l.itemName} category={l.itemCategory} />
              <View style={{ flex: 1 }}>
                <Txt w={700}>{l.itemName}</Txt>
                <Muted>
                  {l.direction === 'lent' ? t('Lent') : t('Borrowed')} · {t('since {date}', { date: dateText(l.startOn) })}
                </Muted>
                <Muted color={!l.closedAt && dueText(l.dueOn).overdue ? colors.alert : colors.muted}>
                  {l.closedAt ? t('Back {day}', { day: dayText(l.closedAt, undefined, true) }) : dueText(l.dueOn).text}
                  {l.conditionBack ? ` · ${capitalized(l.conditionBack)}` : ''}
                </Muted>
              </View>
            </Pressable>
          ))}
        </Rows>
      ) : (
        <Empty>{t('No loans yet.')}</Empty>
      )}
      {edit && <EditPerson person={person} onClose={() => setEdit(false)} />}
    </Screen>
  );
}
function EditPerson({ person, onClose }: { person: LoanRow['person']; onClose: () => void }) {
  const f = useForm({ name: person.name, phone: person.phone, email: person.email });
  const act = useAction();
  return (
    <Sheet title={t('Edit {item}', { item: person.name })} onClose={onClose}>
      <Field label={t('Name')} {...f.bind('name')} />
      <Field label={t('Phone')} keyboardType="phone-pad" {...f.bind('phone')} />
      <Field label={t('Email')} keyboardType="email-address" autoCapitalize="none" {...f.bind('email')} />
      <Outcome act={act} />
      <Btn
        kind="primary"
        busy={act.busy}
        onPress={() =>
          void act.run(
            async () => (await app.change('person.save', { id: person.id, workspaceId: person.workspaceId, ...f.values }), onClose()),
          )
        }
      >
        {t('Save')}
      </Btn>
    </Sheet>
  );
}
