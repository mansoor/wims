import { LIMITS, t } from '@wims/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { newId } from '../ids';
import { ChooseItem } from '../parts';
import { app, useAction, useRead, useSpace } from '../state';
import { Btn, Check, Choice, Empty, Field, IconBtn, Outcome, Row, Rows, Screen, Tile, useForm } from '../ui';

const progress = (l: { total: number; packed: number; arrived: number }) =>
  !l.total
    ? t('Empty')
    : l.arrived
      ? t('{n} of {all} arrived', { n: l.arrived, all: l.total })
      : t('{n} of {all} packed', { n: l.packed, all: l.total });

// MOV-11
export function PackingLists() {
  const { space, edits } = useSpace();
  const lists = useRead('packing.list', { workspaceId: space.id }).data ?? [];
  const f = useForm({ name: '' });
  const act = useAction();
  const router = useRouter();
  return (
    <Screen title={t('Packing lists')} sub={t('Group things for a trip, then tick them off')}>
      {lists.length ? (
        <Rows>
          {lists.map((l) => (
            <Row
              key={l.id}
              left={<Tile name={l.name} />}
              title={l.name}
              lines={progress(l)}
              onPress={() => router.push(`/packing/${l.id}`)}
            />
          ))}
        </Rows>
      ) : (
        <Empty>{t('No packing lists yet.')}</Empty>
      )}
      {edits && (
        <>
          <Field label={t('Name of the trip')} placeholder={t('Lake weekend')} maxLength={LIMITS.name} {...f.bind('name')} />
          <Outcome act={act} />
          <Btn
            kind="primary"
            busy={act.busy}
            disabled={!f.values.name.trim()}
            onPress={() =>
              void act.run(async () => {
                const id = newId();
                await app.change('packing.create', { id, workspaceId: space.id, name: f.values.name.trim() });
                f.set({ name: '' });
                router.push(`/packing/${id}`);
              })
            }
          >
            {t('Make a list')}
          </Btn>
        </>
      )}
    </Screen>
  );
}
const PackingRow = ({ children }: { children: ReactNode }) => (
  <View
    style={{
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      paddingLeft: 14,
      paddingRight: 6,
      paddingVertical: 6,
    }}
  >
    {children}
  </View>
);
export function PackingList() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { edits } = useSpace();
  const { data: l, error } = useRead('packing.get', { id });
  const [step, setStep] = useState<'packed' | 'arrived' | null>(null);
  const [adding, setAdding] = useState(false);
  const act = useAction();
  const router = useRouter();
  if (!l)
    return (
      <Screen title={t('Packing list')}>
        <Empty>{error?.message ?? ''}</Empty>
      </Screen>
    );
  const packed = l.entries.filter((e) => e.packedAt).length;
  const arrived = l.entries.filter((e) => e.arrivedAt).length;
  // A list that is all packed opens on the arrival. It never switches while someone is ticking.
  const now = step ?? (l.entries.length > 0 && packed === l.entries.length ? 'arrived' : 'packed');
  return (
    <Screen
      title={l.name}
      sub={progress({ total: l.entries.length, packed, arrived })}
      right={
        edits && (
          <IconBtn
            icon="trash"
            label={t('Delete this list')}
            onPress={() =>
              void act.run(async () => {
                await app.change('packing.remove', { listId: l.id });
                app.say(t('The list was deleted. Your things stay where they are.'));
                router.back();
              })
            }
          />
        )
      }
      foot={
        edits && (
          <Btn kind="primary" onPress={() => setAdding(true)}>
            {t('Add things')}
          </Btn>
        )
      }
    >
      <Choice
        label={t('What are you ticking?')}
        value={now}
        onChange={setStep}
        options={[
          { value: 'packed', label: t('Packed') },
          { value: 'arrived', label: t('Arrived') },
        ]}
      />
      <Outcome act={act} />
      {l.entries.length ? (
        <Rows>
          {l.entries.map((e) => (
            <PackingRow key={e.id}>
              <Check
                label={e.item.quantity > 1 ? `${e.item.name} ×${e.item.quantity}` : e.item.name}
                hint={e.item.path || t('Unsorted')}
                checked={!!(now === 'packed' ? e.packedAt : e.arrivedAt)}
                onChange={(on) => {
                  if (!edits) return;
                  setStep(now);
                  void act.run(() => app.change('packing.tick', { id: e.id, step: now, on }));
                }}
              />
              {edits && (
                <IconBtn
                  icon="x"
                  label={t('Take {item} off the list', { item: e.item.name })}
                  onPress={() => void act.run(() => app.change('packing.remove', { listId: l.id, entryId: e.id }))}
                />
              )}
            </PackingRow>
          ))}
        </Rows>
      ) : (
        <Empty>{t('Nothing on this list yet.')}</Empty>
      )}
      {adding && (
        <ChooseItem
          workspaceId={l.workspaceId}
          title={t('What are you taking?')}
          onClose={() => setAdding(false)}
          onPick={(i) =>
            void act.run(async () => {
              await app.change('packing.add', { listId: l.id, itemIds: [i.id] });
              app.say(t('{item} is on the list.', { item: i.name }));
              setAdding(false);
            })
          }
        />
      )}
    </Screen>
  );
}
