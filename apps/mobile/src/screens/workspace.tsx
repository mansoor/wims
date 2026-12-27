import {
  APP_NAME,
  LIMITS,
  ROLES,
  WORKSPACE_COLORS,
  WORKSPACE_ICONS,
  colors,
  dayText,
  nItems,
  roleName,
  roleSentence,
  t,
  tn,
  type Role,
  type WorkspaceType,
} from '@wims/core';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, Share, View } from 'react-native';
import { newId } from '../ids';
import { PhotoBtn, Select } from '../parts';
import { GivePassword } from './security';
import { usePhoto } from '../photo';
import { app, useAction, useRead, useSpace, type Space } from '../state';
import { Btn, Check, Choice, Field, Icon, Line, Muted, Outcome, Row, Rows, Screen, Section, Sheet, Txt, useForm } from '../ui';

export const workspaceTypes = (): { value: WorkspaceType; label: string }[] => [
  { value: 'house', label: t('House') },
  { value: 'office', label: t('Office') },
  { value: 'vacation_home', label: t('Vacation home') },
  { value: 'storage_unit', label: t('Storage unit') },
  { value: 'other', label: t('Other') },
];
const colorNames = () => [t('Green'), t('Blue'), t('Orange'), t('Purple'), t('Red'), t('Gray')];
/** Gets something only the server knows, and can get it again. */
export function useFetch<T>(path: string, on = true) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const again = useCallback(
    () =>
      on
        ? app.net!.call<T>('GET', path).then(
            (x) => (setData(x), setError(null)),
            (e: Error) => setError(e),
          )
        : Promise.resolve(),
    [path, on],
  );
  useEffect(() => void again(), [again]);
  return { data, error, again };
}

