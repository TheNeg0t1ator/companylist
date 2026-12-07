// Where do a company's vacancies live, and how to read them. Public pages and public job-board APIs only.
import { fetchText, fetchJson } from './http.mjs';
import { countryOf, isEurope } from './match.mjs';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', uuml: 'ü', ouml: 'ö', auml: 'ä', eacute: 'é', egrave: 'è' };
export const decode = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
    const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
  });
const strip = (html) => decode(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const absolute = (href, base) => {
  try {
    const url = new URL(decode(href), base);
    return /^https?:$/.test(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
};

export function linksOf(html, base) {
  const links = [];
  const body = html.replace(/<!--[\s\S]*?-->|<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '');
  for (const m of body.matchAll(/<a\b([^>]*?)>([\s\S]*?)<\/a>/gi)) {
    const href = m[1].match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const url = href && absolute(href[1] ?? href[2] ?? href[3], base);
    if (!url) continue;
    const label = m[1].match(/\b(?:title|aria-label)\s*=\s*"([^"]*)"/i)?.[1];
    links.push({ url, text: strip(m[2]) || decode(label || ''), inner: m[2] });
  }
  return links;
}

const paged = async (get, size, limit = 2000) => {
  const all = [];
  for (let offset = 0; offset < limit; offset += size) {
    const { items, total } = await get(offset);
    all.push(...items);
    if (items.length < size || (total && all.length >= total)) return { postings: all, complete: true };
  }
  return { postings: all, complete: false };
};
const done = (postings) => ({ postings, complete: true });

/** Workday's country filter, narrowed to Europe: {parameter: [ids]}, or {} when there is none. */
export function europeFacets(facets = []) {
  for (const facet of facets) {
    const nested = (facet.values || []).filter((v) => v.facetParameter);
    if (nested.length) {
      const found = europeFacets(nested);
      if (Object.keys(found).length) return found;
    }
    if (!/country|locationHierarchy1/i.test(facet.facetParameter || '')) continue;
    const ids = (facet.values || []).filter((v) => v.id && isEurope(countryOf(v.descriptor))).map((v) => v.id);
    if (ids.length) return { [facet.facetParameter]: ids };
  }
  return {};
}

// Each adapter: `find` recognises the board in a page (or its address), `list` returns every posting.
export const ADAPTERS = {
  greenhouse: {
    find: /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board(?:\/js)?\?for=)?(?!embed\b)([a-z0-9_]+)|greenhouse\.io\/embed\/job_board[^"']*?for=([a-z0-9_]+)/i,
    async list(slug) {
      const data = await fetchJson(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`);
      return done(data.jobs.map((j) => ({ title: j.title, url: j.absolute_url, locations: [j.location?.name].filter(Boolean) })));
    },
  },
  lever: {
    find: /jobs\.(eu\.)?lever\.co\/([a-z0-9_-]+)/i,
    id: (m) => `${m[1] ? 'eu:' : ''}${m[2]}`,
    async list(id) {
      const [region, slug] = id.startsWith('eu:') ? ['eu.', id.slice(3)] : ['', id];
      const data = await fetchJson(`https://api.${region}lever.co/v0/postings/${slug}?mode=json`);
      return done(data.map((j) => ({ title: j.text, url: j.hostedUrl, locations: j.categories?.allLocations || [j.categories?.location].filter(Boolean), country: j.country || '' })));
    },
  },
  ashby: {
    find: /jobs\.ashbyhq\.com\/([a-z0-9_.-]+)/i,
    async list(slug) {
      const data = await fetchJson(`https://api.ashbyhq.com/posting-api/job-board/${slug}`);
      return done(data.jobs.map((j) => ({
        title: j.title, url: j.jobUrl,
        locations: [j.location, ...(j.secondaryLocations || []).map((s) => s.location)].filter(Boolean),
        country: j.address?.postalAddress?.addressCountry || '',
      })));
    },
  },
  smartrecruiters: {
    find: /(?:careers|jobs)\.smartrecruiters\.com\/(?:oneclick-ui\/company\/)?([A-Za-z0-9_-]+)|api\.smartrecruiters\.com\/v1\/companies\/([A-Za-z0-9_-]+)/i,
    async list(slug) {
      const result = await paged(async (offset) => {
        const data = await fetchJson(`https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=100&offset=${offset}`);
        return {
          total: data.totalFound,
          items: data.content.map((j) => ({
            title: j.name,
            url: `https://jobs.smartrecruiters.com/${slug}/${j.id}`,
            locations: [[j.location?.city, j.location?.country?.toUpperCase()].filter(Boolean).join(', ')],
          })),
        };
      }, 100, 6000);
      return result;
    },
  },
  recruitee: {
    find: /([a-z0-9-]+)\.recruitee\.com/i,
    async list(slug) {
      const data = await fetchJson(`https://${slug}.recruitee.com/api/offers/`);
      return done(data.offers.map((j) => ({ title: j.title, url: j.careers_url, locations: [[j.city, j.country_code].filter(Boolean).join(', ') || j.location] })));
    },
  },
  personio: {
    find: /([a-z0-9-]+)\.jobs\.personio\.(de|com)/i,
    id: (m) => `${m[1]}.jobs.personio.${m[2]}`,
    async list(host) {
      const xml = await fetchText(`https://${host}/xml?language=en`);
      const tag = (block, name) => decode(block.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] || '').trim();
      return done([...xml.matchAll(/<position>([\s\S]*?)<\/position>/g)].map(([, block]) => {
        const body = block.replace(/<jobDescriptions>[\s\S]*?<\/jobDescriptions>/, '');
        const offices = [...body.matchAll(/<office>([\s\S]*?)<\/office>/g)].map((m) => decode(m[1]).trim());
        return { title: tag(body, 'name'), url: `https://${host}/job/${tag(body, 'id')}`, locations: offices };
      }));
    },
  },
  workable: {
    find: /apply\.workable\.com\/(?!api\b)([a-z0-9-]+)|([a-z0-9-]+)\.workable\.com/i,
    async list(slug) {
      const data = await fetchJson(`https://apply.workable.com/api/v1/widget/accounts/${slug}`);
      return done(data.jobs.map((j) => ({ title: j.title, url: j.url, locations: [[j.city, j.country].filter(Boolean).join(', ')] })));
    },
  },
  breezy: {
    find: /([a-z0-9-]+)\.breezy\.hr/i,
    async list(slug) {
      const data = await fetchJson(`https://${slug}.breezy.hr/json`);
      return done(data.map((j) => ({ title: j.name, url: j.url, locations: [[j.location?.city, j.location?.country?.name].filter(Boolean).join(', ')].filter(Boolean) })));
    },
  },
  bamboohr: {
    find: /([a-z0-9-]+)\.bamboohr\.com/i,
    async list(slug) {
      const data = await fetchJson(`https://${slug}.bamboohr.com/careers/list`);
      return done(data.result.map((j) => ({
        title: j.jobOpeningName,
        url: `https://${slug}.bamboohr.com/careers/${j.id}`,
        locations: [[j.atsLocation?.city || j.location?.city, j.atsLocation?.country || j.location?.state].filter(Boolean).join(', ')],
      })));
    },
  },
  workday: {
    find: /([a-z0-9_-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:wday\/cxs\/[a-z0-9_-]+\/)?(?:[a-z]{2}-[A-Z]{2}\/)?([A-Za-z0-9_-]+)/i,
    id: (m) => (/^(wday|[a-z]{2}-[a-z]{2})$/i.test(m[3]) ? '' : `${m[1]}.${m[2]}/${m[3]}`),
    async list(id) {
      const [host, site] = id.split('/');
      const tenant = host.split('.')[0];
      const base = `https://${host}.myworkdayjobs.com`;
      const search = (appliedFacets, offset) => fetchJson(`${base}/wday/cxs/${tenant}/${site}/jobs`, { appliedFacets, limit: 20, offset, searchText: '' });
      // ask for the European countries only when the board offers that filter: far fewer requests
      const facets = europeFacets((await search({}, 0)).facets);
      let total = 0;
      return paged(async (offset) => {
        const data = await search(facets, offset);
        total ||= data.total; // later pages report 0
        return {
          total,
          items: (data.jobPostings || []).filter((j) => j.externalPath).map((j) => ({
            title: j.title,
            url: `${base}/${site}${j.externalPath}`,
            locations: [j.locationsText].filter(Boolean),
            // "3 Locations" says nothing: the posting itself has the places
            detail: /^\d+ Locations$/i.test(j.locationsText || '') || !j.locationsText ? `${base}/wday/cxs/${tenant}/${site}${j.externalPath}` : '',
          })),
        };
      }, 20, 4000);
    },
    async detail(posting) {
      const { jobPostingInfo: info } = await fetchJson(posting.detail);
      return { ...posting, locations: [info.location, ...(info.additionalLocations || [])].filter(Boolean), country: info.country?.descriptor || '' };
    },
  },
  teamtailor: {
    find: /teamtailor(?:-cdn)?\.com/i,
    id: (m, url) => new URL(url).origin,
    async list(origin) {
      const xml = await fetchText(`${origin}/jobs.rss`);
      return done([...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => ({
        title: strip(item.match(/<title>([\s\S]*?)<\/title>/)?.[1]),
        url: strip(item.match(/<link>([\s\S]*?)<\/link>/)?.[1]),
        locations: [...item.matchAll(/<tt:location>([\s\S]*?)<\/tt:location>/g)]
          .map(([, l]) => [l.match(/<tt:city>([\s\S]*?)<\/tt:city>/)?.[1], l.match(/<tt:country>([\s\S]*?)<\/tt:country>/)?.[1]].map(strip).filter(Boolean).join(', '))
          .filter(Boolean),
      })));
    },
  },
  successfactors: {
    find: /jobTitle-link/,
    id: (m, url) => new URL(url).origin,
    async list(origin) {
      return paged(async (offset) => {
        const html = await fetchText(`${origin}/search/?q=&sortColumn=referencedate&sortDirection=desc&startrow=${offset}`);
        const rows = html.split(/<tr\b[^>]*class="[^"]*data-row/i).slice(1);
        const items = (rows.length ? rows : html.split(/<li\b[^>]*class="[^"]*job-tile/i).slice(1)).map((row) => {
          const a = row.match(/<a\b[^>]*href="([^"]+)"[^>]*class="[^"]*jobTitle-link[^"]*"[^>]*>([\s\S]*?)<\/a>/i)
            || row.match(/<a\b[^>]*class="[^"]*jobTitle-link[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
          const place = row.match(/class="jobLocation"[^>]*>([\s\S]*?)<\/span>/i)?.[1];
          return a && { title: strip(a[2]), url: absolute(a[1], origin), locations: [strip(place)].filter(Boolean) };
        }).filter(Boolean);
        return { items, total: 0 };
      }, 25, 3000);
    },
  },
};

/** The board a page or address points to: {type, id}, or null. */
export function detectBoard(url, html = '') {
  for (const [type, adapter] of Object.entries(ADAPTERS)) {
    const match = url.match(adapter.find) || html.match(adapter.find);
    if (!match) continue;
    const id = adapter.id ? adapter.id(match, url) : match.slice(1).find(Boolean);
    if (id && !/^(www|api|assets?|static|cdn|images?|embed|help|support|careers-page)$/i.test(id)) return { type, id };
  }
  return null;
}

/** schema.org JobPosting blocks. */
export function jsonLdPostings(html, pageUrl) {
  const out = [];
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object') return;
    if ([node['@type']].flat().includes('JobPosting') && node.title) {
      const places = [node.jobLocation].flat().filter(Boolean).map((l) => {
        const a = l.address || {};
        return [a.addressLocality, a.addressCountry?.name || a.addressCountry].filter((x) => typeof x === 'string').join(', ');
      });
      out.push({ title: strip(node.title), url: absolute(node.url || pageUrl, pageUrl), locations: places.filter(Boolean) });
    }
    Object.values(node).forEach(visit);
  };
  for (const [, block] of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      visit(JSON.parse(block));
    } catch { /* broken JSON-LD is common; skip it */ }
  }
  return out;
}

