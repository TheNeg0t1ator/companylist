// Read-only detail dialogs for a job or a company, with the personal tracking fields.
import { STATUSES, buildRows, jobMarkdown, jobsCSV, slug } from './core.js';
import { download, h, link, modal, tagChips } from './dom.js';
import { editCompany, editJob } from './forms.js';
import { store } from './store.js';

export function trackStatus(kind, id) {
  const t = store.track(kind, id);
  return h('select', {
    class: `status status-${t.status || 'none'}`,
    'aria-label': 'My status',
    value: t.status || '',
    onChange: (e) => {
      e.target.className = `status status-${e.target.value || 'none'}`;
      store.setTrack(kind, id, { status: e.target.value });
    },
  }, STATUSES.map(([v, label]) => h('option', { value: v }, label)));
}

function trackingPanel(kind, id) {
  const box = h('fieldset', { class: 'tracking' });
  const draw = () => {
    const t = store.track(kind, id);
    const status = trackStatus(kind, id);
    status.addEventListener('change', draw);
    box.replaceChildren(
      h('legend', null, 'My application (private)'),
      h('label', null, 'Status', status),
      h('label', null, 'Applied on', h('input', {
        type: 'date',
        value: t.date || '',
        onChange: (e) => store.setTrack(kind, id, { date: e.target.value }),
      })),
      h('label', { class: 'wide' }, 'Notes', h('textarea', {
        rows: '3',
        value: t.notes || '',
        onChange: (e) => store.setTrack(kind, id, { notes: e.target.value }),
      })),
    );
  };
  draw();
  return box;
}

const fact = (label, value) => (value ? [h('dt', null, label), h('dd', null, value)] : null);

const locationLine = (l) =>
  h('li', null, [l.label, l.address, l.city, l.country].filter(Boolean).join(', '),
    l.lat === null ? h('small', null, ' (not on the map)') : null);

export function downloadJob(id) {
  const row = buildRows(store.data, store.tracking, store.pin).jobs.find((r) => r.id === id);
  if (row) download(`${slug(`${row.company.name} ${row.job.title}`)}.md`, jobMarkdown(row), 'text/markdown');
}

export function openJob(id) {
  const row = buildRows(store.data, store.tracking, store.pin).jobs.find((r) => r.id === id);
  if (!row) return;
  const { job, company } = row;
  const view = modal(job.title,
    h('p', { class: 'subtitle' },
      h('button', { type: 'button', class: 'linklike', onClick: () => { view.close(); openCompany(company.id); } }, company.name),
      job.status === 'closed' ? h('span', { class: 'badge' }, 'Listing closed') : null),
    h('p', null, tagChips(row.tags)),
    job.url ? h('p', null, link(job.url, 'Open the listing ↗')) : h('p', { class: 'hint' }, 'No link saved for this listing.'),
    h('dl', null,
      fact('Type', job.type),
      fact('Level', job.level),
      fact('Added', job.addedOn),
      fact('Last checked', job.checkedOn),
    ),
    job.description ? h('p', null, job.description) : null,
    job.details ? h('details', null, h('summary', null, 'Full listing text'), h('pre', null, job.details)) : null,
    h('h3', null, 'Location'),
    row.locations.length ? h('ul', null, row.locations.map(locationLine)) : h('p', { class: 'hint' }, 'Unknown'),
    trackingPanel('jobs', job.id),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'primary', onClick: () => downloadJob(job.id) }, 'Download (.md)'),
      h('button', {
        type: 'button',
        onClick: () => {
          const fresh = buildRows(store.data, store.tracking, store.pin).jobs.find((r) => r.id === id);
          download(`${slug(`${company.name} ${job.title}`)}.csv`, jobsCSV([fresh]), 'text/csv');
        },
      }, 'Download (.csv)'),
      h('button', { type: 'button', onClick: () => { view.close(); editJob(job.id); } }, 'Edit'),
    ),
  );
}

export function openCompany(id) {
  const row = buildRows(store.data, store.tracking, store.pin).companies.find((r) => r.id === id);
  if (!row) return;
  const { company } = row;
  const view = modal(company.name,
    h('p', { class: 'subtitle' }, company.industry || ''),
    h('p', null, tagChips(row.tags)),
    h('dl', null,
      fact('Website', link(company.website)),
      fact('Careers', link(company.careersUrl)),
      fact('Email', company.email ? link(`mailto:${company.email}`, company.email) : null),
      fact('Phone', company.phone),
      fact('Notes', company.notes),
    ),
    h('h3', null, 'Locations'),
    row.locations.length ? h('ul', null, row.locations.map(locationLine)) : h('p', { class: 'hint' }, 'No location yet.'),
    h('h3', null, 'Listings'),
    row.jobs.length
      ? h('ul', null, row.jobs.map((j) =>
          h('li', null,
            h('button', { type: 'button', class: 'linklike', onClick: () => { view.close(); openJob(j.id); } }, j.title),
            j.status === 'closed' ? h('span', { class: 'badge' }, 'closed') : null)))
      : h('p', { class: 'hint' }, 'No listings yet.'),
    trackingPanel('companies', company.id),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'primary', onClick: () => { view.close(); editJob(null, company.id); } }, 'Add listing'),
      h('button', { type: 'button', onClick: () => { view.close(); editCompany(company.id); } }, 'Edit company'),
    ),
  );
}
