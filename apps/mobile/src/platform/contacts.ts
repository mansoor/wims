import { Contact, ContactField } from 'expo-contacts';

/** Opens the phone's own contact list. Only the one that is picked is read. */ // LON-3
export async function pickContact(): Promise<{ name: string; phone: string; email: string } | null> {
  const c = await Contact.presentPicker();
  if (!c) return null;
  const d = await c.getDetails([ContactField.FULL_NAME, ContactField.PHONES, ContactField.EMAILS]);
  return { name: d.fullName ?? '', phone: d.phones?.[0]?.number ?? '', email: d.emails?.[0]?.address ?? '' };
}
