// Add / edit dialogs. Saves go to local drafts until they are published.
import { JOB_LEVELS, JOB_STATUSES, JOB_TYPES, parseTags, safeUrl, slug, uniqueId } from './core.js';
import { h, modal, toast } from './dom.js';
import { geocode } from './geo.js';
import { store } from './store.js';

const field = (label, control, wide) => h('label', { class: wide ? 'wide' : null }, label, control);
const input = (value, props) => h('input', { type: 'text', value: value || '', ...props });
const select = (value, options) =>
  h('select', { value }, options.map((o) => h('option', { value: o }, o || '(none)')));

const PUBLIC_HINT = 'These fields become public once published. Put personal notes under "My application" instead.';
const today = () => new Date().toLocaleDateString('sv-SE');

function urlOk(el) {
  const v = el.value.trim();
  if (!v || safeUrl(v)) return true;
  toast('Links must start with https://, http:// or mailto:');
  el.focus();
  return false;
}

function locationEditor(location) {
  const f = {
    label: input(location.label, { placeholder: 'e.g. HQ' }),
    address: input(location.address, { placeholder: 'Street and number' }),
    city: input(location.city),
    country: input(location.country),
    lat: input(location.lat ?? '', { inputmode: 'decimal' }),
    lng: input(location.lng ?? '', { inputmode: 'decimal' }),
  };
  // moving the address invalidates the old coordinates
  for (const el of [f.address, f.city, f.country]) {
    el.addEventListener('change', () => {
      f.lat.value = '';
      f.lng.value = '';
    });
  }
  const find = async () => {
    const q = [f.address.value, f.city.value, f.country.value].map((s) => s.trim()).filter(Boolean).join(', ');
    if (!q) return toast('Fill in a city or address first.');
    try {
      const hit = await geocode(q);
      if (!hit) return toast(`Nothing found for "${q}".`);
      f.lat.value = hit.lat;
      f.lng.value = hit.lng;
      toast(`Found: ${hit.name}`);
    } catch (err) {
      toast(err.message);
    }
  };
  const element = h('fieldset', { class: 'location' },
    h('legend', null, 'Location'),
    field('Label', f.label), field('Address', f.address), field('City', f.city), field('Country', f.country),
    field('Latitude', f.lat), field('Longitude', f.lng),
    h('div', { class: 'actions wide' },
      h('button', { type: 'button', onClick: find }, 'Find coordinates'),
      h('button', { type: 'button', class: 'danger', onClick: () => element.remove() }, 'Remove location')),
  );
  element.read = () => {
    const num = (el) => (el.value.trim() === '' ? null : Number(el.value.trim().replace(',', '.')));
    return {
      id: location.id || '',
      label: f.label.value.trim(),
      address: f.address.value.trim(),
      city: f.city.value.trim(),
      country: f.country.value.trim(),
      lat: num(f.lat),
      lng: num(f.lng),
    };
  };
  return element;
}

export function editCompany(id, { onSaved } = {}) {
  const old = id ? store.company(id) : null;
  const c = old || { name: '', industry: '', website: '', careersUrl: '', email: '', phone: '', tags: [], notes: '', locations: [] };
  const f = {
    name: input(c.name, { required: true }),
    industry: input(c.industry),
    website: input(c.website, { placeholder: 'https://…' }),
    careersUrl: input(c.careersUrl, { placeholder: 'https://…' }),
    email: input(c.email),
    phone: input(c.phone),
    tags: input(c.tags.join(', '), { placeholder: 'embedded, fpga, pcb, rf' }),
    notes: h('textarea', { rows: '2', value: c.notes || '' }),
  };
  const locations = h('div', null, (old ? c.locations : [{}]).map(locationEditor));

  function save(e) {
    e.preventDefault();
    const name = f.name.value.trim();
    if (!name) return toast('A company needs a name.');
    if (!urlOk(f.website) || !urlOk(f.careersUrl)) return;
    const companyId = old?.id || uniqueId(slug(name), new Set(store.data.companies.map((x) => x.id)));
    const taken = new Set();
    const list = [];
    for (const el of locations.children) {
      const l = el.read();
      if (![l.label, l.address, l.city, l.country].some(Boolean) && l.lat === null) continue;
      const bad = (l.lat === null) !== (l.lng === null)
        || (l.lat !== null && !(Math.abs(l.lat) <= 90 && Math.abs(l.lng) <= 180));
      if (bad) return toast('Fill in both latitude and longitude as numbers, or leave both empty.');
      l.id = l.id || uniqueId(`${companyId}--${slug(l.city || l.label || l.country || 'location')}`, taken);
      taken.add(l.id);
      list.push(l);
    }
    const company = {
      id: companyId,
      name,
      industry: f.industry.value.trim(),
      website: f.website.value.trim(),
      careersUrl: f.careersUrl.value.trim(),
      email: f.email.value.trim(),
      phone: f.phone.value.trim(),
      tags: parseTags(f.tags.value),
      notes: f.notes.value.trim(),
      locations: list,
    };
    // listings may point at a location that was just removed
    for (const job of store.data.jobs.filter((j) => j.companyId === companyId)) {
      const kept = job.locationIds.filter((lid) => taken.has(lid));
      if (kept.length !== job.locationIds.length) store.saveJob({ ...job, locationIds: kept });
    }
    store.saveCompany(company);
    view.close();
    toast('Saved on this device. Publish it from the Data page.');
    onSaved?.(company);
  }

  const view = modal(old ? `Edit ${old.name}` : 'New company',
    h('p', { class: 'hint' }, PUBLIC_HINT),
    h('form', { class: 'form', onSubmit: save, novalidate: true },
      field('Name', f.name), field('Industry', f.industry), field('Website', f.website), field('Careers page', f.careersUrl),
      field('Email', f.email), field('Phone', f.phone), field('Tags (comma separated)', f.tags, true), field('Notes', f.notes, true),
      h('div', { class: 'wide' }, locations,
        h('button', { type: 'button', onClick: () => locations.append(locationEditor({})) }, '+ Add location')),
      h('div', { class: 'actions wide' },
        h('button', { type: 'submit', class: 'primary' }, 'Save company'),
        old ? h('button', {
          type: 'button',
          class: 'danger',
          onClick: () => {
            if (!confirm(`Delete ${old.name} and all its listings?`)) return;
            store.deleteCompany(old.id);
            view.close();
          },
        }, 'Delete company') : null),
    ),
  );
}

