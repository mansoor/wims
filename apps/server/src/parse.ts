import { z } from 'zod';
import { AppError, fields, t } from '@wims/core';

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const r = schema.safeParse(value ?? {});
  if (r.success) return r.data;
  const issue = r.error.issues[0];
  const own = issue && !/^(Invalid|Too|Unrecognized)/.test(issue.message);
  throw new AppError('invalid', own ? issue.message : t('Something in that request isn’t right.'), { field: issue?.path.join('.') });
}
export const email = z
  .string({ error: () => t('Please type an email address.') })
  .trim()
  .toLowerCase()
  .max(200)
  .regex(/^[^\s@<>"]+@[^\s@<>"]+$/, { error: () => t('That doesn’t look like an email address.') });
export const password = z.string({ error: () => t('Please type a password.') }).max(500);
export const personName = fields.name;
