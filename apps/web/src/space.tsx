import { roleSentence, t } from '@wims/core';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { cache, call, canEdit, type Me, type Space } from './api';
import { Button, Dialog, Dot, Icon } from './ui';

type Value = { me: Me; space: Space; spaces: Space[]; switchTo: (id: string) => void; edits: boolean; owns: boolean };
const Current = createContext<Value | null>(null);
export const useSpace = () => useContext(Current)!;

/** Remembers the last used workspace here and on the server. */ // WS-3
export function SpaceProvider({ me, spaces, children }: { me: Me; spaces: Space[]; children: ReactNode }) {
  const [id, setId] = useState(() => localStorage.getItem('workspace') ?? me.prefs.lastWorkspaceId);
  const space = spaces.find((s) => s.id === id) ?? spaces.find((s) => s.id === me.prefs.lastWorkspaceId) ?? spaces[0]!;
  const switchTo = (next: string) => {
    localStorage.setItem('workspace', next);
    setId(next);
    void call('PATCH', '/me', { prefs: { lastWorkspaceId: next } })
      .then((m) => cache.setQueryData(['me'], m))
      .catch(() => undefined);
  };
  return (
    <Current.Provider value={{ me, space, spaces, switchTo, edits: canEdit(space.role), owns: space.role === 'owner' }}>
      {children}
    </Current.Provider>
  );
}

/** Shows where you are, and changes it in two taps. */ // WS-2
export function Switcher() {
  const { space, spaces, switchTo } = useSpace();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  return (
    <>
      <button
        type="button"
        className="switch"
        onClick={() => setOpen(true)}
        aria-label={t('Switch workspace. Now in {name}', { name: space.name })}
      >
        <Dot color={space.color} />
        <span>{space.name}</span>
        <Icon name="updown" size={20} />
      </button>
      {open && (
        <Dialog title={t('Switch workspace')} onClose={() => setOpen(false)}>
          <div className="choice big">
            <div className="stack tight">
              {spaces.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="btn outline"
                  style={{
                    justifyContent: 'flex-start',
                    textAlign: 'left',
                    padding: '12px 16px',
                    ...(s.id === space.id ? { borderColor: 'var(--primary)', borderWidth: 2 } : {}),
                  }}
                  aria-current={s.id === space.id || undefined}
                  onClick={() => {
                    switchTo(s.id);
                    setOpen(false);
                    // A page about one thing in the old workspace makes no sense in the new one.
                    const top = `/${location.pathname.split('/')[1]}`;
                    if (['/places', '/items', '/transfers', '/workspace', '/scans', '/packing', '/people'].includes(top))
                      void navigate(top === '/scans' ? '/add' : top === '/packing' ? '/transfers' : top === '/people' ? '/loans' : top);
                  }}
                >
                  <Dot color={s.color} />
                  <span>
                    <b style={{ display: 'block', fontSize: '1.0625rem' }}>{s.name}</b>
                    <span className="hint">{roleSentence(s.role)}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="foot">
            <Button kind="text" onClick={() => (setOpen(false), void navigate('/workspaces/new'))}>
              {t('Add a workspace')}
            </Button>
            <Button kind="quiet" onClick={() => setOpen(false)}>
              {t('Close')}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
