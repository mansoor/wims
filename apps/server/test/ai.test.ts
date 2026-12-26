import { createServer, type IncomingHttpHeaders, type Server as Http } from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ItemSuggestion, ScanSuggestions } from '@wims/core';
import { claudeSize } from '../src/ai/providers';
import { readItems, readRoom } from '../src/ai/types';
import type { AiProviderName } from '../src/settings';
import { shelfPicture } from '../src/sample';
import { household, newId, type Client, type Server } from './server';

type Call = { url: string; headers: IncomingHttpHeaders; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
type Answer = { status?: number; headers?: Record<string, string>; body: string };

/** Plays the AI service on this machine. */
class StandIn {
  calls: Call[] = [];
  answers: ((c: Call) => Answer)[] = [];
  private http!: Http;
  async start() {
    this.http = createServer((req, res) => {
      let text = '';
      req.on('data', (d: Buffer) => (text += d.toString()));
      req.on('end', () => {
        const call = { url: req.url!, headers: req.headers, body: JSON.parse(text || '{}') as unknown };
        this.calls.push(call);
        const next = this.answers.length > 1 ? this.answers.shift()! : this.answers[0]!;
        const a = next(call);
        res.writeHead(a.status ?? 200, { 'content-type': 'application/json', ...a.headers }).end(a.body);
      });
    });
    await new Promise<void>((done) => this.http.listen(0, '127.0.0.1', done));
    return this;
  }
  get url() {
    return `http://127.0.0.1:${(this.http.address() as AddressInfo).port}`;
  }
  stop = () => new Promise((done) => (this.http.closeAllConnections(), this.http.close(done)));
}
const drill = (box: object) => ({
  items: [
    {
      photo: 1,
      name: 'Cordless drill',
      category: 'Tools',
      quantity: 1,
      color: 'Blue',
      brand: 'Makita',
      tags: ['power'],
      search_words: 'make holes',
      shelf: 1,
      closed_container: false,
      confidence: 0.9,
      box,
    },
  ],
});
const json = (v: unknown): Answer => ({ body: JSON.stringify(v) });
const sse = (text: string, stop = 'end_turn'): Answer => ({
  headers: { 'content-type': 'text/event-stream' },
  body: [
    {
      type: 'message_start',
      message: {
        id: 'm',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-6',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } },
    { type: 'message_stop' },
  ]
    .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join(''),
});
/** How each service wraps the same answer. */
const wrap: Record<'anthropic' | 'google' | 'openai' | 'compatible', (text: string) => Answer> = {
  anthropic: (text) => sse(text),
  google: (text) => json({ steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text }] }] }),
  openai: (text) =>
    json({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text }] }] }),
  compatible: (text) => json({ choices: [{ message: { content: text } }] }),
};
const KEY = 'top-secret-key-123456';

let server: Server;
let service: StandIn;
let maya: Client;
let home: {
  ws: string;
  maya: Client;
  sam: Client;
  viewer: Client;
  outsider: Client;
  cabinet: () => Promise<{ id: string; shelves: string[] }>;
};
beforeAll(async () => {
  const h = await household();
  server = h.server;
  service = await new StandIn().start();
  server.deps.ai.bases = { anthropic: service.url, google: service.url, openai: `${service.url}/v1` };
  server.deps.ai.pauseMs = 1;
  maya = h.maya;
  const ws = h.house;
  const other = (await maya.ok(maya.post('/api/workspaces', { id: newId('ws'), name: 'Beach house', type: 'vacation_home' }))).id as string;
  home = {
    ws,
    maya,
    sam: await h.invite('Sam', 'member'),
    viewer: await h.invite('Vera', 'viewer'),
    outsider: await h.invite('Olaf', 'owner', other),
    cabinet: async () => {
      const [room, id, a, b] = ['room', 'cabinet', 'shelf-a', 'shelf-b'].map((x) => newId(x)) as [string, string, string, string];
      const add = (body: object) => maya.ok(maya.post(`/api/workspaces/${ws}/places`, body));
      await add({ id: room, type: 'room', kind: 'garage', name: 'Garage', parentId: null });
      await add({ id, type: 'unit', kind: 'cabinet', name: 'White cabinet 1', parentId: room });
      await add({ id: a, type: 'section', kind: 'shelf', name: 'Shelf 1', parentId: id });
      await add({ id: b, type: 'section', kind: 'shelf', name: 'Shelf 2', parentId: id });
      return { id, shelves: [a, b] };
    },
  };
});
beforeEach(() => {
  service.calls = [];
  server.db.$client.exec("DELETE FROM ai_usage; UPDATE accounts SET prefs = '{}'");
});
afterAll(async () => {
  await server.stop();
  await service.stop();
});

