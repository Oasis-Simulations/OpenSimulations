/**
 * The picture path against a made-up transport. No test here, and nothing else in this
 * repository, calls the real service: the answers below are written by hand in the form that the
 * API documents.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { importFile } from '../src/index';
import { openPicture, pictureSize, plan, seenSize } from '../src/picture/image';
import { check, toDraft } from '../src/picture/merge';
import { askClaude, TOOL } from '../src/picture/claude';
import { finish } from '../src/build';
import { Budget } from '../src/limits';

const KEY = 'sk-ant-test-0000000000000000';
/** The head of a PNG is all that the Node path looks at. */
function png(w: number, h: number): ArrayBuffer {
  const b = new Uint8Array(64);
  const v = new DataView(b.buffer);
  v.setUint32(0, 0x89504e47);
  v.setUint32(4, 0x0d0a1a0a);
  v.setUint32(16, w);
  v.setUint32(20, h);
  return b.buffer;
}
const item = (ref: string, type: string, tag: string | null, box: number[], more: object = {}) => ({
  ref,
  type,
  tag,
  name: null,
  ratings: '',
  normal: null,
  load: null,
  lineup: null,
  picture: 1,
  left: box[0],
  top: box[1],
  right: box[2],
  bottom: box[3],
  confidence: 'high',
  ...more,
});
const link = (from: string, to: string, more: object = {}) => ({ from, to, port: null, conductors: null, confidence: 'high', ...more });
const ANSWER = {
  is_one_line: true,
  title: 'Main one-line',
  lineups: [{ ref: 'g1', tag: 'MSB', kind: 'switchboard', ratings: '2000A, 480V, 65kAIC' }],
  items: [
    item('n1', 'utility', 'UTILITY', [480, 20, 520, 60]),
    item('n2', 'transformer', 'T-1', [470, 100, 530, 160], { ratings: '1500 kVA; 13.8kV-480Y/277V; 5.75%Z' }),
    item('n3', 'breaker', 'CB-M', [490, 200, 510, 230], { ratings: '2000AF/2000AT 3P', lineup: 'g1' }),
    item('n4', 'bus', null, [200, 300, 800, 306], { ratings: '2000A BUS', lineup: 'g1' }),
    item('n5', 'load', 'P-1', [300, 500, 340, 540], { ratings: '50 HP', load: 'pump', confidence: 'low' }),
  ],
  connections: [link('n1', 'n2'), link('n2', 'n3', { conductors: '6 sets 4#600 kcmil' }), link('n3', 'n4'), link('n5', 'n4'), link('n4', 'n99')],
  unclear: ['A symbol near the lower right corner is smudged.'],
};

/** The event stream of one answer. */
function answer(input: unknown, stop = 'tool_use', name = TOOL.name): Response {
  const json = typeof input === 'string' ? input : JSON.stringify(input);
  const events: [string, object][] = [
    [
      'message_start',
      {
        type: 'message_start',
        message: {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'test-vision',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 1 },
        },
      },
    ],
    ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_1', name, input: {} } }],
    ...(json.match(/[\s\S]{1,700}/g) ?? []).map((p): [string, object] => [
      'content_block_delta',
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: p } },
    ]),
    ['content_block_stop', { type: 'content_block_stop', index: 0 }],
    ['message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 100 } }],
    ['message_stop', { type: 'message_stop' }],
  ];
  return new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });
}
const refuse = (status: number, type: string, message: string) =>
  new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status, headers: { 'content-type': 'application/json', 'x-should-retry': 'false' } });

/** An answer that starts well and then goes on with something else. */
async function cutOff(rest: string): Promise<Response> {
  const whole = await answer(ANSWER).text();
  return new Response(whole.slice(0, whole.indexOf('event: content_block_stop')) + rest, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function transport(...answers: (Response | Error)[]) {
  const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    const a = answers.shift();
    if (!a) throw new Error('more calls than answers');
    if (a instanceof Error) throw a;
    return a;
  });
  return calls;
}
const read = (options: object = { apiKey: KEY, model: 'test-vision' }) => importFile({ name: 'photo.png', data: png(1000, 700) }, options);

