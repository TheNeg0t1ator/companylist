// Pure logic: no DOM, no network. Covered by tests/core.test.mjs.

export const STATUSES = [
  ['', 'Not yet'],
  ['to-apply', 'To apply'],
  ['applied', 'Applied'],
  ['interview', 'Interview'],
  ['offer', 'Offer'],
  ['rejected', 'Rejected'],
];
export const statusLabel = (v) => (STATUSES.find(([k]) => k === (v || '')) || ['', v])[1];
export const SOLICITED = new Set(['applied', 'interview', 'offer', 'rejected']);

export const JOB_TYPES = ['vacancy', 'open-application'];
export const JOB_LEVELS = ['', 'internship', 'junior', 'medior', 'senior'];
export const JOB_STATUSES = ['open', 'closed', 'unknown'];

export function slug(s) {
  return String(s)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function uniqueId(base, taken) {
  let id = base || 'item';
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

export function parseTags(text) {
  return [...new Set(String(text).split(/[,;]/).map((t) => t.trim().toLowerCase()).filter(Boolean))];
}

/** Only http(s) and mailto links are ever turned into anchors. */
export function safeUrl(url) {
  const u = String(url || '').trim();
  return /^(https?:\/\/|mailto:)/i.test(u) ? u : '';
}

// ---------- geography ----------

export function haversineKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
}

export const hasCoords = (l) => Number.isFinite(l?.lat) && Number.isFinite(l?.lng);

function inRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** GeoJSON Polygon / MultiPolygon / Feature / FeatureCollection, holes respected. */
export function pointInGeoJSON(point, geo) {
  if (!geo || !hasCoords(point)) return false;
  if (geo.type === 'FeatureCollection') return geo.features.some((f) => pointInGeoJSON(point, f));
  if (geo.type === 'Feature') return pointInGeoJSON(point, geo.geometry);
  const polys = geo.type === 'Polygon' ? [geo.coordinates] : geo.type === 'MultiPolygon' ? geo.coordinates : [];
  return polys.some(
    ([outer, ...holes]) => inRing(point.lng, point.lat, outer) && !holes.some((h) => inRing(point.lng, point.lat, h)),
  );
}

// Walking speed in a straight line: about 4.7 km/h along streets that are a third longer than the crow flies.
const WALK_M_PER_MIN = 60;

/**
 * Area reached by public transport: a walking circle around the pin and around every stop, sized by the
 * time that is left. `stops` is the "all" list of a MOTIS one-to-all answer.
 */
export function reachCircles(pin, stops, minutes, maxWalk = 15) {
  const circles = new Map();
  for (const { place, duration } of stops) {
    const point = { lat: place?.lat, lng: place?.lon };
    const left = Math.min(minutes - duration, maxWalk);
    if (!hasCoords(point) || !(left > 0)) continue;
    // stops within about 100 m of each other (platforms, both sides of a road) share one circle
    const key = `${point.lat.toFixed(3)},${point.lng.toFixed(3)}`;
    const km = (left * WALK_M_PER_MIN) / 1000;
    if (km > (circles.get(key)?.km || 0)) circles.set(key, { ...point, km });
  }
  // walking the whole way is always possible
  return [{ lat: pin.lat, lng: pin.lng, km: (minutes * WALK_M_PER_MIN) / 1000 }, ...circles.values()];
}

/** Next Monday to Friday at 08:00 after `now`, as the value of a datetime-local input. */
export function nextWeekdayMorning(now) {
  const d = new Date(now);
  if (d.getHours() >= 8) d.setDate(d.getDate() + 1);
  while (d.getDay() % 6 === 0) d.setDate(d.getDate() + 1);
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T08:00`;
}

/** area = {kind:'circle', center, km}, {kind:'circles', circles} or {kind:'polygon', geojson} */
export function inArea(location, area) {
  if (!area) return true;
  if (!hasCoords(location)) return false;
  if (area.kind === 'circle') return haversineKm(area.center, location) <= area.km;
  if (area.kind === 'circles') {
    // thousands of circles: skip those too far north or south before doing trigonometry
    return area.circles.some((c) => Math.abs(c.lat - location.lat) * 110 <= c.km && haversineKm(c, location) <= c.km);
  }
  return pointInGeoJSON(location, area.geojson);
}

export function nearestKm(locations, pin) {
  if (!pin) return null;
  const d = locations.filter(hasCoords).map((l) => haversineKm(pin, l));
  return d.length ? Math.min(...d) : null;
}

// ---------- joining and filtering ----------

/** A job without its own locations counts for every location of its company. */
export function jobLocations(job, company) {
  const all = company?.locations || [];
  const own = all.filter((l) => (job.locationIds || []).includes(l.id));
  return own.length ? own : all;
}

const uniq = (a) => [...new Set(a.filter(Boolean))];

export function buildRows(data, tracking, pin) {
  const byId = new Map(data.companies.map((c) => [c.id, c]));
  const jobs = data.jobs.map((job) => {
    const company = byId.get(job.companyId) || { id: job.companyId, name: job.companyId, locations: [], tags: [] };
    const locations = jobLocations(job, company);
    return {
      id: job.id,
      job,
      company,
      locations,
      tags: job.tags || [],
      cities: uniq(locations.map((l) => l.city)),
      countries: uniq(locations.map((l) => l.country)),
      distance: nearestKm(locations, pin),
      track: tracking.jobs[job.id] || {},
    };
  });
  const companies = data.companies.map((company) => {
    const own = data.jobs.filter((j) => j.companyId === company.id);
    const locations = company.locations || [];
    return {
      id: company.id,
      company,
      jobs: own,
      locations,
      tags: uniq([...(company.tags || []), ...own.flatMap((j) => j.tags || [])]).sort(),
      cities: uniq(locations.map((l) => l.city)),
      countries: uniq(locations.map((l) => l.country)),
      openCount: own.filter((j) => j.status !== 'closed').length,
      distance: nearestKm(locations, pin),
      track: tracking.companies[company.id] || {},
    };
  });
  return { jobs, companies };
}

function searchText(row) {
  const { company: c, job: j } = row;
  return [c.name, c.industry, c.notes, j?.title, j?.description, j?.details, row.tags, row.cities, row.countries]
    .flat()
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/** filters = {search, tags:[], tagMode:'any'|'all', area, hideClosed} */
export function applyFilters(rows, filters) {
  const words = (filters.search || '').toLowerCase().split(/\s+/).filter(Boolean);
  const tags = filters.tags || [];
  return rows.filter((row) => {
    if (filters.hideClosed && row.job?.status === 'closed') return false;
    if (tags.length) {
      const has = (t) => row.tags.includes(t);
      if (filters.tagMode === 'all' ? !tags.every(has) : !tags.some(has)) return false;
    }
    if (filters.area && !row.locations.some((l) => inArea(l, filters.area))) return false;
    if (words.length) {
      const text = searchText(row);
      if (!words.every((w) => text.includes(w))) return false;
    }
    return true;
  });
}

// ---------- Excel-style column filters and sorting ----------

export function cellValues(column, row) {
  const v = column.value(row);
  const list = Array.isArray(v) ? v : [v];
  const out = list.map((x) => (x === null || x === undefined ? '' : String(x)));
  return out.length ? out : [''];
}

/** state = {sortKey, sortDir:1|-1, columns:{key:{text, excluded:Set}}} */
export function applyTable(rows, columns, state) {
  let out = rows;
  for (const column of columns) {
    const f = state.columns[column.key];
    if (!f) continue;
    const text = (f.text || '').toLowerCase();
    out = out.filter((row) => {
      const values = cellValues(column, row);
      if (text && !values.join(' ').toLowerCase().includes(text)) return false;
      return !f.excluded?.size || values.some((v) => !f.excluded.has(v));
    });
  }
  const column = columns.find((c) => c.key === state.sortKey);
  if (column) out = [...out].sort((a, b) => compare(column.value(a), column.value(b), state.sortDir));
  return out;
}

/** Empty cells sort last in both directions. */
export function compare(a, b, dir = 1) {
  const norm = (v) => (Array.isArray(v) ? v.join(', ') : v);
  const x = norm(a);
  const y = norm(b);
  const ex = x === null || x === undefined || x === '';
  const ey = y === null || y === undefined || y === '';
  if (ex || ey) return ex && ey ? 0 : ex ? 1 : -1;
  if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir;
  return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' }) * dir;
}

// ---------- export ----------

export function toCSV(header, rows) {
  const cell = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheets from running it as a formula
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

const locationText = (l) => [l.label, l.address, l.city, l.country].filter(Boolean).join(', ');

export function jobsCSV(rows) {
  const header = [
    'Company', 'Position', 'Link to listing', 'Type', 'Level', 'Listing', 'Tags', 'Locations', 'Description',
    'Full listing text', 'Industry', 'Website', 'Careers page', 'Email', 'Phone', 'Last checked', 'My status',
    'Applied on', 'My notes',
  ];
  return toCSV(header, rows.map((r) => [
    r.company.name, r.job.title, r.job.url, r.job.type, r.job.level, r.job.status, r.tags.join(', '),
    r.locations.map(locationText).join(' | '), r.job.description, r.job.details, r.company.industry,
    r.company.website, r.company.careersUrl, r.company.email, r.company.phone, r.job.checkedOn,
    statusLabel(r.track.status), r.track.date, r.track.notes,
  ]));
}

export function companiesCSV(rows) {
  const header = [
    'Company', 'Industry', 'Tags', 'Locations', 'Open listings', 'Website', 'Careers page', 'Email', 'Phone',
    'Notes', 'My status', 'Applied on', 'My notes',
  ];
  return toCSV(header, rows.map((r) => [
    r.company.name, r.company.industry, r.tags.join(', '), r.locations.map(locationText).join(' | '), r.openCount,
    r.company.website, r.company.careersUrl, r.company.email, r.company.phone, r.company.notes,
    statusLabel(r.track.status), r.track.date, r.track.notes,
  ]));
}

export function jobMarkdown(row) {
  const { job: j, company: c, track: t } = row;
  const line = (k, v) => (v ? `- **${k}:** ${v}\n` : '');
  return (
    `# ${j.title}: ${c.name}\n\n` +
    line('Link to listing', j.url) +
    line('Type', j.type) +
    line('Level', j.level) +
    line('Listing', j.status) +
    line('Tags', row.tags.join(', ')) +
    line('Added', j.addedOn) +
    line('Last checked', j.checkedOn) +
    (j.description ? `\n## Summary\n\n${j.description}\n` : '') +
    (j.details ? `\n## Full listing text\n\n${j.details}\n` : '') +
    `\n## Company\n\n` +
    line('Name', c.name) +
    line('Industry', c.industry) +
    line('Website', c.website) +
    line('Careers page', c.careersUrl) +
    line('Email', c.email) +
    line('Phone', c.phone) +
    line('Notes', c.notes) +
    row.locations.map((l) => line('Location', locationText(l))).join('') +
    (t.status || t.notes
      ? `\n## My application\n\n${line('Status', statusLabel(t.status))}${line('Applied on', t.date)}${line('Notes', t.notes)}`
      : '')
  );
}

