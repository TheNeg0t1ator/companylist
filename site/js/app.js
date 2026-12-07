import { account } from './account.js';
import {
  SOLICITED, applyFilters, buildRows, companiesCSV, draftCount, jobsCSV, statusLabel,
} from './core.js';
import { createDataPage } from './datapage.js';
import { downloadJob, openCompany, openJob, trackStatus } from './detail.js';
import { download, h, link, tagChips } from './dom.js';
import { editCompany, editJob } from './forms.js';
import { createMapView } from './map.js';
import { store } from './store.js';
import { createTable } from './table.js';

const nameButton = (text, onClick) => h('button', { type: 'button', class: 'linklike', onClick }, text);

const solicitedColumn = (kind) => ({
  key: 'solicited',
  label: 'Solicited',
  value: (r) => (SOLICITED.has(r.track.status) ? 'yes' : 'no'),
  class: 'center',
  render: (r) => h('input', {
    type: 'checkbox',
    'aria-label': 'Solicited',
    checked: SOLICITED.has(r.track.status),
    onChange: (e) => {
      const later = r.track.status && r.track.status !== 'applied' && r.track.status !== 'to-apply';
      if (!e.target.checked && later && !confirm(`Reset the status "${statusLabel(r.track.status)}"?`)) {
        e.target.checked = true;
        return;
      }
      store.setTrack(kind, r.id, { status: e.target.checked ? 'applied' : '' });
    },
  }),
});

const statusColumn = (kind) => (
  { key: 'status', label: 'My status', value: (r) => statusLabel(r.track.status), render: (r) => trackStatus(kind, r.id) }
);

const distanceColumn = {
  key: 'distance',
  label: 'Km from pin',
  value: (r) => (r.distance === null ? null : Math.round(r.distance)),
  class: 'number',
  noFilter: true,
};

const jobColumns = [
  solicitedColumn('jobs'),
  { key: 'company', label: 'Company', value: (r) => r.company.name, render: (r) => nameButton(r.company.name, () => openCompany(r.company.id)) },
  { key: 'title', label: 'Position', value: (r) => r.job.title, class: 'main', render: (r) => nameButton(r.job.title, () => openJob(r.id)) },
  statusColumn('jobs'),
  { key: 'tags', label: 'Tags', value: (r) => r.tags, class: 'tags', render: (r) => tagChips(r.tags) },
  { key: 'city', label: 'City', value: (r) => r.cities },
  { key: 'country', label: 'Country', value: (r) => r.countries },
  distanceColumn,
  { key: 'level', label: 'Level', value: (r) => r.job.level },
  { key: 'type', label: 'Type', value: (r) => r.job.type },
  { key: 'listing', label: 'Listing', value: (r) => r.job.status },
  { key: 'checked', label: 'Checked', value: (r) => r.job.checkedOn },
  { key: 'link', label: 'Link', value: (r) => (r.job.url ? 'has link' : ''), render: (r) => link(r.job.url, 'Open ↗') },
  {
    key: 'download',
    label: 'Save',
    value: () => '',
    noFilter: true,
    render: (r) => h('button', { type: 'button', class: 'ghost', title: 'Download this listing', 'aria-label': 'Download this listing', onClick: () => downloadJob(r.id) }, '⤓'),
  },
];

const companyColumns = [
  solicitedColumn('companies'),
  { key: 'company', label: 'Company', value: (r) => r.company.name, class: 'main', render: (r) => nameButton(r.company.name, () => openCompany(r.id)) },
  statusColumn('companies'),
  { key: 'industry', label: 'Industry', value: (r) => r.company.industry, class: 'wide-text' },
  { key: 'tags', label: 'Tags', value: (r) => r.tags, class: 'tags', render: (r) => tagChips(r.tags) },
  { key: 'city', label: 'City', value: (r) => r.cities },
  { key: 'country', label: 'Country', value: (r) => r.countries },
  distanceColumn,
  { key: 'open', label: 'Listings', value: (r) => r.openCount, class: 'number' },
  { key: 'careers', label: 'Careers', value: (r) => (r.company.careersUrl ? 'has link' : ''), render: (r) => link(r.company.careersUrl, 'Open ↗') },
];

function listView({ columns, noun, rowsOf, csv, csvName, add, addLabel }) {
  const count = h('span', { class: 'count' });
  const table = createTable(columns, {
    initialSort: 'company',
    onCount: (n) => { count.textContent = `${n} ${noun}`; },
  });
  const element = h('section', { class: 'list-page' },
    h('div', { class: 'toolbar' },
      count,
      h('button', { type: 'button', onClick: () => table.clearFilters() }, 'Clear column filters'),
      h('button', { type: 'button', onClick: () => download(csvName, csv(table.visibleRows()), 'text/csv') }, 'Export shown (.csv)'),
      h('button', { type: 'button', class: 'primary', onClick: add }, addLabel)),
    table.element,
  );
  return {
    element,
    leave: () => table.closePopup(),
    render() {
      const rows = rowsOf(buildRows(store.data, store.tracking, store.pin));
      table.setRows(applyFilters(rows, store.activeFilters()));
    },
  };
}

