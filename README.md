# Company List

A static site listing companies, their locations and job openings. No build step, no server.

- **Listings** and **Companies**: spreadsheet-style tables. Click a heading to sort, `▾` to filter a column. Tags, search and travel area apply on top.
- **Map**: click to drop a pin, choose car, bike or walking and a time or distance, and keep only what lies inside that area.
- **Add & data**: add or edit entries, publish them, export CSV / JSON / Markdown, back up your application tracking.

## Run locally

```powershell
npm start
```

Then open <http://localhost:8000>. `npm test` runs the unit tests, `npm run validate` checks the data files.

## Put it on GitHub Pages

1. Create a repository on GitHub and push this folder to its `main` branch.
2. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. The workflow in `.github/workflows/pages.yml` tests, validates and publishes `site/` on every push.

GitHub Pages sites are public (on a free plan the repository must be public too). Only put things in `site/` that anyone may read.

## Adding listings

**From the site (easiest).** Add or edit entries, then **Add & data → Publish to GitHub**. This needs a
[fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) with:

- Repository access: only this repository
- Permissions: Contents → Read and write

Until you publish, changes live only in your browser. The site redeploys a minute or two after publishing.
Without a token, use **Download data files instead** and replace the files in `site/data/`.

**By hand.** Edit the two files below and push.

## Data model

`site/data/companies.json`: one entry per company, with any number of locations.

```json
{ "id": "apple", "name": "Apple", "industry": "", "website": "", "careersUrl": "", "email": "", "phone": "",
  "tags": ["consumer"], "notes": "",
  "locations": [ { "id": "apple--munich", "label": "", "address": "", "city": "Munich", "country": "Germany",
                   "lat": 48.137, "lng": 11.575 } ] }
```

`site/data/jobs.json`: listings are their own entity and point at a company and some of its locations.

```json
{ "id": "apple--open-application", "companyId": "apple", "locationIds": ["apple--munich"],
  "title": "Open application", "type": "open-application", "level": "", "status": "open", "url": "https://…",
  "tags": ["hardware"], "description": "", "details": "", "addedOn": "", "checkedOn": "" }
```

- `type`: `vacancy` or `open-application`
- `level`: empty, `internship`, `junior`, `medior`, `senior`
- `status`: `open`, `closed`, `unknown`
- An empty `locationIds` means "any of the company's locations".
- `details` is for the full vacancy text, so a download still has it after the listing goes offline.

### About the starting data

It comes from a spreadsheet and research notes made in September to November 2026. Listings may have closed
since; check the **Checked** column. Coordinates are **town centres**, not street addresses, so near the edge
of a walking or cycling area, add the real address (edit company → **Find coordinates**).

## Application tracking and privacy

The "Solicited" box, status, date and notes are **never** written to the published files. They are stored in
your browser (and in your account, if you set one up). Back them up from **Add & data**.

## Accounts (optional)

GitHub Pages cannot run a server, so accounts use [Supabase](https://supabase.com) (has a free tier).

1. Create a Supabase project.
2. SQL Editor: run [`supabase/schema.sql`](supabase/schema.sql).
3. Authentication → URL Configuration: set the Site URL and add the redirect URL
   `https://<you>.github.io/<repo>/`.
4. Put the project URL and the **anon / publishable** key in [`site/config.js`](site/config.js). Never the secret key.
5. Push. **Add & data → Account** now offers a sign-in link by e-mail.

Notes: anyone can sign up unless you disable new sign-ups in Supabase after creating your own account; row level
security keeps every user's rows private either way. Supabase's built-in mail sender is heavily rate limited,
and free projects pause after a period without activity.

## Travel areas

Areas come from the public [Valhalla server run by FOSSGIS](https://valhalla1.openstreetmap.de/), which needs
no key but limits areas to **60 minutes or 100 km** and expects light use. "Straight line" works for any
distance. Car times assume no traffic jams, and public transport is not supported.

Address search uses [Nominatim](https://operations.osmfoundation.org/policies/nominatim/); map tiles are from
OpenStreetMap.
