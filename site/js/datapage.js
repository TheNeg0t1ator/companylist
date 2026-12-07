// "Data & account" page: add, publish, export, back up, sign in.
import { account } from './account.js';
import { importAdditions } from './additions.js';
import { buildRows, companiesCSV, draftCount, jobsCSV } from './core.js';
import { download, h, toast } from './dom.js';
import { editCompany, editJob } from './forms.js';
import { FILES, detectRepo, publish, serialize } from './publish.js';
import { store } from './store.js';

const TOKEN_KEY = 'cl.token';
const getToken = () => sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || '';

const card = (title, ...body) => h('section', { class: 'card' }, h('h2', null, title), body);

export function createDataPage() {
  const element = h('div', { class: 'data-page' });

  // built once, so typed values survive re-renders
  const repo = detectRepo();
  const owner = h('input', { type: 'text', value: repo.owner });
  const name = h('input', { type: 'text', value: repo.repo });
  const branch = h('input', { type: 'text', value: repo.branch });
  const token = h('input', { type: 'password', value: getToken(), autocomplete: 'off', placeholder: 'github_pat_…' });
  const remember = h('input', { type: 'checkbox', checked: Boolean(localStorage.getItem(TOKEN_KEY)) });
  const email = h('input', { type: 'email', placeholder: 'you@example.com', autocomplete: 'email' });
  const publishButton = h('button', { type: 'button', class: 'primary', onClick: doPublish }, 'Publish to GitHub');

  async function doPublish() {
    const t = token.value.trim();
    if (!draftCount(store.drafts)) return toast('There is nothing to publish.');
    if (!t || !owner.value.trim() || !name.value.trim()) return toast('Fill in owner, repository and token.');
    sessionStorage.setItem(TOKEN_KEY, t);
    if (remember.checked) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
    publishButton.disabled = true;
    try {
      await publish({
        token: t,
        owner: owner.value.trim(),
        repo: name.value.trim(),
        branch: branch.value.trim() || 'main',
        drafts: store.drafts,
        message: `Update listings (${draftCount(store.drafts)} change(s) from the site)`,
      });
      toast('Published. The site updates in a minute or two.');
    } catch (err) {
      alert(err.message);
    } finally {
      publishButton.disabled = false;
    }
  }

  function draftList() {
    const items = [
      ...Object.values(store.drafts.companies).map((c) => `Company: ${c.name}`),
      ...Object.values(store.drafts.jobs).map((j) => `Listing: ${j.title} (${store.company(j.companyId)?.name || j.companyId})`),
      ...store.drafts.deletedCompanies.map((id) => `Deleted company: ${id}`),
      ...store.drafts.deletedJobs.map((id) => `Deleted listing: ${id}`),
    ];
    return items.length
      ? h('ul', { class: 'drafts' }, items.map((t) => h('li', null, t)))
      : h('p', { class: 'hint' }, 'No unpublished changes.');
  }

  function importFile(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    file.text().then((text) => {
      const parsed = JSON.parse(text);
      if (!parsed?.jobs && !parsed?.companies) throw new Error('not a tracking file');
      store.importTracking(parsed);
      account.sync();
      toast('Tracking imported.');
    }).catch(() => toast('That file is not a tracking backup.'));
  }

  function accountCard() {
    if (!account.configured) {
      return card('Account',
        h('p', null, 'Accounts are not switched on. Your application status is saved in this browser only.'),
        h('p', { class: 'hint' }, 'To sync between devices, follow "Accounts" in the README (free Supabase project, two values in config.js).'));
    }
    if (account.user) {
      return card('Account',
        h('p', null, `Signed in as ${account.user.email}.`),
        h('p', { class: 'hint' }, account.state),
        h('div', { class: 'actions' },
          h('button', { type: 'button', onClick: async () => { await account.sync(); store.emit(); } }, 'Sync now'),
          h('button', { type: 'button', onClick: () => account.signOut() }, 'Sign out')));
    }
    return card('Account',
      h('p', null, 'Sign in to keep your application status in sync between devices. You get a link by e-mail, no password.'),
      h('p', { class: 'hint' }, account.state),
      h('form', {
        class: 'actions',
        onSubmit: (e) => {
          e.preventDefault();
          if (account.client && email.value) account.signIn(email.value);
        },
      }, email, h('button', { type: 'submit', class: 'primary' }, 'E-mail me a link')));
  }

  function render() {
    const rows = () => buildRows(store.data, store.tracking, store.pin);
    const pending = draftCount(store.drafts);
    element.replaceChildren(
      card('Add',
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'primary', onClick: () => editJob(null) }, '+ New listing'),
          h('button', { type: 'button', onClick: () => editCompany(null) }, '+ New company'),
          h('button', { type: 'button', onClick: () => importAdditions() }, 'Import additions (.json)'))),

      card(`Publish (${pending} unpublished)`,
        h('p', { class: 'hint' }, 'Changes are kept in this browser until you publish them to the repository.'),
        draftList(),
        h('div', { class: 'form' },
          h('label', null, 'GitHub owner', owner),
          h('label', null, 'Repository', name),
          h('label', null, 'Branch', branch),
          h('label', null, 'Access token', token),
          h('label', { class: 'check wide' }, remember, 'Remember the token on this device'),
          h('p', { class: 'hint wide' }, 'Use a fine-grained token limited to this one repository, with only "Contents: read and write". It is sent to api.github.com and nowhere else.')),
        h('div', { class: 'actions' },
          publishButton,
          h('button', {
            type: 'button',
            onClick: () => {
              for (const [key, path] of Object.entries(FILES)) {
                download(path.split('/').pop(), serialize(store.data[key]), 'application/json');
              }
            },
          }, 'Download data files instead'),
          pending ? h('button', {
            type: 'button',
            class: 'danger',
            onClick: () => confirm('Throw away all unpublished changes?') && store.discardDrafts(),
          }, 'Discard changes') : null)),

      card('Export',
        h('div', { class: 'actions' },
          h('button', { type: 'button', onClick: () => download('listings.csv', jobsCSV(rows().jobs), 'text/csv') }, 'All listings (.csv)'),
          h('button', { type: 'button', onClick: () => download('companies.csv', companiesCSV(rows().companies), 'text/csv') }, 'All companies (.csv)'),
          h('button', { type: 'button', onClick: () => download('companylist.json', serialize(store.data), 'application/json') }, 'Everything (.json)'))),

      card('My application tracking',
        h('p', { class: 'hint' }, 'Private: never part of the published site.'),
        h('div', { class: 'actions' },
          h('button', { type: 'button', onClick: () => download('my-tracking.json', serialize(store.tracking), 'application/json') }, 'Back up my tracking'),
          h('label', { class: 'button' }, 'Import a backup', h('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', onChange: importFile })))),

      accountCard(),
    );
  }

  return { element, render };
}
