// "Import additions": paste or pick the JSON that Claude produced, review it, save it as drafts.
import { fillCoordinates, mergeAdditions } from './core.js';
import { h, modal, toast } from './dom.js';
import { geocode } from './geo.js';
import { store } from './store.js';

export function importAdditions() {
  const text = h('textarea', { rows: '12', placeholder: '{ "companies": [ … ], "jobs": [ … ] }', 'aria-label': 'Additions JSON', onInput: () => reset() });
  const output = h('div', { role: 'status' });
  const check = h('button', { type: 'button', class: 'primary', onClick: () => review() }, 'Check');
  const apply = h('button', { type: 'button', class: 'primary', hidden: true, onClick: () => save() }, 'Add these');
  const file = h('input', {
    type: 'file',
    accept: '.json,application/json',
    class: 'visually-hidden',
    onChange: async (e) => {
      const picked = e.target.files[0];
      e.target.value = '';
      if (!picked) return;
      text.value = await picked.text();
      review();
    },
  });
  let result = null;

  function reset() {
    result = null;
    apply.hidden = true;
    check.hidden = false;
    output.replaceChildren();
  }

  function review() {
    reset();
    let parsed;
    try {
      // chat answers often wrap JSON in a ``` block
      parsed = JSON.parse(text.value.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
    } catch (err) {
      output.replaceChildren(h('p', { class: 'danger' }, `Not valid JSON: ${err.message}`));
      return;
    }
    const merged = mergeAdditions(store.data, parsed, new Date().toLocaleDateString('sv-SE'));
    if (merged.errors.length) {
      output.replaceChildren(
        h('p', { class: 'danger' }, 'Nothing can be added until these are fixed:'),
        h('ul', null, merged.errors.map((m) => h('li', null, m))));
      return;
    }
    const lines = [
      ...merged.added.companies.map((n) => `Add company: ${n}`),
      ...merged.updated.companies.map((n) => `Update company: ${n}`),
      ...merged.added.jobs.map((n) => `Add listing: ${n}`),
      ...merged.updated.jobs.map((n) => `Update listing: ${n}`),
    ];
    if (!lines.length) {
      output.replaceChildren(h('p', null, 'Nothing new: everything in the file is already there.'));
      return;
    }
    result = merged;
    check.hidden = true;
    apply.hidden = false;
    output.replaceChildren(h('ul', { class: 'drafts' }, lines.map((l) => h('li', null, l))));
  }

  async function save() {
    const { companies, jobs } = result;
    apply.disabled = true;
    apply.textContent = 'Looking up places…';
    const missed = await fillCoordinates(companies, geocode);
    store.saveMany(companies, jobs);
    view.close();
    if (missed.length) alert(`Saved, but these places were not found and are not on the map:\n${missed.join('\n')}`);
    else toast('Saved on this device. Publish it from the Data page.');
  }

  const view = modal('Import additions',
    h('p', { class: 'hint' }, 'Paste the JSON, or pick the file. Instructions for Claude are in ',
      h('a', { href: 'llms.txt', target: '_blank' }, 'llms.txt'), '.'),
    text,
    output,
    h('div', { class: 'actions' }, check, apply, h('label', { class: 'button' }, 'Choose a file', file)),
  );
}
