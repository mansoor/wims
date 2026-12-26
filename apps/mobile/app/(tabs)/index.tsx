import { t } from '@wims/core';
import { useState } from 'react';
import { ItemLine, PlaceLine, TopBar } from '../../src/parts';
import { useRead, useSpace } from '../../src/state';
import { Btn, Empty, Rows, Screen, Search, Section } from '../../src/ui';

// FND-1, FND-2, WS-5
export default function Find() {
  const { space, spaces, edits } = useSpace();
  const [typed, setTyped] = useState('');
  const [all, setAll] = useState(false);
  const q = typed.trim();
  const workspaceId = all ? undefined : space.id;
  const found = useRead('search', { q, workspaceId }, !!q).data;
  const recent = useRead('item.recent', { workspaceId }, !q).data;
  const scope = spaces.length > 1 && (
    <Btn kind="text" small onPress={() => setAll(!all)}>
      {all ? t('Only {name}', { name: space.name }) : t('All workspaces')}
    </Btn>
  );
  return (
    <Screen title={t('What are you looking for?')} back={false} top={<TopBar />}>
      <Search label={t('Search items and places')} placeholder={t('Drill, passport, blue bin…')} value={typed} onChangeText={setTyped} />
      {q ? (
        <Section title={all ? t('Found in all workspaces') : t('Found in {name}', { name: space.name })} right={scope}>
          {found && found.items.length + found.places.length > 0 ? (
            <Rows>
              {found.items.map((i) => (
                <ItemLine key={i.id} row={i} showSpace={all} />
              ))}
              {found.places.map((p) => (
                <PlaceLine key={p.id} row={p} showSpace={all} />
              ))}
            </Rows>
          ) : (
            <Empty
              action={
                edits && (
                  <Btn kind="primary" to={{ pathname: '/add/one', params: { name: q } }}>
                    {t('Add “{name}”', { name: q })}
                  </Btn>
                )
              }
            >
              {t('Nothing matches “{q}”.', { q })}
            </Empty>
          )}
        </Section>
      ) : (
        <>
          {!!recent?.missing.length && (
            <Section title={t('Missing')} alert>
              <Rows>
                {recent.missing.map((i) => (
                  <ItemLine key={i.id} row={i} showSpace={all} />
                ))}
              </Rows>
            </Section>
          )}
          <Section title={t('Looked up recently')} right={scope}>
            {recent?.recent.length ? (
              <Rows>
                {recent.recent.map((i) => (
                  <ItemLine key={i.id} row={i} showSpace={all} />
                ))}
              </Rows>
            ) : (
              <Empty action={edits && <Btn to="/add/one">{t('Add an item')}</Btn>}>{t('Nothing looked up yet.')}</Empty>
            )}
          </Section>
        </>
      )}
    </Screen>
  );
}
