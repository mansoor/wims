import { t } from './i18n';
import type { Notice } from './schema';

/** One sentence for each message inside the app, and where it leads. */ // MEM-5, ACC-7, AUD-10, AUD-11
export function noticeText(n: Pick<Notice, 'type' | 'data'>): string {
  const d = n.data;
  const v = {
    name: d.fromName ?? t('Someone'),
    item: d.itemName ?? '',
    place: d.place ?? '',
    workspace: d.workspace ?? '',
    email: d.email ?? '',
  };
  switch (n.type) {
    case 'ask':
      return t('{name} asks: do you have this? {item}', v);
    case 'ask_reply':
      return d.answer === 'yes' ? t('{name} has it: {item}', v) : t('{name} doesn’t have it: {item}', v);
    case 'item_found':
      return t('{name} found {item}. It’s in {place}.', v);
    case 'transfer_arriving':
      return t('{name} is sending {item} to {workspace}.', v);
    case 'transfer_arrived':
      return t('{item} arrived at {workspace}.', v);
    case 'invited':
      return t('{name} invited you to {workspace}.', v);
    case 'password_changed':
      return t('Your password was changed. If this wasn’t you, tell the server admin now.');
    case 'email_changed':
      return t('Your email address was changed to {email}. If this wasn’t you, tell the server admin now.', v);
    case 'password_set':
      return t('{name} gave you a new password. If you haven’t chosen your own since, do that under Your account.', v);
    case 'two_step_on':
      return t('Two-step sign-in was turned on for your account.');
    case 'two_step_off':
      return t('Two-step sign-in was turned off for your account. If you didn’t ask for this, tell the server admin now.');
    case 'recovery_used':
      return t('A recovery code was used for your account. If this wasn’t you, change your password now.');
    case 'comment':
      return t('{name} left you a comment on {item}.', v);
    case 'backup_old':
      return t('There has been no backup for a while. Check Server settings.');
  }
}
