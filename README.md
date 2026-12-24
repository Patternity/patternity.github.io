# Patternity

Official website of the **Patternity** organization.

The site is built from the public repositories of the organization: the newest
and the most starred repositories, the team, and every public repository sorted
by stars.

---

## Website

The site is publicly available at:

https://patternity.dev/

It is deployed via **GitHub Pages** and served as a static website.

---

## Shared Context and Governance

This repository uses shared organizational context and governance rules
provided by the Patternity meta repository.

The following documents are authoritative and MUST be consulted
before making changes or architectural decisions:

- `.meta/AI_GUIDE.md` — AI usage rules and constraints
- `.meta/CONTEXT.md` — organizational and project context
- `.meta/STYLE.md` — documentation and terminology standards
- `.meta/VERSIONING.md` — versioning and immutability rules

These documents take precedence over informal discussion or chat history.

---

## Proof-of-Game (PoG)

Proof-of-Game (PoG) is a consensus protocol for proving the
**uniqueness of behavioral processes**.

PoG does **not** prove:
- human identity
- resistance to automation
- skill, performance, or outcomes
- economic value or incentives

The canonical PoG specification is maintained in a separate repository:

https://github.com/Patternity/proof-of-game

Current status:
- **Protocol:** PoG v1.0
- **Status:** Draft (consensus-complete)
- **Implementation:** UE reference implementation not yet published

---

## Repository Scope

This repository contains:
- the source code of the Patternity public website
- the build script that renders it from the GitHub API
- deployment configuration for GitHub Pages

It does NOT contain:
- protocol specifications
- SDKs or UE implementations
- smart contracts
- tokenomics or incentive mechanisms

---

## Development

`scripts/build.mjs` (Node.js 22, no dependencies) renders `src/index.html` into
`dist/` from the GitHub API:

- **Hero:** the newest repository (by creation date), the most starred one
  (another repository when the newest is also the most starred) and the team.
- **Repositories:** every public repository except `.github` and this site,
  sorted by stars, then by the latest push.
- **Team:** the public members of the organization plus the logins listed in
  `team.json`. Members whose membership is private appear only through
  `team.json`.

Each repository plate shows the name, a description, Stars | Forks | Watchers
and, when there is one, a version.

**Description**, in this order:

1. the text of a `<!-- site-description: ... -->` comment in the README, which
   GitHub does not show, or the text between `<!-- site-description -->` and
   `<!-- /site-description -->`, which GitHub shows;
2. otherwise the first prose paragraph of the README, skipping headings,
   badges, images, quotes, lists, tables, code and HTML;
3. otherwise the repository description on GitHub.

Markdown is reduced to plain text and shortened to 240 characters (130 in the
hero) at a sentence or word boundary. To set the text explicitly, add to the
README either of:

```markdown
<!-- site-description: One or two sentences, hidden on GitHub. -->

<!-- site-description -->
One or two sentences, also shown on GitHub.
<!-- /site-description -->
```

The hidden form suits a README written in another language than the site.

**Name:** the repository name, or the text of a `<!-- site-name: ... -->`
comment in the README when the public name of the project differs from it.

**Version**, in this order:

1. the tag of the newest published GitHub release whose tag contains a version
   number, marked as a pre-release when it is one;
2. otherwise, for a JavaScript or TypeScript repository whose `package.json`
   names a public npm package, the latest version on npm;
3. otherwise no version.

Local build and preview (a token raises the API rate limit; without one the
build may exceed it):

```bash
GITHUB_TOKEN=$(gh auth token) node scripts/build.mjs
python3 -m http.server 8000 --directory dist
```

`.github/workflows/pages.yml` builds the site on pull requests (as a
downloadable artifact) and publishes it to GitHub Pages on pushes to `main`,
every six hours and on manual runs, so new repositories, stars and releases
appear without a commit. A failed build publishes nothing, so the last good
version stays online. Scheduled and manual runs also re-enable the workflow,
because GitHub turns off schedules in public repositories after 60 days
without activity.

Other files:

- `assets/site.css`, `assets/site.js` — styles, the hero engineering grid and
  MicroMascot visitors
- `assets/mark.svg` — the Patternity mark; `favicon-32.png` and
  `apple-touch-icon.png` are rendered from it
- `assets/og-source.html` — source of the link preview image `assets/og.png`
- `assets/vendor/micromascot-0.2.0/` — `@patternity/micromascot` 0.2.0 from npm
  (MIT), copied unmodified

The visual design is based on [EngiScrolls](https://engiscrolls.dev/) by
[VittoriaRaww](https://www.figma.com/design/Y4uVnfgMULnkREWBObMOO0/EngiScrolls?node-id=0-1),
with a palette taken from the Patternity mark.

---

## License

Website source code is provided under the repository license,
unless stated otherwise.

Protocol specifications are licensed separately
in their respective repositories.

---

© Patternity
