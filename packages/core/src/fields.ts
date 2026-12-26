import { z } from 'zod';
import { LIMITS, PLACE_TYPES, ROLES, WORKSPACE_TYPES } from './config';
import { t } from './i18n';

export const id = z
  .string()
  .min(8)
  .max(200)
  .regex(/^[\w.:-]+$/);
export const name = z
  .string({ error: () => t('Please type a name.') })
  .trim()
  .min(1, { error: () => t('Please type a name.') })
  .max(LIMITS.name);
export const short = z.string().trim().max(LIMITS.name);
export const note = z.string().trim().max(LIMITS.note);
export const quantity = z.number().int().min(1).max(100_000);
export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: () => t('Please choose a date.') });
export const fraction = z.number().min(0).max(1);
export const box = z.object({ x: fraction, y: fraction, w: fraction, h: fraction });
export const points = z
  .array(z.tuple([fraction, fraction]))
  .min(3)
  .max(40);
export const role = z.enum(ROLES);
export const placeType = z.enum(PLACE_TYPES);
export const workspaceType = z.enum(WORKSPACE_TYPES);
export const tags = z.array(z.string().trim().min(1).max(40)).max(30);
export const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

export const itemFields = {
  category: short,
  color: short,
  brand: short,
  tags,
  quantity,
  notes: note,
  serial: short,
  purchasedOn: z.union([day, z.literal('')]),
  value: z.number().min(0).max(1e9).nullable(),
  keywords: z.string().max(400),
};
export const placeFields = {
  kind: short,
  color: short,
  wall: short,
  side: short,
  landmark: short,
  notes: note,
};
export const optional = <T extends Record<string, z.ZodType>>(shape: T) => z.object(shape).partial().shape;