// ---------- tracking and drafts ----------

export const emptyTracking = () => ({ version: 1, jobs: {}, companies: {} });

/** Newest updatedAt wins, per item. */
export function mergeTracking(a, b) {
  const out = emptyTracking();
  for (const kind of ['jobs', 'companies']) {
    out[kind] = { ...(a?.[kind] || {}) };
    for (const [id, entry] of Object.entries(b?.[kind] || {})) {
      if (!entry || typeof entry !== 'object') continue;
      const mine = out[kind][id];
      if (!mine || String(entry.updatedAt || '') > String(mine.updatedAt || '')) out[kind][id] = entry;
    }
  }
  return out;
}

// database rows <-> the tracking object, for optional accounts
export function trackingToRows(tracking, userId) {
  return ['jobs', 'companies'].flatMap((kind) =>
    Object.entries(tracking[kind]).map(([id, e]) => ({
      user_id: userId,
      kind,
      item_id: id,
      status: e.status || '',
      applied_on: e.date || null,
      notes: e.notes || '',
      updated_at: e.updatedAt || new Date(0).toISOString(),
    })));
}

export function rowsToTracking(rows) {
  const out = emptyTracking();
  for (const r of rows) {
    if (!out[r.kind]) continue;
    out[r.kind][r.item_id] = {
      status: r.status || '',
      date: r.applied_on || '',
      notes: r.notes || '',
      updatedAt: new Date(r.updated_at).toISOString(), // same format as local, so they compare as text
    };
  }
  return out;
}