const choose = (provider: AiProviderName, model = '', key = KEY, limit = 500) =>
  maya.ok(
    maya.send('PATCH', '/api/admin/settings', {
      ai: { rooms: { provider, model, address: provider === 'compatible' ? `${service.url}/v1` : '' }, items: null, monthlyLimit: limit },
      ...(provider !== 'none' && provider !== 'fake' && { secrets: { [`ai.${provider}`]: key } }),
    }),
  );
const agree = async (c: Client) => c.ok(c.send('PATCH', '/api/me', { prefs: { aiConsent: (await c.ok(c.get('/api/me'))).ai.consent } }));
const upload = async (c: Client, scanId: string, picture?: Buffer) => {
  return c.photo(home.ws, 'scan', scanId, picture ?? (await shelfPicture()));
};
const scanOf = async (c: Client, o: { purpose?: string; placeId?: string | null; photos?: number } = {}) => {
  const id = newId('scan');
  await c.ok(c.post(`/api/workspaces/${home.ws}/scans`, { id, purpose: o.purpose ?? 'shelf', placeId: o.placeId ?? null }));
  for (let i = 0; i < (o.photos ?? 1); i++) await upload(c, id);
  return id;
};
const identify = async (c: Client, id: string) => {
  await c.ok(c.post(`/api/scans/${id}/identify`));
  await server.deps.jobs.idle();
  return c.ok(c.get(`/api/scans/${id}`));
};

