// Look through company careers pages for electronics and embedded jobs.
//   npm run scrape                          all companies with a website or careers page
//   npm run scrape -- melexis easics        only these company ids
//   npm run scrape -- --max-elsewhere 20    more listings per company outside Benelux (default 5)
// Writes additions-jobs.json (check it, then `npm run add -- additions-jobs.json`) and scrape-report.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { slug } from '../site/js/core.js';
import { fetchText } from './jobs/http.mjs';
import { BENELUX, classify, cleanTitle, selectJobs, urlKey } from './jobs/match.mjs';
import { ADAPTERS, findPostings, jsonLdPostings } from './jobs/sources.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const maxElsewhere = Number(option('--max-elsewhere', 5));
const only = new Set(args);

const root = (path) => new URL(`../${path}`, import.meta.url);
const read = (path, fallback) => (existsSync(root(path)) ? JSON.parse(readFileSync(root(path), 'utf8')) : fallback);
const write = (path, value) => writeFileSync(root(path), `${JSON.stringify(value, null, 2)}\n`);

const companies = read('site/data/companies.json');
const jobs = read('site/data/jobs.json');
// what worked last time, plus corrections by hand: {id: {website, careersUrl, board: {type, id}, focused, skip}}
const sources = read('scripts/jobs/sources.json', {});

const ELECTRONIC = ['embedded', 'fpga', 'pcb', 'asic', 'rf', 'hardware', 'analog'];
const ALIASES = { gent: 'Ghent', brussel: 'Brussels', bruxelles: 'Brussels', antwerpen: 'Antwerp', brugge: 'Bruges', munchen: 'Munich', muenchen: 'Munich', zurich: 'Zurich', wien: 'Vienna', koln: 'Cologne', 'den-haag': 'The Hague', nurnberg: 'Nuremberg' };
// worldwide companies: a vacancy without a stated place could be anywhere
const GLOBAL = new Set(['altera', 'amd', 'analog-devices', 'apple', 'bosch', 'cadence-design-systems', 'efinix', 'hexagon', 'infineon', 'intel',
  'keysight-technologies', 'lattice-semiconductor', 'mathworks', 'micron-technology', 'microchip-technology', 'nokia', 'nxp-semiconductors',
  'onsemi', 'qualcomm', 'redwire', 'renesas', 'semtech', 'siemens', 'silicon-labs', 'sioux', 'stmicroelectronics', 'synopsys', 'te-connectivity',
  'texas-instruments', 'thales', 'wind-river']);
const cityName =(city) => ALIASES[slug(city)] || (city === city.toUpperCase() ? city[0] + city.slice(1).toLowerCase() : city);

const targets = companies.filter((c) => {
  if (only.size) return only.has(c.id);
  return !sources[c.id]?.skip && (c.website || c.careersUrl || sources[c.id]?.website || sources[c.id]?.careersUrl);
});
for (const id of only) if (!companies.some((c) => c.id === id)) console.warn(`No company with id "${id}"`);

/** Fill in places for relevant postings that came without them. */
async function locate(postings, board, focused) {
  let budget = 150;
  return Promise.all(postings.map(async (p) => {
    const bare = p.detail || !p.locations?.length;
    if (!bare || !classify(cleanTitle(p.title), { focused }) || budget-- <= 0) return p;
    try {
      if (p.detail) return await ADAPTERS[board.type].detail(p);
      const html = await fetchText(p.url);
      const [ad] = jsonLdPostings(html, p.url);
      return ad?.locations.length ? { ...p, locations: ad.locations } : p;
    } catch (err) {
      // a link found on a page that does not open is no vacancy
      return board ? p : { ...p, url: '' };
    }
  }));
}

const report = [];
const companyChanges = [];
const newJobs = [];
const gone = [];

