import {
  APP_NAME,
  LIMITS,
  ROLES,
  WORKSPACE_COLORS,
  WORKSPACE_ICONS,
  connectCode,
  dayText,
  roleName,
  roleSentence,
  t,
  type Role,
  type WorkspaceType,
  nItems,
  tn,
} from '@wims/core';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { addPhoto, cache, call, change, newId, photoUrl, useAction, useGet, useRead, type Space } from '../api';
import { Page } from '../page';
import { useSpace } from '../space';
import { GivePassword } from './security';
import {
  Button,
  Check,
  Choice,
  Dialog,
  Field,
  Form,
  Icon,
  LinkButton,
  Load,
  Outcome,
  PhotoInput,
  Select,
  TextArea,
  toast,
  useForm,
} from '../ui';

export const workspaceTypes = (): [WorkspaceType, string][] => [
  ['house', t('House')],
  ['office', t('Office')],
  ['vacation_home', t('Vacation home')],
  ['storage_unit', t('Storage unit')],
  ['other', t('Other')],
];
const colorNames = () => [t('Green'), t('Blue'), t('Orange'), t('Purple'), t('Red'), t('Gray')];

// WS-1, WS-7
function SpaceForm({ space, onDone }: { space?: Space; onDone: (id: string) => void }) {
  const f = useForm({
    name: space?.name ?? '',
    type: space?.type ?? 'house',
    address: space?.address ?? '',
    color: space?.color ?? '',
    icon: space?.icon ?? '',
  });
  const act = useAction();
  return (
    <Form
      onSubmit={() =>
        void act.run(async () => {
          const v = f.values;
          const args = {
            name: v.name,
            type: v.type as WorkspaceType,
            address: v.address,
            icon: v.icon,
            ...(v.color ? { color: v.color } : {}),
          };
          const id = space?.id ?? newId();
          if (space) await change('workspace.edit', { id, ...args });
          else await change('workspace.create', { id, ...args });
          onDone(id);
        })
      }
    >
      <Field label={t('Name')} maxLength={LIMITS.name} placeholder={t('Our house')} {...f.bind('name')} />
      <Select label={t('Type')} {...f.bind('type')}>
        {workspaceTypes().map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </Select>
      <TextArea label={t('Address (optional)')} rows={2} {...f.bind('address')} />
      {space && (
        <>
          <Choice
            label={t('Color')}
            value={f.values.color}
            onChange={(color) => f.set({ color })}
            options={WORKSPACE_COLORS.map((c, i) => ({ value: c as string, label: colorNames()[i]! }))}
          />
          <fieldset className="choice">
            <legend>{t('Icon')}</legend>
            <div>
              {WORKSPACE_ICONS.map((i) => (
                <label key={i} className={f.values.icon === i ? 'on' : ''}>
                  <input type="radio" name="icon" checked={f.values.icon === i} aria-label={i} onChange={() => f.set({ icon: i })} />
                  <Icon name={i} />
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}
      <Outcome act={act} />
      <Button type="submit" kind="primary" saves busy={act.busy}>
        {space ? t('Save') : t('Create workspace')}
      </Button>
    </Form>
  );
}
export function NewWorkspace({ bare }: { bare?: boolean }) {
  const navigate = useNavigate();
  const form = (
    <SpaceForm
      onDone={(id) => {
        localStorage.setItem('workspace', id);
        void cache.invalidateQueries().then(() => navigate('/'));
        if (!bare) location.assign('/');
      }}
    />
  );
  return bare ? (
    form
  ) : (
    <Page title={t('Add a workspace')} sub={t('One for each property. Each has its own members.')} className="narrow-page" search={false}>
      {form}
    </Page>
  );
}

export function WorkspacePage() {
  const { space } = useSpace();
  return <Workspace key={space.id} />;
}
function Workspace() {
  const { space, owns, me, spaces } = useSpace();
  const members = useRead('member.list', { workspaceId: space.id });
  const invites = useGet<{ id: string; email: string; role: Role; expiresAt: number }[]>(`/workspaces/${space.id}/invitations`, owns);
  // MEM-6
  const accounts = useGet<{ userId: string; twoStep: boolean; canReset: boolean }[]>(`/workspaces/${space.id}/accounts`, owns);
  const account = (userId: string) => accounts.data?.find((a) => a.userId === userId);
  const [giving, setGiving] = useState<{ userId: string; name: string } | null>(null);
  const all = useRead('workspace.list', {});
  const act = useAction();
  const [open, setOpen] = useState<'edit' | 'invite' | 'delete' | 'leave' | 'phone' | null>(null);
  const [removing, setRemoving] = useState<{ userId: string; name: string } | null>(null);
  return (
    <Page
      title={space.name}
      sub={
        <>
          {workspaceTypes().find(([v]) => v === space.type)?.[1]} · {roleSentence(space.role)}
          {space.address && (
            <>
              <br />
              {space.address}
            </>
          )}
        </>
      }
      actions={
        <>
          {owns && (
            <Button saves onClick={() => setOpen('edit')}>
              {t('Edit')}
            </Button>
          )}
          <LinkButton to="/workspaces/new">{t('Add a workspace')}</LinkButton>
        </>
      }
      className="narrow-page"
      search={false}
    >
      <div className="stack">
        {space.coverPhotoId && (
          <img
            src={photoUrl(space.coverPhotoId, 'large')}
            alt={t('Photo of {place}', { place: space.name })}
            style={{ width: '100%', maxHeight: 260, objectFit: 'cover', borderRadius: 18 }}
          />
        )}
        <Outcome act={act} />
        <div className="section-head">
          <h2>{t('Members')}</h2>
          {owns && (
            <Button kind="primary" saves onClick={() => setOpen('invite')}>
              {t('Invite someone')}
            </Button>
          )}
        </div>
        <Load q={members}>
          {(list) => (
            <ul className="card rows">
              {list.map((m) => (
                <li key={m.userId} className="row fold">
                  <span className="body">
                    <b>{m.me ? t('{name} (you)', { name: m.name }) : m.name}</b>
                    <small>{roleExplained(m.role)}</small>
                    {account(m.userId)?.twoStep && <small>{t('Two-step sign-in is on')}</small>}
                  </span>
                  {owns && (
                    <Select
                      label={t('Role of {name}', { name: m.name })}
                      className="bare"
                      value={m.role}
                      onChange={(e) =>
                        void act.run(() => change('member.role', { workspaceId: space.id, userId: m.userId, role: e.target.value as Role }))
                      }
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {roleName(r)}
                        </option>
                      ))}
                    </Select>
                  )}
                  {owns && !m.me && account(m.userId) && (
                    <Button saves aria-label={t('New password for {name}', { name: m.name })} onClick={() => setGiving(m)}>
                      {t('New password')}
                    </Button>
                  )}
                  {owns && !m.me && (
                    <Button saves aria-label={t('Remove {name}', { name: m.name })} onClick={() => setRemoving(m)}>
                      {t('Remove')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Load>
        {!!invites.data?.length && (
          <>
            <h2>{t('Waiting invitations')}</h2>
            <ul className="card rows">
              {invites.data.map((i) => (
                <li key={i.id} className="row">
                  <span className="body">
                    <b>{i.email || t('Shared link')}</b>
                    <small>{t('As {role}, until {day}', { role: roleName(i.role), day: dayText(i.expiresAt) })}</small>
                  </span>
                  <Button
                    saves
                    onClick={() =>
                      void act.run(async () => {
                        await call('DELETE', `/invitations/${i.id}`);
                        await invites.refetch();
                      })
                    }
                  >
                    {t('Take back')}
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="line">
          <Button icon="qr" onClick={() => setOpen('phone')}>
            {t('Connect a phone')}
          </Button>
          {(!owns || (members.data?.filter((m) => m.role === 'owner').length ?? 0) > 1) && (
            <Button saves onClick={() => setOpen('leave')}>
              {t('Leave this workspace')}
            </Button>
          )}
          {owns && (
            <Button kind="danger" saves onClick={() => setOpen('delete')}>
              {t('Delete workspace')}
            </Button>
          )}
        </div>
        {!!all.data?.deleted.length && (
          <>
            <h2>{t('Deleted workspaces')}</h2>
            <ul className="card rows">
              {all.data.deleted.map((w) => (
                <li key={w.id} className="row">
                  <span className="body">
                    <b>{w.name}</b>
                    <small>{t('Deleted {day}. Kept for {n} days.', { day: dayText(w.deletedAt), n: LIMITS.restoreDays })}</small>
                  </span>
                  <Button saves onClick={() => void act.run(() => change('workspace.restore', { id: w.id }))}>
                    {t('Restore')}
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      {open === 'edit' && (
        <Dialog title={t('Edit workspace')} onClose={() => setOpen(null)}>
          <SpaceForm space={space} onDone={() => setOpen(null)} />
          <PhotoInput
            kind="quiet"
            busy={act.busy}
            label={space.coverPhotoId ? t('Change the cover photo') : t('Add a cover photo')}
            onFiles={([file]) => void act.run(() => addPhoto(space.id, 'cover', space.id, file!))}
          />
        </Dialog>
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
      {open === 'invite' && <Invite onClose={() => (setOpen(null), void invites.refetch())} />}
      {open === 'delete' && <DeleteWorkspace onClose={() => setOpen(null)} />}
      {open === 'phone' && <ConnectPhone onClose={() => setOpen(null)} />}
      {(open === 'leave' || removing) && (
        <Dialog
          title={removing ? t('Remove {name}?', { name: removing.name }) : t('Leave {name}?', { name: space.name })}
          onClose={() => (setOpen(null), setRemoving(null))}
        >
          <p>
            {removing
              ? t('{name} loses access to {place}. It is also cleared from their phone the next time it connects.', {
                  name: removing.name,
                  place: space.name,
                })
              : t('You won’t see its items any more.')}
          </p>
          <Outcome act={act} />
          <Button
            kind="danger"
            saves
            busy={act.busy}
            onClick={() =>
              void act.run(async () => {
                await change('member.remove', { workspaceId: space.id, userId: removing?.userId ?? me.id });
                setOpen(null);
                setRemoving(null);
                if (!removing && spaces.length > 1) location.assign('/');
              })
            }
          >
            {removing ? t('Remove') : t('Leave')}
          </Button>
        </Dialog>
      )}
    </Page>
  );
}
const roleExplained = (r: Role) =>
  ({ owner: t('Can do everything, and manage members'), member: t('Can add, move, lend and send'), viewer: t('Can search and look') })[r];

// MEM-1
function Invite({ onClose }: { onClose: () => void }) {
  const { space, spaces, me } = useSpace();
  const mine = spaces.filter((s) => s.role === 'owner');
  const [roles, setRoles] = useState<Record<string, Role | ''>>({ [space.id]: 'member' });
  const f = useForm({ email: '' });
  const [made, setMade] = useState<{ link: string; emailed: boolean } | null>(null);
  const act = useAction();
  if (made)
    return (
      <Dialog title={t('Invitation ready')} onClose={onClose}>
        {made.emailed && <p>{t('It was sent to {email}.', { email: f.values.email })}</p>}
        <p>{t('You can also share this link. It works once, for {n} days, and is shown only now.', { n: LIMITS.inviteDays })}</p>
        <Field label={t('Link')} readOnly value={made.link} onFocus={(e) => e.target.select()} />
        <div className="foot">
          {'share' in navigator && (
            <Button
              kind="primary"
              onClick={() =>
                void navigator.share({ title: t('Join me on {app}', { app: APP_NAME }), url: made.link }).catch(() => undefined)
              }
            >
              {t('Share')}
            </Button>
          )}
          <Button
            onClick={() =>
              void navigator.clipboard?.writeText(made.link).then(
                () => toast(t('Copied.')),
                () => undefined,
              )
            }
          >
            {t('Copy link')}
          </Button>
        </div>
      </Dialog>
    );
  return (
    <Dialog title={t('Invite someone')} onClose={onClose}>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            const grants = Object.entries(roles)
              .filter(([, r]) => r)
              .map(([workspaceId, role]) => ({ workspaceId, role }));
            const r = await call<{ link: string; emailed: boolean }>('POST', `/workspaces/${space.id}/invitations`, {
              email: f.values.email,
              grants,
            });
            // Without a saved address, the one in use here is the best guess.
            setMade({ ...r, link: r.link.startsWith('/') ? location.origin + r.link : r.link });
          })
        }
      >
        <Field
          label={t('Their email (optional)')}
          type="email"
          autoComplete="off"
          hint={
            me.emailOn
              ? t('We send the invitation there. You also get a link to share.')
              : t('This server can’t send email, so you get a link to share.')
          }
          {...f.bind('email')}
        />
        {mine.map((s) => (
          <div key={s.id} className="line apart">
            <Check
              label={s.name}
              checked={!!roles[s.id]}
              onChange={(e) => setRoles({ ...roles, [s.id]: e.target.checked ? 'member' : '' })}
            />
            {roles[s.id] && (
              <Select
                label={t('Role in {name}', { name: s.name })}
                className="bare"
                value={roles[s.id]}
                onChange={(e) => setRoles({ ...roles, [s.id]: e.target.value as Role })}
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {roleName(r)}
                  </option>
                ))}
              </Select>
            )}
          </div>
        ))}
        <p className="hint">
          {t('Viewers can search and look. Members can also add, move, lend and send. Owners can also manage members.')}
        </p>
        <Outcome act={act} />
        <Button type="submit" kind="primary" saves busy={act.busy} disabled={!Object.values(roles).some(Boolean)}>
          {t('Create invitation')}
        </Button>
      </Form>
    </Dialog>
  );
}
// WS-6
function DeleteWorkspace({ onClose }: { onClose: () => void }) {
  const { space } = useSpace();
  const summary = useRead('workspace.summary', { workspaceId: space.id });
  const f = useForm({ name: '' });
  const act = useAction();
  return (
    <Dialog title={t('Delete {place}?', { place: space.name })} onClose={onClose}>
      <Load q={summary}>
        {(n) => (
          <ul className="card rows">
            <li className="row">{nItems(n.items)}</li>
            <li className="row">{tn(n.openLoans, '1 open loan', '{count} open loans')}</li>
            <li className="row">{tn(n.arriving, '1 transfer on its way here', '{count} transfers on their way here')}</li>
          </ul>
        )}
      </Load>
      <p>{t('Nobody can open it any more. You can restore it for {n} days.', { n: LIMITS.restoreDays })}</p>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            await change('workspace.delete', { id: space.id });
            localStorage.removeItem('workspace');
            location.assign('/');
          })
        }
      >
        <Field label={t('Type “{name}” to confirm', { name: space.name })} autoComplete="off" {...f.bind('name')} />
        <Outcome act={act} />
        <Button type="submit" kind="danger" saves busy={act.busy} disabled={f.values.name.trim() !== space.name}>
          {t('Delete workspace')}
        </Button>
      </Form>
    </Dialog>
  );
}
// SRV-3
export function ConnectPhone({ onClose }: { onClose: () => void }) {
  const { me } = useSpace();
  const [picture, setPicture] = useState('');
  const { home, public: open } = me.addresses;
  useEffect(() => {
    if (home || open) void QRCode.toDataURL(connectCode({ home, public: open }), { margin: 2, width: 320 }).then(setPicture);
  }, [home, open]);
  return (
    <Dialog title={t('Connect a phone')} onClose={onClose}>
      {picture ? (
        <>
          <p>{t('Open {app} on the phone, choose “Scan the code instead”, and point it here. Then sign in.', { app: APP_NAME })}</p>
          <img src={picture} alt={t('Code with the server’s addresses')} width={280} height={280} style={{ justifySelf: 'center' }} />
          <p className="muted">{[home, open].filter(Boolean).join(' · ')}</p>
        </>
      ) : (
        <p>{t('The server’s addresses aren’t set yet. The server admin can add them in Server settings.')}</p>
      )}
    </Dialog>
  );
}
