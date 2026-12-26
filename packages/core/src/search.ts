import { sql } from 'drizzle-orm';
import { inChunks } from './commands-transfers';
import type { Db } from './engine';
import { relatedWords } from './everyday-words';
import { allowedErrors, editDistance, plain, singular, wordsOf } from './words';

export type Hit = { kind: 'item' | 'place'; id: string; score: number };
type Row = { kind: 'item' | 'place'; id: string; name: string; body: string; place_id: string | null };

/** Quotes text for the full-text index: any three letters in a row may match, so small typing errors still find rows. */
function trigrams(word: string): string[] {
  const out: string[] = [];
  for (let i = 0; i + 3 <= word.length; i++) out.push(`"${word.slice(i, i + 3)}"`);
  return out;
}
/** The same words come up in thousands of names, so each pair is compared once per search. */
type Known = Map<string, Map<string, number>>;
/** Each error can put in at most one letter that wasn't there, so words that lack more letters need no closer look. */
function lacksLetters(term: string, w: string, allowed: number): boolean {
  let missing = 0;
  for (const c of term) if (!w.includes(c) && ++missing > allowed) return true;
  return false;
}
function wordScore(known: Known, term: string, text: string[], weight: number): number {
  let before = known.get(term);
  if (!before) known.set(term, (before = new Map()));
  let best = 0;
  for (const w of text) {
    const old = before.get(w);
    if (old !== undefined) {
      if (old > best) best = old;
      continue;
    }
    let v = 0;
    if (w === term) v = 1;
    else if (term.length >= 2 && w.startsWith(term)) v = 0.85;
    else if (term.length >= 4 && w.includes(term)) v = 0.6;
    else {
      const allowed = allowedErrors(term.length);
      const d =
        allowed && !lacksLetters(term, w, allowed)
          ? editDistance(term, w.length > term.length + 1 ? w.slice(0, term.length) : w, allowed)
          : 9;
      if (d <= allowed) v = 0.7 - d * 0.15;
    }
    before.set(w, v);
    if (v > best) best = v;
  }
  return best * weight;
}

/**
 * Finds items and places. Every word should match the item itself or a place it is in.
 * The full-text index narrows thousands of rows to a few; the final order is worked out here.
 */ // FND-1
