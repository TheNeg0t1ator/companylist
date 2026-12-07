# Company List

A static site listing companies, their locations and job openings. No build step, no server.

- **Listings** and **Companies**: spreadsheet-style tables. Click a heading to sort, `▾` to filter a column. Tags, search and travel area apply on top.
- **Map**: click to drop a pin, choose car, bike, walking or public transport and a time or distance, and keep only what lies inside that area.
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

**By asking Claude.**

- In Claude Code, with this repository open (desktop, terminal or [claude.ai/code](https://claude.ai/code)):
  "add Melexis' open embedded vacancies". [`CLAUDE.md`](CLAUDE.md) tells it to research, add, check, commit and push.
- In any Claude chat that can read web pages: "read `https://<you>.github.io/<repo>/llms.txt` and add …".
  It returns a JSON file; load it with **Add & data → Import additions**, check the preview and publish.

## Keeping listings up to date

Ask Claude Code, with this repository open: "recheck the listings older than a month". It opens each link, marks
the listing open, closed or unknown, updates the **Checked** date and pushes. To only see what is due:

```powershell
npm run stale
```

## Finding new vacancies

```powershell
npm run scrape
```

This visits the careers page or job board of every company that has a website, keeps the electronics, embedded,
firmware, FPGA, PCB, RF, chip and test jobs in Europe, and writes them to `additions-jobs.json`. All Benelux
matches are kept, and up to five per company elsewhere (`-- --max-elsewhere 20` for more). Name company ids to
look at only those: `npm run scrape -- melexis easics`. Nothing is published until you import the file:

```powershell
npm run add -- additions-jobs.json
```

It also marks a listing closed when it has vanished from a job board that could be read completely.
It matches on job titles, so skim the result. It cannot see every site: pages built entirely by scripts and
sites whose `robots.txt` refuses automated visits are skipped; `scrape-report.json` says what happened per
company. A wrong or missing careers page can be corrected in `scripts/jobs/sources.json`.

## Other ways to add

**From a file.** `npm run add -- additions.json` merges a file in the format of [`site/llms.txt`](site/llms.txt).

**By hand.** Edit the two files below and push.

Everything published is public, including pasted vacancy texts, which belong to whoever wrote them.

## Giving someone you trust access

**Settings → Collaborators → Add people.** They can then push to the repository (there is no review step),
so Claude Code on their copy works the same way as on yours.

For the site's **Publish** button they need their own token. GitHub's documentation lists fine-grained tokens as
unable to write to another *person's* repository as a collaborator; if that fails for them, they need a classic
token with the `public_repo` scope (broader: it covers all their public repositories), or you move the
repository into a GitHub organisation.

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
since; check the **Checked** column. Most locations have a street address with the pin on it. Locations
without one, and a few whose street the geocoder does not know, are pinned at the **town centre**: near the edge
of a walking or cycling area, check the real address (edit company → **Find coordinates**).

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
distance. Car times assume no traffic jams.

**Public transport** (train, tram and metro, bus; tick any combination, up to 90 minutes) uses
[Transitous](https://transitous.org/api/). It returns the stops you can reach when leaving at the chosen time;
the browser then draws walking circles around them, so the edges are an estimate (they ignore rivers,
motorways and the like). "Walk up to" limits both the walk to the first stop and the one at the far end. The minutes count from the
departure time you pick, waiting included. Transitous is free and best-effort, and only allows this when:

- the project is non-commercial and its source is published under an open-source licence ([MIT](LICENSE));
- the site shows contact information: on `*.github.io` it links to the repository's issues, elsewhere set
  `contact` in `site/config.js`;
- it links to the [data sources](https://transitous.org/sources/) (shown in the public transport menu);
- use stays light (ask them first above 720 calculations a day).

Address search uses [Nominatim](https://operations.osmfoundation.org/policies/nominatim/); map tiles are from
OpenStreetMap.
