import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDrafts, applyFilters, applyTable, buildRows, emptyDrafts, emptyTracking, fillCoordinates, haversineKm, inArea,
  jobMarkdown, mergeAdditions, nextWeekdayMorning, reachCircles, staleJobs,
  mergeTracking, pointInGeoJSON, pruneDrafts, rowsToTracking, safeUrl, toCSV, trackingToRows, validateData,
} from '../site/js/core.js';

const loc = (id, lat, lng) => ({ id, label: '', address: '', city: id, country: 'BE', lat, lng });
const data = () => ({
  companies: [
    { id: 'a', name: 'Alpha', tags: ['space'], locations: [loc('a--leuven', 50.88, 4.7), loc('a--munich', 48.14, 11.58)] },
    { id: 'b', name: 'Beta', tags: [], locations: [loc('b--nowhere', null, null)] },
  ],
  jobs: [
    { id: 'a--1', companyId: 'a', locationIds: ['a--munich'], title: 'FPGA Engineer', type: 'vacancy', level: '', status: 'open', url: 'https://x.test', tags: ['fpga'] },
    { id: 'b--1', companyId: 'b', locationIds: [], title: 'PCB Designer', type: 'vacancy', level: '', status: 'closed', url: '', tags: ['pcb'] },
  ],
});
const nearLeuven = { kind: 'circle', center: { lat: 50.85, lng: 4.7 }, km: 20 };

test('haversine is roughly right', () => {
  const km = haversineKm({ lat: 50.8503, lng: 4.3517 }, { lat: 51.2194, lng: 4.4025 }); // Brussels - Antwerp
  assert.ok(km > 39 && km < 43, String(km));
});

test('point in polygon respects holes and multipolygons', () => {
  const square = (a, b) => [[a, a], [b, a], [b, b], [a, b], [a, a]];
  const donut = { type: 'Polygon', coordinates: [square(0, 10), square(4, 6)] };
  assert.equal(pointInGeoJSON({ lat: 2, lng: 2 }, donut), true);
  assert.equal(pointInGeoJSON({ lat: 5, lng: 5 }, donut), false);
  const multi = { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: [[square(0, 1)], [square(20, 30)]] } }] };
  assert.equal(pointInGeoJSON({ lat: 25, lng: 25 }, multi), true);
  assert.equal(pointInGeoJSON({ lat: 10, lng: 10 }, multi), false);
  assert.equal(inArea(loc('x', null, null), nearLeuven), false);
});

test('area filter uses the job location, not every company location', () => {
  const rows = buildRows(data(), emptyTracking(), null);
  assert.deepEqual(applyFilters(rows.companies, { area: nearLeuven }).map((r) => r.id), ['a']);
  assert.deepEqual(applyFilters(rows.jobs, { area: nearLeuven }), []); // the job is in Munich
});

test('search, tags and closed listings', () => {
  const rows = buildRows(data(), emptyTracking(), null);
  assert.deepEqual(applyFilters(rows.jobs, { hideClosed: true }).map((r) => r.id), ['a--1']);
  assert.deepEqual(applyFilters(rows.jobs, { tags: ['fpga', 'pcb'], tagMode: 'any' }).length, 2);
  assert.deepEqual(applyFilters(rows.jobs, { tags: ['fpga', 'pcb'], tagMode: 'all' }).length, 0);
  assert.deepEqual(applyFilters(rows.jobs, { search: 'beta pcb' }).map((r) => r.id), ['b--1']);
});

test('column filters and sorting keep empty cells last', () => {
  const columns = [{ key: 'n', value: (r) => r.n }];
  const rows = [{ n: 2 }, { n: null }, { n: 10 }];
  const sorted = (sortDir) => applyTable(rows, columns, { sortKey: 'n', sortDir, columns: {} }).map((r) => r.n);
  assert.deepEqual(sorted(1), [2, 10, null]);
  assert.deepEqual(sorted(-1), [10, 2, null]);
  const filtered = applyTable(rows, columns, { sortKey: '', sortDir: 1, columns: { n: { text: '', excluded: new Set(['2', '']) } } });
  assert.deepEqual(filtered.map((r) => r.n), [10]);
});