export function searchIds(db: Db, workspaceIds: string[], text: string, pathOf: (placeId: string | null) => string[], limit = 60): Hit[] {
  let terms = wordsOf(text);
  if (!terms.length) terms = plain(text).split(' ').filter(Boolean).map(singular);
  if (!terms.length || !workspaceIds.length) return [];
  const related = relatedWords(terms);
  const inWorkspaces = sql.join(
    workspaceIds.map((w) => sql`${w}`),
    sql`, `,
  );
  const candidates = (words: string[]): Row[] => {
    const grams = [...new Set(words.flatMap(trigrams))];
    const short = words.filter((w) => w.length < 3);
    const rows: Row[] = [];
    const pull = (match: ReturnType<typeof sql>) => {
      rows.push(
        ...db.all<Row>(
          sql`SELECT 'item' AS kind, i.id, i.name, f.body, i.place_id FROM ${match} JOIN search_docs d ON d.n = f.rowid JOIN items i ON i.id = d.id WHERE d.kind = 'item' AND i.workspace_id IN (${inWorkspaces}) LIMIT 1500`,
        ),
        ...db.all<Row>(
          sql`SELECT 'place' AS kind, p.id, p.name, f.body, p.parent_id AS place_id FROM ${match} JOIN search_docs d ON d.n = f.rowid JOIN places p ON p.id = d.id WHERE d.kind = 'place' AND p.workspace_id IN (${inWorkspaces}) LIMIT 1500`,
        ),
      );
    };
    if (grams.length)
      pull(
        sql`(SELECT rowid, name, body FROM search_fts WHERE search_fts MATCH ${grams.join(' OR ')} ORDER BY bm25(search_fts, 8.0, 1.0) LIMIT 3000) f`,
      );
    for (const w of short)
      pull(sql`(SELECT rowid, name, body FROM search_fts WHERE name LIKE ${w + '%'} OR name LIKE ${'% ' + w + '%'} LIMIT 1000) f`);
    return rows;
  };
  const known: Known = new Map();
  const paths = new Map<string | null, string[]>();
  const pathWords = (placeId: string | null) => {
    let list = paths.get(placeId);
    if (!list) paths.set(placeId, (list = pathOf(placeId).flatMap((n) => plain(n).split(' ').map(singular))));
    return list;
  };
  // Names share most of their words, so each is taken apart once.
  const parts = new Map<string, string[]>();
  const wordsIn = (name: string) => {
    const out: string[] = [];
    for (const piece of name.split(' ')) {
      let list = parts.get(piece);
      if (!list) parts.set(piece, (list = (/^[a-z0-9]+$/.test(piece) ? [piece] : plain(piece).split(' ').filter(Boolean)).map(singular)));
      for (const w of list) out.push(w);
    }
    return out;
  };
  const seen = new Map<string, Hit>();
  const score = (rows: Row[], words: string[], every: boolean, factor: number) => {
    for (const r of rows) {
      if (seen.has(r.id)) continue;
      const nameWords = wordsIn(r.name);
      const bodyWords = r.body === '' ? [] : plain(r.body).split(' ').map(singular);
      const own = words.map((w) => Math.max(wordScore(known, w, nameWords, 1), wordScore(known, w, bodyWords, 0.55)));
      if (!own.some((v) => v > 0)) continue;
      let total = 0;
      let missed = 0;
      words.forEach((w, i) => {
        const v = own[i]! || (every ? wordScore(known, w, pathWords(r.place_id), 0.4) : 0);
        if (v > 0) total += v;
        else missed++;
      });
      if (every && missed > 0) continue;
      const exact = plain(r.name) === plain(text) ? 1 : 0;
      seen.set(r.id, { kind: r.kind, id: r.id, score: factor * (total / (every ? words.length : 1)) + exact - nameWords.length * 0.004 });
    }
  };
  const rows = candidates(terms);
  score(rows, terms, true, 1);
  // Swapped letters in a short word share no three-letter group, so read every name when little was found.
  if (seen.size < 3 && terms.some((w) => w.length >= 4)) {
    const everything = (table: 'items' | 'places') => {
      const from = sql`FROM ${sql.raw(table)} WHERE deleted_at IS NULL AND workspace_id IN (${inWorkspaces})`;
      // All names in one piece are much faster to read than thousands of rows.
      const [all] = db.all<{ names: string }>(sql`SELECT json_group_array(DISTINCT name) AS names ${from}`);
      const names = (JSON.parse(all?.names ?? '[]') as string[]).filter((name) => {
        const words = wordsIn(name);
        return terms.some((term) => wordScore(known, term, words, 1) > 0);
      });
      return inChunks(names, (some) =>
        db.all<Row>(
          sql`SELECT ${table === 'items' ? 'item' : 'place'} AS kind, id, name, '' AS body, ${sql.raw(table === 'items' ? 'place_id' : 'parent_id')} AS place_id ${from} AND name IN (${sql.join(
            some.map((n) => sql`${n}`),
            sql`, `,
          )})`,
        ),
      );
    };
    score([...everything('items'), ...everything('places')], terms, true, 0.9);
  }
  // Things kept in a place whose name matches, such as everything in "Camping bin".
  const places = [...seen.values()].filter((h) => h.kind === 'place' && h.score > 0.6).slice(0, 10);
  for (const p of places) {
    for (const row of db.all<{
      id: string;
    }>(sql`WITH RECURSIVE inside(id) AS (SELECT ${p.id} UNION SELECT c.id FROM places c JOIN inside ON c.parent_id = inside.id WHERE c.deleted_at IS NULL)
      SELECT i.id FROM items i WHERE i.place_id IN (SELECT id FROM inside) AND i.deleted_at IS NULL LIMIT 200`)) {
      if (!seen.has(row.id)) seen.set(row.id, { kind: 'item', id: row.id, score: p.score * 0.5 });
    }
  }
  if (related.length) score(candidates(related), related, false, 0.35);
  if (seen.size < 5 && terms.length > 1) score(rows, terms, false, 0.2);
  return [...seen.values()].sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1)).slice(0, limit);
}
