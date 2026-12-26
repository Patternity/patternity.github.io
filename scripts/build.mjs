// Builds the site into dist/ from the public repositories and the team of the Patternity organization.
// Usage: GITHUB_TOKEN=... node scripts/build.mjs [--readme REPOSITORY=PATH ...]
// The token only raises the API rate limit. --readme previews a local README instead of the published one.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TAGLINE_LIMIT, TRACKS, adaptHtml, landingConflict, parseReadme, plainText, resolveUrl, shorten } from './readme.mjs';

const ORG = 'Patternity';
const SITE = 'https://patternity.dev/';
// The organization profile repository and this website are not listed.
const EXCLUDED = new Set(['.github', 'patternity.github.io']);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;

const localReadmes = new Map();
for (let i = 2; i < process.argv.length; i += 2) {
  const [, name, file] = /^([^=]+)=(.+)$/.exec(process.argv[i + 1] ?? '') ?? [];
  if (process.argv[i] !== '--readme' || !file) throw new Error('Usage: node scripts/build.mjs [--readme REPOSITORY=PATH ...]');
  localReadmes.set(name, await readFile(file, 'utf8'));
}

const headers = accept => ({
  accept, 'x-github-api-version': '2022-11-28', 'user-agent': 'patternity-site-build',
  ...(token ? { authorization: `Bearer ${token}` } : {}),
});