// WS-1, WS-7
export function SpaceForm({ space, onDone }: { space?: Space; onDone: (id: string) => void }) {
  const f = useForm({ name: space?.name ?? '', address: space?.address ?? '', color: space?.color ?? '', icon: space?.icon ?? '' });
  const [type, setType] = useState<WorkspaceType>(space?.type ?? 'house');
  const act = useAction();
  const v = f.values;
  return (
    <>
      <Field label={t('Name')} maxLength={LIMITS.name} placeholder={t('Our house')} {...f.bind('name')} />
      <Select label={t('Type')} value={type} options={workspaceTypes()} onChange={setType} />
      <Field label={t('Address (optional)')} multiline {...f.bind('address')} />
      {space && (
        <>
          <Choice
            label={t('Color')}
            value={v.color}
            onChange={(color) => f.set({ color })}
            options={WORKSPACE_COLORS.map((c, i) => ({ value: c as string, label: colorNames()[i]!, dot: c }))}
          />
          <Txt size={15} w={600}>
            {t('Icon')}
          </Txt>
          <Line>
            {WORKSPACE_ICONS.map((i) => (
              <Pressable
                key={i}
                accessibilityRole="radio"
                accessibilityLabel={i}
                aria-checked={v.icon === i}
                accessibilityState={{ checked: v.icon === i }}
                onPress={() => f.set({ icon: i })}
                style={{
                  width: 50,
                  height: 50,
                  borderRadius: 12,
                  borderWidth: v.icon === i ? 2 : 1.5,
                  borderColor: v.icon === i ? colors.primary : colors.line,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon name={i} />
              </Pressable>
            ))}
          </Line>
        </>
      )}
      <Outcome act={act} />
      <Btn
        kind="primary"
        busy={act.busy}
        onPress={() =>
          void act.run(async () => {
            const args = { name: v.name, type, address: v.address, icon: v.icon, ...(v.color ? { color: v.color } : {}) };
            const id = space?.id ?? newId();
            await (space ? app.change('workspace.edit', { id, ...args }) : app.change('workspace.create', { id, ...args }));
            onDone(id);
          })
        }
      >
        {space ? t('Save') : t('Create workspace')}
      </Btn>
    </>
  );
}
export function NewWorkspace() {
  const router = useRouter();
  return (
    <Screen title={t('Add a workspace')} sub={t('One for each property. Each has its own members.')}>
      <SpaceForm
        onDone={(id) => {
          app.switchTo(id);
          router.dismissTo('/');
        }}
      />
    </Screen>
  );
}
const roleExplained = (r: Role) =>
  ({ owner: t('Can do everything, and manage members'), member: t('Can add, move, lend and send'), viewer: t('Can search and look') })[r];
const roles = () => ROLES.map((r) => ({ value: r, label: roleName(r), hint: roleExplained(r) }));

// MEM-1 to 3, WS-6
export function Workspace() {
  const { space, owns, me, spaces } = useSpace();
  const router = useRouter();
  const members = useRead('member.list', { workspaceId: space.id }).data ?? [];
  const deleted = useRead('workspace.list', {}).data?.deleted ?? [];
  const invites = useFetch<{ id: string; email: string; role: Role; expiresAt: number }[]>(`/workspaces/${space.id}/invitations`, owns);
  // MEM-6
  const accounts = useFetch<{ userId: string; twoStep: boolean; canReset: boolean }[]>(`/workspaces/${space.id}/accounts`, owns);
  const account = (userId?: string) => accounts.data?.find((a) => a.userId === userId);
  const [giving, setGiving] = useState<{ userId: string; name: string } | null>(null);
  const act = useAction();
  const [open, setOpen] = useState<'edit' | 'invite' | 'delete' | 'leave' | null>(null);
  const [who, setWho] = useState<(typeof members)[number] | null>(null);
  const cover = usePhoto(space.coverPhotoId, 'large');
  const close = () => {
    setOpen(null);
    setWho(null);
    act.clear();
  };
  return (
    <Screen
      title={space.name}
      sub={[`${workspaceTypes().find((x) => x.value === space.type)?.label} · ${roleSentence(space.role)}`, space.address]
        .filter(Boolean)
        .join('\n')}
      right={
        owns && (
          <Btn small onPress={() => setOpen('edit')}>
            {t('Edit')}
          </Btn>
        )
      }
    >
      {cover && (
        <Image
          source={{ uri: cover }}
          accessible
          accessibilityLabel={t('Photo of {place}', { place: space.name })}
          alt={t('Photo of {place}', { place: space.name })}
          style={{ height: 180, borderRadius: 18 }}
        />
      )}
      {!open && !who && <Outcome act={act} />}
      <Section title={t('Members')}>
        <Rows>
          {members.map((m) => (
            <Row
              key={m.userId}
              title={m.me ? t('{name} (you)', { name: m.name }) : m.name}
              lines={[roleExplained(m.role), account(m.userId)?.twoStep && t('Two-step sign-in is on')].filter(Boolean).join('. ')}
              onPress={owns ? () => setWho(m) : undefined}
            />
          ))}
        </Rows>
        {owns && (
          <Btn kind="primary" onPress={() => setOpen('invite')}>
            {t('Invite someone')}
          </Btn>
        )}
      </Section>
      {!!invites.data?.length && (
        <Section title={t('Waiting invitations')}>
          <Rows>
            {invites.data.map((i) => (
              <Row
                key={i.id}
                title={i.email || t('Shared link')}
                lines={t('As {role}, until {day}', { role: roleName(i.role), day: dayText(i.expiresAt) })}
                right={
                  <Btn
                    small
                    onPress={() => void act.run(async () => (await app.net!.call('DELETE', `/invitations/${i.id}`), invites.again()))}
                  >
                    {t('Take back')}
                  </Btn>
                }
              />
            ))}
          </Rows>
        </Section>
      )}
      <Btn to="/workspace/new">{t('Add a workspace')}</Btn>
      {(!owns || members.filter((m) => m.role === 'owner').length > 1) && (
        <Btn onPress={() => setOpen('leave')}>{t('Leave this workspace')}</Btn>
      )}
      {owns && (
        <Btn kind="danger" onPress={() => setOpen('delete')}>
          {t('Delete workspace')}
        </Btn>
      )}
      {deleted.length > 0 && (
        <Section title={t('Deleted workspaces')}>
          <Rows>
            {deleted.map((w) => (
              <Row
                key={w.id}
                title={w.name}
                lines={t('Deleted {day}. Kept for {n} days.', { day: dayText(w.deletedAt), n: LIMITS.restoreDays })}
                right={
                  <Btn small onPress={() => void act.run(() => app.change('workspace.restore', { id: w.id }))}>
                    {t('Restore')}
                  </Btn>
                }
              />
            ))}
          </Rows>
        </Section>
      )}
      {open === 'edit' && (
        <Sheet title={t('Edit workspace')} onClose={close}>
          <SpaceForm space={space} onDone={close} />
          <PhotoBtn
            kind="quiet"
            busy={act.busy}
            label={space.coverPhotoId ? t('Change the cover photo') : t('Add a cover photo')}
            onPhotos={([uri]) => void act.run(() => app.addPhoto(space.id, 'cover', space.id, uri!))}
          />
        </Sheet>
      )}
      {who && (
        <Sheet title={who.name} onClose={close}>
          <Choice
            big
            label={t('Role in {name}', { name: space.name })}
            value={who.role}
            options={roles()}
            onChange={(role) =>
              void act.run(async () => (await app.change('member.role', { workspaceId: space.id, userId: who.userId, role }), close()))
            }
          />
          <Outcome act={act} />
          {!who.me && (
            <>
              {account(who.userId) && (
                <Btn onPress={() => (setGiving(who), close())}>{t('Give {name} a new password', { name: who.name })}</Btn>
              )}
              <Muted>
                {t('{name} loses access to {place}. It is also cleared from their phone the next time it connects.', {
                  name: who.name,
                  place: space.name,
                })}
              </Muted>
              <Btn
                kind="danger"
                busy={act.busy}
                onPress={() =>
                  void act.run(async () => (await app.change('member.remove', { workspaceId: space.id, userId: who.userId }), close()))
                }
              >
                {t('Remove {name}', { name: who.name })}
              </Btn>
            </>
          )}
        </Sheet>
      )}
      {giving && (
        <GivePassword
          me={me}
          name={giving.name}
          url={`/workspaces/${space.id}/members/${giving.userId}/password`}
          blocked={!account(giving.userId)?.canReset}
          onClose={() => setGiving(null)}
        />
      )}
      {open === 'invite' && <Invite onClose={() => (close(), void invites.again())} />}
      {open === 'delete' && <DeleteWorkspace onClose={close} onDone={() => router.dismissTo('/')} />}
      {open === 'leave' && (
        <Sheet title={t('Leave {name}?', { name: space.name })} onClose={close}>
          <Txt>{t('You won’t see its items any more.')}</Txt>
          <Outcome act={act} />
          <Btn
            kind="danger"
            busy={act.busy}
            onPress={() =>
              void act.run(async () => {
                await app.change('member.remove', { workspaceId: space.id, userId: me.id });
                close();
                if (spaces.length > 1) router.dismissTo('/');
              })
            }
          >
            {t('Leave')}
          </Btn>
        </Sheet>
      )}
    </Screen>
  );
}
// MEM-1
function Invite({ onClose }: { onClose: () => void }) {
  const { space, spaces, me } = useSpace();
  const [given, setGiven] = useState<Record<string, Role | ''>>({ [space.id]: 'member' });
  const f = useForm({ email: '' });
  const [made, setMade] = useState<{ link: string; emailed: boolean } | null>(null);
  const act = useAction();
  if (made)
    return (
      <Sheet title={t('Invitation ready')} onClose={onClose}>
        {made.emailed && <Txt>{t('It was sent to {email}.', { email: f.values.email })}</Txt>}
        <Txt>{t('You can also share this link. It works once, for {n} days, and is shown only now.', { n: LIMITS.inviteDays })}</Txt>
        <Txt selectable size={15} style={{ backgroundColor: colors.tint, padding: 12, borderRadius: 12 }}>
          {made.link}
        </Txt>
        <Btn
          kind="primary"
          onPress={() => void Share.share({ message: `${t('Join me on {app}', { app: APP_NAME })}: ${made.link}` }).catch(() => undefined)}
        >
          {t('Share')}
        </Btn>
      </Sheet>
    );
  return (
    <Sheet title={t('Invite someone')} onClose={onClose}>
      <Field
        label={t('Their email (optional)')}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="off"
        hint={
          me.emailOn
            ? t('We send the invitation there. You also get a link to share.')
            : t('This server can’t send email, so you get a link to share.')
        }
        {...f.bind('email')}
      />
      {spaces
        .filter((s) => s.role === 'owner')
        .map((s) => (
          <View key={s.id} style={{ gap: 8 }}>
            <Check label={s.name} checked={!!given[s.id]} onChange={(on) => setGiven({ ...given, [s.id]: on ? 'member' : '' })} />
            {given[s.id] ? (
              <Select
                bare
                label={t('Role in {name}', { name: s.name })}
                value={given[s.id] as Role}
                options={roles()}
                onChange={(r) => setGiven({ ...given, [s.id]: r })}
              />
            ) : null}
          </View>
        ))}
      <Outcome act={act} />
      <Btn
        kind="primary"
        busy={act.busy}
        disabled={!Object.values(given).some(Boolean)}
        onPress={() =>
          void act.run(async () => {
            const grants = Object.entries(given)
              .filter(([, r]) => r)
              .map(([workspaceId, role]) => ({ workspaceId, role }));
            const r = await app.net!.call<{ link: string; emailed: boolean }>('POST', `/workspaces/${space.id}/invitations`, {
              email: f.values.email,
              grants,
            });
            setMade({ ...r, link: r.link.startsWith('/') ? (await app.net!.base()) + r.link : r.link });
          })
        }
      >
        {t('Create invitation')}
      </Btn>
    </Sheet>
  );
}
function DeleteWorkspace({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { space } = useSpace();
  const n = useRead('workspace.summary', { workspaceId: space.id }).data;
  const f = useForm({ name: '' });
  const act = useAction();
  return (
    <Sheet title={t('Delete {place}?', { place: space.name })} onClose={onClose}>
      {n && (
        <Rows>
          <Row title={nItems(n.items)} />
          <Row title={tn(n.openLoans, '1 open loan', '{count} open loans')} />
          <Row title={tn(n.arriving, '1 transfer on its way here', '{count} transfers on their way here')} />
        </Rows>
      )}
      <Txt>{t('Nobody can open it any more. You can restore it for {n} days.', { n: LIMITS.restoreDays })}</Txt>
      <Field label={t('Type “{name}” to confirm', { name: space.name })} autoComplete="off" autoCorrect={false} {...f.bind('name')} />
      <Outcome act={act} />
      <Btn
        kind="danger"
        busy={act.busy}
        disabled={f.values.name.trim() !== space.name}
        onPress={() => void act.run(async () => (await app.change('workspace.delete', { id: space.id }), onClose(), onDone()))}
      >
        {t('Delete workspace')}
      </Btn>
    </Sheet>
  );
}