export const emptyDrafts = () =>({ companies: {}, jobs: {}, deletedCompanies: [], deletedJobs: [] });

export function applyDrafts(data, drafts) {
  const merge = (list, changed, deleted) => {
    const gone = new Set(deleted);
    const seen = new Set(list.map((x) => x.id));
    return [
      ...list.map((x) => changed[x.id] || x),
      ...Object.values(changed).filter((x) => !seen.has(x.id)),
    ].filter((x) => !gone.has(x.id));
  };
  const companies = merge(data.companies, drafts.companies, drafts.deletedCompanies)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const known = new Set(companies.map((c) => c.id));
  const jobs = merge(data.jobs, drafts.jobs, drafts.deletedJobs).filter((j) => known.has(j.companyId));
  return { companies, jobs };
}

/** Forget drafts that the published files already contain. */
export function pruneDrafts(data, drafts) {
  const out = emptyDrafts();
  for (const kind of ['companies', 'jobs']) {
    const published = new Map(data[kind].map((x) => [x.id, JSON.stringify(x)]));
    for (const [id, x] of Object.entries(drafts[kind] || {})) {
      if (published.get(id) !== JSON.stringify(x)) out[kind][id] = x;
    }
    const del = kind === 'companies' ? 'deletedCompanies' : 'deletedJobs';
    out[del] = (drafts[del] || []).filter((id) => published.has(id));
  }
  return out;
}

