// Application state: published data + local drafts + personal tracking.
import {
  SOLICITED, applyDrafts, emptyDrafts, emptyTracking, mergeTracking, pruneDrafts,
} from './core.js';

const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};

const listeners = new Set();
const trackingListeners = new Set();

export const store = {
  published: { companies: [], jobs: [] },
  data: { companies: [], jobs: [] },
  drafts: { ...emptyDrafts(), ...read('cl.drafts', {}) },
  // tracking is kept per signed-in user so two accounts on one browser never mix
  owner: read('cl.owner', ''),
  tracking: emptyTracking(),
  filters: { search: '', tags: [], tagMode: 'any', hideClosed: true, useArea: true },
  pin: read('cl.pin', null),
  area: null,

  async load() {
    const get = async (name) => {
      const res = await fetch(`data/${name}.json`, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`data/${name}.json: HTTP ${res.status}`);
      return res.json();
    };
    const [companies, jobs] = await Promise.all([get('companies'), get('jobs')]);
    this.published = { companies, jobs };
    this.drafts = pruneDrafts(this.published, this.drafts);
    this.tracking = mergeTracking(emptyTracking(), read(this.trackingKey(), emptyTracking()));
    this.refresh();
  },

  subscribe(fn) {
    listeners.add(fn);
  },
  onTrackingChange(fn) {
    trackingListeners.add(fn);
  },
  emit() {
    listeners.forEach((fn) => fn());
  },

  refresh() {
    this.data = applyDrafts(this.published, this.drafts);
    write('cl.drafts', this.drafts);
    this.emit();
  },

  company(id) {
    return this.data.companies.find((c) => c.id === id);
  },
  job(id) {
    return this.data.jobs.find((j) => j.id === id);
  },

  saveCompany(company) {
    this.drafts.companies[company.id] = company;
    this.drafts.deletedCompanies = this.drafts.deletedCompanies.filter((id) => id !== company.id);
    this.refresh();
  },
  saveJob(job) {
    this.drafts.jobs[job.id] = job;
    this.drafts.deletedJobs = this.drafts.deletedJobs.filter((id) => id !== job.id);
    this.refresh();
  },
  saveMany(companies, jobs) {
    for (const c of companies) {
      this.drafts.companies[c.id] = c;
      this.drafts.deletedCompanies = this.drafts.deletedCompanies.filter((id) => id !== c.id);
    }
    for (const j of jobs) {
      this.drafts.jobs[j.id] = j;
      this.drafts.deletedJobs = this.drafts.deletedJobs.filter((id) => id !== j.id);
    }
    this.refresh();
  },
  deleteJob(id) {
    delete this.drafts.jobs[id];
    if (this.published.jobs.some((j) => j.id === id)) this.drafts.deletedJobs.push(id);
    this.refresh();
  },
  deleteCompany(id) {
    for (const job of this.data.jobs.filter((j) => j.companyId === id)) this.deleteJob(job.id);
    delete this.drafts.companies[id];
    if (this.published.companies.some((c) => c.id === id)) this.drafts.deletedCompanies.push(id);
    this.refresh();
  },
  discardDrafts() {
    this.drafts = emptyDrafts();
    this.refresh();
  },

  trackingKey() {
    return this.owner ? `cl.tracking.${this.owner}` : 'cl.tracking';
  },
  track(kind, id) {
    return this.tracking[kind][id] || {};
  },
  setTrack(kind, id, patch) {
    const entry = { status: '', date: '', notes: '', ...this.tracking[kind][id], ...patch };
    // fill in the date the first time something counts as solicited
    if (patch.status !== undefined) {
      if (SOLICITED.has(entry.status) && !entry.date) entry.date = new Date().toLocaleDateString('sv-SE');
      if (!SOLICITED.has(entry.status)) entry.date = '';
    }
    entry.updatedAt = new Date().toISOString();
    this.tracking[kind][id] = entry;
    if (!write(this.trackingKey(), this.tracking)) alert('This browser refused to save. Use Data → Back up my tracking.');
    trackingListeners.forEach((fn) => fn(kind, id, entry));
    this.emit();
  },
  importTracking(other) {
    this.tracking = mergeTracking(this.tracking, other);
    write(this.trackingKey(), this.tracking);
    trackingListeners.forEach((fn) => fn(null));
    this.emit();
  },
  /** Switch to a signed-in user. The first account on this browser adopts the anonymous entries. */
  setOwner(userId) {
    if (userId === this.owner) return;
    let carried = emptyTracking();
    if (!this.owner && userId) {
      carried = this.tracking;
      write('cl.tracking', emptyTracking());
    }
    this.owner = userId;
    write('cl.owner', userId);
    this.tracking = mergeTracking(read(this.trackingKey(), emptyTracking()), carried);
    write(this.trackingKey(), this.tracking);
    this.emit();
  },

  setPin(pin) {
    this.pin = pin;
    write('cl.pin', pin);
  },

  activeFilters() {
    return { ...this.filters, area: this.filters.useArea ? this.area : null };
  },
};