export function editJob(id, companyId) {
  const old = id ? store.job(id) : null;
  const j = old || {
    companyId: companyId || '', title: '', type: 'vacancy', level: '', status: 'open', url: '', tags: [],
    description: '', details: '', locationIds: [], addedOn: today(), checkedOn: today(),
  };
  const company = h('select', { required: true, onChange: () => drawLocations([]) });
  const drawCompanies = (selected) => {
    company.replaceChildren(
      h('option', { value: '' }, 'Choose…'),
      ...store.data.companies.map((c) => h('option', { value: c.id }, c.name)),
    );
    company.value = selected;
  };
  const places = h('div', { class: 'checks' });
  const drawLocations = (selected) => {
    const list = store.company(company.value)?.locations || [];
    places.replaceChildren(
      ...(list.length
        ? list.map((l) => h('label', null,
            h('input', { type: 'checkbox', value: l.id, checked: selected.includes(l.id) }),
            [l.label, l.city, l.country].filter(Boolean).join(', ')))
        : [h('span', { class: 'hint' }, 'This company has no locations yet.')]),
    );
  };
  drawCompanies(j.companyId);
  drawLocations(j.locationIds);

  const f = {
    title: input(j.title, { required: true }),
    url: input(j.url, { placeholder: 'https://…' }),
    type: select(j.type, JOB_TYPES),
    level: select(j.level, JOB_LEVELS),
    status: select(j.status, JOB_STATUSES),
    checkedOn: h('input', { type: 'date', value: j.checkedOn || '' }),
    tags: input(j.tags.join(', '), { placeholder: 'embedded, fpga, pcb, rf' }),
    description: h('textarea', { rows: '3', value: j.description || '' }),
    details: h('textarea', { rows: '8', value: j.details || '', placeholder: 'Paste the whole vacancy text here, so you still have it after the page goes offline.' }),
  };

  function save(e) {
    e.preventDefault();
    const title = f.title.value.trim();
    if (!company.value) return toast('Choose a company.');
    if (!title) return toast('A listing needs a title.');
    if (!urlOk(f.url)) return;
    const jobId = old?.id
      || uniqueId(`${company.value}--${slug(title).slice(0, 60)}`, new Set(store.data.jobs.map((x) => x.id)));
    store.saveJob({
      id: jobId,
      companyId: company.value,
      locationIds: [...places.querySelectorAll('input:checked')].map((el) => el.value),
      title,
      type: f.type.value,
      level: f.level.value,
      status: f.status.value,
      url: f.url.value.trim(),
      tags: parseTags(f.tags.value),
      description: f.description.value.trim(),
      details: f.details.value.trim(),
      addedOn: j.addedOn || '',
      checkedOn: f.checkedOn.value,
    });
    view.close();
    toast('Saved on this device. Publish it from the Data page.');
  }

  const view = modal(old ? 'Edit listing' : 'New listing',
    h('p', { class: 'hint' }, PUBLIC_HINT),
    h('form', { class: 'form', onSubmit: save, novalidate: true },
      field('Company', company),
      h('div', { class: 'actions bottom' }, h('button', {
        type: 'button',
        onClick: () => editCompany(null, { onSaved: (c) => { drawCompanies(c.id); drawLocations([]); } }),
      }, '+ New company')),
      field('Position', f.title, true),
      field('Link to the listing', f.url, true),
      field('Type', f.type), field('Level', f.level), field('Listing', f.status), field('Last checked', f.checkedOn),
      field('Tags (comma separated)', f.tags, true),
      h('div', { class: 'wide' }, h('span', null, 'Locations (none ticked = all of them)'), places),
      field('Summary', f.description, true),
      field('Full listing text', f.details, true),
      h('div', { class: 'actions wide' },
        h('button', { type: 'submit', class: 'primary' }, 'Save listing'),
        old ? h('button', {
          type: 'button',
          class: 'danger',
          onClick: () => {
            if (!confirm(`Delete the listing "${old.title}"?`)) return;
            store.deleteJob(old.id);
            view.close();
          },
        }, 'Delete listing') : null),
    ),
  );
}