export const draftCount = (d) =>
  Object.keys(d.companies).length + Object.keys(d.jobs).length + d.deletedCompanies.length + d.deletedJobs.length;

// ---------- additions files (format described in site/llms.txt) ----------

const COMPANY_TEXT = ['industry', 'website', 'careersUrl', 'email', 'phone', 'notes'];
const LOCATION_TEXT = ['label', 'address', 'city', 'country'];
const JOB_TEXT = ['level', 'url', 'description', 'details', 'addedOn', 'checkedOn'];
const COMPANY_KEYS = ['id', 'name', ...COMPANY_TEXT, 'tags', 'locations'];
const LOCATION_KEYS = ['id', ...LOCATION_TEXT, 'lat', 'lng'];
const JOB_KEYS = ['id', 'companyId', 'locationIds', 'title', 'type', 'status', ...JOB_TEXT, 'tags'];

/**
 * Turn an additions file into the full company and job objects to save.
 * Matching entries are updated; empty or missing fields keep their old value.
 */
export function mergeAdditions(data, additions, today) {
  const errors = [];
  const companies = new Map();
  const jobs = new Map();
  const added = { companies: [], jobs: [] };
  const updated = { companies: [], jobs: [] };
  const result = () => ({ companies: [...companies.values()], jobs: [...jobs.values()], added, updated, errors });

  const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  const list = (value, name) => {
    if (value === undefined) return [];
    if (Array.isArray(value) && value.every(isObject)) return value;
    errors.push(`"${name}" must be a list of objects`);
    return [];
  };
  if (!isObject(additions)) {
    errors.push('The file must be an object with "companies" and/or "jobs"');
    return result();
  }
  for (const k of Object.keys(additions)) {
    if (k !== 'companies' && k !== 'jobs') errors.push(`unknown top-level key "${k}"`);
  }
  const check = (x, keys, at) => {
    for (const [k, v] of Object.entries(x)) {
      if (!keys.includes(k)) errors.push(`${at}: unknown field "${k}"`);
      else if (!['tags', 'locations', 'locationIds', 'lat', 'lng'].includes(k) && typeof v !== 'string') {
        errors.push(`${at}: "${k}" must be text`);
      }
    }
    for (const k of ['tags', 'locationIds']) {
      if (x[k] !== undefined && !(Array.isArray(x[k]) && x[k].every((v) => typeof v === 'string'))) {
        errors.push(`${at}: "${k}" must be a list of text`);
      }
    }
  };
  const text = (next, old) => (typeof next === 'string' && next.trim() ? next.trim() : old || '');
  const tags = (value) => (Array.isArray(value) ? parseTags(value.join(',')) : []);

  const allCompanies = () => new Map([...data.companies.map((c) => [c.id, c]), ...companies]);
  const findCompany = (ref) => {
    const all = allCompanies();
    const key = slug(ref || '');
    return all.get(ref) || (key ? [...all.values()].find((c) => c.id === key || slug(c.name) === key) : undefined);
  };

  for (const [i, input] of list(additions.companies, 'companies').entries()) {
    const at = `companies[${i}]`;
    check(input, COMPANY_KEYS, at);
    if (errors.length) continue;
    const old = findCompany(input.id) || findCompany(input.name);
    const name = text(input.name, old?.name);
    const id = old?.id || slug(input.id || name);
    if (!name || !id) {
      errors.push(`${at}: a new company needs a name`);
      continue;
    }
    const locations = (old?.locations || []).map((l) => ({ ...l }));
    for (const [n, loc] of list(input.locations, `${at}.locations`).entries()) {
      check(loc, LOCATION_KEYS, `${at}.locations[${n}]`);
      const place = (l) => slug(`${l.city || ''} ${l.country || ''}`);
      let target = locations.find((l) => (loc.id ? l.id === loc.id : place(loc) && place(l) === place(loc)));
      const moved = target && ['address', 'city', 'country'].some((k) => text(loc[k]) && text(loc[k]) !== target[k]);
      if (!target) {
        const base = loc.id || `${id}--${slug(loc.city || loc.label || loc.country || 'location')}`;
        target = { id: uniqueId(base, new Set(locations.map((l) => l.id))), label: '', address: '', city: '', country: '', lat: null, lng: null };
        locations.push(target);
      }
      for (const k of LOCATION_TEXT) target[k] = text(loc[k], target[k]);
      if (Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) Object.assign(target, { lat: loc.lat, lng: loc.lng });
      else if (moved) Object.assign(target, { lat: null, lng: null }); // old pin no longer matches
    }
    const company = { id, name };
    for (const k of COMPANY_TEXT) company[k] = text(input[k], old?.[k]);
    const { notes } = company;
    delete company.notes;
    Object.assign(company, { tags: [...new Set([...(old?.tags || []), ...tags(input.tags)])], notes, locations });
    if (!data.companies.some((c) => c.id === id)) {
      if (!added.companies.includes(name)) added.companies.push(name);
    } else if (JSON.stringify(company) === JSON.stringify(old)) continue;
    else if (!updated.companies.includes(name)) updated.companies.push(name);
    companies.set(id, company);
  }

  const allJobs = () => [...new Map([...data.jobs.map((j) => [j.id, j]), ...jobs]).values()];
  for (const [i, input] of list(additions.jobs, 'jobs').entries()) {
    const at = `jobs[${i}]`;
    check(input, JOB_KEYS, at);
    if (errors.length) continue;
    let old = input.id ? allJobs().find((j) => j.id === input.id) : undefined;
    const company = findCompany(input.companyId || old?.companyId);
    if (!company) {
      errors.push(`${at}: unknown company "${input.companyId || ''}" (add it under "companies" first)`);
      continue;
    }
    const title = text(input.title, old?.title);
    if (!title) {
      errors.push(`${at}: a new listing needs a title`);
      continue;
    }
    old ||= allJobs().find((j) => j.companyId === company.id && slug(j.title) === slug(title));
    const id = old?.id
      || uniqueId(input.id || `${company.id}--${slug(title).slice(0, 60)}`, new Set(allJobs().map((j) => j.id)));
    const filled = Object.fromEntries(JOB_TEXT.map((k) => [k, text(input[k], old?.[k])]));
    const job = {
      id,
      companyId: company.id,
      locationIds: input.locationIds?.length ? input.locationIds : old?.locationIds || [],
      title,
      type: text(input.type, old?.type || 'vacancy'),
      level: filled.level,
      status: text(input.status, old?.status || 'open'),
      url: filled.url,
      tags: input.tags?.length ? tags(input.tags) : old?.tags || [],
      description: filled.description,
      details: filled.details,
      addedOn: filled.addedOn || today,
      checkedOn: text(input.checkedOn, today),
    };
    const published = data.jobs.find((j) => j.id === id);
    if (!published) added.jobs.push(`${title} (${company.name})`);
    else if (JSON.stringify(job) === JSON.stringify(published)) continue;
    else updated.jobs.push(`${title} (${company.name})`);
    jobs.set(id, job);
  }

  if (!errors.length) {
    const drafts = { ...emptyDrafts(), companies: Object.fromEntries(companies), jobs: Object.fromEntries(jobs) };
    errors.push(...validateData(applyDrafts(data, drafts)));
  }
  return result();
}

