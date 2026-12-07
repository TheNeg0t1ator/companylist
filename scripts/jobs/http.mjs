// Polite fetching: one request at a time per host, robots.txt respected, nothing about the user sent along.
const AGENT = 'companylist-job-scraper/1.0';
const PAUSE = 400;
const MAX_BYTES = 8_000_000;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const queues = new Map();
function inTurn(host, task) {
  // Workday counts requests per server (wd1, wd3 …) across its customers, so those share a slower queue
  const [key, pause] = host.endsWith('.myworkdayjobs.com') ? [host.split('.').slice(1).join('.'), 1000] : [host, PAUSE];
  const run = (queues.get(key) || Promise.resolve()).then(task);
  queues.set(key, run.catch(() => {}).then(() => wait(pause)));
  return run;
}

/** Disallowed path prefixes for every crawler (`User-agent: *`). */
export function robotsRules(text) {
  const rules = [];
  let applies = false;
  let inAgents = false;
  for (const line of String(text).split(/\r?\n/)) {
    const [, key, value] = line.replace(/#.*$/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i) || [];
    if (!key) continue;
    if (key.toLowerCase() === 'user-agent') {
      applies = (inAgents && applies) || value === '*';
      inAgents = true;
      continue;
    }
    inAgents = false;
    const kind = key.toLowerCase();
    if (applies && value && (kind === 'allow' || kind === 'disallow')) {
      const pattern = value.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*'); // a final $ stays an anchor
      rules.push({ allow: kind === 'allow', length: value.length, re: new RegExp(`^${pattern}`) });
    }
  }
  return rules;
}

/** The longest matching rule wins. */
export function allowed(rules, path) {
  const hit = rules.filter((r) => r.re.test(path)).sort((a, b) => b.length - a.length || b.allow - a.allow)[0];
  return !hit || hit.allow;
}

const robots = new Map();
function rulesFor(origin) {
  if (!robots.has(origin)) {
    robots.set(origin, request(`${origin}/robots.txt`, {})
      .then((res) => (res.ok ? res.text : ''))
      .then(robotsRules)
      .catch(() => []));
  }
  return robots.get(origin);
}

// The body is read right away: Node's fetch can crash the process on a connection that closes
// while a response is still waiting to be read.
function request(url, options) {
  return inTurn(new URL(url).host, async () => {
    let res;
    for (let attempt = 0; ; attempt++) {
      res = await fetch(url, {
        ...options,
        redirect: 'follow',
        signal: AbortSignal.timeout(25000),
        headers: { 'User-Agent': AGENT, 'Accept-Language': 'en,nl;q=0.8,de;q=0.6', ...options.headers },
      });
      // "too many requests": wait as long as asked, then try again
      const after = Number(res.headers.get('retry-after')) || 20 * (attempt + 1);
      if (res.status !== 429 || attempt >= 1 || after > 60) break;
      await res.body?.cancel();
      await wait(after * 1000);
    }
    if (Number(res.headers.get('content-length')) > MAX_BYTES) {
      await res.body?.cancel();
      throw new Error('page too large');
    }
    return { ok: res.ok, status: res.status, url: res.url, text: await res.text() };
  });
}

async function get(url, options = {}) {
  const { protocol, origin, pathname, search } = new URL(url);
  if (protocol !== 'https:' && protocol !== 'http:') throw new Error('not a web address');
  if (!allowed(await rulesFor(origin), pathname + search)) throw new Error('blocked by robots.txt');
  const res = await request(url, options);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

export async function fetchText(url, { withUrl = false } = {}) {
  const res = await get(url);
  const text = res.text.slice(0, MAX_BYTES);
  return withUrl ? { text, url: res.url } : text;
}

/** GET, or POST when a body is given. */
export async function fetchJson(url, body) {
  const options = body
    ? { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Accept: 'application/json' } }
    : { headers: { Accept: 'application/json' } };
  return JSON.parse((await get(url, options)).text);
}
