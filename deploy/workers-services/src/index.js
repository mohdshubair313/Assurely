// Private bindings only: no externally callable service API or customer identifiers.
export default {fetch() { return new Response(null, {status: 404}); }};

const json = (value, status = 200) => Response.json(value, {status});
const validInt = (n, minimum = 0) => Number.isSafeInteger(n) && n >= minimum && n <= 1e9;
const hashPattern = /^[a-f0-9]{64}$/;
const digest = async text => Array.from(new Uint8Array(await crypto.subtle.digest(
  'SHA-256', new TextEncoder().encode(text))), value => value.toString(16).padStart(2, '0')).join('');

async function boundedJson(request, maximum) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('Invalid request');
  let size = 0, content = '';
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) throw new Error('Invalid request');
      content += decoder.decode(value, {stream: true});
    }
  } finally {await reader.cancel();}
  return JSON.parse(content + decoder.decode());
}

// Only public reviewed policy clauses belong here. Customer PDF storage remains
// PostgreSQL with its existing owner/consent gates. This class has no public route.
export class ClauseCatalog {
  constructor(ctx) {this.ctx = ctx;}
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET' && path === '/manifest') {
      const manifest = await this.ctx.storage.get('manifest');
      return manifest ? json(manifest) : new Response(null, {status: 503});
    }
    if (request.method !== 'POST') return new Response(null, {status: 405});
    if (path === '/records') {
      let payload;
      try {payload = await boundedJson(request, 2048);} catch {
        return new Response(null, {status: 400});
      }
      if (!Array.isArray(payload.ids) || payload.ids.length > 10 ||
          !payload.ids.every(id => typeof id === 'string' && hashPattern.test(id)))
        return new Response(null, {status: 400});
      return this.ctx.storage.transaction(async tx => {
        const manifest = await tx.get('manifest');
        if (!manifest) return new Response(null, {status: 503});
        const records = {};
        for (const id of payload.ids) {
          const record = await tx.get('record:' + id);
          if (record) records[id] = record;
        }
        return json({revision: manifest.revision, records});
      });
    }
    if (path !== '/publish') return new Response(null, {status: 404});
    // Private publisher binding only. The application publication workflow must
    // validate source review/screening authority before invoking this operation.
    let payload;
    try {payload = await boundedJson(request, 2 * 1024 * 1024);} catch {
      return new Response(null, {status: 400});
    }
    const records = payload.records;
    if (!Array.isArray(records) || records.length < 1 || records.length > 1000)
      return new Response(null, {status: 400});
    const seen = new Set();
    for (const record of records) {
      if (!record || Object.keys(record).sort().join(',') !==
          'claim,id,indexed_content_hash,last_verified,product_name,source,url,version_hash' ||
          !hashPattern.test(record.id) || seen.has(record.id) ||
          !hashPattern.test(record.version_hash) || !hashPattern.test(record.indexed_content_hash) ||
          typeof record.claim !== 'string' || record.claim.length < 20 || record.claim.length > 7000 ||
          !['source', 'url', 'product_name', 'last_verified'].every(key =>
            typeof record[key] === 'string' && record[key].trim().length > 0 &&
            record[key].length <= 2048) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(record.last_verified) ||
          !Number.isFinite(Date.parse(record.last_verified)) ||
          await digest(record.claim) !== record.indexed_content_hash)
        return new Response(null, {status: 400});
      try {
        const url = new URL(record.url);
        if (url.protocol !== 'https:' || url.username || url.password || url.hash)
          return new Response(null, {status: 400});
      } catch {return new Response(null, {status: 400});}
      seen.add(record.id);
    }
    records.sort((a, b) => a.id.localeCompare(b.id));
    const revision = await digest(JSON.stringify(records));
    const manifest = {revision, namespace: 'health-' + revision.slice(0, 40),
      model: '@cf/baai/bge-small-en-v1.5', pooling: 'mean', dimensions: 384,
      products: Array.from(new Set(records.map(record => record.product_name))).sort()};
    return this.ctx.storage.transaction(async tx => {
      const old = await tx.get('record_ids') || [];
      for (const id of old) await tx.delete('record:' + id);
      for (const record of records) await tx.put('record:' + record.id, record);
      await tx.put('record_ids', records.map(record => record.id));
      await tx.put('manifest', manifest);
      return json(manifest);
    });
  }
}

export class SessionQuota {
  constructor(ctx) { this.ctx = ctx; }

  async fetch(request) {
    if (request.method !== 'POST') return new Response(null, {status: 405});
    const action = new URL(request.url).pathname.slice(1);
    if (!['call', 'tokens', 'stats', 'health'].includes(action))
      return new Response(null, {status: 404});
    if (action === 'health') {
      // Storage is exercised; a missing/broken binding must not become healthy.
      await this.ctx.storage.get('quota');
      return json({ready: true});
    }
    // Never trust Content-Length alone. Request.text() could allocate unbounded input.
    const reader = request.body?.getReader();
    if (!reader) return json({error: 'invalid_request'}, 400);
    let size = 0, content = '';
    const decoder = new TextDecoder();
    try {
      while (true) {
        const {value, done} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 512) return json({error: 'invalid_request'}, 413);
        content += decoder.decode(value, {stream: true});
      }
      content += decoder.decode();
    } finally { await reader.cancel(); }
    let payload;
    try { payload = JSON.parse(content); } catch { return json({error: 'invalid_request'}, 400); }
    if (!payload || !validInt(payload.max_calls, 1) || !validInt(payload.max_tokens, 1) ||
        (action === 'tokens' && !validInt(payload.tokens, 1)))
      return json({error: 'invalid_request'}, 400);

    const now = Date.now();
    return this.ctx.storage.transaction(async tx => {
      const old = await tx.get('quota');
      const quota = old || {calls: 0, minute: 0, tokens: 0, expires: 0};
      if (quota.expires <= now) quota.tokens = 0;
      const minute = Math.floor(now / 60000);
      if (quota.minute !== minute) { quota.minute = minute; quota.calls = 0; }
      if (action === 'call') quota.calls = Math.min(quota.calls + 1, 1e9 + 1);
      if (action === 'tokens') quota.tokens = Math.min(quota.tokens + payload.tokens, 1e9 + 1);
      // Keep call use independent of token expiration (matching the Redis contract).
      if (action === 'tokens' || !quota.expires) quota.expires = now + 86400000;
      const allowed = action === 'call' ? quota.calls <= payload.max_calls :
        action === 'tokens' ? quota.tokens <= payload.max_tokens : true;
      const deadline = Math.max(quota.expires, (minute + 2) * 60000);
      await tx.put('quota', quota);
      await tx.setAlarm(deadline);
      return json({allowed, calls_used_minute: quota.calls,
        calls_remaining_minute: Math.max(0, payload.max_calls - quota.calls),
        tokens_used_session: quota.tokens,
        tokens_remaining_session: Math.max(0, payload.max_tokens - quota.tokens),
        retry_after_seconds: action === 'call' ? 60 - Math.floor(now / 1000) % 60 : 3600});
    });
  }

  async alarm() {
    await this.ctx.storage.transaction(async tx => {
      const quota = await tx.get('quota');
      if (!quota) return;
      const deadline = Math.max(quota.expires, (quota.minute + 2) * 60000);
      if (deadline <= Date.now()) await tx.delete('quota');
      else await tx.setAlarm(deadline);
    });
  }
}