describe('AI services', () => {
  const cases = [
    ['anthropic', { left: 0, top: 0, right: 700, bottom: 400 }],
    ['google', { left: 0, top: 0, right: 500, bottom: 500 }],
    ['openai', { left: 0, top: 0, right: 700, bottom: 400 }],
    ['compatible', { left: 0, top: 0, right: 500, bottom: 500 }],
  ] as const;
  for (const [name, box] of cases)
    it(`AI-1 AI-2 ${name} gets the photo and its answer becomes a suggestion with the right outline`, async () => {
      service.answers = [() => wrap[name](JSON.stringify(drill(box)))];
      await choose(name, 'some-model');
      await agree(maya);
      const scan = await identify(maya, await scanOf(maya));
      expect(scan.error).toBe('');
      expect(scan.status).toBe('ready');
      const item = scan.suggestions.items[0] as ItemSuggestion;
      expect(item).toMatchObject({ name: 'Cordless drill', category: 'Tools', brand: 'Makita', on: true });
      expect(item.box).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 });
      const [call] = service.calls;
      const sent = JSON.stringify(call!.body);
      expect(call!.body.model).toBe('some-model');
      expect(sent.length).toBeGreaterThan(10_000);
      expect(JSON.stringify(call!.headers)).toContain(KEY);
      // Only the picture and a fixed instruction are sent, never whose home it is.
      for (const secret of [KEY, 'Maya', 'Garage', 'Primary house', 'example.test']) expect(sent).not.toContain(secret);
      if (name === 'google' || name === 'openai') expect(call!.body.store).toBe(false);
    });

  it('AI-1 Anthropic gets a schema, a current model and no setting that model refuses', async () => {
    service.answers = [() => sse(JSON.stringify(drill({ left: 1, top: 1, right: 90, bottom: 90 })))];
    await choose('anthropic');
    await agree(maya);
    await identify(maya, await scanOf(maya));
    const { body, headers } = service.calls[0]!;
    expect(body.model).toBe('claude-opus-5-6');
    expect(body.output_config).toMatchObject({ effort: 'medium', format: { type: 'json_schema' } });
    expect(body.fallbacks).toBe('default');
    expect(headers['anthropic-beta']).toContain('server-side-fallback');
    for (const no of ['temperature', 'thinking', 'tool_choice']) expect(body).not.toHaveProperty(no);
    expect(JSON.stringify(body.output_config.format.schema)).not.toMatch(/"(minimum|maximum|\$schema|nullable)"/);
  });
  it('AI-1 a photo is sent at a size Claude does not shrink, so outlines stay in place', () => {
    expect(claudeSize(1920, 1080, 'claude-sonnet-4-6')).toEqual([1456, 819]);
    expect(claudeSize(1075, 1520, 'claude-haiku-4-5')).toEqual([924, 1307]);
    expect(claudeSize(2048, 1536, 'claude-opus-5-6')).toEqual([2048, 1536]);
    expect(claudeSize(2048, 2048, 'claude-opus-5-6')[0]).toBeLessThan(2048);
  });
  it('AI-1 a home server that knows nothing about schemas still works, with a block of code around the answer', async () => {
    service.answers = [
      () => ({ status: 400, body: '{"error":"response_format is not supported"}' }),
      () =>
        wrap.compatible(
          '<think>hm {</think>Here you go:\n```json\n' + JSON.stringify(drill({ left: 0, top: 0, right: 500, bottom: 500 })) + '\n```',
        ),
    ];
    await choose('compatible', 'llava', '');
    await agree(maya);
    const scan = await identify(maya, await scanOf(maya));
    expect(scan.suggestions.items).toHaveLength(1);
    expect(service.calls[1]!.body).not.toHaveProperty('response_format');
    expect(service.calls[0]!.headers).not.toHaveProperty('authorization');
  });
  it('AI-1 never follows a redirect with the photos', async () => {
    const other = await new StandIn().start();
    other.answers = [() => json({})];
    service.answers = [() => ({ status: 307, headers: { location: `${other.url}/v1/chat/completions` }, body: '' })];
    await choose('compatible', 'm');
    await agree(maya);
    expect((await identify(maya, await scanOf(maya))).status).toBe('failed');
    expect(other.calls).toHaveLength(0);
    await other.stop();
  });

  it('AT-13 AI-2 switching from a cloud provider to a local model is used by the very next item photo', async () => {
    await choose('google', 'cloud-model');
    await agree(maya);
    service.answers = [() => wrap.google(JSON.stringify(drill({ left: 0, top: 0, right: 9, bottom: 9 })))];
    const photo = await shelfPicture();
    const ask = () => maya.send('POST', `/api/workspaces/${home.ws}/identify-item`, photo, { 'content-type': 'image/jpeg' });
    expect((await maya.ok(ask())).item.name).toBe('Cordless drill');
    expect(service.calls.at(-1)!.url).toBe('/v1beta/interactions');
    service.answers = [() => wrap.compatible(JSON.stringify(drill({ left: 0, top: 0, right: 9, bottom: 9 })))];
    await choose('compatible', 'local-model');
    // The photos now go somewhere else, so the person is asked again first. (AI-6)
    expect((await ask()).code).toBe('needs_confirmation');
    await agree(maya);
    expect((await maya.ok(ask())).item.name).toBe('Cordless drill');
    expect(service.calls.at(-1)!.url).toBe('/v1/chat/completions');
    expect(service.calls.at(-1)!.body.model).toBe('local-model');
  });
  it('AI-8 rooms and items can use different models', async () => {
    await maya.ok(
      maya.send('PATCH', '/api/admin/settings', {
        ai: {
          rooms: { provider: 'fake', model: '', address: '' },
          items: { provider: 'compatible', model: 'small', address: `${service.url}/v1` },
          monthlyLimit: 50,
        },
      }),
    );
    await agree(maya);
    service.answers = [() => wrap.compatible(JSON.stringify(drill({ left: 0, top: 0, right: 9, bottom: 9 })))];
    expect((await identify(maya, await scanOf(maya, { purpose: 'room' }))).suggestions.roomType).toBe('garage');
    expect(service.calls).toHaveLength(0);
    await identify(maya, await scanOf(maya));
    expect(service.calls[0]!.body.model).toBe('small');
  });

  it('AI-3 the test button says whether the model reads pictures and gives usable answers', async () => {
    const test = () => maya.ok(maya.post('/api/admin/test-ai'));
    await choose('fake');
    expect(await test()).toEqual({ ok: true, message: 'It works. It found 8 things in the sample photo.' });
    for (const [model, words] of [
      ['malformed', 'not in a way we can use'],
      ['empty', 'saw nothing'],
      ['down', 'didn’t answer'],
    ] as const) {
      await choose('fake', model);
      const r = await test();
      expect(r.ok).toBe(false);
      expect(r.message).toContain(words);
    }
    await choose('openai', 'gpt');
    service.answers = [() => ({ status: 401, body: JSON.stringify({ error: { message: `Incorrect API key provided: ${KEY}` } }) })];
    const r = await test();
    expect(r.message).toContain('The key was not accepted.');
    expect(r.message).not.toContain(KEY);
    service.answers = [() => wrap.openai(JSON.stringify({ items: [{ photo: 1, name: 'Box', category: 'Other' }] }))];
    expect((await test()).message).toContain('not show where they are');
    expect((await home.sam.post('/api/admin/test-ai')).code).toBe('forbidden');
  });
  it('AI-5 keys are encrypted on the server and never sent to anyone', async () => {
    await choose('anthropic');
    expect(JSON.stringify(server.db.$client.prepare('SELECT * FROM settings').all())).not.toContain(KEY);
    const seen = [await maya.get('/api/admin/settings'), await maya.get('/api/me'), await home.sam.get('/api/me')];
    seen.push(await home.sam.post('/api/sync', { cursors: {}, ops: [] }));
    for (const r of seen) expect(JSON.stringify(r.body)).not.toContain(KEY);
  });
  it('AI-6 no photo is sent before the person agrees, and the question names the provider', async () => {
    await choose('anthropic');
    const id = await scanOf(maya);
    const r = await maya.post(`/api/scans/${id}/identify`);
    expect(r.code).toBe('needs_confirmation');
    expect(r.message).toContain('Anthropic');
    await server.deps.jobs.idle();
    expect(service.calls).toHaveLength(0);
    // One person agreeing says nothing about another.
    await agree(maya);
    const his = await scanOf(home.sam);
    expect((await home.sam.post(`/api/scans/${his}/identify`)).code).toBe('needs_confirmation');
  });
  it('AI-7 stops at the monthly limit and says so', async () => {
    await choose('fake', '', '', 3);
    await agree(maya);
    expect((await identify(maya, await scanOf(maya, { photos: 2 }))).status).toBe('ready');
    const over = await identify(maya, await scanOf(maya, { photos: 2 }));
    expect(over.status).toBe('failed');
    expect(over.error).toContain('photo limit');
    expect((await maya.ok(maya.get('/api/admin/settings'))).aiUsed).toBe(2);
  });

  it('tries once more after a garbled answer or an outage, then explains', async () => {
    await choose('fake', 'flaky');
    await agree(maya);
    expect((await identify(maya, await scanOf(maya))).suggestions.items).toHaveLength(8);
    for (const model of ['malformed', 'down', 'refuses']) {
      await choose('fake', model);
      const scan = await identify(maya, await scanOf(maya));
      expect(scan.status).toBe('failed');
      expect(scan.error).toMatch(/type the names yourself/);
    }
  });
});

