import { APP_NAME, t, type Reminder } from '@wims/core';
import * as N from 'expo-notifications';
import { Platform } from 'react-native';

N.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});
export async function askToNotify(): Promise<boolean> {
  const now = await N.getPermissionsAsync();
  if (now.granted) return true;
  return now.canAskAgain ? (await N.requestPermissionsAsync()).granted : false;
}
/** Replaces every waiting reminder with the current plan. They sit on this phone, so no push service is needed. */ // MEM-5, LON-7
export async function scheduleReminders(list: Reminder[]) {
  if (!(await N.getPermissionsAsync()).granted) return;
  if (Platform.OS === 'android')
    await N.setNotificationChannelAsync('reminders', { name: t('Reminders'), importance: N.AndroidImportance.DEFAULT });
  await N.cancelAllScheduledNotificationsAsync();
  for (const r of list)
    await N.scheduleNotificationAsync({
      identifier: r.id,
      content: { title: r.title, body: r.body, data: { url: r.url, app: APP_NAME } },
      trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: 'reminders' },
    });
}
/** Opens the right screen when a reminder is tapped. */
export function onReminder(open: (url: string) => void) {
  const go = (r: N.NotificationResponse | null) => {
    const url = r?.notification.request.content.data?.url;
    if (typeof url === 'string' && url.startsWith('/')) open(url);
  };
  go(N.getLastNotificationResponse());
  const s = N.addNotificationResponseReceivedListener(go);
  return () => s.remove();
}
