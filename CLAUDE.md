# Company List

Static site for GitHub Pages (`site/`, plain ES modules, no build step, no dependencies).
Data: `site/data/companies.json` and `site/data/jobs.json`.

## Adding or updating companies and listings

The data format and content rules are in [`site/llms.txt`](site/llms.txt). Read it first.

1. `git pull --ff-only` (skip if there is no remote). The site's Publish button commits straight to `main`,
   so a local copy is often behind.
2. Check the existing data for the company or listing.
3. Research on the web and write `additions.json` in the repository root (git ignores it).
4. `npm run add -- additions.json --dry-run`, check the list, then `npm run add -- additions.json`.
   This also looks up missing coordinates. Do not hand-edit the data files for additions.
5. `npm test` and `npm run validate`.
6. Commit only `site/data/companies.json` and `site/data/jobs.json`, and push to `main`. A request to add
   or update entries includes this commit and push; no need to ask again. If you can only push a branch
   (Claude Code on the web), open a pull request and tell the user to merge it.
7. Delete `additions.json`, then report what was added or changed and what could not be verified.

Anything beyond the two data files (code, workflow, configuration) is not covered by step 6: ask before
committing or pushing it.

## Rechecking old listings

For "check the old listings", "update the jobs" and the like:

1. `git pull --ff-only`, then `npm run stale` (30 days; `npm run stale -- 60` for another age).
2. Open each link. In `additions.json` send one entry per listing with its `id`:
   - still open: `{"id": "…"}` (this stamps today's date; add changed fields if the ad changed)
   - filled, removed or 404: `{"id": "…", "status": "closed"}`
   - page blocked or unreadable: `{"id": "…", "status": "unknown"}`. A page that fails to load is not
     proof that the job is gone.
3. For open applications, check that the careers or contact page still exists.
4. Apply, check, commit and push as in steps 4 to 7 above. Never delete a listing: closed ones are hidden by
   default and application tracking refers to them.
5. Report what was closed, what is unknown, and any new relevant vacancies seen on the same pages (add those
   only if asked).

## Finding new vacancies

`npm run scrape` (or `npm run scrape -- <company ids>`) reads careers pages and writes `additions-jobs.json`.
It matches on titles only, so read the list before importing it: drop off-topic titles and wrong places.
Then apply, check, commit and push as in steps 4 to 7 above. `scrape-report.json` says what each site gave;
fix a careers page in `scripts/jobs/sources.json`.

## Privacy

The site is public. Never commit `private/` or put personal data (addresses of people, private contacts,
CV details, application status or opinions) into `site/`.

## Working on the code

- `npm start` serves the site on http://localhost:8000; `npm test` runs the tests in `tests/`.
- Pure logic lives in `site/js/core.js` and is tested; keep DOM and network code out of it.
- Never build HTML from data with `innerHTML`; use `h()` from `site/js/dom.js`.