afterEach(() => vi.unstubAllGlobals());

describe('a picture', () => {
  it.each([{}, { model: ' ' }])('is read by the usual model when no other is named: %j', async (more) => {
    const calls = transport(refuse(402, 'billing_error', 'Payment required'));
    await expect(read({ apiKey: KEY, ...more })).rejects.toMatchObject({ code: 'api' });
    expect(calls[0]!.body).toMatchObject({ model: 'claude-opus-5-6' });
  });
  it('asks for a key and calls nobody without one', async () => {
    const calls = transport();
    await expect(read({})).rejects.toMatchObject({ code: 'needs-key' });
    expect(calls).toHaveLength(0);
  });

  it('becomes a document, with numbers from the printed text and doubts marked', async () => {
    const calls = transport(answer(ANSWER));
    const { doc, issues, notes } = await read();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(calls[0]!.body).toMatchObject({ model: 'test-vision', stream: true, tool_choice: { type: 'auto' } });
    expect(JSON.stringify(calls[0]!.body)).not.toContain(KEY);
    expect(JSON.stringify({ doc, issues, notes })).not.toContain(KEY);

    expect(doc.name).toBe('Main one-line');
    expect(doc.nodes.find((n) => n.id === 'T-1')?.rating).toMatchObject({ kva: 1500, v: 13800, vSecondary: 480, zPct: 5.75 });
    expect(doc.nodes.find((n) => n.id === 'P-1')).toMatchObject({ type: 'load', load: 'pump', params: { hp: 50 } });
    const bus = doc.nodes.find((n) => n.type === 'bus')!;
    expect(bus.bar).toEqual({ half: 300, dir: 'h' });
    expect(bus.in).toBe(doc.nodes.find((n) => n.id === 'CB-M')!.in);
    // the load was given as the source of the bus: turned round and marked
    expect(doc.edges.find((e) => e.to === 'P-1')).toMatchObject({ from: bus.id });
    expect(Math.max(...doc.nodes.map((n) => n.source!.confidence!))).toBeLessThanOrEqual(0.85);
    expect(issues.map((i) => i.code)).toEqual(expect.arrayContaining(['lost-connections', 'unclear', 'low-confidence']));
    expect(notes.join(' ')).toMatch(/Compare every item/);
    expect(doc.origin?.reviewed).toBe(false);
  });

  it('asks once more when the answer is cut or empty, and then says so', async () => {
    const calls = transport(answer('{"items": ['), answer(ANSWER));
    expect((await read()).doc.nodes).toHaveLength(5);
    expect(calls).toHaveLength(2);
    transport(answer({ items: 3 }), answer(ANSWER, 'schema_enforcement_failed'));
    await expect(read()).rejects.toMatchObject({ code: 'bad-answer' });
  });

  it.each([
    [refuse(401, 'authentication_error', `invalid x-api-key ${KEY}`), 'key'],
    [refuse(429, 'rate_limit_error', 'slow down'), 'busy'],
    [refuse(529, 'overloaded_error', 'overloaded'), 'busy'],
    [refuse(400, 'invalid_request_error', `Your credit balance is too low ${KEY}`), 'api'],
    [answer(ANSWER, 'refusal'), 'refused'],
    [answer(ANSWER, 'max_tokens'), 'too-large'],
  ])('turns a fault into plain words without the key (%#)', async (response, code) => {
    transport(response);
    const e = await read().then(
      () => null,
      (x: unknown) => x as Error & { code: string },
    );
    expect(e).toMatchObject({ name: 'ImportError', code });
    expect(e!.message).not.toContain(KEY);
  });

  it('sends what the API documents: pictures with their size, one strict tool, nothing that this model refuses', async () => {
    const calls = transport(answer(ANSWER));
    await read();
    const { body, headers } = calls[0]!;
    const content = (body.messages as { role: string; content: Record<string, unknown>[] }[])[0]!.content;
    expect(content[0]).toEqual({ type: 'text', text: 'Picture 1: 1000 x 700 pixels.' });
    expect(content[1]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/png' } });
    expect((content[1] as { source: { data: string } }).source.data).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(content.at(-1)).toMatchObject({ type: 'text' });
    const [tool] = body.tools as Record<string, unknown>[];
    expect(tool).toMatchObject({ name: TOOL.name, strict: true, input_schema: { type: 'object', additionalProperties: false } });
    expect(body).toMatchObject({ fallbacks: 'default', output_config: { effort: 'high' } });
    expect(headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    expect(headers.get('anthropic-version')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const k of ['temperature', 'top_p', 'top_k', 'thinking']) expect(body).not.toHaveProperty(k);
    // strict tools need every property listed as required, at every depth
    const open: string[] = [];
    const walk = (x: unknown, at: string) => {
      if (!x || typeof x !== 'object') return;
      const o = x as { type?: string; properties?: object; required?: string[]; additionalProperties?: boolean };
      if (o.type === 'object' && (o.additionalProperties !== false || Object.keys(o.properties ?? {}).join() !== (o.required ?? []).join())) open.push(at);
      for (const [k, v] of Object.entries(x)) walk(v, `${at}.${k}`);
    };
    walk(tool!.input_schema, 'schema');
    expect(open).toEqual([]);
  });

  it('finds the record behind thinking, pings and a sentence of text', async () => {
    const plainAnswer = await answer(ANSWER).text();
    const event = (type: string, d: object = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`;
    const before = [
      event('content_block_start', { index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }),
      event('ping'),
      event('content_block_delta', { index: 0, delta: { type: 'signature_delta', signature: 'EqQBCgIYAhIM' } }),
      event('content_block_stop', { index: 0 }),
      event('content_block_start', { index: 1, content_block: { type: 'text', text: '' } }),
      event('content_block_delta', { index: 1, delta: { type: 'text_delta', text: 'I will record the drawing.' } }),
      event('content_block_stop', { index: 1 }),
    ].join('');
    const cut = plainAnswer.indexOf('event: content_block_start');
    const body = plainAnswer.slice(0, cut) + before + plainAnswer.slice(cut).replaceAll('"index":0', '"index":2');
    transport(new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
    expect((await read()).doc.nodes).toHaveLength(5);
  });

  it.each([
    ['in the middle of the answer', () => cutOff('event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n'), 'busy'],
    ['before it begins', () => Promise.resolve(refuse(413, 'request_too_large', 'Request exceeds the maximum size')), 'api'],
    ['because the bill is not paid', () => Promise.resolve(refuse(402, 'billing_error', 'Payment required')), 'api'],
    ['because the key may not use the model', () => Promise.resolve(refuse(403, 'permission_error', 'not allowed')), 'key'],
    ['because the model is not known', () => Promise.resolve(refuse(404, 'not_found_error', 'model: test-vision')), 'api'],
  ])('says so when the service stops %s', async (_name, make, code) => {
    transport(await make());
    await expect(read()).rejects.toMatchObject({ name: 'ImportError', code });
  });

  it('says so when the service cannot be reached', async () => {
    transport(...Array.from({ length: 3 }, () => new TypeError('fetch failed')));
    await expect(read()).rejects.toMatchObject({ code: 'network' });
  });

  it('stops when the person cancels', async () => {
    const stop = new AbortController();
    vi.stubGlobal('fetch', (_: unknown, init?: RequestInit) => new Promise((_ok, no) => init?.signal?.addEventListener('abort', () => no(new DOMException('stop', 'AbortError')))));
    const run = read({ apiKey: KEY, model: 'test-vision', signal: stop.signal });
    setTimeout(() => stop.abort(), 20);
    await expect(run).rejects.toMatchObject({ code: 'aborted' });
  });

  it('stops at the end of its time when the service only says that it is still there', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async (_: unknown, init?: RequestInit) => {
      calls++;
      let ping: ReturnType<typeof setInterval>;
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          ping = setInterval(() => c.enqueue(new TextEncoder().encode('event: ping\ndata: {"type":"ping"}\n\n')), 25);
          init?.signal?.addEventListener('abort', () => {
            clearInterval(ping);
            c.error(new DOMException('stop', 'AbortError'));
          });
        },
        cancel: () => clearInterval(ping),
      });
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    });
    const picture = await openPicture(png(1000, 700));
    // loaded first, so that the time goes to the wait and not to this
    await import('@anthropic-ai/sdk');
    const stop = new AbortController();
    const late = setTimeout(() => stop.abort(), 4000);
    await expect(askClaude(picture, { apiKey: KEY, model: 'test-vision', budget: new Budget(stop.signal, undefined, 800) })).rejects.toMatchObject({ code: 'time' });
    clearTimeout(late);
    expect(calls).toBe(1);
  });

  it('refuses a bomb and a file that is not a picture before it is unpacked', async () => {
    transport();
    await expect(importFile({ name: 'a.png', data: png(60_000, 60_000) }, { apiKey: KEY, model: 'test-vision' })).rejects.toMatchObject({ code: 'too-large' });
    await expect(
      importFile({ name: 'a.jpg', data: new TextEncoder().encode('<svg onload=alert(1)>').buffer as ArrayBuffer }, { apiKey: KEY, model: 'test-vision' }),
    ).rejects.toMatchObject({
      code: 'broken',
    });
  });
});

describe('large pictures', () => {
  it('knows the size that the service sees', () => {
    expect(seenSize(1920, 1080)).toEqual({ w: 1920, h: 1080 });
    const s = seenSize(6000, 4000);
    expect(Math.ceil(s.w / 28) * Math.ceil(s.h / 28)).toBeLessThanOrEqual(4784);
    expect(s.w / s.h).toBeCloseTo(1.5, 2);
    expect(seenSize(4000, 6000)).toEqual({ w: s.h, h: s.w });
  });

  it('cuts into parts that cover the whole and overlap', () => {
    const cuts = plan({ w: 5400, h: 3600, cuts: true });
    expect(cuts.length).toBeGreaterThan(2);
    expect(cuts.length).toBeLessThanOrEqual(7);
    const parts = cuts.slice(1);
    const [xs, ys] = [parts.map((c) => c.x), parts.map((c) => c.y)].map((v) => [...new Set(v)].sort((p, q) => p - q)) as [number[], number[]];
    expect([xs[0], ys[0], parts.length]).toEqual([0, 0, xs.length * ys.length]);
    for (const [i, x] of xs.entries())
      for (const [k, y] of ys.entries()) {
        const c = parts.find((q) => q.x === x && q.y === y)!;
        // past the start of the next part, or up to the edge of the picture
        if (i + 1 < xs.length) expect(x + c.w).toBeGreaterThan(xs[i + 1]!);
        else expect(x + c.w).toBe(5400);
        if (k + 1 < ys.length) expect(y + c.h).toBeGreaterThan(ys[k + 1]!);
        else expect(y + c.h).toBe(3600);
      }
    expect(parts[0]!.sent.w / parts[0]!.w).toBeGreaterThan(1.6 * (cuts[0]!.sent.w / 5400));
    // without a canvas the file goes as it is
    expect(plan({ w: 5400, h: 3600, cuts: false })).toHaveLength(1);
  });

  it('puts places back on the whole picture and joins what two parts both show', () => {
    const cuts = [
      { x: 0, y: 0, w: 4000, h: 2000, sent: { w: 2000, h: 1000 } },
      { x: 0, y: 0, w: 2200, h: 2000, sent: { w: 2200, h: 2000 } },
      { x: 1800, y: 0, w: 2200, h: 2000, sent: { w: 2200, h: 2000 } },
    ];
    const r = check({
      ...ANSWER,
      lineups: [],
      items: [
        item('a', 'generator', 'G1', [2000, 100, 2060, 160], { picture: 2 }),
        item('b', 'generator', 'G1', [201, 101, 261, 161], { picture: 3, ratings: '500 kW' }),
        item('c', 'breaker', 'CB1', [500, 300, 510, 310], { picture: 3 }),
      ],
      connections: [link('a', 'c')],
    })!;
    const { doc } = finish(toDraft(r, cuts, { w: 4000, h: 2000 }, { file: 'x.png', name: 'x' }));
    expect(doc.nodes.map((n) => [n.id, n.pos])).toEqual([
      ['G1', { x: 2030, y: 130 }],
      ['CB1', { x: 2305, y: 305 }],
    ]);
    expect(doc.nodes[0]!.rating).toMatchObject({ kw: 500 });
    expect(doc.edges).toHaveLength(1);
  });

  /** one breaker on the full view and on a close view of the same place */
  const twice = (full: object, close: object, turned = false, tag = 'G1') => {
    const cuts = plan({ w: 4000, h: 2000, cuts: true });
    const seen = (n: number) => ((c) => [2000, 900, 2060, 960].map((v, i) => ((v - (i % 2 ? c.y : c.x)) * c.sent.w) / c.w))(cuts[n]!);
    const part = cuts.findIndex((c, i) => i > 0 && c.x <= 2000 && c.x + c.w >= 2060 && c.y <= 900 && c.y + c.h >= 960);
    const both = [item('a', 'breaker', 'CB1', seen(0), full), item('b', 'breaker', 'CB1', seen(part), { picture: part + 1, ...close })];
    const r = check({
      ...ANSWER,
      lineups: [{ ref: 'g1', tag: 'SW1', kind: 'switchboard', ratings: '' }, { ref: 'g2', tag, kind: 'switchboard', ratings: '' }],
      items: [item('u', 'utility', 'U1', [10, 10, 40, 40]), ...(turned ? both.reverse() : both)],
      connections: [link('u', 'a')],
    })!; // prettier-ignore
    const { doc, issues } = finish(toDraft(r, cuts, { w: 4000, h: 2000 }, { file: 'x.png', name: 'x' }));
    const found = doc.nodes.filter((n) => n.type === 'breaker');
    expect(found).toHaveLength(1);
    return { cb: found[0]!, issues: issues.filter((i) => i.code === 'views-differ') };
  };

  it.each([false, true])('keeps what only one of two views shows, in any order (%s)', (turned) => {
    const { cb, issues } = twice({}, { normal: 'open', lineup: 'g1' }, turned);
    expect(cb).toMatchObject({ normal: 'open', in: 'SW1' });
    expect(issues).toEqual([]);
    // a short text with the position gives way to a longer one with the size
    expect(twice({ ratings: 'N.O.' }, { ratings: '800A/3P' }, turned).cb).toMatchObject({ normal: 'open', rating: { a: 800 } });
  });

  it.each([false, true])('says so when two views do not agree (%s)', (turned) => {
    const { cb, issues } = twice({ normal: 'open', lineup: 'g1' }, { normal: 'closed', lineup: 'g2', confidence: 'low' }, turned);
    expect(cb).toMatchObject({ normal: 'open', in: 'SW1' });
    expect(cb.source!.confidence).toBeLessThanOrEqual(0.5);
    expect(issues).toEqual([expect.objectContaining({ severity: 'warning', ids: ['CB1'], text: expect.stringMatching(/normal position and lineup/) as string })]);
    // open has to be printed, so it stands when both are as sure
    expect(twice({ normal: 'closed' }, { normal: 'open' }, turned).cb.normal).toBe('open');
    // one lineup under two refs is no conflict
    expect(twice({ lineup: 'g1' }, { lineup: 'g2' }, turned, 'SW1').issues).toEqual([]);
  });

  it('reads the size of JPEG and WebP files', () => {
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x02, 0x58, 0x03, 0x20, 3, 0, 0]);
    expect(pictureSize(jpg)).toEqual({ type: 'image/jpeg', w: 800, h: 600 });
    const webp = new Uint8Array(40);
    webp.set(new TextEncoder().encode('RIFF'), 0);
    webp.set(new TextEncoder().encode('WEBPVP8X'), 8);
    webp.set([0x1f, 3, 0, 0x57, 2, 0], 24);
    expect(pictureSize(webp)).toEqual({ type: 'image/webp', w: 800, h: 600 });
  });
});
