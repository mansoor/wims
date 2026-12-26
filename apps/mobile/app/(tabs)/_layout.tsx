import { colors, t, type IconName } from '@wims/core';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNotices } from '../../src/state';
import { Icon, font } from '../../src/ui';

export default function TabBar() {
  const { bottom } = useSafeAreaInsets();
  const unread = useNotices().filter((n) => !n.readAt).length;
  const tab = (icon: IconName, title: string) => ({
    title,
    tabBarAccessibilityLabel: title,
    tabBarIcon: ({ color }: { color: unknown }) => <Icon name={icon} color={color as string} />,
  });
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { ...font(600), fontSize: 12, lineHeight: 16 },
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.line, height: 66 + bottom, paddingTop: 6 },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" options={tab('search', t('Find'))} />
      <Tabs.Screen name="places" options={tab('home', t('Places'))} />
      <Tabs.Screen name="add" options={tab('camera', t('Add'))} />
      <Tabs.Screen name="loans" options={tab('swap', t('Loans'))} />
      <Tabs.Screen
        name="more"
        options={{
          ...tab('more', t('More')),
          ...(unread ? { tabBarBadge: unread, tabBarAccessibilityLabel: t('More, {n} new messages', { n: unread }) } : {}),
        }}
      />
    </Tabs>
  );
}
