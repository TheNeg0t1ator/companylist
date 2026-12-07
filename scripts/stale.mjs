// List the listings that are due for a recheck.
//   npm run stale              (not checked for 30 days)
//   npm run stale -- 60
import { readFileSync } from 'node:fs';
import { staleJobs } from '../site/js/core.js';

const days = Number(process.argv[2] ?? 30);
if (!Number.isInteger(days) || days < 0) {
  console.error('Usage: npm run stale -- [days]');
  process.exit(1);
}
const jobs = JSON.parse(readFileSync(new URL('../site/data/jobs.json', import.meta.url), 'utf8'));
const due = staleJobs(jobs, days, new Date().toLocaleDateString('sv-SE'));
for (const j of due) {
  console.log(`${j.checkedOn || 'never     '}  ${j.type === 'vacancy' ? '' : '[open application] '}${j.id}\n            ${j.url || '(no link)'}`);
}
console.log(`\n${due.length} listing(s) not checked in the last ${days} days.`);