/** Fill in missing coordinates, one polite request at a time. Returns places that were not found. */
export async function fillCoordinates(companies, geocode, pause = 1100) {
  const missed = [];
  let first = true;
  for (const company of companies) {
    for (const l of company.locations) {
      if (hasCoords(l) || !(l.address || l.city)) continue; // a bare country gets no pin
      // try the street first, then settle for the town centre
      const queries = [...new Set([[l.address, l.city, l.country], [l.city, l.country]]
        .filter((parts) => parts[0])
        .map((parts) => parts.filter(Boolean).join(', ')))];
      let hit = null;
      for (const query of queries) {
        if (!first) await new Promise((r) => setTimeout(r, pause));
        first = false;
        hit = await geocode(query).catch(() => null);
        if (hit) break;
      }
      if (hit) Object.assign(l, { lat: hit.lat, lng: hit.lng });
      else missed.push(`${company.name}: ${queries[0]}`);
    }
  }
  return missed;
}

/** Listings not marked closed whose last check is more than `days` ago (or unknown), oldest first. */
export function staleJobs(jobs, days, today) {
  const cutoff = new Date(Date.parse(today) - days * 86400000).toISOString().slice(0, 10);
  return jobs
    .filter((j) => j.status !== 'closed' && (!j.checkedOn || j.checkedOn < cutoff))
    .sort((a, b) => (a.checkedOn || '').localeCompare(b.checkedOn || ''));
}

