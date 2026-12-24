// Builds the site into dist/ from the public repositories and the team of the Patternity organization.
// Usage: GITHUB_TOKEN=... node scripts/build.mjs   (the token only raises the API rate limit)
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ORG = 'Patternity';
// The organization profile repository and this website are not listed.
const EXCLUDED = new Set(['.github', 'patternity.github.io']);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;

async function api(route, { raw = false, optional = false } = {}) {
  const results = [];
  let url = `https://api.github.com${route}`;
  while (url) {
    const response = await fetch(url, {
      headers: {
        accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28', 'user-agent': 'patternity-site-build',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
    });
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

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const date = iso => new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const external = 'target="_blank" rel="noopener noreferrer"';
const safeUrl = url => /^https:\/\//.test(url ?? '') ? url : '';

// The card description, chosen the same way for every repository:
// 1. the text of a <!-- site-description: ... --> comment in the README (invisible on GitHub), or the text
//    between <!-- site-description --> and <!-- /site-description --> (shown on GitHub);
// 2. otherwise the first prose paragraph of the README, skipping headings, badges, images, quotes,
//    lists, tables, code and HTML;
// 3. otherwise the repository description on GitHub.
// Markdown is reduced to plain text and shortened to SUMMARY_LIMIT characters at a sentence or word boundary
// (HERO_LIMIT in the hero plates).
const SUMMARY_LIMIT = 240;
const HERO_LIMIT = 130;

function plainText(markdown) {
  return markdown
    .replace(/\s+/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_]([^*_]+)[*_](?=[^\w*]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function shorten(text, limit = SUMMARY_LIMIT) {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (sentence >= limit * .5) return cut.slice(0, sentence + 1);
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:\s]+$/, '') + '…';
}

export function readmeSummary(markdown) {
  if (!markdown) return '';
  const hidden = /<!--\s*site-description:\s*([\s\S]*?)-->/i.exec(markdown);
  if (hidden) return shorten(plainText(hidden[1]));
  const marked = /<!--\s*site-description\s*-->([\s\S]*?)<!--\s*\/site-description\s*-->/i.exec(markdown);
  if (marked) return shorten(plainText(marked[1]));
  const body = markdown.replace(/\r/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/^(```|~~~)[\s\S]*?^\1/gm, '');
  for (const block of body.split(/\n\s*\n/)) {
    const text = block.trim();
    const lines = text.split('\n');
    if (!text || /^(#|>|\||[-*+]\s|\d+[.)]\s|<|!\[|\[!\[|-{3,}|={3,}|\*{3,}|_{3,})/.test(text) ||
      (lines.length > 1 && /^(=+|-+)\s*$/.test(lines[1]))) continue;
    const plain = plainText(text);
    if (plain.length >= 30) return shorten(plain);
  }
  return '';
}

// The displayed name: the text of a <!-- site-name: ... --> comment in the README, for a project whose public
// name differs from its repository name; otherwise the repository name.
export function readmeName(markdown) {
  const found = /<!--\s*site-name:\s*([\s\S]*?)-->/i.exec(markdown ?? '');
  return found ? plainText(found[1]) : '';
}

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

function heroRepository(repository, label) {
  return `            <a class="glass layer" href="${escape(repository.html_url)}" ${external}>
              <span class="label">${escape(label)}</span>
              <strong>${escape(repository.title)}</strong>
              <span class="summary">${escape(shorten(repository.summary, HERO_LIMIT))}</span>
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

function repositoryCard(repository) {
  return `            <a class="glass protocol repository" href="${escape(repository.html_url)}" ${external}>
              <h3>${escape(repository.title)}</h3>
              <p class="summary">${escape(repository.summary)}</p>
              ${stats(repository)}
              ${versionLine(repository)}
            </a>`;
}

const listed = (await api(`/orgs/${ORG}/repos?type=public&per_page=100`))
  .filter(repository => !repository.private && !repository.fork && !EXCLUDED.has(repository.name));
if (!listed.length) throw new Error('No public repositories found');
// Repository details carry the watcher count; the README carries the description.
const repositories = await Promise.all(listed.map(async repository => {
  const [details, readme] = await Promise.all([
    api(`/repos/${ORG}/${repository.name}`),
    api(`/repos/${ORG}/${repository.name}/readme`, { raw: true, optional: true }),
  ]);
  const summary = readmeSummary(readme) || shorten(plainText(details.description ?? '')) || 'No description yet.';
  return { ...details, title: readmeName(readme) || details.name, summary, version: await version(details) };
}));

const configured = JSON.parse(await readFile(path.join(root, 'team.json'), 'utf8')).members ?? [];
const publicMembers = (await api(`/orgs/${ORG}/public_members?per_page=100`)).map(member => member.login);
const logins = [...new Set([...publicMembers, ...configured])];
const team = (await Promise.all(logins.map(login => api(`/users/${encodeURIComponent(login)}`))))
  .sort((a, b) => a.login.localeCompare(b.login, 'en', { sensitivity: 'base' }));

const ranked = [...repositories].sort(byStars);
const newest = [...repositories].sort(byCreation)[0];
const starred = ranked.find(repository => repository !== newest) ?? ranked[0];

const heroCards = [
  heroRepository(newest, `Newest · created ${date(newest.created_at)}`),
  heroRepository(starred, `Most starred · ★ ${starred.stargazers_count}`),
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
  repo_cards: ranked.map(repositoryCard).join('\n'),
  repo_count: String(repositories.length),
  generated: escape(date(new Date().toISOString())),
};
const template = await readFile(path.join(root, 'src/index.html'), 'utf8');
const page = template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
  if (!(key in values)) throw new Error(`No value for ${match}`);
  return values[key];
});

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(root, 'assets'), path.join(out, 'assets'), { recursive: true });
await writeFile(path.join(out, 'index.html'), page);
await writeFile(path.join(out, '.nojekyll'), '');
console.log(`dist/index.html: ${repositories.length} repositories, newest ${newest.name}, most starred ${starred.name}, team ${team.map(person => person.login).join(', ')}`);
