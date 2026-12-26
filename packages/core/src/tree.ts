import type { Place } from './schema';

export type TreePlace = Pick<Place, 'id' | 'parentId' | 'name' | 'sort' | 'private' | 'allowedUserIds' | 'createdBy' | 'type' | 'code'>;
export const PATH_MARK = ' › ';

/** The places of one workspace, with the questions everything else asks about them. */
export class Tree<P extends TreePlace = Place> {
  readonly byId = new Map<string, P>();
  private kids = new Map<string | null, P[]>();

  constructor(list: P[]) {
    for (const p of list) this.byId.set(p.id, p);
    for (const p of list) {
      const parent = p.parentId && this.byId.has(p.parentId) ? p.parentId : null;
      const group = this.kids.get(parent);
      if (group) group.push(p);
      else this.kids.set(parent, [p]);
    }
    const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    for (const group of this.kids.values()) group.sort((a, b) => a.sort - b.sort || byName.compare(a.name, b.name));
  }
  get = (id: string | null | undefined) => (id ? this.byId.get(id) : undefined);
  children = (id: string | null) => this.kids.get(id) ?? [];

  /** From the top down to the place itself. */
  chain(id: string | null | undefined): P[] {
    const out: P[] = [];
    let p = this.get(id);
    while (p && !out.includes(p)) {
      out.unshift(p);
      p = this.get(p.parentId);
    }
    return out;
  }
  path = (id: string | null | undefined) =>
    this.chain(id)
      .map((p) => p.name)
      .join(PATH_MARK);

  /** The place and everything under it. */
  subtree(id: string): P[] {
    const root = this.get(id);
    if (!root) return [];
    const out = [root];
    for (let i = 0; i < out.length; i++) out.push(...this.children(out[i]!.id));
    return out;
  }
  height(id: string): number {
    return 1 + Math.max(0, ...this.children(id).map((c) => this.height(c.id)));
  }
  isInside = (id: string, ancestor: string) => this.chain(id).some((p) => p.id === ancestor);

  /** A private place hides itself and everything in it. */ // LOC-8
  canSee(id: string | null | undefined, userId: string): boolean {
    return this.chain(id).every((p) => !p.private || p.createdBy === userId || p.allowedUserIds.includes(userId));
  }
  get hasPrivate() {
    for (const p of this.byId.values()) if (p.private) return true;
    return false;
  }
}
