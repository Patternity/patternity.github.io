# Patternity

Official website of the **Patternity** organization.

Patternity focuses on research and design of protocol-level systems
for behavioral consensus and off-chain verification.

The first published protocol by Patternity is **Proof-of-Game (PoG)**.

---

## Website

The site is publicly available at:

https://patternity.github.io/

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
- static content describing Patternity and PoG
- deployment configuration for GitHub Pages

It does NOT contain:
- protocol specifications
- SDKs or UE implementations
- smart contracts
- tokenomics or incentive mechanisms

---

## Development

The website is a static page with no build step:

- `index.html` — content and structure
- `assets/site.css` — styles
- `assets/site.js` — hero engineering grid and MicroMascot visitors
- `assets/mark.svg` — the Patternity mark; `favicon-32.png` and `apple-touch-icon.png` are rendered from it
- `assets/og-source.html` — source of the link preview image `assets/og.png`
- `assets/vendor/micromascot-0.2.0/` — `@patternity/micromascot` 0.2.0 from npm (MIT), copied unmodified

Local preview:

```bash
python3 -m http.server 8000
```

Then open <http://127.0.0.1:8000/>. GitHub Pages serves the `main` branch as is.

The visual design is based on [EngiScrolls](https://engiscrolls.dev/) by
[Ramona Bianchi](https://www.figma.com/design/Y4uVnfgMULnkREWBObMOO0/EngiScrolls?node-id=0-1),
with a palette taken from the Patternity mark.

---

## License

Website source code is provided under the repository license,
unless stated otherwise.

Protocol specifications are licensed separately
in their respective repositories.

---

© Patternity
