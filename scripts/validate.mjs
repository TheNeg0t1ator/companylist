// Checks site/data/*.json before it gets deployed.
import { readFileSync } from 'node:fs';
import { validateData } from '../site/js/core.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../site/data/${name}.json`, import.meta.url), 'utf8'));
const data = { companies: read('companies'), jobs: read('jobs') };
const errors = validateData(data);
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`OK: ${data.companies.length} companies, ${data.jobs.length} listings`);
