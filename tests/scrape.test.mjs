import assert from 'node:assert/strict';
import test from 'node:test';
import { allowed, robotsRules } from '../scripts/jobs/http.mjs';
import { classify, cleanTitle, countryOf, selectJobs, urlKey } from '../scripts/jobs/match.mjs';
import { detectBoard, europeFacets, jsonLdPostings, linkPostings } from '../scripts/jobs/sources.mjs';

test('electronics and embedded titles are picked, sales and web jobs are not', () => {
  assert.deepEqual(classify('Senior FPGA Designer'), { tags: ['fpga'], level: 'senior' });
  assert.ok(classify('Embedded Software Engineer').tags.includes('embedded'));
  assert.ok(classify('Ingénieur électronique').tags.includes('hardware'));
  for (const title of ['Account Manager Embedded Systems', 'Cloud Engineer', 'Werkstudent Hardware', 'HR Business Partner']) {
    assert.equal(classify(title, { focused: true }), null, title);
  }
});

test('general titles only count at electronics companies', () => {
  assert.equal(classify('Software Engineer'), null);
  assert.deepEqual(classify('Software Engineer', { focused: true }).tags, ['software']);
});

test('gender markers are removed from titles', () => {
  assert.equal(cleanTitle('FPGA Engineer (m/w/d)'), 'FPGA Engineer');
  assert.equal(cleanTitle('Ingénieur matériel H/F'), 'Ingénieur matériel');
  assert.equal(cleanTitle('PCB Designer (all genders) -'), 'PCB Designer');
});

test('country is read from the usual location texts', () => {
  for (const [text, country] of [['Leuven, BE', 'Belgium'], ['Belgium - Oudenaarde', 'Belgium'], ['Mechelen', 'Belgium'],
    ['Remote - Germany', 'Germany'], ['US-AZ-Chandler', 'United States'], ['2 Locations', ''], ['Austin, TX', '']]) {
    assert.equal(countryOf(text), country, text);
  }
});

test('selection keeps Europe, merges equal titles and skips what is listed already', () => {
  const company = { id: 'acme', locations: [{ id: 'acme--leuven', city: 'Leuven', country: 'Belgium' }] };
  const posting = (title, url, place) => ({ title, url, locations: [place] });
  const { picked } = selectJobs(company, [
    posting('FPGA Engineer', 'https://x.test/1', 'Munich, Germany'),
    posting('FPGA Engineer (m/f/d)', 'https://x.test/2', 'Leuven'),
    posting('PCB Designer', 'https://x.test/3', 'Boston, US'),
    posting('RF Engineer', 'https://x.test/4', 'Leuven'),
    posting('Analog Designer', 'https://x.test/5?utm_source=a', 'Leuven'),
  ], [
    { companyId: 'acme', title: 'RF engineer', url: '' },
    { companyId: 'other', title: 'x', url: 'https://www.x.test/5/' },
  ], { focused: true });
  assert.equal(picked.length, 1);
  assert.equal(picked[0].url, 'https://x.test/2');
  assert.deepEqual(picked[0].places.map((p) => p.city), ['Munich', 'Leuven']);
});

test('only the query parameters used for tracking are ignored in links', () => {
  assert.equal(urlKey('https://www.x.test/jobs/?gh_jid=1&utm_source=a'), urlKey('https://x.test/jobs?gh_jid=1'));
  assert.notEqual(urlKey('https://x.test/jobs?gh_jid=1'), urlKey('https://x.test/jobs?gh_jid=2'));
});

test('job boards are recognised', () => {
  assert.deepEqual(detectBoard('https://x.test', '<a href="https://boards.greenhouse.io/acme/jobs/1">'), { type: 'greenhouse', id: 'acme' });
  assert.deepEqual(detectBoard('https://acme.wd3.myworkdayjobs.com/en-US/External'), { type: 'workday', id: 'acme.wd3/External' });
  assert.deepEqual(detectBoard('https://x.test', 'src="https://acme.jobs.personio.de/xml"'), { type: 'personio', id: 'acme.jobs.personio.de' });
  assert.equal(detectBoard('https://x.test', '<p>no board here</p>'), null);
});

test('Workday is asked for the European countries only', () => {
  const facets = [{ facetParameter: 'locationMainGroup', values: [{ facetParameter: 'locationCountry', values: [
    { id: 'be', descriptor: 'Belgium' }, { id: 'us', descriptor: 'United States of America' }, { id: 'nl', descriptor: 'Netherlands' },
  ] }] }];
  assert.deepEqual(europeFacets(facets), { locationCountry: ['be', 'nl'] });
  assert.deepEqual(europeFacets([{ facetParameter: 'jobFamily', values: [{ id: '1', descriptor: 'Engineering' }] }]), {});
});

test('vacancies are read from structured data and from links', () => {
  const ld = '<script type="application/ld+json">{"@graph":[{"@type":"JobPosting","title":"RF Engineer","jobLocation":{"address":{"addressLocality":"Genk","addressCountry":"BE"}}}]}</script>';
  assert.deepEqual(jsonLdPostings(ld, 'https://x.test/jobs/rf'), [{ title: 'RF Engineer', url: 'https://x.test/jobs/rf', locations: ['Genk, BE'] }]);
  const html = '<a href="/jobs/fpga-engineer"><h3>FPGA Engineer</h3><p>Join us</p></a><a href="/about">About the company</a>';
  assert.deepEqual(linkPostings(html, 'https://x.test/careers'), [{ title: 'FPGA Engineer', url: 'https://x.test/jobs/fpga-engineer', locations: [] }]);
});

test('robots.txt is honoured, longest rule first', () => {
  const rules = robotsRules('User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nDisallow: /private/\nAllow: /private/jobs\nDisallow: /*.pdf$');
  assert.equal(allowed(rules, '/careers'), true);
  assert.equal(allowed(rules, '/private/x'), false);
  assert.equal(allowed(rules, '/private/jobs/1'), true);
  assert.equal(allowed(rules, '/a.pdf'), false);
});
