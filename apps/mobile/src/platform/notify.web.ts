import type { Reminder } from '@wims/core';
export const askToNotify = async () => true;
export const scheduleReminders = async (list: Reminder[]) => void ((globalThis as { reminders?: Reminder[] }).reminders = list);
export const onReminder = (_open: (url: string) => void) => () => undefined;
