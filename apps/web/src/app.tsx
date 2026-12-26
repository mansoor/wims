import { APP_NAME, APP_TAGLINE, t, wantedNotices, type AppError, type IconName } from '@wims/core';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router';
import { call, change, useAction, useOnline, useRead, type Me } from './api';
import { Page } from './page';
import { Account } from './pages/account';
import { Activity } from './pages/activity';
import { ConfirmEmail, Forgot, Join, Reset, Setup, SignIn, SignUp, Welcome, type ServerState } from './pages/auth';
import { Find } from './pages/find';
import { ItemMissing, ItemPage } from './pages/item';
import { Items, Trash } from './pages/items';
import { Loans, PersonPage } from './pages/loans';
import { Messages, More } from './pages/more';
import { AddShelf, ScanPage } from './pages/scan';
import { Places } from './pages/places';
import { PackingList, PackingLists } from './pages/packing';
import { SendPage, Transfers } from './pages/transfers';
import { NewWorkspace, WorkspacePage } from './pages/workspace';
import { AddItem } from './pages/add';
import { SpaceProvider, Switcher, useSpace } from './space';
import { Button, Dialog, ErrorNote, Icon, LinkButton, Load, Loading, Outcome, Toasts } from './ui';

const Admin = lazy(() => import('./pages/admin'));
const Labels = lazy(() => import('./pages/labels'));

export function App() {
  const state = useQuery<ServerState, AppError>({ queryKey: ['state'], queryFn: () => call('GET', '/state'), staleTime: 60_000 });
  const me = useQuery<Me | null, AppError>({
    queryKey: ['me'],
    queryFn: () => call<Me>('GET', '/me').catch((e: AppError) => (e.code === 'unauthorized' ? null : Promise.reject(e))),
    staleTime: 60_000,
  });
  const path = useLocation().pathname;
  const failed = state.error ?? me.error;
  if (failed?.code === 'version')
    return (
      <Welcome title={t('A newer version is ready')}>
        <p>{failed.message}</p>
        <Button kind="primary" onClick={() => location.reload()}>
          {t('Load it now')}
        </Button>
      </Welcome>
    );
  if (!state.data || me.data === undefined)
    return failed ? (
      <Welcome title={t('Can’t reach the server')}>
        <ErrorNote error={failed} retry={() => (void state.refetch(), void me.refetch())} />
      </Welcome>
    ) : (
      <main>
        <Loading />
      </main>
    );
  if (!state.data.setupDone) return <Setup />;
  // These open from a link, signed in or not.
  if (path === '/join') return <Join me={me.data} state={state.data} />;
  if (path === '/reset') return <Reset />;
  if (path === '/confirm-email') return <ConfirmEmail />;
  if (!me.data)
    return (
      <Routes>
        <Route path="/forgot" element={<Forgot />} />
        {state.data.signupOpen && <Route path="/sign-up" element={<SignUp />} />}
        <Route path="*" element={<SignIn state={state.data} />} />
      </Routes>
    );
  return <Inside me={me.data} />;
}

function Inside({ me }: { me: Me }) {
  const list = useRead('workspace.list', {});
  return (
    <Load q={list}>
      {({ workspaces }) =>
        workspaces.length ? (
          <SpaceProvider me={me} spaces={workspaces}>
            <Frame>
              <Suspense fallback={<Loading />}>
                <Routes>
                  <Route path="/" element={<Find />} />
                  <Route path="/places/:id?" element={<Places />} />
                  <Route path="/items" element={<Items />} />
                  <Route path="/items/deleted" element={<Trash />} />
                  <Route path="/items/:id" element={<ItemPage />} />
                  <Route path="/items/:id/missing" element={<ItemMissing />} />
                  <Route path="/add" element={<AddItem />} />
                  <Route path="/add/shelf" element={<AddShelf />} />
                  <Route path="/scans/:id" element={<ScanPage />} />
                  <Route path="/loans" element={<Loans />} />
                  <Route path="/people/:id" element={<PersonPage />} />
                  <Route path="/transfers" element={<Transfers />} />
                  <Route path="/transfers/new" element={<SendPage />} />
                  <Route path="/activity" element={<Activity />} />
                  <Route path="/messages" element={<Messages />} />
                  <Route path="/more" element={<More />} />
                  <Route path="/account" element={<Account />} />
                  <Route path="/labels" element={<Labels />} />
                  <Route path="/workspace" element={<WorkspacePage />} />
                  <Route path="/packing" element={<PackingLists />} />
                  <Route path="/packing/:id" element={<PackingList />} />
                  <Route path="/workspaces/new" element={<NewWorkspace />} />
                  {me.isAdmin && <Route path="/admin" element={<Admin />} />}
                  <Route path="*" element={<NoSuchPage />} />
                </Routes>
              </Suspense>
            </Frame>
          </SpaceProvider>
        ) : (
          <FirstWorkspace me={me} />
        )
      }
    </Load>
  );
}
function FirstWorkspace({ me }: { me: Me }) {
  const path = useLocation().pathname;
  if (path === '/account')
    return (
      <main>
        <Account me={me} />
      </main>
    );
  return (
    <Welcome title={t('Create your first workspace')}>
      <p className="muted">
        {t('A workspace is one property, such as your house. If someone is going to invite you to theirs, ask them for the link instead.')}
      </p>
      <NewWorkspace bare />
      <Link to="/account">{t('Your account')}</Link>
    </Welcome>
  );
}
const NoSuchPage = () => (
  <Page title={t('Nothing here')}>
    <p>{t('There is nothing at this address. It may have been deleted or moved.')}</p>
    <LinkButton to="/">{t('Go to Find')}</LinkButton>
  </Page>
);

