// Site settings. Everything in this file is public.
export default {
  // Where "Publish to GitHub" commits to. Leave owner/repo empty to have them
  // detected from the *.github.io address the site is served from.
  github: { owner: '', repo: '', branch: 'main' },

  // Optional accounts (see README, "Accounts"). The anon/publishable key is meant
  // to be public; row level security in supabase/schema.sql protects the data.
  // NEVER put the service_role / secret key here.
  supabase: { url: '', anonKey: '' },

  // Free public routing server run by FOSSGIS, used for travel-time areas.
  valhallaUrl: 'https://valhalla1.openstreetmap.de/isochrone',
  geocodeUrl: 'https://nominatim.openstreetmap.org/search',
};