async function scrape(company) {
  const saved = sources[company.id] || {};
  const focused = saved.focused ?? company.tags.some((t) => ELECTRONIC.includes(t));
  let result;
  try {
    result = await findPostings({ website: company.website || saved.website, careersUrl: saved.careersUrl || company.careersUrl, board: saved.board });
  } catch (err) {
    report.push({ id: company.id, error: err.message });
    return;
  }
  const postings = await locate(result.postings, result.board, focused);
  const { picked, found } = selectJobs(company, postings, jobs, { focused, maxElsewhere, global: GLOBAL.has(company.id) });
  report.push({ id: company.id, method: result.method, careersUrl: result.careersUrl, total: result.postings.length, relevant: found, picked: picked.length });
  if (result.postings.length) sources[company.id] = { ...saved, careersUrl: result.careersUrl, ...(result.board ? { board: result.board } : {}) };

  // listings that came from this board and are no longer on it
  if (result.board && result.complete && result.postings.length) {
    const open = new Set(result.postings.map((p) => urlKey(p.url)));
    const boardPrefix = urlKey(result.postings[0].url).split('/').slice(0, 2).join('/');
    for (const j of jobs) {
      if (j.companyId === company.id && j.status === 'open' && urlKey(j.url).startsWith(`${boardPrefix}/`) && !open.has(urlKey(j.url))) gone.push(j);
    }
  }

  const locations = [...company.locations];
  const added = [];
  const locationId = ({ city, country }) => {
    const name = city ? cityName(city) : '';
    const hit = locations.find((l) => l.country === country && (name ? slug(cityName(l.city || '')) === slug(name) : !l.city));
    if (hit) return hit.id;
    let id = `${company.id}--${slug(name || country)}`;
    for (let n = 2; locations.some((l) => l.id === id); n++) id = `${company.id}--${slug(name || country)}-${n}`;
    const location = { id, country, ...(name ? { city: name } : {}) };
    locations.push(location);
    added.push(location);
    return id;
  };

  for (const job of picked) {
    const places = [...job.places].sort((a, b) => BENELUX.includes(b.country) - BENELUX.includes(a.country)).slice(0, 6);
    const where = places.map((x) => [x.city && cityName(x.city), x.country].filter(Boolean).join(', ')).join('; ');
    newJobs.push({
      companyId: company.id,
      title: job.title,
      url: job.url,
      ...(job.level ? { level: job.level } : {}),
      tags: job.tags,
      locationIds: [...new Set(places.map(locationId))],
      description: `${where ? `Advertised in ${where}. ` : ''}Found automatically on the company's ${result.board ? 'job board' : 'careers page'}; see the link for the details.`,
    });
  }
  const careersUrl = !company.careersUrl && result.postings.length ? result.careersUrl : '';
  if (added.length || careersUrl) companyChanges.push({ id: company.id, ...(careersUrl ? { careersUrl } : {}), ...(added.length ? { locations: added } : {}) });
}

// Node's HTTP parser can still assert on a badly closed connection; that request times out by itself
process.on('uncaughtException', (err) => {
  if (err.code !== 'ERR_ASSERTION' || !String(err.stack).includes('undici')) throw err;
});

console.log(`Looking at ${targets.length} companies…`);
const queue = [...targets];
await Promise.all(Array.from({ length: 8 }, async () => {
  while (queue.length) {
    const company = queue.shift();
    // one stuck site must not hold up the run
    let timer;
    await Promise.race([
      scrape(company).catch((err) => report.push({ id: company.id, error: err.message })),
      new Promise((r) => { timer = setTimeout(() => { report.push({ id: company.id, error: 'took longer than 10 minutes' }); r(); }, 600000); }),
    ]);
    clearTimeout(timer);
  }
}));

report.sort((a, b) => a.id.localeCompare(b.id));
newJobs.sort((a, b) => a.companyId.localeCompare(b.companyId));
write('additions-jobs.json', { companies: companyChanges, jobs: [...newJobs, ...gone.map((j) => ({ id: j.id, status: 'closed' }))] });
write('scrape-report.json', report);
write('scripts/jobs/sources.json', Object.fromEntries(Object.entries(sources).sort(([a], [b]) => a.localeCompare(b))));

const failed = report.filter((r) => r.error);
const empty = report.filter((r) => !r.error && !r.total);
console.log(`${newJobs.length} new listing(s) from ${new Set(newJobs.map((j) => j.companyId)).size} companies, ${gone.length} no longer advertised.`);
console.log(`No vacancies readable at ${empty.length} companies, ${failed.length} sites failed (see scrape-report.json).`);
process.exit(0);
