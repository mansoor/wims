import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import yazl from 'yazl';
import { t } from '@wims/core';
import { ctxFor, type Deps, type Req } from './deps';
import * as s from './schema';

/** One line of a table. A text that a spreadsheet would run as a formula gets a quote in front. */
export const csvLine = (cells: (string | number | null | undefined)[]) =>
  `${cells
    .map((c) => {
      if (typeof c === 'number') return String(c);
      const text = /^[=+\-@\t\r]/.test(c ?? '') ? `'${c}` : (c ?? '');
      return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
    })
    .join(',')}\r\n`;
/** The database takes a limited number of values at a time. */
const inParts = <T, R>(list: T[], run: (part: T[]) => R[]) =>
  Array.from({ length: Math.ceil(list.length / 500) }, (_, i) => run(list.slice(i * 500, i * 500 + 500))).flat();
const day = (at: number | null) => (at ? new Date(at).toISOString().slice(0, 10) : '');
/** A name that every computer can store. */
const fileName = (text: string) =>
  [...text]
    .filter((c) => c >= ' ' && !'\\/:*?"<>|'.includes(c))
    .join('')
    .replace(/[. ]+$/, '')
    .slice(0, 60)
    .trim() || 'photo';

/** All items and places of a workspace as two tables, with the photos beside them. */ // ITM-10
export function exportRoutes(app: FastifyInstance, d: Deps) {
  app.get('/api/workspaces/:id/export', (req: Req, reply) => {
    const { userId } = d.auth.requireUser(req);
    const ctx = ctxFor(d.db, userId);
    const id = req.params.id!;
    ctx.need(id, 'owner');
    const workspace = d.db.select().from(s.workspaces).where(eq(s.workspaces.id, id)).get()!;
    const tree = ctx.tree(id);
    const sees = (placeId: string | null) => ctx.canSee(id, placeId); // LOC-8
    const items = d.db
      .select()
      .from(s.items)
      .where(and(eq(s.items.workspaceId, id), isNull(s.items.deletedAt)))
      .orderBy(s.items.name, s.items.id)
      .all()
      .filter((i) => sees(i.placeId));
    const places = [...tree.byId.values()].filter((p) => sees(p.id)).map((p) => ({ p, path: tree.path(p.id) }));
    places.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));

    const zip = new yazl.ZipFile();
    const names = new Set<string>();
    /** Puts the pictures of one thing in the file, and gives back their names for the table. */
    const add = (folder: string, name: string, photos: s.Photo[]) =>
      photos
        .flatMap((p) => {
          if (!p.fileKey) return [];
          const base = `photos/${folder}/${fileName(name)}`;
          let to = `${base}.jpg`;
          for (let n = 2; names.has(to.toLowerCase()); n++) to = `${base} ${n}.jpg`;
          names.add(to.toLowerCase());
          // Pictures are already packed small.
          zip.addFile(d.photos.path(p.fileKey, 'full'), to, { compress: false });
          return [to];
        })
        .join('; ');
    const photosOf = (kind: 'item' | 'place', ids: string[]) => {
      const column = kind === 'item' ? s.photos.itemId : s.photos.placeId;
      const by = new Map<string, s.Photo[]>();
      for (const p of inParts(ids, (part) =>
        d.db
          .select()
          .from(s.photos)
          .where(and(inArray(column, part), eq(s.photos.kind, kind), isNull(s.photos.deletedAt)))
          .orderBy(s.photos.createdAt)
          .all(),
      )) {
        const owner = (kind === 'item' ? p.itemId : p.placeId)!;
        by.set(owner, [...(by.get(owner) ?? []), p]);
      }
      return by;
    };

    const ofItems = photosOf(
      'item',
      items.map((i) => i.id),
    );
    const itemLines = items.map((i) =>
      csvLine([
        i.name,
        i.quantity,
        i.category,
        tree.path(i.placeId),
        tree.get(i.placeId)?.code,
        i.tags.join('; '),
        i.color,
        i.brand,
        i.serial,
        i.purchasedOn,
        i.value,
        i.notes,
        i.ownership === 'borrowed' ? t('Borrowed') : t('Owned'),
        i.missingSince ? t('Missing') : i.inUseBy ? t('In use') : '',
        day(i.createdAt),
        add('items', i.name, ofItems.get(i.id) ?? []),
      ]),
    );
    const ofPlaces = photosOf(
      'place',
      places.map((x) => x.p.id),
    );
    const placeLines = places.map(({ p, path }) =>
      csvLine([p.name, path, p.code, p.kind || p.type, p.landmark, p.notes, add('places', p.name, ofPlaces.get(p.id) ?? [])]),
    );
    const table = (head: string[], lines: string[]) =>
      // The mark at the start makes spreadsheets read accents correctly.
      Buffer.from(`\uFEFF${csvLine(head)}${lines.join('')}`, 'utf8');
    zip.addBuffer(
      table(
        [
          t('Name'),
          t('Quantity'),
          t('Category'),
          t('Place'),
          t('Place code'),
          t('Tags'),
          t('Color'),
          t('Brand'),
          t('Serial number'),
          t('Purchased on'),
          t('Value'),
          t('Notes'),
          t('Owned or borrowed'),
          t('Status'),
          t('Added'),
          t('Photos'),
        ],
        itemLines,
      ),
      'items.csv',
    );
    zip.addBuffer(
      table([t('Name'), t('Full path'), t('Place code'), t('Type'), t('Where in the room'), t('Notes'), t('Photos')], placeLines),
      'places.csv',
    );
    zip.end();
    const name = `${fileName(workspace.name)} ${day(Date.now())}.zip`;
    void reply
      .header('cache-control', 'no-store')
      .header(
        'content-disposition',
        `attachment; filename="${name.replace(/[^\x20-\x7e]|"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      )
      .type('application/zip');
    zip.on('error', (e: Error) => (zip.outputStream as unknown as { destroy(e: Error): void }).destroy(e));
    return reply.send(zip.outputStream);
  });
}
