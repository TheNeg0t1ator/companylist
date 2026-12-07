import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDrafts, applyFilters, applyTable, buildRows, emptyDrafts, emptyTracking, haversineKm, inArea, jobMarkdown,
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