describe('Reading answers', () => {
  const picture = { jpeg: Buffer.alloc(0), width: 1000, height: 500 };
  it('drops broken entries, limits text and numbers, and keeps boxes inside the photo', () => {
    const items = readItems(
      {
        items: [
          null,
          'x',
          { name: 7 },
          { photo: 3, name: 'Other photo' },
          {
            name: `  Big\u0000\n box\u202e ${'x'.repeat(200)}`,
            category: 'weapons',
            quantity: -4,
            tags: ['A', 'a', 3],
            confidence: 9,
            box: { left: 900, top: -50, right: 5000, bottom: 250 },
          },
          { name: 'Rope', quantity: '3', confidence: 'high', box: { left: 5, top: 5, right: 5, bottom: 5 } },
        ],
      },
      'pixels',
      [picture],
    );
    expect(items).toHaveLength(2);
    expect(items[0]!.name).toMatch(/^Big box x+$/);
    expect(items[0]!.name).toHaveLength(80);
    expect(items[0]).toMatchObject({ category: 'Other', quantity: 1, tags: ['a'], confidence: 1 });
    expect(items[0]!.box!.x).toBeCloseTo(0.9);
    expect(items[0]!.box!.w).toBeCloseTo(0.1);
    expect(items[0]!.box!.y).toBe(0);
    expect(items[1]).toMatchObject({ quantity: 3, confidence: 0.5, box: null });
  });
  it('treats an answer with nothing usable as garbled, and an empty list as nothing found', () => {
    expect(() => readItems({ items: [{ a: 1 }] }, 'pixels', [picture])).toThrow('unclear');
    expect(() => readItems('hello', 'pixels', [picture])).toThrow('unclear');
    expect(readItems({ items: [] }, 'pixels', [picture])).toEqual([]);
    expect(readRoom({ places: [{ kind: 'Metal Rack', section_count: 4, sections: [] }] }, 'pixels', [picture]).places[0]).toMatchObject({
      kind: 'metal rack',
      type: 'unit',
      sectionCount: 4,
      sectionBoxes: [],
    });
  });
});

