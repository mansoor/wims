import { capitalized, dayText, noticeText, t, wantedNotices, type IconName, type Notice } from '@wims/core';
import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router';
import { call, change, signOut, useAction, useRead } from '../api';
import { Page } from '../page';
import { useSpace } from '../space';
import { Button, Empty, Icon, Load, Outcome } from '../ui';

/** The rest of the menu, for narrow windows. */ // WEB-8
export function More() {
  const { me, edits } = useSpace();
  const links: [string, IconName, string][] = [
    ['/items', 'list', t('All items')],
    ['/transfers', 'truck', t('Transfers')],
    ...(edits ? ([['/activity', 'clock', t('Activity')]] as [string, IconName, string][]) : []),
    ['/messages', 'bell', t('Messages')],
    ['/workspace', 'user', t('Workspace and members')],
    ['/labels', 'qr', t('Print labels')],
    ['/account', 'lock', t('Your account')],
    ...(me.isAdmin ? ([['/admin', 'settings', t('Server settings')]] as [string, IconName, string][]) : []),
  ];
  return (
    <Page title={t('More')} className="narrow-page">
      <ul className="card rows">
        {links.map(([to, icon, label]) => (
          <li key={to}>
            <Link to={to} className="row">
              <Icon name={icon} />
              <b className="body">{label}</b>
              <Icon name="right" />
            </Link>
          </li>
        ))}
      </ul>
      <p style={{ marginTop: 20 }}>
        <Button onClick={() => void signOut()}>{t('Sign out')}</Button>
      </p>
    </Page>
  );
}
const leadsTo = (n: Notice) =>
  n.type === 'transfer_arriving' || n.type === 'transfer_arrived'
    ? '/transfers'
    : n.type === 'backup_old'
      ? '/admin'
      : n.data.itemId
        ? `/items/${n.data.itemId}`
        : n.data.placeId
          ? `/places/${n.data.placeId}`
          : null;

// MEM-5, AUD-10
export function Messages() {
  const { switchTo, me } = useSpace();
  const list = useRead('notice.list', {});
  const act = useAction();
  const navigate = useNavigate();
  const unread = list.data
    ?.filter((n) => !n.readAt && n.type !== 'ask' && n.type !== 'invited')
    .map((n) => n.id)
    .join();
  useEffect(() => {
    if (!unread) return;
    const timer = setTimeout(() => void change('notice.read', { ids: unread.split(',') }).catch(() => undefined), 2500);
    return () => clearTimeout(timer);
  }, [unread]);
  return (
    <Page title={t('Messages')} className="narrow-page">
      <Outcome act={act} />
      <Load q={list}>
        {(every) => {
          const all = wantedNotices(every, me.prefs);
          return all.length ? (
            <ul className="card rows">
              {all.map((n) => {
                const to = leadsTo(n);
                return (
                  <li key={n.id} className="row">
                    <Icon name="bell" />
                    <span className="body">
                      <span style={{ fontWeight: n.readAt ? 400 : 700 }}>{noticeText(n)}</span>
                      <small>{capitalized(dayText(n.createdAt))}</small>
                      {n.reply && <small>{n.reply === 'yes' ? t('You answered yes') : t('You answered no')}</small>}
                    </span>
                    {n.type === 'ask' && !n.reply ? (
                      <span className="line">
                        <Button saves busy={act.busy} onClick={() => void act.run(() => change('ask.reply', { id: n.id, answer: 'yes' }))}>
                          {t('Yes')}
                        </Button>
                        <Button saves busy={act.busy} onClick={() => void act.run(() => change('ask.reply', { id: n.id, answer: 'no' }))}>
                          {t('No')}
                        </Button>
                      </span>
                    ) : n.type === 'invited' && !n.readAt && n.data.invitationId ? (
                      <Button
                        saves
                        busy={act.busy}
                        kind="primary"
                        onClick={() =>
                          void act.run(async () => {
                            const r = await call<{ workspaceId: string | null }>('POST', '/invitations/accept', {
                              id: n.data.invitationId,
                            });
                            await change('notice.read', { ids: [n.id] });
                            if (r.workspaceId) switchTo(r.workspaceId);
                            await navigate('/');
                          })
                        }
                      >
                        {t('Join')}
                      </Button>
                    ) : (
                      to && (
                        <Link to={to} className="btn quiet">
                          {t('Open')}
                        </Link>
                      )
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="card">
              <Empty>{t('No messages.')}</Empty>
            </div>
          );
        }}
      </Load>
    </Page>
  );
}