const JOB_PATH = /\/(job|jobs|career|careers|vacanc|vacature|stellen|stellenangebot|karriere|position|opening|offre|emploi|lavora|oferta|join|werken-bij|recruit|opportunit)[a-z-]*\/[^/?#]*[a-z0-9]{3}/i;
const ELSEWHERE = /(^|\.)(finest-jobs|indeed|linkedin|stepstone|glassdoor|xing|monster|facebook|instagram|youtube|twitter)\.[a-z]+$/i;
const GENDER =/\((m|w|f|d|x|h|v)\s*[/|]\s*(m|w|f|d|x|h|v)|all genders|\bh\/f\b/i;

/** Last resort: links on a careers page that look like single vacancies. */
export function linkPostings(html, pageUrl) {
  const page = pageUrl.replace(/\/+$/, '');
  const seen = new Set();
  const out = [];
  for (const link of linksOf(html, pageUrl)) {
    const url = link.url.replace(/#.*$/, '');
    // card-style links wrap more than the title: prefer a heading inside, else the first piece of text
    const heading = strip(link.inner.match(/<(h[1-6]|strong)\b[^>]*>([\s\S]*?)<\/\1>/i)?.[2]);
    const pieces = link.inner.split(/<\/?(?:div|p|span|li|ul|h[1-6]|br|small|dd|dt|td)\b[^>]*>/i).map(strip).filter(Boolean);
    const title = heading || (pieces[0]?.length >= 6 ? pieces[0] : link.text);
    if (url.replace(/\/+$/, '') === page || seen.has(url) || title.length < 6 || title.length > 110) continue;
    if (ELSEWHERE.test(new URL(url).hostname) || (!JOB_PATH.test(url) && !GENDER.test(title))) continue;
    seen.add(url);
    const place = pieces.find((x) => x !== title && x.length < 60 && countryOf(x));
    // "Rail · 19 jobs" is a department, not a vacancy
    const department = /\b\d+\s*(jobs?|openings?|vacatures?|stellen|offres)\b/i.test(link.text);
    out.push({ title, url, locations: place ? [place] : [], ...(department ? { department } : {}) });
  }
  return out;
}

const CAREER_TEXT = /career|\bjobs?\b|karriere|stellen(angebot)?|vacatur|vacanc|werken bij|\bemplois?\b|recrute|carri[eè]re|join (us|our|the team)|lavora con|empleo|trabaja|rekry|ura\b|jobba|praca|we.?re hiring|open positions/i;
const LIST_TEXT = /open (positions|roles|jobs|vacancies)|(view|see|all|current|browse) (all )?(open )?(jobs|positions|vacancies|openings|opportunities)|job (openings|search|portal|offers|board)|search jobs|offene stellen|stellenangebot|stellenb[oö]rse|alle (jobs|stellen|vacatures)|vacatures|nos offres|offres d.emploi|posizioni aperte|ofertas|opportunities|apply now/i;

const careerLinks = (html, base, pattern) => linksOf(html, base)
  .filter((l) => pattern.test(l.text) || pattern.test(new URL(l.url).pathname + new URL(l.url).hostname))
  .map((l) => ({ ...l, score: (CAREER_TEXT.test(l.text) ? 2 : 0) + (LIST_TEXT.test(l.text) ? 1 : 0) + (/career|jobs|karriere|vacatur/i.test(l.url) ? 1 : 0) - l.url.length / 500 }))
  .sort((a, b) => b.score - a.score);

/**
 * Walk from a company's website to its vacancies.
 * Returns {careersUrl, board, postings, complete, method}.
 */
export async function findPostings({ website, careersUrl, board }) {
  if (board) return { careersUrl, board, method: board.type, ...(await ADAPTERS[board.type].list(board.id)) };

  const pages = [];
  const visit = async (url) => {
    if (!url || pages.some((p) => p.url === url) || pages.length >= 8) return null;
    try {
      const page = await fetchText(url, { withUrl: true });
      const found = { url, finalUrl: page.url, html: page.text };
      pages.push(found);
      return found;
    } catch (err) {
      pages.push({ url, finalUrl: url, html: '', error: err.message });
      return null;
    }
  };

  let start = careersUrl ? await visit(careersUrl) : null;
  if (!start) {
    const home = await visit(website);
    const link = home && careerLinks(home.html, home.finalUrl, CAREER_TEXT)[0];
    start = link ? await visit(link.url) : null;
    for (const path of ['/careers', '/jobs', '/en/careers', '/karriere', '/company/careers']) {
      if (start || !website) break;
      start = await visit(new URL(path, website).href);
    }
  }
  if (!start) throw new Error(pages.find((p) => p.error)?.error || 'no careers page found');

  const tryBoard = async (page) => {
    const found = detectBoard(page.finalUrl, page.html);
    if (!found) return null;
    try {
      const result = await ADAPTERS[found.type].list(found.id);
      return result.postings.length ? { careersUrl: start.finalUrl, board: found, method: found.type, ...result } : null;
    } catch {
      return null;
    }
  };

  // the careers page, then the pages it offers as "open positions"
  let direct = await tryBoard(start);
  if (direct) return direct;
  const next = careerLinks(start.html, start.finalUrl, new RegExp(`${LIST_TEXT.source}|${CAREER_TEXT.source}`, 'i'))
    .filter((l) => l.url.replace(/#.*$/, '') !== start.finalUrl)
    .sort((a, b) => (LIST_TEXT.test(b.text) ? 1 : 0) - (LIST_TEXT.test(a.text) ? 1 : 0))
    .slice(0, 5);
  for (const link of next) {
    const known = detectBoard(link.url);
    if (known) {
      direct = await tryBoard({ finalUrl: link.url, html: '' });
      if (direct) return direct;
    }
    const page = await visit(link.url);
    if (page) {
      direct = await tryBoard(page);
      if (direct) return direct;
    }
  }

  const seen = new Map();
  let method = 'json-ld';
  for (const page of pages.filter((p) => p.html && p.url !== website)) {
    for (const p of jsonLdPostings(page.html, page.finalUrl)) seen.set(p.url + p.title, p);
  }
  if (!seen.size) {
    method = 'links';
    for (const page of pages.filter((p) => p.html && p.url !== website)) {
      for (const p of linkPostings(page.html, page.finalUrl)) seen.set(p.url, p);
    }
    // look one level deeper into department pages
    const departments = [...seen.values()].filter((p) => p.department);
    for (const department of departments.slice(0, 8)) {
      seen.delete(department.url);
      try {
        const html = await fetchText(department.url);
        for (const p of linkPostings(html, department.url)) if (!departments.some((d) => d.url === p.url)) seen.set(p.url, p);
      } catch { /* skip a department that does not load */ }
    }
  }
  return { careersUrl: start.finalUrl, board: null, method, postings: [...seen.values()], complete: false };
}
