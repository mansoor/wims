import { nItems, nPlaces, t } from '@wims/core';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { TopBar } from '../../src/parts';
import { labelPlace, Scanner } from '../../src/scanner';
import { app, useRead, useSpace } from '../../src/state';
import { Btn, Code, Empty, Icon, Row, Rows, Screen, Txt } from '../../src/ui';

// LOC-4
export default function Places() {
  const { space, edits } = useSpace();
  const router = useRouter();
  const [scan, setScan] = useState(false);
  const tree = useRead('place.tree', { workspaceId: space.id }).data ?? { places: [], unsorted: 0 };
  const top = tree.places.filter((p) => !p.parentId);
  const total = top.reduce((n, p) => n + p.items, tree.unsorted);
  const add = edits && (
    <Btn kind="primary" to="/place/new">
      {t('Add a place')}
    </Btn>
  );
  return (
    <Screen
      title={t('Places')}
      sub={t('{items} in {places}', { items: nItems(total), places: nPlaces(tree.places.length) })}
      back={false}
      top={<TopBar />}
      right={
        <Btn small icon="qr" onPress={() => setScan(true)}>
          {t('Scan a label')}
        </Btn>
      }
      foot={top.length > 0 && add}
    >
      {tree.places.length + tree.unsorted === 0 ? (
        <Empty action={add}>
          {edits ? t('Add your first room, then the racks, shelves and bins in it.') : t('There are no places yet.')}
        </Empty>
      ) : (
        <Rows>
          {top.map((p) => (
            <Row
              key={p.id}
              left={<Icon name={p.private ? 'lock' : p.type === 'container' ? 'box' : 'home'} />}
              title={p.name}
              lines={nItems(p.items)}
              right={<Code>{p.code}</Code>}
              onPress={() => router.push(`/place/${p.id}`)}
            />
          ))}
          <Row
            left={<Icon name="box" />}
            title={t('Unsorted')}
            lines={t('Items without a place')}
            right={<Txt w={700}>{tree.unsorted}</Txt>}
            onPress={() => router.push('/place/unsorted')}
          />
        </Rows>
      )}
      {scan && (
        <Scanner
          title={t('Scan a label')}
          hint={t('Point the camera at the square code on the label.')}
          onClose={() => setScan(false)}
          onCode={(text) => {
            const id = labelPlace(text);
            const place = id && openable(id);
            if (!place) return t('That code isn’t one of your places. If the label is new, wait for the next sync.');
            setScan(false);
            router.push(`/place/${id}`);
          }}
        />
      )}
    </Screen>
  );
}
/** Only places this person may see are on the phone, so others are simply unknown. */ // LOC-7
const openable = (id: string) => {
  try {
    return app.store!.read('place.get', { id });
  } catch {
    return null;
  }
};
