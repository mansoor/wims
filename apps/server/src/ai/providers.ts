import { AiError, parseJson, type AiProblem, type AiProvider, type Picture } from './types';

export type Access = { model: string; key: string; address: string };
const TIMEOUT = 170_000;
const MAX_REPLY = 4 * 1024 * 1024;

const problemFor = (status: number): AiProblem =>
  status === 401 || status === 403
    ? 'key'
    : status === 404
      ? 'model'
      : status === 408 || status === 429 || status >= 500
        ? 'busy'
        : 'rejected';
/** What the service said, without the key in case it repeats it. */
const said = (message: string, key: string) =>
  (key ? message.split(key).join('…') : message)
    .replace(/\s+/g, ' ')
    .replace(/\b(sk|key|AIza)[-_\w*]{8,}/gi, '…')
    .slice(0, 200);

/** Sends JSON and reads a limited reply. Never follows a redirect, because that could carry the key and photos elsewhere. */
async function post(url: string, headers: Record<string, string>, body: unknown, key: string): Promise<Record<string, unknown>> {
  let r: Response;
  let answer = '';
  try {
    r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const decoder = new TextDecoder();
    for await (const part of r.body ?? []) {
      answer += decoder.decode(part as Uint8Array, { stream: true });
      if (answer.length > MAX_REPLY) throw new Error('the answer was too long');
    }
  } catch (e) {
    const cause = (e as Error).cause as { code?: string } | undefined;
    throw new AiError('busy', said(cause?.code ?? (e as Error).message, key));
  }
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(answer) as Record<string, unknown>;
  } catch {
    if (r.ok) throw new AiError('rejected', 'that address did not answer like an AI service');
  }
  if (!r.ok) {
    const error = json.error as { message?: string } | string | undefined;
    throw new AiError(problemFor(r.status), said((typeof error === 'string' ? error : error?.message) ?? `HTTP ${r.status}`, key));
  }
  return json;
}
const dataUrl = (p: Picture) => `data:image/jpeg;base64,${p.jpeg.toString('base64')}`;
const inside =
  (max: number) =>
  (w: number, h: number): [number, number] => {
    const k = Math.min(1, max / Math.max(w, h));
    return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
  };

/** The size Claude shrinks a picture to, from Anthropic's guide on picture coordinates. */
export function claudeSize(width: number, height: number, model: string): [number, number] {
  const sharp = !/claude-3|(opus|sonnet|haiku)-4(-[0-6])?(-\d{8})?$/.test(model);
  const [maxEdge, maxTokens] = sharp ? [2576, 4784] : [1568, 1568];
  const fits = (w: number, h: number) =>
    Math.ceil(w / 28) * 28 <= maxEdge && Math.ceil(h / 28) * 28 <= maxEdge && Math.ceil(w / 28) * Math.ceil(h / 28) <= maxTokens;
  if (fits(width, height)) return [width, height];
  if (height > width) {
    const [h, w] = claudeSize(height, width, model);
    return [w, h];
  }
  const aspect = width / height;
  let [lo, hi] = [1, width];
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid, Math.max(Math.round(mid / aspect), 1))) lo = mid;
    else hi = mid;
  }
  return [lo, Math.max(Math.round(lo / aspect), 1)];
}

export function anthropic(a: Access, base?: string): AiProvider {
  const model = a.model || 'claude-opus-5-6';
  const current = /claude-(fable-5|opus-5|sonnet-5-[5-9])/.test(model);
  return {
    units: 'pixels',
    fit: (w, h) => claudeSize(w, h, model),
    async ask(q) {
      // Loaded only when it is needed, because it is large and most homes choose something else or nothing.
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      // Null, so that nothing but the key saved in Server settings is ever used.
      const client = new Anthropic({
        apiKey: a.key,
        authToken: null,
        baseURL: base ?? 'https://api.anthropic.com',
        maxRetries: 0,
        timeout: TIMEOUT,
      });
      try {
        const reply = await client.beta.messages
          .stream({
            model,
            max_tokens: 32_000,
            messages: [
              {
                role: 'user',
                content: [
                  ...q.pictures.flatMap((p, i) => [
                    { type: 'text' as const, text: `Photo ${i + 1}:` },
                    {
                      type: 'image' as const,
                      source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: p.jpeg.toString('base64') },
                    },
                  ]),
                  { type: 'text', text: q.prompt },
                ],
              },
            ],
            output_config: { format: { type: 'json_schema', schema: q.schema }, ...(current && { effort: 'medium' as const }) },
            // If a safety check stops a harmless photo, Anthropic tries another of its models.
            ...(current && { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const }),
          })
          .finalMessage();
        if (reply.stop_reason === 'refusal') throw new AiError('refused');
        if (reply.stop_reason !== 'end_turn') throw new AiError('unclear', `stopped early: ${reply.stop_reason}`);
        return parseJson(reply.content.map((b) => (b.type === 'text' ? b.text : '')).join(''));
      } catch (e) {
        if (e instanceof AiError) throw e;
        if (e instanceof Anthropic.APIConnectionError) throw new AiError('busy', said(e.message, a.key));
        if (e instanceof Anthropic.APIError) throw new AiError(e.status ? problemFor(e.status as number) : 'busy', said(e.message, a.key));
        throw new AiError('unclear', said((e as Error).message, a.key));
      }
    },
  };
}