test('CSV quotes and defuses formulas', () => {
  assert.equal(toCSV(['a', 'b'], [['=1+1', 'x,"y"']]), 'a,b\r\n\'=1+1,"x,""y"""');
});

test('job export contains the link and company', () => {
  const md = jobMarkdown(buildRows(data(), emptyTracking(), null).jobs[0]);
  assert.match(md, /FPGA Engineer: Alpha/);
  assert.match(md, /https:\/\/x\.test/);
});

test('only web and mail links are allowed', () => {
  assert.equal(safeUrl('javascript:alert(1)'), '');
  assert.equal(safeUrl(' data:text/html,x'), '');
  assert.equal(safeUrl('mailto:a@b.test'), 'mailto:a@b.test');
});

test('tracking merge keeps the newest entry and survives the database round trip', () => {
  const entry = (status, updatedAt) => ({ status, date: '', notes: '', updatedAt });
  const a = { jobs: { j: entry('applied', '2026-01-02T00:00:00.000Z') }, companies: {} };
  const b = { jobs: { j: entry('offer', '2026-01-01T00:00:00.000Z'), k: entry('to-apply', '2026-01-01T00:00:00.000Z') }, companies: {} };
  const merged = mergeTracking(a, b);
  assert.equal(merged.jobs.j.status, 'applied');
  assert.equal(merged.jobs.k.status, 'to-apply');
  const back = rowsToTracking(trackingToRows(merged, 'u1'));
  assert.deepEqual(back.jobs, merged.jobs);
});

test('drafts add, change, delete and are forgotten once published', () => {
  const published = data();
  const drafts = emptyDrafts();
  drafts.companies.c = { id: 'c', name: 'Aardvark', tags: [], locations: [] };
  drafts.deletedCompanies.push('b');
  const merged = applyDrafts(published, drafts);
  assert.deepEqual(merged.companies.map((c) => c.id), ['c', 'a']);
  assert.deepEqual(merged.jobs.map((j) => j.id), ['a--1']); // b's job goes with it
  assert.deepEqual(pruneDrafts(merged, drafts), emptyDrafts());
  assert.deepEqual(pruneDrafts(published, drafts), drafts);
});

test('validation catches broken references and bad links', () => {
  const broken = data();
  broken.jobs[0].locationIds = ['nope'];
  broken.jobs[1].companyId = 'ghost';
  broken.companies[0].website = 'javascript:1';
  assert.equal(validateData(broken).length, 3);
  assert.deepEqual(validateData(data()), []);
});

const full = () => {
  const d = data();
  d.companies = d.companies.map((c) => ({
    id: c.id, name: c.name, industry: '', website: '', careersUrl: '', email: '', phone: '', tags: c.tags, notes: '', locations: c.locations,
  }));
  return d;
};

test('additions create a company, its location and a listing', () => {
  const r = mergeAdditions(full(), {
    companies: [{ name: 'New Co', tags: ['RF'], locations: [{ city: 'Genk', country: 'Belgium' }] }],
    jobs: [{ companyId: 'New Co', title: 'RF Engineer', url: 'https://x.test/rf', locationIds: ['new-co--genk'] }],
  }, '2026-12-07');
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.added, { companies: ['New Co'], jobs: ['RF Engineer (New Co)'] });
  assert.equal(r.companies[0].locations[0].lat, null);
  assert.deepEqual(r.companies[0].tags, ['rf']);
  assert.equal(r.jobs[0].id, 'new-co--rf-engineer');
  assert.equal(r.jobs[0].checkedOn, '2026-12-07');
});

test('additions update matches instead of duplicating, keeping other fields', () => {
  const r = mergeAdditions(full(), {
    companies: [{ name: 'alpha', website: 'https://a.test', locations: [{ city: 'Ghent', country: 'BE' }] }],
    jobs: [{ companyId: 'a', title: 'fpga engineer', status: 'closed' }],
  }, '2026-12-07');
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.added, { companies: [], jobs: [] });
  assert.equal(r.companies[0].id, 'a');
  assert.equal(r.companies[0].locations.length, 3);
  assert.deepEqual(r.companies[0].tags, ['space']);
  assert.equal(r.jobs[0].id, 'a--1');
  assert.equal(r.jobs[0].url, 'https://x.test');
  assert.equal(r.jobs[0].status, 'closed');
});