function Frame({ children }: { children: ReactNode }) {
  const { me, edits } = useSpace();
  const online = useOnline();
  const notices = useRead('notice.list', {});
  const unread = wantedNotices(notices.data ?? [], me.prefs).filter((n) => !n.readAt).length;
  const path = useLocation().pathname;
  useEffect(() => {
    // Newer browsers return a promise here, which React must not see.
    void window.scrollTo(0, 0);
  }, [path]);
  const links: [string, IconName, string][] = [
    ['/', 'search', t('Find')],
    ['/places', 'home', t('Places')],
    ['/items', 'list', t('Items')],
    ['/loans', 'swap', t('Loans')],
    ['/transfers', 'truck', t('Transfers')],
    ...(edits ? ([['/activity', 'clock', t('Activity')]] as [string, IconName, string][]) : []),
    ...(me.isAdmin ? ([['/admin', 'settings', t('Server settings')]] as [string, IconName, string][]) : []),
  ];
  const tabs: [string, IconName, string][] = [
    ['/', 'search', t('Find')],
    ['/places', 'home', t('Places')],
    ['/add', 'add', t('Add')],
    ['/loans', 'swap', t('Loans')],
    ['/more', 'more', t('More')],
  ];
  const more = ['/items', '/transfers', '/activity', '/admin', '/account', '/workspace', '/messages', '/packing', '/labels'];
  return (
    <>
      <a className="skip" href="#content">
        {t('Skip to the page')}
      </a>
      <div className="app">
        <div className="side">
          <div className="brand">
            <b>{APP_NAME}</b>
            <span>{APP_TAGLINE}</span>
          </div>
          <Switcher />
          <nav aria-label={t('Main')}>
            <ul>
              {links.map(([to, icon, label]) => (
                <li key={to}>
                  <NavLink to={to} end={to === '/'}>
                    <Icon name={icon} />
                    {label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <nav className="me" aria-label={t('You')}>
            <ul>
              <li>
                <NavLink to="/messages">
                  <Icon name="bell" />
                  {t('Messages')}
                  {unread > 0 && <span className="count">{unread}</span>}
                </NavLink>
              </li>
              <li>
                <NavLink to="/workspace">
                  <Icon name="user" />
                  {t('Workspace and members')}
                </NavLink>
              </li>
              <li>
                <NavLink to="/account">
                  <Icon name="lock" />
                  {me.name}
                </NavLink>
              </li>
            </ul>
          </nav>
        </div>
        <div>
          {!online && (
            <div className="bar" role="status">
              <Icon name="alert" />
              {t('Can’t reach the server. Trying again…')}
            </div>
          )}
          <div className="phone-top">
            <Switcher />
            <Link to="/account" className="face" aria-label={t('Your account')}>
              {me.name[0]?.toUpperCase()}
            </Link>
          </div>
          <main id="content" tabIndex={-1}>
            {children}
          </main>
        </div>
        <nav className="tabbar" aria-label={t('Main')}>
          <ul>
            {tabs.map(([to, icon, label]) => (
              <li key={to}>
                <NavLink
                  to={to}
                  end={to === '/'}
                  {...(to === '/more' && more.some((m) => path.startsWith(m)) ? { 'aria-current': 'page' as const } : {})}
                >
                  <Icon name={icon} size={24} />
                  {label}
                  {to === '/more' && unread > 0 && <span className="count">{unread}</span>}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <Conflicts />
      <Toasts />
    </>
  );
}
/** Two people moved the same thing, and this person decides. */
function Conflicts() {
  const list = useRead('conflict.list', {});
  const act = useAction();
  const [later, setLater] = useState<string[]>([]);
  const c = list.data?.find((x) => !later.includes(x.id));
  if (!c) return null;
  const keep = (which: 'mine' | 'theirs') => () => void act.run(() => change('conflict.resolve', { id: c.id, keep: which }));
  return (
    <Dialog title={t('Where should it be?')} onClose={() => setLater([...later, c.id])}>
      <p>{t('You and {name} both moved this: {item}', { name: c.other, item: c.name })}</p>
      <Outcome act={act} />
      <div className="stack tight">
        <Button saves busy={act.busy} onClick={keep('mine')}>
          {t('Your choice: {place}', { place: c.mine })}
        </Button>
        <Button saves busy={act.busy} onClick={keep('theirs')}>
          {t('{name}’s choice: {place}', { name: c.other, place: c.theirs })}
        </Button>
      </div>
    </Dialog>
  );
}