// ---------- validation ----------

export function validateData({ companies, jobs }) {
  const errors = [];
  if (!Array.isArray(companies) || !Array.isArray(jobs)) return ['companies and jobs must both be arrays'];
  const companyById = new Map();
  for (const c of companies) {
    const at = `company "${c.id}"`;
    if (!c.id || !c.name) errors.push(`${at}: id and name are required`);
    if (companyById.has(c.id)) errors.push(`${at}: duplicate id`);
    companyById.set(c.id, c);
    for (const k of ['website', 'careersUrl']) {
      if (c[k] && !safeUrl(c[k])) errors.push(`${at}: ${k} must start with http://, https:// or mailto:`);
    }
    if (!Array.isArray(c.tags)) errors.push(`${at}: tags must be a list`);
    if (!Array.isArray(c.locations)) {
      errors.push(`${at}: locations must be a list`);
      continue;
    }
    for (const l of c.locations) {
      if (!l.id) errors.push(`${at}: a location has no id`);
      const none = l.lat === null && l.lng === null;
      if (!none && !(hasCoords(l) && Math.abs(l.lat) <= 90 && Math.abs(l.lng) <= 180)) {
        errors.push(`${at}: location "${l.id}" needs both lat and lng in range, or both null`);
      }
    }
  }
  const jobIds = new Set();
  for (const j of jobs) {
    const at = `job "${j.id}"`;
    if (!j.id || !j.title) errors.push(`${at}: id and title are required`);
    if (jobIds.has(j.id)) errors.push(`${at}: duplicate id`);
    jobIds.add(j.id);
    const c = companyById.get(j.companyId);
    if (!c) {
      errors.push(`${at}: unknown company "${j.companyId}"`);
      continue;
    }
    if (!JOB_TYPES.includes(j.type)) errors.push(`${at}: type must be one of ${JOB_TYPES.join(', ')}`);
    if (!JOB_LEVELS.includes(j.level)) errors.push(`${at}: unknown level "${j.level}"`);
    if (!JOB_STATUSES.includes(j.status)) errors.push(`${at}: unknown status "${j.status}"`);
    if (j.url && !safeUrl(j.url)) errors.push(`${at}: url must start with http://, https:// or mailto:`);
    if (!Array.isArray(j.tags)) errors.push(`${at}: tags must be a list`);
    for (const id of j.locationIds || []) {
      if (!(c.locations || []).some((l) => l.id === id)) errors.push(`${at}: unknown location "${id}"`);
    }
  }
  return errors;
}
