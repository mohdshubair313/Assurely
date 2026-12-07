// Scheduling hints only. PostgreSQL and backend gates retain all authority.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function authorized(request, token) {
  if (!token || token.length < 32) return false;
  const hash = async value => new Uint8Array(await crypto.subtle.digest(
    'SHA-256', new TextEncoder().encode(value)));
  const [a, b] = await Promise.all([hash(request.headers.get('authorization') || ''),
    hash(`Bearer ${token}`)]);
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a[i] ^ b[i];
  return mismatch === 0;
}
export async function backend(env, path) {
  const url = new URL(env.BACKEND_ORIGIN);
  if (url.protocol !== 'https:' || url.username || url.password || url.search ||
      url.hash || url.pathname !== '/' || !env.RECOVERY_SERVICE_TOKEN ||
      env.RECOVERY_SERVICE_TOKEN.length < 32 || !env.BACKEND_GATEWAY_TOKEN ||
      env.BACKEND_GATEWAY_TOKEN.length < 32) throw new Error('Invalid configuration');
  const response = await fetch(new URL(`/internal/voice/recovery${path}`, url), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: {Authorization: `Bearer ${env.RECOVERY_SERVICE_TOKEN}`,
      'X-Assurely-Gateway-Key': env.BACKEND_GATEWAY_TOKEN},
  });
  if (!response.ok) throw new Error('Recovery unavailable');
  // Bound the response before JSON parsing; never log body or headers.
  const reader = response.body.getReader();
  let bytes = 0, body = '';
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 16384) throw new Error('Oversized receipt');
      body += decoder.decode(value, {stream: true});
    }
    return JSON.parse(body + decoder.decode());
  } finally { await reader.cancel(); }
}
const coordinator = env => env.RECOVERY.get(env.RECOVERY.idFromName('discovery'));
export default {
  async fetch(request, env) {
    if (!await authorized(request, env.SCHEDULER_TOKEN)) return new Response(null, {status: 403});
    const path = new URL(request.url).pathname;
    if (request.method !== 'POST' || !['/wake', '/health'].includes(path))
      return new Response(null, {status: 404});
    return coordinator(env).fetch(new Request(`https://internal${path}`));
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(coordinator(env).fetch(new Request('https://internal/wake'))
      .then(r => { if (!r.ok) throw new Error('Reconciliation failed'); }));
  },
};
export class Recovery {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  async finish(generation, nextAt) {
    await this.ctx.storage.transaction(async tx => {
      const changed = (await tx.get('generation') || 0) !== generation;
      if (changed) await tx.setAlarm(Date.now() + 1000);
      else if (nextAt === null) await tx.deleteAlarm();
      else await tx.setAlarm(Math.max(Date.now() + 1000, nextAt));
    });
  }
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/health') {
      const last = await this.ctx.storage.get('last_success');
      return new Response(null, {status: last && Date.now() - last < 180000 ? 200 : 503});
    }
    if (path === '/wake') {
      // Do not postpone an already-pending scan/alarm.
      const alarm = await this.ctx.storage.getAlarm();
      if (alarm === null || alarm > Date.now() + 1000)
        await this.ctx.storage.setAlarm(Date.now() + 1000);
      return new Response(null, {status: 200});
    }
    const id = path.slice(1);
    if (!uuid.test(id)) return new Response(null, {status: 400});
    await this.ctx.storage.transaction(async tx => {
      await tx.put('session', id);
      await tx.put('generation', (await tx.get('generation') || 0) + 1);
      const alarm = await tx.getAlarm();
      if (alarm === null || alarm > Date.now() + 1000)
        await tx.setAlarm(Date.now() + 1000);
    });
    return new Response(null, {status: 200});
  }
  async alarm() {
    const generation = await this.ctx.storage.get('generation') || 0;
    // Arm a crash/retry safety net BEFORE network I/O, beyond automatic retry exhaustion.
    await this.ctx.storage.setAlarm(Date.now() + 60000);
    try {
      const session = await this.ctx.storage.get('session');
      if (session) {
        const result = await backend(this.env, `/${session}`);
        if (result.next_at === null) await this.finish(generation, null);
        else {
          if (!Number.isSafeInteger(result.next_at)) throw new Error('Invalid deadline');
          await this.finish(generation, result.next_at);
        }
      } else {
        const cursor = await this.ctx.storage.get('cursor');
        const result = await backend(this.env, '/discover' + (cursor ? `?after=${cursor}` : ''));
        if (!Array.isArray(result.sessions) || result.sessions.length > 20 ||
            result.sessions.some(s => !uuid.test(s)) ||
            (result.cursor !== null && !uuid.test(result.cursor))) throw new Error('Invalid discovery');
        for (const id of result.sessions) {
          const object = this.env.RECOVERY.get(this.env.RECOVERY.idFromName(id));
          const response = await object.fetch(new Request(`https://internal/${id}`));
          if (!response.ok) throw new Error('Scheduling failed');
        }
        await this.ctx.storage.put('cursor', result.cursor);
        await this.ctx.storage.put('last_success', Date.now());
        await this.ctx.storage.setAlarm(Date.now() + (result.cursor ? 1000 : 60000));
      }
    } catch {
      // No credentials, medical data, session IDs or provider payloads in logs.
      console.error('Voice recovery requires reconciliation');
      throw new Error('Recovery unavailable');
    }
  }
}
