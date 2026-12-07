// Optional accounts: Supabase e-mail sign-in links plus one table for the tracking entries.
import config from '../config.js';
import { rowsToTracking, trackingToRows } from './core.js';
import { toast } from './dom.js';
import { store } from './store.js';

const LIBRARY = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

export const account = {
  configured: Boolean(config.supabase.url && config.supabase.anonKey),
  client: null,
  user: null,
  state: '',

  async init() {
    if (!this.configured) return;
    try {
      const { createClient } = await import(LIBRARY);
      this.client = createClient(config.supabase.url, config.supabase.anonKey);
    } catch {
      this.state = 'Could not load the sign-in library.';
      store.emit();
      return;
    }
    this.client.auth.onAuthStateChange((_event, session) => {
      // calling Supabase from inside this callback can deadlock, so step out of it first
      setTimeout(() => this.use(session?.user || null), 0);
    });
    store.onTrackingChange((kind, id, entry) => {
      if (kind && this.user) this.push({ jobs: {}, companies: {}, [kind]: { [id]: entry } });
    });
  },

  async use(user) {
    if (user?.id === this.user?.id && user) return;
    this.user = user;
    store.setOwner(user?.id || '');
    if (user) await this.sync();
    else this.state = '';
    store.emit();
  },

  async sync() {
    if (!this.user) return;
    const { data, error } = await this.client.from('tracking').select('*');
    if (error) return this.fail(error);
    const remote = rowsToTracking(data);
    store.importTracking(remote);
    const newer = { jobs: {}, companies: {} };
    for (const kind of ['jobs', 'companies']) {
      for (const [id, entry] of Object.entries(store.tracking[kind])) {
        if (!remote[kind][id] || entry.updatedAt > remote[kind][id].updatedAt) newer[kind][id] = entry;
      }
    }
    await this.push(newer);
  },

  async push(tracking) {
    const rows = trackingToRows(tracking, this.user.id);
    if (rows.length) {
      const { error } = await this.client.from('tracking').upsert(rows);
      if (error) return this.fail(error);
    }
    this.state = `Synced at ${new Date().toLocaleTimeString()}`;
  },

  fail(error) {
    this.state = `Sync failed: ${error.message}`;
    toast(this.state);
    store.emit();
  },

  async signIn(email) {
    const { error } = await this.client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: location.origin + location.pathname },
    });
    toast(error ? error.message : 'Check your e-mail for the sign-in link.');
  },

  async signOut() {
    await this.client.auth.signOut();
  },
};
