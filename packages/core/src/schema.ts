import { integer, index, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { PlaceType, Role, WorkspaceType } from './config';

export type Point = [number, number];
export type Box = { x: number; y: number; w: number; h: number };

const id = () => text('id').primaryKey();
const rev = () => integer('rev').notNull().default(0);
const json = <T>(name: string) => text(name, { mode: 'json' }).$type<T>();
const flag = (name: string) => integer(name, { mode: 'boolean' });

/** Names of people who share a workspace. Kept apart from sign-in data, which never leaves the server. */
export const profiles = sqliteTable('profiles', { id: id(), name: text('name').notNull(), rev: rev() });

export const workspaces = sqliteTable('workspaces', {
  id: id(),
  name: text('name').notNull(),
  type: text('type').$type<WorkspaceType>().notNull(),
  address: text('address').notNull().default(''),
  color: text('color').notNull(),
  icon: text('icon').notNull().default('home'),
  coverPhotoId: text('cover_photo_id'),
  createdAt: integer('created_at').notNull(),
  deletedAt: integer('deleted_at'),
  /** Raised when what members may see changes, so phones fetch everything again. */
  epoch: integer('epoch').notNull().default(1),
  rev: rev(),
});

export const memberships = sqliteTable(
  'memberships',
  {
    id: id(),
    workspaceId: text('workspace_id').notNull(),
    userId: text('user_id').notNull(),
    role: text('role').$type<Role>().notNull(),
    createdAt: integer('created_at').notNull(),
    removedAt: integer('removed_at'),
    rev: rev(),
  },
  (x) => [uniqueIndex('memberships_ws_user').on(x.workspaceId, x.userId), index('memberships_user').on(x.userId)],
);

export const places = sqliteTable(
  'places',
  {
    id: id(),
    workspaceId: text('workspace_id').notNull(),
    parentId: text('parent_id'),
    type: text('type').$type<PlaceType>().notNull(),
    name: text('name').notNull(),
    nameEdited: flag('name_edited').notNull().default(false),
    code: text('code').notNull(),
    sort: real('sort').notNull().default(0),
    /** What it is: rack, cabinet, shelf, drawer, door, bin. Used in words such as "second shelf from the top". */
    kind: text('kind').notNull().default(''),
    color: text('color').notNull().default(''),
    wall: text('wall').notNull().default(''),
    /** Position within the parent, such as "on the right". */
    side: text('side').notNull().default(''),
    /** Such as "left of the water heater". */
    landmark: text('landmark').notNull().default(''),
    notes: text('notes').notNull().default(''),
    private: flag('private').notNull().default(false),
    allowedUserIds: json<string[]>('allowed_user_ids').notNull().default([]),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    transferId: text('transfer_id'),
    fieldTimes: json<Record<string, number>>('field_times').notNull().default({}),
    deletedAt: integer('deleted_at'),
    rev: rev(),
  },
  (x) => [
    index('places_parent').on(x.workspaceId, x.parentId),
    index('places_code').on(x.workspaceId, x.code),
    index('places_rev').on(x.workspaceId, x.rev),
  ],
);

export type PhotoKind = 'place' | 'item' | 'loan' | 'scan' | 'cover';
export const photos = sqliteTable(
  'photos',
  {
    id: id(),
    workspaceId: text('workspace_id').notNull(),
    kind: text('kind').$type<PhotoKind>().notNull(),
    placeId: text('place_id'),
    itemId: text('item_id'),
    loanId: text('loan_id'),
    scanId: text('scan_id'),
    /** Random file name on the server. Null until the picture has arrived. */
    fileKey: text('file_key'),
    width: integer('width').notNull().default(0),
    height: integer('height').notNull().default(0),
    /** Set when this picture is a part of another one. */
    sourcePhotoId: text('source_photo_id'),
    crop: json<Box>('crop'),
    sort: real('sort').notNull().default(0),
    takenBy: text('taken_by').notNull(),
    createdAt: integer('created_at').notNull(),
    deletedAt: integer('deleted_at'),
    rev: rev(),
  },
  (x) => [
    index('photos_place').on(x.placeId),
    index('photos_item').on(x.itemId),
    index('photos_scan').on(x.scanId),
    index('photos_rev').on(x.workspaceId, x.rev),
  ],
);

/** Where a place is on a photo of its parent. */
export const outlines = sqliteTable(
  'outlines',
  {
    id: id(),
    workspaceId: text('workspace_id').notNull(),
    placeId: text('place_id').notNull(),
    photoId: text('photo_id').notNull(),
    points: json<Point[]>('points').notNull(),
    deletedAt: integer('deleted_at'),
    rev: rev(),
  },
  (x) => [index('outlines_place').on(x.placeId), index('outlines_photo').on(x.photoId)],
);

export const items = sqliteTable(
  'items',
  {
    id: id(),
    workspaceId: text('workspace_id').notNull(),
    /** Null means Unsorted. */
    placeId: text('place_id'),
    name: text('name').notNull(),
    category: text('category').notNull().default(''),
    color: text('color').notNull().default(''),
    brand: text('brand').notNull().default(''),
    tags: json<string[]>('tags').notNull().default([]),
    quantity: integer('quantity').notNull().default(1),
    notes: text('notes').notNull().default(''),
    serial: text('serial').notNull().default(''),
    purchasedOn: text('purchased_on').notNull().default(''),
    value: real('value'),
    ownership: text('ownership').$type<'owned' | 'borrowed'>().notNull().default('owned'),
    /** Extra everyday words suggested by AI, for search only. */
    keywords: text('keywords').notNull().default(''),
    inUseBy: text('in_use_by'),
    inUseSince: integer('in_use_since'),
    missingBy: text('missing_by'),
    missingSince: integer('missing_since'),
    transferId: text('transfer_id'),
    /** The review it was added from, so a whole group can be undone. */
    scanId: text('scan_id'),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    fieldTimes: json<Record<string, number>>('field_times').notNull().default({}),
    deletedAt: integer('deleted_at'),
    rev: rev(),
  },
  (x) => [
    index('items_place').on(x.workspaceId, x.placeId),
    index('items_transfer').on(x.transferId),
    index('items_rev').on(x.workspaceId, x.rev),
  ],
);

export const EVENT_TYPES = [
  'looked',
  'found',
  'took',
  'put_back',
  'not_here',
  'missing',
  'moved',
  'added',
  'edited',
  'deleted',
  'restored',
  'lent',
  'returned',
  'borrowed',
  'gave_back',
  'sent',
  'arrived',
  'send_canceled',
  'member_added',
  'member_changed',
  'member_removed',
  'workspace_edited',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export type EventData = {
  name?: string;
  from?: string;
  to?: string;
  person?: string;
  quantity?: number;
  note?: string;
  count?: number;
  workspace?: string;
  role?: string;
  /** Earlier and later values of edited fields. */
  changes?: Record<string, { from: unknown; to: unknown; kept?: 'from' | 'to' }>;
};
/** Append only: lookups, finds, moves, loans and edits. */ // AUD-8
export const events = sqliteTable(
  'events',
  {
    id: id(),
    workspaceId: text('workspace_id').notNull(),
    itemId: text('item_id'),
    placeId: text('place_id'),
    actorId: text('actor_id').notNull(),
    type: text('type').$type<EventType>().notNull(),
    at: integer('at').notNull(),
    receivedAt: integer('received_at').notNull(),
    fromPlaceId: text('from_place_id'),
    toPlaceId: text('to_place_id'),
    data: json<EventData>('data').notNull().default({}),
    rev: rev(),
  },
  (x) => [
    index('events_item').on(x.itemId, x.at),
    index('events_place').on(x.placeId, x.at),
    index('events_ws').on(x.workspaceId, x.at),
    index('events_rev').on(x.workspaceId, x.rev),
  ],
);

export const people = sqliteTable(
  'people',
  {
    id: id(),
    workspaceId: text('workspace_id').notNull(),
    name: text('name').notNull(),
    phone: text('phone').notNull().default(''),
    email: text('email').notNull().default(''),
    deletedAt: integer('deleted_at'),
    rev: rev(),
  },
  (x) => [index('people_ws').on(x.workspaceId)],
);

export type Reminders = { on: boolean; daysBefore: number };
export const loans = sqliteTable(
  'loans',
  {
    id: id(),
    workspaceId: text('workspace_id').notNull(),
    itemId: text('item_id').notNull(),
    personId: text('person_id').notNull(),
    direction: text('direction').$type<'lent' | 'borrowed'>().notNull(),
    quantity: integer('quantity').notNull().default(1),
    returnedQuantity: integer('returned_quantity').notNull().default(0),
    startOn: text('start_on').notNull(),
    dueOn: text('due_on'),
    closedAt: integer('closed_at'),
    conditionOut: text('condition_out').notNull().default(''),
    conditionBack: text('condition_back').notNull().default(''),
    note: text('note').notNull().default(''),
    fromPlaceId: text('from_place_id'),
    remind: json<Reminders>('remind').notNull().default({ on: true, daysBefore: 1 }),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    deletedAt: integer('deleted_at'),
    rev: rev(),
  },
  (x) => [index('loans_item').on(x.itemId), index('loans_person').on(x.personId), index('loans_ws').on(x.workspaceId)],
);

export type TransferSummary = { title: string; itemCount: number; names: string[]; code?: string };
export const transfers = sqliteTable(
  'transfers',
  {
    id: id(),
    sourceId: text('source_id').notNull(),
    destId: text('dest_id').notNull(),
    destPlaceId: text('dest_place_id'),
    status: text('status').$type<'in_transit' | 'arrived' | 'canceled'>().notNull(),
    temporary: flag('temporary').notNull().default(false),
    returnOn: text('return_on'),
    summary: json<TransferSummary>('summary').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    closedBy: text('closed_by'),
    closedAt: integer('closed_at'),
    rev: rev(),
  },
  (x) => [index('transfers_source').on(x.sourceId), index('transfers_dest').on(x.destId)],
);

export const transferEntries = sqliteTable(
  'transfer_entries',
  {
    id: id(),
    transferId: text('transfer_id').notNull(),
    kind: text('kind').$type<'item' | 'place'>().notNull(),
    targetId: text('target_id').notNull(),
    originalPlaceId: text('original_place_id'),
    /** Set when only part of a quantity was sent. */
    splitFromId: text('split_from_id'),
    rev: rev(),
  },
  (x) => [index('transfer_entries_transfer').on(x.transferId)],
);

/** Things to take on a trip, ticked off on packing and arrival. */ // MOV-11
export const packingLists = sqliteTable('packing_lists', {
  id: id(),
  workspaceId: text('workspace_id').notNull(),
  name: text('name').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: integer('created_at').notNull(),
  deletedAt: integer('deleted_at'),
  rev: rev(),
});
export const packingEntries = sqliteTable(
  'packing_entries',
  {
    id: id(),
    workspaceId: text('workspace_id').notNull(),
    listId: text('list_id').notNull(),
    itemId: text('item_id').notNull(),
    packedAt: integer('packed_at'),
    arrivedAt: integer('arrived_at'),
    deletedAt: integer('deleted_at'),
    rev: rev(),
  },
  (x) => [index('packing_entries_list').on(x.listId)],
);

/** What people tell each other about an item or a place. */ // MEM-7
export const comments = sqliteTable(
  'comments',
  {
    id: id(),
    workspaceId: text('workspace_id').notNull(),
    /** One of these two is set. */
    itemId: text('item_id'),
    placeId: text('place_id'),
    text: text('text').notNull(),
    /** Who was named, and got a message. */
    toUserIds: json<string[]>('to_user_ids').notNull().default([]),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    deletedAt: integer('deleted_at'),
    rev: rev(),
  },
  (x) => [index('comments_item').on(x.itemId), index('comments_place').on(x.placeId), index('comments_rev').on(x.workspaceId, x.rev)],
);

export type ScanStatus = 'draft' | 'queued' | 'working' | 'ready' | 'failed' | 'accepted' | 'discarded';
/** One thing found in a photo, before anyone has confirmed it. */
export type ItemSuggestion = {
  id: string;
  n: number;
  photoId: string;
  box: Box | null;
  name: string;
  category: string;
  quantity: number;
  color: string;
  brand: string;
  tags: string[];
  keywords: string;
  confidence: number;
  on: boolean;
  /** Why it needs a look first. */
  flag: '' | 'unsure' | 'duplicate' | 'gone';
  container: boolean;
  placeId: string | null;
  duplicateOf: { id: string; name: string; quantity: number; place: string } | null;
  duplicateChoice: 'new' | 'add' | 'skip';
  drawn: boolean;
};
export type PlaceSuggestion = {
  id: string;
  n: number;
  photoId: string;
  box: Box | null;
  type: PlaceType;
  kind: string;
  name: string;
  color: string;
  label: string;
  wall: string;
  side: string;
  landmark: string;
  sections: { kind: string; count: number; boxes: (Box | null)[] };
  confidence: number;
  accepted: boolean;
  flag: '' | 'unsure' | 'known' | 'changed';
  /** The place already saved that this matches. */
  matchId: string | null;
  drawn: boolean;
};
export type ScanSuggestions = {
  items: ItemSuggestion[];
  places: PlaceSuggestion[];
  roomType: string;
  /** Known items no longer seen on the shelf. */
  goneItemIds: string[];
};
export type ScanPurpose = 'room' | 'shelf' | 'one';
export const scans = sqliteTable(
  'scans',
  {
    id: id(),
    workspaceId: text('workspace_id').notNull(),
    purpose: text('purpose').$type<ScanPurpose>().notNull(),
    placeId: text('place_id'),
    title: text('title').notNull().default(''),
    status: text('status').$type<ScanStatus>().notNull(),
    suggestions: json<ScanSuggestions>('suggestions').notNull(),
    error: text('error').notNull().default(''),
    /** Quantities added to items that already existed, so they can be undone. */
    applied: json<Record<string, number>>('applied').notNull().default({}),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    rev: rev(),
  },
  (x) => [index('scans_ws').on(x.workspaceId, x.status)],
);

/** Two people moved the same thing. The second one decides. */
export const conflicts = sqliteTable(
  'conflicts',
  {
    id: id(),
    workspaceId: text('workspace_id').notNull(),
    userId: text('user_id').notNull(),
    kind: text('kind').$type<'item' | 'place'>().notNull(),
    targetId: text('target_id').notNull(),
    minePlaceId: text('mine_place_id'),
    theirsPlaceId: text('theirs_place_id'),
    theirsBy: text('theirs_by'),
    at: integer('at').notNull(),
    resolvedAt: integer('resolved_at'),
    rev: rev(),
  },
  (x) => [index('conflicts_user').on(x.userId)],
);

export type NoticeType =
  | 'ask'
  | 'ask_reply'
  | 'item_found'
  | 'transfer_arriving'
  | 'transfer_arrived'
  | 'invited'
  | 'password_changed'
  | 'email_changed'
  | 'password_set'
  | 'two_step_on'
  | 'two_step_off'
  | 'recovery_used'
  | 'comment'
  | 'backup_old';
export type NoticeData = {
  itemId?: string;
  placeId?: string;
  itemName?: string;
  fromUserId?: string;
  fromName?: string;
  place?: string;
  transferId?: string;
  workspace?: string;
  answer?: 'yes' | 'no';
  email?: string;
  invitationId?: string;
};
export const notices = sqliteTable(
  'notices',
  {
    id: id(),
    userId: text('user_id').notNull(),
    workspaceId: text('workspace_id'),
    type: text('type').$type<NoticeType>().notNull(),
    data: json<NoticeData>('data').notNull().default({}),
    createdAt: integer('created_at').notNull(),
    readAt: integer('read_at'),
    reply: text('reply').$type<'yes' | 'no'>(),
    rev: rev(),
  },
  (x) => [index('notices_user').on(x.userId, x.rev)],
);

/** IDs that left a workspace for good, so phones can drop them. */
export const tombstones = sqliteTable(
  'tombstones',
  {
    workspaceId: text('workspace_id').notNull(),
    tableName: text('table_name').notNull(),
    rowId: text('row_id').notNull(),
    rev: rev(),
  },
  (x) => [primaryKey({ columns: [x.workspaceId, x.tableName, x.rowId] }), index('tombstones_rev').on(x.workspaceId, x.rev)],
);

/** Tables a phone holds, with rows chosen by workspace. */
export const workspaceTables = {
  memberships,
  places,
  photos,
  outlines,
  items,
  events,
  people,
  loans,
  packingLists,
  packingEntries,
  comments,
  scans,
} as const;

export type Workspace = typeof workspaces.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type Place = typeof places.$inferSelect;
export type Photo = typeof photos.$inferSelect;
export type Outline = typeof outlines.$inferSelect;
export type Item = typeof items.$inferSelect;
export type Event = typeof events.$inferSelect;
export type Person = typeof people.$inferSelect;
export type Loan = typeof loans.$inferSelect;
export type Transfer = typeof transfers.$inferSelect;
export type Scan = typeof scans.$inferSelect;
export type Conflict = typeof conflicts.$inferSelect;
export type Comment = typeof comments.$inferSelect;
export type Notice = typeof notices.$inferSelect;
