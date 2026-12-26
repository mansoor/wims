/** The shown name. Changing it here changes it everywhere. The app ID and QR labels never use it. */
export const APP_NAME = 'WIMS';
export const APP_TAGLINE = 'Where Is My Stuff';
export const VERSION = '1.0.0';
/** Raised when the phone app and server can no longer talk to each other. */ // SRV-7
export const API_LEVEL = 1;
export const MIN_APP_API_LEVEL = 1;

export const LIMITS = {
  placeDepth: 8, // LOC-3
  itemPhotos: 10, // ITM-6
  scanPhotos: 10, // BLK-2
  passwordMin: 12, // ACC-2
  restoreDays: 30, // ITM-9, WS-6
  inviteDays: 7, // MEM-1
  resetMinutes: 30, // ACC-6
  name: 120,
  note: 4000,
} as const;

export const CATEGORIES = [
  'Tools',
  'Camping',
  'Electronics',
  'Kitchen',
  'Cleaning',
  'Furniture',
  'Documents',
  'Books',
  'Clothing',
  'Linens',
  'Toys',
  'Sports',
  'Garden',
  'Car',
  'Medicine',
  'Office',
  'Decorations',
  'Travel',
  'Hardware',
  'Paint',
  'Food',
  'Other',
] as const;

export const WORKSPACE_TYPES = ['house', 'office', 'vacation_home', 'storage_unit', 'other'] as const;
export const WORKSPACE_COLORS = ['#0E5A48', '#2F5FA8', '#C97A12', '#8A3FA0', '#B3364B', '#4A5952'] as const;
export const PLACE_TYPES = ['area', 'room', 'unit', 'section', 'container'] as const;
export const ROLES = ['viewer', 'member', 'owner'] as const;
export type Role = (typeof ROLES)[number];
export type PlaceType = (typeof PLACE_TYPES)[number];
export type WorkspaceType = (typeof WORKSPACE_TYPES)[number];