async function api(route, { raw = false, optional = false } = {}) {
  const results = [];
  let url = `https://api.github.com${route}`;
  while (url) {
    const response = await fetch(url, { headers: headers(raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json') });
    if (optional && response.status === 404) return undefined;
    if (!response.ok) throw new Error(`GitHub API ${response.status} for ${route}: ${await response.text()}`);
    if (raw) return response.text();
    const body = await response.json();
    if (!Array.isArray(body)) return body;
    results.push(...body);
    url = /<([^>]+)>;\s*rel="next"/.exec(response.headers.get('link') ?? '')?.[1];
  }
  return results;
}

// Markdown to sanitized HTML, rendered by GitHub. The gfm mode is for comments: it breaks every line.
async function renderMarkdown(text, repository) {
  const response = await fetch('https://api.github.com/markdown', {
    method: 'POST', headers: { ...headers('application/vnd.github+json'), 'content-type': 'application/json' },
    body: JSON.stringify({ text, mode: 'markdown' }),
  });
  if (!response.ok) throw new Error(`GitHub API ${response.status} for /markdown: ${await response.text()}`);
  return adaptHtml(await response.text(), location(repository));
}

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const date = iso => new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const external = 'target="_blank" rel="noopener noreferrer"';
const safeUrl = url => /^https:\/\//.test(url ?? '') ? url : '';
const location = repository => ({ org: ORG, name: repository.name, branch: repository.default_branch });
// A mistake in one README must not stop the whole site: it is reported, and only that marker is left out.
const warn = (repository, problem) => console.log(`${process.env.GITHUB_ACTIONS ? '::warning::' : 'Warning: '}${repository.name} README: ${problem}`);

// The version line, also the same for every repository:
// 1. the tag of the newest published GitHub release whose tag contains a version number, marked when it is a
//    pre-release;
// 2. otherwise, for a JavaScript or TypeScript repository whose package.json names a public npm package,
//    the latest version on npm;
// 3. otherwise no version line.
async function version(repository) {
  const releases = await api(`/repos/${ORG}/${repository.name}/releases?per_page=10`, { optional: true }) ?? [];
  const release = releases.find(item => !item.draft && /\d/.test(item.tag_name));
  if (release) return { label: release.tag_name, note: release.prerelease ? 'pre-release' : 'release', url: release.html_url };
  if (!['JavaScript', 'TypeScript'].includes(repository.language)) return undefined;
  const manifest = await api(`/repos/${ORG}/${repository.name}/contents/package.json`, { raw: true, optional: true });
  let name;
  try { ({ name } = manifest ? JSON.parse(manifest) : {}); } catch { return undefined; }
  if (!name || JSON.parse(manifest).private) return undefined;
  const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2f')}`, { headers: { accept: 'application/json' } });
  if (!response.ok) return undefined;
  const latest = (await response.json())['dist-tags']?.latest;
  return latest ? { label: latest, note: 'npm', url: `https://www.npmjs.com/package/${name}` } : undefined;
}

// By stars, then by the most recent push.
const byStars = (a, b) => b.stargazers_count - a.stargazers_count || Date.parse(b.pushed_at) - Date.parse(a.pushed_at);
const byCreation = (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at);

function stats(repository) {
  return `<dl class="stats">${[['Stars', repository.stargazers_count], ['Forks', repository.forks_count], ['Watchers', repository.subscribers_count]]
    .map(([name, value]) => {
      const count = Number(value) || 0;
      return `<div><dt>${count === 1 ? name.slice(0, -1) : name}</dt><dd>${count}</dd></div>`;
    }).join('')}</dl>`;
}

function versionLine(repository) {
  const found = repository.version;
  return found ? `<span class="version">Version ${escape(found.label)} <span>${escape(found.note)}</span></span>` : '';
}

const statusLine = repository => repository.project.status ? `<span class="status-mark">${escape(repository.project.status)}</span>` : '';
const landingPath = repository => repository.project.landing ? `${repository.project.landing}/` : '';
// The project's page: its own GitHub Pages site, else the landing page built here, else the repository.
const hasPage = repository => Boolean(repository.pagesUrl || repository.project.landing);
const mainLink = repository => !repository.pagesUrl && landingPath(repository)
  ? `href="${landingPath(repository)}"` : `href="${escape(repository.pagesUrl || repository.html_url)}" ${external}`;

// The address of the repository's own GitHub Pages site, after a redirect to a custom domain. Pages can also
// serve only data, so the address counts as a project page only when it opens as HTML.
async function pagesSite(repository) {
  if (!repository.has_pages) return '';
  try {
    const response = await fetch(`${SITE}${repository.name}/`, { method: 'HEAD', signal: AbortSignal.timeout(15000) });
    return response.ok && /^text\/html\b/.test(response.headers.get('content-type') ?? '') ? safeUrl(response.url) : '';
  } catch { return ''; }
}

// Mini card: name, tagline, status, numbers.
function miniCard(repository, label) {
  return `            <a class="glass layer" ${mainLink(repository)}>
              <span class="label">${escape(label)}</span>
              <strong>${escape(repository.title)}</strong>
              <span class="summary">${escape(repository.tagline)}</span>
              ${statusLine(repository)}
              ${stats(repository)}
              ${versionLine(repository)}
            </a>`;
}

// A horizontal strip under the hero; assets/site.js turns it into a fading carousel when it overflows.
function teamStrip(team) {
  const people = team.map(person => `            <li><a href="${escape(person.html_url)}" ${external}><img src="${escape(person.avatar_url)}&s=80" alt="" width="40" height="40" loading="lazy"><span><strong>${escape(person.name || person.login)}</strong><span>@${escape(person.login)}</span></span></a></li>`).join('\n');
  return `        <section class="glass team-strip" id="team" aria-labelledby="team-title">
          <h2 class="label" id="team-title">Team · ${escape(plural(team.length, 'member'))}</h2>
          <div class="marquee">
            <ul class="people">
${people}
            </ul>
          </div>
        </section>`;
}

function linkList(repository) {
  return repository.project.links.map(link => ({ label: link.label, url: resolveUrl(link.url, location(repository)) }));
}

// Large card: name, status, description, links, numbers, version. The name link covers the whole card.
function largeCard(repository) {
  const links = linkList(repository);
  if (hasPage(repository)) links.push({ label: 'GitHub', url: repository.html_url });
  return `            <article class="glass protocol repository">
              <h3><a class="cover" ${mainLink(repository)}>${escape(repository.title)}</a></h3>
              ${statusLine(repository)}
              <p class="summary">${escape(repository.summary)}</p>
              ${links.length ? `<p class="card-links">${links.map(link => `<a href="${escape(link.url)}" ${external}>${escape(link.label)}</a>`).join('')}</p>` : ''}
              ${stats(repository)}
              ${versionLine(repository)}
            </article>`;
}

// Landing page: the hero from the fields, then the README sections marked for the site.
async function landingValues(repository) {
  const { project } = repository;
  const image = project.image && resolveUrl(project.image.url, location(repository), { image: true });
  const links = linkList(repository);
  const sections = await Promise.all(project.sections.map(async (section, index) => ({
    id: `section-${index + 1}`, title: section.title, html: await renderMarkdown(section.markdown, repository),
  })));
  return {
    title: escape(repository.title),
    description: escape(repository.summary),
    url: `${SITE}${landingPath(repository)}`,
    github: escape(repository.html_url),
    eyebrow: escape(['Patternity', TRACKS[project.track]].filter(Boolean).join(' · ')),
    hero_class: image ? '' : ' without-image',
    actions: [...links, { label: 'Repository', url: repository.html_url }]
      .map((link, index) => `            <a class="button ${index ? 'outline-light' : 'light'}" href="${escape(link.url)}" ${external}>${escape(link.label)} <span aria-hidden="true">↗</span></a>`).join('\n'),
    facts: `<p class="facts">${statusLine(repository)}${versionLine(repository)}</p>`,
    image: image ? `        <figure class="project-image"><img src="${escape(image)}" alt="${escape(project.image.alt)}"></figure>` : '',
    contents: sections.length > 1 ? `          <nav class="contents" aria-label="On this page"><ul>
${sections.map(section => `            <li><a href="#${section.id}">${escape(section.title)}</a></li>`).join('\n')}
          </ul></nav>` : '',
    sections: sections.map(section => `            <section id="${section.id}" aria-labelledby="${section.id}-title">
              <h2 id="${section.id}-title">${escape(section.title)}</h2>
              <div class="prose">${section.html}</div>
            </section>`).join('\n'),
  };
}

const everyRepository = (await api(`/orgs/${ORG}/repos?type=public&per_page=100`))
  .filter(repository => !repository.private);
const listed = everyRepository.filter(repository => !repository.fork && !EXCLUDED.has(repository.name));
for (const name of localReadmes.keys()) {
  if (!listed.some(repository => repository.name === name)) throw new Error(`--readme: no listed repository ${name}`);
}
if (!listed.length) throw new Error('No public repositories found');
// Repository details carry the watcher count; the README carries the description.
const repositories = await Promise.all(listed.map(async repository => {
  const [details, published] = await Promise.all([
    api(`/repos/${ORG}/${repository.name}`),
    localReadmes.has(repository.name) ? undefined : api(`/repos/${ORG}/${repository.name}/readme`, { raw: true, optional: true }),
  ]);
  const project = parseReadme(localReadmes.get(repository.name) ?? published);
  for (const problem of project.problems) warn(repository, problem);
  const summary = project.description || shorten(plainText(details.description ?? '')) || 'No description yet.';
  const tagline = project.tagline || shorten(summary, TAGLINE_LIMIT);
  return { ...details, project, title: project.name || details.name, summary, tagline, version: await version(details), pagesUrl: await pagesSite(details) };
}));

const addresses = new Map();
for (const repository of [...repositories].sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
  const { project } = repository;
  if (!project.landing) continue;
  const conflict = repository.pagesUrl ? `site-landing is not needed, ${repository.pagesUrl} is the project page`
    : landingConflict(project.landing, everyRepository, addresses);
  if (conflict) {
    warn(repository, `${conflict}, the page is not built`);
    project.landing = '';
  } else addresses.set(project.landing, repository.name);
}

const configured = JSON.parse(await readFile(path.join(root, 'team.json'), 'utf8')).members ?? [];
const publicMembers = (await api(`/orgs/${ORG}/public_members?per_page=100`)).map(member => member.login);
const logins = [...new Set([...publicMembers, ...configured])];
const team = (await Promise.all(logins.map(login => api(`/users/${encodeURIComponent(login)}`))))
  .sort((a, b) => a.login.localeCompare(b.login, 'en', { sensitivity: 'base' }));

const ranked = [...repositories].sort(byStars);
const newest = [...repositories].sort(byCreation)[0];
const starred = ranked.find(repository => repository !== newest) ?? ranked[0];

const heroCards = [
  miniCard(newest, `Newest · created ${date(newest.created_at)}`),
  miniCard(starred, `Most starred · ★ ${starred.stargazers_count}`),
].join('\n');

// Content hashes in asset URLs: browsers never pair new pages with cached old files, and messengers
// that cache link previews by URL pick up a changed preview image.
const assetVersion = async file => createHash('sha256').update(await readFile(path.join(root, 'assets', file))).digest('hex').slice(0, 10);

const values = {
  version_css: await assetVersion('site.css'),
  version_js: await assetVersion('site.js'),
  version_og: await assetVersion('og.png'),
  hero_cards: heroCards,
  team: teamStrip(team),
  repo_cards: ranked.map(largeCard).join('\n'),
  repo_count: String(repositories.length),
  generated: escape(date(new Date().toISOString())),
};
const render = (template, data) => template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
  if (!(key in data)) throw new Error(`No value for ${match}`);
  return data[key];
});
const page = render(await readFile(path.join(root, 'src/index.html'), 'utf8'), values);
const projectTemplate = await readFile(path.join(root, 'src/project.html'), 'utf8');
const landings = await Promise.all(ranked.filter(repository => repository.project.landing).map(async repository => ({
  slug: repository.project.landing, html: render(projectTemplate, { ...values, ...await landingValues(repository) }),
})));

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(root, 'assets'), path.join(out, 'assets'), { recursive: true });
// Folders under static/ are served as they are, for example temporary previews of other sites
if (existsSync(path.join(root, 'static'))) await cp(path.join(root, 'static'), out, { recursive: true });
await writeFile(path.join(out, 'index.html'), page);
for (const landing of landings) {
  await mkdir(path.join(out, landing.slug));
  await writeFile(path.join(out, landing.slug, 'index.html'), landing.html);
}
await writeFile(path.join(out, '.nojekyll'), '');
console.log(`dist/index.html: ${repositories.length} repositories, landing pages: ${landings.map(landing => `/${landing.slug}/`).join(', ') || 'none'}, own sites: ${repositories.filter(repository => repository.pagesUrl).map(repository => `${repository.name} ${repository.pagesUrl}`).join(', ') || 'none'}, newest ${newest.name}, most starred ${starred.name}, team ${team.map(person => person.login).join(', ')}`);