function start() {
  const map = createMapView({ openCompany });
  const views = {
    jobs: listView({
      columns: jobColumns, noun: 'listings', rowsOf: (d) => d.jobs, csv: jobsCSV, csvName: 'listings.csv',
      add: () => editJob(null), addLabel: '+ New listing',
    }),
    companies: listView({
      columns: companyColumns, noun: 'companies', rowsOf: (d) => d.companies, csv: companiesCSV, csvName: 'companies.csv',
      add: () => editCompany(null), addLabel: '+ New company',
    }),
    map,
    data: createDataPage(),
  };

  // ---------- shared filter bar ----------
  const search = h('input', {
    type: 'search',
    placeholder: 'Search companies, positions, cities…',
    'aria-label': 'Search',
    onInput: (e) => { store.filters.search = e.target.value; store.emit(); },
  });
  const tagMode = h('select', { 'aria-label': 'Tag matching', onChange: (e) => { store.filters.tagMode = e.target.value; store.emit(); } },
    h('option', { value: 'any' }, 'Any selected tag'),
    h('option', { value: 'all' }, 'All selected tags'));
  const hideClosed = h('input', {
    type: 'checkbox',
    checked: store.filters.hideClosed,
    onChange: (e) => { store.filters.hideClosed = e.target.checked; store.emit(); },
  });
  const hideClosedLabel = h('label', { class: 'check' }, hideClosed, 'Hide closed listings');
  const tagBar = h('div', { class: 'tag-bar' });
  const areaChip = h('div');
  const filterBar = h('div', { class: 'filters' },
    h('div', { class: 'filter-row' }, search, tagMode, hideClosedLabel, areaChip),
    tagBar);

  function renderFilters() {
    const counts = new Map();
    const rows = buildRows(store.data, store.tracking, store.pin);
    for (const row of current === 'jobs' ? rows.jobs : rows.companies) {
      for (const t of row.tags) counts.set(t, (counts.get(t) || 0) + 1);
    }
    for (const t of store.filters.tags) if (!counts.has(t)) counts.set(t, 0);
    tagBar.replaceChildren(...[...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t, n]) => {
      const on = store.filters.tags.includes(t);
      return h('button', {
        type: 'button',
        class: 'tag toggle',
        'aria-pressed': String(on),
        onClick: () => {
          store.filters.tags = on ? store.filters.tags.filter((x) => x !== t) : [...store.filters.tags, t];
          store.emit();
        },
      }, t, h('small', null, String(n)));
    }));
    hideClosedLabel.hidden = current !== 'jobs';
    areaChip.replaceChildren(...(store.area ? [
      h('label', { class: 'check area-chip' },
        h('input', { type: 'checkbox', checked: store.filters.useArea, onChange: (e) => { store.filters.useArea = e.target.checked; store.emit(); } }),
        `Only ${store.area.label} of the pin`,
        h('button', { type: 'button', class: 'ghost', title: 'Remove the area', 'aria-label': 'Remove the area', onClick: () => map.clearArea() }, '✕')),
    ] : []));
  }

  // ---------- routing ----------
  const main = document.querySelector('main');
  let current = '';

  function render() {
    const pending = draftCount(store.drafts);
    document.querySelector('[data-route="data"] .pending').textContent = pending ? String(pending) : '';
    if (current !== 'data') renderFilters();
    views[current].render();
  }

  function route() {
    const next = location.hash.replace(/^#\/?/, '').split(/[/?&]/)[0];
    const name = Object.hasOwn(views, next) ? next : 'jobs';
    if (name === current) return;
    views[current]?.leave?.();
    current = name;
    filterBar.hidden = name === 'data';
    main.replaceChildren(filterBar, views[name].element);
    main.className = `page-${name}`;
    for (const a of document.querySelectorAll('nav a')) {
      if (a.dataset.route === name) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    if (name === 'map') map.show();
    render();
  }

  store.subscribe(render);
  window.addEventListener('hashchange', route);
  route();
  account.init();
}

store.load().then(start).catch((err) => {
  document.querySelector('main').replaceChildren(
    h('p', { class: 'empty' }, `Could not load the data: ${err.message}. Serve this folder over http (see README) rather than opening the file directly.`));
});