test('additions report mistakes', () => {
  const bad = (x) => mergeAdditions(full(), x, '2026-12-07').errors;
  assert.match(bad({ companies: [{ name: 'X', careers_url: 'https://x.test' }] })[0], /unknown field/);
  assert.match(bad({ jobs: [{ companyId: 'ghost', title: 'T' }] })[0], /unknown company/);
  assert.match(bad({ jobs: [{ companyId: 'a', title: 'T', url: 'javascript:1' }] })[0], /url must start/);
  assert.match(bad({ jobs: [{ companyId: 'a', title: 'T', locationIds: ['a--mars'] }] })[0], /unknown location/);
  assert.match(bad([])[0], /must be an object/);
});

test('coordinates are looked up only for places with a town or street', async () => {
  const companies = [{ name: 'C', locations: [loc('x', null, null), { ...loc('y', null, null), city: '', address: '' }, loc('z', 1, 2)] }];
  const asked = [];
  const missed = await fillCoordinates(companies, async (q) => { asked.push(q); return { lat: 5, lng: 6 }; }, 0);
  assert.deepEqual(asked, ['x, BE']);
  assert.deepEqual(missed, []);
  assert.equal(companies[0].locations[0].lat, 5);
});

test('stale listings are the old or never checked ones that are not closed', () => {
  const job = (id, checkedOn, status = 'open') => ({ id, checkedOn, status });
  const due = staleJobs([job('new', '2026-12-01'), job('old', '2026-09-25'), job('never', ''), job('shut', '', 'closed')], 30, '2026-12-07');
  assert.deepEqual(due.map((j) => j.id), ['never', 'old']);
  assert.deepEqual(mergeAdditions(full(), { jobs: [{ id: 'a--1' }] }, '2026-12-07').jobs[0].checkedOn, '2026-12-07');
});

test('an unknown street falls back to the town', async () => {
  const companies = [{ name: 'C', locations: [{ ...loc('x', null, null), address: 'Nowhere 1' }] }];
  const asked = [];
  await fillCoordinates(companies, async (q) => { asked.push(q); return asked.length > 1 ? { lat: 5, lng: 6 } : null; }, 0);
  assert.deepEqual(asked, ['Nowhere 1, x, BE', 'x, BE']);
  assert.equal(companies[0].locations[0].lng, 6);
});

test('public transport reach: walking circles sized by the time left', () => {
  const pin = { lat: 50.85, lng: 4.35 };
  const stop = (lat, lon, duration) => ({ place: { lat, lon }, duration });
  const circles = reachCircles(pin, [
    stop(50.9, 4.4, 10), // 20 min left, walking capped at 15
    stop(51.0, 4.5, 25), // 5 min left
    stop(51.00001, 4.50001, 28), // same stop, worse time: ignored
    stop(51.1, 4.6, 30), // nothing left
  ], 30);
  assert.deepEqual(circles.map((c) => c.km), [1.8, 0.9, 0.3]);
  const area = { kind: 'circles', circles };
  assert.ok(inArea({ lat: 50.905, lng: 4.4 }, area));
  assert.ok(inArea({ lat: 50.86, lng: 4.35 }, area)); // on foot from the pin
  assert.ok(!inArea({ lat: 51.1, lng: 4.6 }, area));
  assert.ok(!inArea({ lat: null, lng: null }, area));
});

test('default departure is the next weekday at 08:00', () => {
  assert.equal(nextWeekdayMorning(new Date(2026, 11, 7, 6)), '2026-12-07T08:00'); // Monday, early
  assert.equal(nextWeekdayMorning(new Date(2026, 11, 7, 12)), '2026-12-08T08:00');
  assert.equal(nextWeekdayMorning(new Date(2026, 11, 11, 12)), '2026-12-14T08:00'); // Friday -> Monday
});