describe('Photos of shelves and rooms', () => {
  beforeEach(async () => {
    await choose('fake');
    await agree(maya);
  });
  const accept = (id: string, suggestions: ScanSuggestions) => maya.ok(maya.post(`/api/scans/${id}/accept`, { suggestions }));

  it('AT-23 BLK-3 BLK-4 BLK-7 BLK-10 one photo of a cabinet adds seven items, each with its own picture and shelf', async () => {
    const cabinet = await home.cabinet();
    const id = await scanOf(maya, { placeId: cabinet.id });
    // The family already has wood glue somewhere else, so that one starts unticked.
    await maya.ok(maya.post(`/api/workspaces/${home.ws}/items`, { id: newId('item'), name: 'Wood glue', placeId: null }));
    const before = (await maya.ok(maya.get(`/api/workspaces/${home.ws}/items`))).items.length;
    const scan = await identify(maya, id);
    const list = scan.suggestions.items as ItemSuggestion[];
    expect(list).toHaveLength(8);
    expect((await maya.ok(maya.get(`/api/workspaces/${home.ws}/items`))).items).toHaveLength(before);
    const by = (name: string) => list.find((i) => i.name === name)!;
    expect(by('Wood glue')).toMatchObject({ on: false, flag: 'duplicate', duplicateOf: { name: 'Wood glue' } });
    expect(by('Jar of screws')).toMatchObject({ on: false, flag: 'unsure' });
    expect(by('Spray paint cans')).toMatchObject({ quantity: 3, placeId: cabinet.shelves[0] });
    expect(by('Red toolbox').placeId).toBe(cabinet.shelves[1]);
    by('Jar of screws').on = true;
    by('Extension cord').name = 'Orange extension cord';
    expect(await accept(id, scan.suggestions)).toMatchObject({ added: 7 });
    await server.deps.photos.fillCrops();
    const { items } = await maya.ok(maya.get(`/api/workspaces/${home.ws}/items`));
    expect(items).toHaveLength(before + 7);
    const sizes = new Set<string>();
    for (const name of ['Orange extension cord', 'Spray paint cans', 'Jar of screws']) {
      const item = (items as { name: string; photoId: string }[]).find((i) => i.name === name)!;
      const picture = await maya.get(`/api/photos/${item.photoId}/full`);
      const m = await sharp(picture.raw.rawPayload).metadata();
      expect(m.width).toBeLessThan(700);
      sizes.add(`${m.width}x${m.height}`);
    }
    expect(sizes.size).toBe(3);
  });
  it('BLK-2 BLK-12 overlapping photos suggest each thing once', async () => {
    const names = (await identify(maya, await scanOf(maya, { photos: 2 }))).suggestions.items.map(
      (i: ItemSuggestion) => i.name,
    ) as string[];
    expect(names).toHaveLength(10);
    expect(new Set(names).size).toBe(10);
  });
  it('BLK-13 a draft waits on the server, keeps what was drawn, and can be thrown away while AI is busy', async () => {
    const id = await scanOf(maya);
    const photoId = (await maya.ok(maya.get(`/api/scans/${id}`))).photos[0].id as string;
    const mine = {
      ...(await identify(maya, await scanOf(maya))).suggestions.items[0],
      id: newId(),
      photoId,
      name: 'My thing',
      drawn: true,
    };
    await maya.ok(maya.send('PATCH', `/api/scans/${id}`, { suggestions: { items: [mine], places: [], roomType: '', goneItemIds: [] } }));
    expect((await maya.ok(maya.get(`/api/workspaces/${home.ws}/scans`))).map((x: { id: string }) => x.id)).toContain(id);
    const names = (await identify(maya, id)).suggestions.items.map((i: ItemSuggestion) => i.name) as string[];
    expect(names).toHaveLength(9);
    expect(names.at(-1)).toBe('My thing');

    const gone = await scanOf(maya);
    await choose('fake', 'slow');
    await maya.ok(maya.post(`/api/scans/${gone}/identify`));
    await maya.ok(maya.send('DELETE', `/api/scans/${gone}`));
    await server.deps.jobs.idle();
    expect((await maya.ok(maya.get(`/api/scans/${gone}`))).status).toBe('discarded');
  }, 15_000);
  it('AT-1 SCN-4 LOC-1 a garage with two racks becomes a room with two named racks and their shelves', async () => {
    const id = await scanOf(maya, { purpose: 'room', photos: 2 });
    const scan = await identify(maya, id);
    expect(scan.suggestions.roomType).toBe('garage');
    const places = scan.suggestions.places as { name: string; accepted: boolean }[];
    expect(places.map((p) => p.name)).toEqual(expect.arrayContaining(['Metal rack 1', 'Metal rack 2', 'White cabinet 1', 'Blue bin 1']));
    expect(places.find((p) => p.name === 'Blue bin 1')!.accepted).toBe(false);
    places.find((p) => p.name === 'Metal rack 2')!.name = 'Tall rack';
    const { roomId } = await accept(id, scan.suggestions);
    const tree = (await maya.ok(maya.get(`/api/workspaces/${home.ws}/places`))) as { places?: unknown[] };
    const text = JSON.stringify(tree);
    expect(text).toContain('Tall rack');
    expect(text).toContain(roomId);
    const room = await maya.ok(maya.get(`/api/places/${roomId}`));
    expect(JSON.stringify(room)).toContain('Metal rack 1');
  });
  it('ITM-1 suggests the details of one item and keeps nothing', async () => {
    const count = () => server.db.$client.prepare('SELECT count(*) n FROM photos').get();
    const before = count();
    const r = await maya.ok(
      maya.send('POST', `/api/workspaces/${home.ws}/identify-item`, await shelfPicture(), { 'content-type': 'image/jpeg' }),
    );
    expect(r.item).toMatchObject({ name: 'Headlamp, orange strap', category: 'Camping', color: 'Orange', tags: ['light', 'camping'] });
    expect(count()).toEqual(before);
  });
  it('AT-14 AI-4 with AI off, asking is refused politely and drawing still saves items', async () => {
    await choose('none');
    const id = await scanOf(maya);
    expect((await maya.post(`/api/scans/${id}/identify`)).message).toBe('AI is off on this server.');
    const photoId = (await maya.ok(maya.get(`/api/scans/${id}`))).photos[0].id as string;
    const { drawnItem } = await import('@wims/core');
    const item = drawnItem({ id: newId(), n: 1, photoId, box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, name: 'Ladder', placeId: null });
    expect(await accept(id, { items: [item], places: [], roomType: '', goneItemIds: [] })).toMatchObject({ added: 1 });
  });
  it('strangers, viewers and other workspaces cannot use a scan or spend the limit', async () => {
    const id = await scanOf(maya);
    await agree(home.outsider);
    expect((await home.outsider.post(`/api/scans/${id}/identify`)).code).toBe('not_found');
    const send = () =>
      home.outsider.send('POST', `/api/workspaces/${home.ws}/identify-item`, Buffer.from('x'), { 'content-type': 'image/jpeg' });
    expect((await send()).code).toBe('not_found');
    await agree(home.viewer);
    expect((await home.viewer.post(`/api/scans/${id}/identify`)).code).toBe('forbidden');
  });
});
