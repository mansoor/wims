import nodemailer from 'nodemailer';
import { APP_NAME, AppError, t } from '@wims/core';
import type { SettingsStore } from './settings';

export type Mail = { to: string; subject: string; lines: string[]; button?: { text: string; url: string } };
const escape = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Any standard mail account. */ // SRV-5
export async function sendMail(settings: SettingsStore, mail: Mail) {
  const m = settings.get('smtp');
  if (!settings.emailOn) throw new AppError('unavailable', t('Email isn’t set up on this server.'));
  const transport = nodemailer.createTransport({
    host: m.host,
    port: m.port,
    secure: m.secure,
    auth: m.user ? { user: m.user, pass: settings.secret('smtp') } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  const foot = t('Sent by your family’s own {app} server.', { app: APP_NAME });
  await transport.sendMail({
    from: { name: APP_NAME, address: m.from },
    to: { name: '', address: mail.to },
    subject: mail.subject.replace(/[\r\n]+/g, ' '),
    text: [...mail.lines, ...(mail.button ? [mail.button.url] : []), foot].join('\n\n'),
    html: `<div style="font:16px/1.5 sans-serif;color:#14211C;max-width:520px">${mail.lines.map((l) => `<p>${escape(l)}</p>`).join('')}${
      mail.button
        ? `<p><a href="${escape(mail.button.url)}" style="display:inline-block;background:#0E5A48;color:#fff;padding:12px 20px;border-radius:12px;text-decoration:none">${escape(mail.button.text)}</a></p><p style="color:#55645D;font-size:14px">${escape(mail.button.url)}</p>`
        : ''
    }<p style="color:#55645D;font-size:14px">${escape(foot)}</p></div>`,
  });
}
