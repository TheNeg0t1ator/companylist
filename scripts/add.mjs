// Merge an additions file (format: site/llms.txt) into site/data.
//   npm run add -- additions.json [--dry-run] [--no-geocode]
import { readFileSync, writeFileSync } from 'node:fs';
import { applyDrafts, emptyDrafts, fillCoordinates, mergeAdditions, validateData } from '../site/js/core.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Usage: npm run add -- additions.json [--dry-run] [--no-geocode]');
  process.exit(1);
}
const dataUrl = (name) => new URL(`../site/data/${name}.json`, import.meta.url);
const json = (path) => JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, ''));
const fail = (errors) => {
  console.error(`Nothing was changed:\n- ${errors.join('\n- ')}`);
  process.exit(1);
};

const data = { companies: json(dataUrl('companies')), jobs: json(dataUrl('jobs')) };
const result = mergeAdditions(data, json(file), new Date().toLocaleDateString('sv-SE'));
if (result.errors.length) fail(result.errors);

if (!args.includes('--no-geocode') && !args.includes('--dry-run')) {
  const missed = await fillCoordinates(result.companies, async (query) => {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'companylist-add-script/1.0' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const [hit] = await res.json();
    return hit ? { lat: Number(Number(hit.lat).toFixed(5)), lng: Number(Number(hit.lon).toFixed(5)) } : null;
  });
  for (const m of missed) console.warn(`No coordinates found, not on the map: ${m}`);
}

const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]));
const merged = applyDrafts(data, { ...emptyDrafts(), companies: byId(result.companies), jobs: byId(result.jobs) });
const errors = validateData(merged);
if (errors.length) fail(errors);

for (const [verb, group] of [['Add', result.added], ['Update', result.updated]]) {
  for (const name of group.companies) console.log(`${verb} company: ${name}`);
  for (const name of group.jobs) console.log(`${verb} listing: ${name}`);
}
if (!result.companies.length && !result.jobs.length) console.log('Nothing new: everything in the file is already there.');

if (args.includes('--dry-run')) console.log('Dry run: no files written.');
else {
  for (const name of ['companies', 'jobs']) writeFileSync(dataUrl(name), `${JSON.stringify(merged[name], null, 2)}\n`);
}
