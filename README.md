# tiendu.github.io

Astro source for <https://tiendu.github.io>.

The homepage (`/`) shows an interactive ASCII jellyfish. Posts, projects, topics,
and the about page use a minimal dark interface; individual posts use a paper
reading surface.

Games: Rummy, SIX, Tangle, Number and Aquarium. See [`docs/GAMES.md`](docs/GAMES.md)
and [`docs/RUMMY.md`](docs/RUMMY.md).

## Number

`/games/number/` is a standalone pass-and-play game. Players enter an
integer from 1 to 99; safe guesses dim the eliminated part of a fixed scale. The hidden
number is selected once per round. Hitting it triggers a short pixel explosion
and reveals a Play Again button. Reduced-motion mode reveals the result directly.
The round and unfinished input survive reloads when browser storage is available.
New Round asks before discarding an active round. Sound is optional and off by
default. Everything runs locally in the browser; there are no accounts or servers.

For 2–20 player internet games with either Cloudflare or standalone Node.js/SQLite,
and deployment instructions, see
[`multiplayer/README.md`](multiplayer/README.md). The frontend stays on GitHub
Pages; account credentials are GitHub secrets, never browser configuration.

## Development

```bash
make install
make hot
```

To expose the development server on the local network for phone testing:

```bash
make host
```

Run the production checks before pushing:

```bash
make verify
```

Build and preview the production output:

```bash
make preview
```

## Repository structure

```text
src/
├── components/       Shared UI, topic archives, and game components
├── config/           Site metadata and navigation
├── content/blog/     Markdown posts
├── data/             Project and topic data
├── layouts/          Base, system-page, and article layouts
├── pages/            Astro routes
├── styles/           Layered external styles and import manifests
└── utils/            Post routing, related-post, and formatting helpers
```

## Styles

Styles are externalized under `src/styles/` and loaded by the page or layout that
owns them. Run the architecture guard directly with:

```bash
npm run check:styles
```

`make verify` includes this check. See [`docs/STYLES.md`](docs/STYLES.md) for the
ownership map and maintenance rules.

## Posts

Mermaid diagrams can be written as fenced `mermaid` blocks in `.md` posts. GitHub
renders them natively; the Astro article layout loads Mermaid 11.12.2 from a
version-pinned CDN *only if the post contains diagrams*. When JavaScript or the
CDN is unavailable, readers see the original source rather than an empty box.
This avoids adding new build dependencies to the GitHub Pages workflow.

Place published Markdown posts in `src/content/blog/`. Keep unpublished posts,
unfinished drafts, and original versions of merged articles in the root
`archived/` directory, outside Astro's content collection. Archived files remain
in the public Git repository but are not part of the built website.

Use one of three public topics: `Engineering Notes`, `Field Notes`, or `Reflections`.
Keep article URLs stable for routine edits. If a slug changes or articles are
merged, preserve the old URL with a static HTML redirect in `public/` and
update existing redirects and internal links to point directly to the new URL.

Use descriptive source filenames and this frontmatter format:

```yaml
---
title: "Diagnosing Intermittent Production Failures: An SRE Playbook"
date: 2026-02-23
description: "A specific one- or two-sentence summary of the problem and what the article teaches."
topic: "Field Notes"
keywords:
  - "SRE"
  - "production debugging"
  - "observability"
urlSlug: "sre-playbook"
pinned: false
---
```

Each post has exactly one public `topic`. Use `keywords` only for related-post
matching and search metadata; they do not create public archive pages.

`urlSlug` controls the public URL independently of the Markdown filename. Name
new source files `YYYY-MM-DD-url-slug.md`; keep the original publication date.
If changing an existing slug, add a static redirect for the old URL.

Post URLs retain the legacy format:

```text
/YYYY/MM/DD/url-slug.html
```

The build runs `scripts/fix-html-routes.mjs` after Astro so legacy `.html`
routes are emitted as files rather than directories.

## Search metadata

The build generates:

- canonical URLs
- unique descriptions for every post
- Open Graph and article metadata
- `Person`, `WebSite`, `BlogPosting`, `CollectionPage`, and breadcrumb JSON-LD
- one curated topic directory and topic archive pages
- related-post links
- RSS
- `robots.txt`
- `sitemap-index.xml` and `sitemap-0.xml`

Keywords remain internal metadata, so readers see one predictable navigation system instead of overlapping category and tag archives.

After deploying, submit `https://tiendu.github.io/sitemap-index.xml` in Google
Search Console and inspect the most important post URLs.

## Static files

Files in `public/` are copied to the built site unchanged. Downloadable scripts,
images, favicons, and `robots.txt` live there.

## Deployment

`.github/workflows/deploy.yml` builds and deploys `dist/` to GitHub Pages.
Repository settings should use **Pages → Source → GitHub Actions**.