type Part = { type?: string; text?: string };
/** `store: false`, because Google otherwise keeps the photos for weeks. */
export function google(a: Access, base = 'https://generativelanguage.googleapis.com'): AiProvider {
  return {
    units: 'thousand',
    fit: inside(1536),
    async ask(q) {
      const r = await post(
        `${base}/v1beta/interactions`,
        { 'x-goog-api-key': a.key, 'api-revision': '2026-05-20' },
        {
          model: a.model,
          store: false,
          input: [
            { type: 'text', text: q.prompt },
            ...q.pictures.map((p) => ({ type: 'image', data: p.jpeg.toString('base64'), mime_type: 'image/jpeg' })),
          ],
          response_format: { type: 'text', mime_type: 'application/json', schema: q.schema },
        },
        a.key,
      );
      const steps = Array.isArray(r.steps) ? (r.steps as { type?: string; content?: Part[] }[]) : [];
      const answer = steps
        .filter((s) => s.type === 'model_output')
        .flatMap((s) => s.content ?? [])
        .map((c) => (c.type === 'text' ? (c.text ?? '') : ''))
        .join('');
      if (!answer) throw new AiError('unclear', 'the answer was empty');
      return parseJson(answer);
    },
  };
}

export function openai(a: Access, base = 'https://api.openai.com/v1'): AiProvider {
  return {
    units: 'pixels',
    fit: inside(1600),
    async ask(q) {
      const r = await post(
        `${base}/responses`,
        { authorization: `Bearer ${a.key}` },
        {
          model: a.model,
          store: false,
          input: [
            {
              role: 'user',
              content: [
                ...q.pictures.map((p) => ({ type: 'input_image', image_url: dataUrl(p), detail: 'high' })),
                { type: 'input_text', text: q.prompt },
              ],
            },
          ],
          text: { format: { type: 'json_schema', name: 'found', strict: true, schema: q.schema } },
        },
        a.key,
      );
      const parts = (Array.isArray(r.output) ? (r.output as { type?: string; content?: Part[] }[]) : [])
        .filter((o) => o.type === 'message')
        .flatMap((o) => o.content ?? []);
      if (parts.some((p) => p.type === 'refusal')) throw new AiError('refused');
      if (r.status === 'incomplete') throw new AiError('unclear', 'stopped early');
      return parseJson(parts.map((p) => (p.type === 'output_text' ? (p.text ?? '') : '')).join(''));
    },
  };
}

/** Anything that speaks OpenAI's older chat format, such as Ollama, LM Studio, llama.cpp or vLLM at home. */
export function compatible(a: Access): AiProvider {
  const url = `${a.address.replace(/\/+$/, '')}/chat/completions`;
  return {
    units: 'thousand',
    fit: inside(1280),
    async ask(q) {
      const send = (strict: boolean) =>
        post(
          url,
          a.key ? { authorization: `Bearer ${a.key}` } : {},
          {
            model: a.model,
            stream: false,
            messages: [
              {
                role: 'user',
                content: [
                  ...q.pictures.map((p) => ({ type: 'image_url', image_url: { url: dataUrl(p) } })),
                  {
                    type: 'text',
                    text: strict
                      ? q.prompt
                      : `${q.prompt}\nAnswer only with JSON that follows this JSON Schema:\n${JSON.stringify(q.schema)}`,
                  },
                ],
              },
            ],
            ...(strict && { response_format: { type: 'json_schema', json_schema: { name: 'found', strict: true, schema: q.schema } } }),
          },
          a.key,
        );
      const r = await send(true).catch((e: unknown) => {
        // Some servers don't know about schemas, so the schema goes in the text instead.
        if (e instanceof AiError && e.problem === 'rejected') return send(false);
        throw e;
      });
      const choice = (r.choices as { message?: { content?: unknown; refusal?: unknown } }[] | undefined)?.[0]?.message;
      if (choice?.refusal) throw new AiError('refused');
      if (typeof choice?.content !== 'string') throw new AiError('unclear', 'the answer was empty');
      return parseJson(choice.content.replace(/<think>[\s\S]*?<\/think>/g, ''));
    },
  };
}
