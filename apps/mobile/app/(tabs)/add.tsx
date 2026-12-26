import { t } from '@wims/core';
import { useRouter } from 'expo-router';
import { TopBar } from '../../src/parts';
import { useSpace } from '../../src/state';
import { Empty, Icon, Row, Rows, Screen } from '../../src/ui';

export default function Add() {
  const { space, edits } = useSpace();
  const router = useRouter();
  return (
    <Screen title={t('Add')} back={false} top={<TopBar />}>
      {edits ? (
        <Rows>
          <Row
            left={<Icon name="pencil" />}
            title={t('One item')}
            lines={t('Type its name, with or without photos')}
            onPress={() => router.push('/add/one')}
          />
          <Row
            left={<Icon name="home" />}
            title={t('A place')}
            lines={t('A room, a rack, a shelf or a bin')}
            onPress={() => router.push('/place/new')}
          />
        </Rows>
      ) : (
        <Empty>{t('You can look at {name}, but not add to it.', { name: space.name })}</Empty>
      )}
    </Screen>
  );
}
