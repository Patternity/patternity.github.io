// Reads the site markup of a project README. The rule is PROJECT_PAGES.md in the Patternity meta repository.
// Pure functions without network access; test/readme.test.mjs covers them.
export const DESCRIPTION_LIMIT = 240;
export const TAGLINE_LIMIT = 130;
export const TRACKS = { protocol: 'Protocol research', applied: 'Applied research', engineering: 'Engineering' };
const FIELDS = new Set(['name', 'tagline', 'description', 'status', 'track', 'image', 'links', 'landing', 'section']);
const RESERVED = new Set(['assets', 'index']);

export function plainText(markdown) {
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

export function shorten(text, limit = DESCRIPTION_LIMIT) {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (sentence >= limit * .5) return cut.slice(0, sentence + 1);
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:\s]+$/, '') + '…';
}

// Blanks code without moving anything, so that markup shown as an example is not read as markup.
function maskCode(markdown) {
  const blank = text => text.replace(/[^\n]/g, ' ');
  return markdown
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1[`~]*[ \t]*$/gm, blank)
    .replace(/`[^`\n]+`/g, blank);
}

// The first prose paragraph, skipping headings, badges, images, quotes, lists, tables, code and HTML.
function firstParagraph(markdown) {
  const body = markdown.replace(/<!--[\s\S]*?-->/g, '').replace(/^(```|~~~)[\s\S]*?^\1/gm, '');
  for (const block of body.split(/\n\s*\n/)) {
    const text = block.trim();
    const lines = text.split('\n');
    if (!text || /^(#|>|\||[-*+]\s|\d+[.)]\s|<|!\[|\[!\[|-{3,}|={3,}|\*{3,}|_{3,})/.test(text) ||
      (lines.length > 1 && /^(=+|-+)\s*$/.test(lines[1]))) continue;
    const plain = plainText(text);
    if (plain.length >= 30) return plain;
  }
  return '';
}

// Finds every marker: <!-- site-key: value --> and <!-- site-key --> ... <!-- /site-key -->.
// A section keeps its title after the colon: one line opens a visible section, further lines make a hidden one.
function markers(markdown, problems) {
  const masked = maskCode(markdown);
  const found = [];
  const pattern = /<!--\s*(\/?)site-([a-z-]+)\s*(:?)([\s\S]*?)-->/gi;
  let match;
  while ((match = pattern.exec(masked))) {
    const [whole, closing, rawKey, colon, rest] = match;
    const key = rawKey.toLowerCase();
    if (!FIELDS.has(key)) { problems.push(`unknown marker site-${key}`); continue; }
    if (closing) { problems.push(`<!-- /site-${key} --> has no opening marker`); continue; }
    const restStart = match.index + whole.length - 3 - rest.length;
    const value = markdown.slice(restStart, restStart + rest.length).trim();
    if (colon && (key !== 'section' || value.includes('\n'))) {
      if (key === 'section') {
        const line = value.indexOf('\n');
        found.push({ key, title: value.slice(0, line).trim(), value: value.slice(line + 1).trim() });
      } else found.push({ key, value });
      continue;
    }
    const start = match.index + whole.length;
    const end = new RegExp(`<!--\\s*/site-${key}\\s*-->`, 'i').exec(masked.slice(start));
    const next = new RegExp(`<!--\\s*site-${key}\\b`, 'i').exec(masked.slice(start));
    if (!end || (next && next.index < end.index)) { problems.push(`<!-- site-${key} --> is not closed`); continue; }
    found.push({ key, title: colon ? value : '', value: markdown.slice(start, start + end.index).trim() });
    pattern.lastIndex = start + end.index + end[0].length;
  }
  return found;
}

const linkTarget = url => /^(https:\/\/|mailto:)/i.test(url) || !/^([a-z][a-z\d+.-]*:|\/\/)/i.test(url);

export function parseReadme(source) {
  const markdown = (source ?? '').replace(/\r/g, '');
  const problems = [];
  const project = { name: '', tagline: '', description: '', status: '', track: '', image: undefined, links: [], landing: '', sections: [], problems };
  const seen = new Set();
  for (const { key, title, value } of markers(markdown, problems)) {
    if (key === 'section') {
      // Without a title in the marker, the first heading of the section is the title.
      const heading = /^\s*#{1,6}\s+(.+?)\s*#*\s*(?:\n|$)/.exec(value);
      const headingText = heading ? plainText(heading[1]) : '';
      const name = plainText(title) || headingText;
      const body = heading && headingText === name ? value.slice(heading[0].length).trim() : value;
      if (!name || !body) problems.push('a site-section needs a title and content');
      else project.sections.push({ title: name, markdown: body });
      continue;
    }
    if (seen.has(key)) { problems.push(`site-${key} is set more than once, the first one is used`); continue; }
    seen.add(key);
    if (key === 'links') {
      for (const [, label, url] of value.matchAll(/(?<!!)\[([^\]]+)\]\(([^)\s]+)\)/g)) {
        if (linkTarget(url)) project.links.push({ label: plainText(label), url });
        else problems.push(`site-links: unsupported address ${url}`);
      }
      if (!project.links.length) problems.push('site-links has no [label](address) links');
    } else if (key === 'image') {
      const image = /!\[([^\]]*)\]\(([^)\s]+)\)/.exec(value);
      if (image && image[1].trim() && linkTarget(image[2]) && !/^mailto:/i.test(image[2])) project.image = { alt: image[1].trim(), url: image[2] };
      else problems.push('site-image must be ![description](address)');
    } else if (key === 'track') {
      if (Object.hasOwn(TRACKS, value.toLowerCase())) project.track = value.toLowerCase();
      else problems.push(`site-track must be one of: ${Object.keys(TRACKS).join(', ')}`);
    } else if (key === 'landing') {
      if (/^[a-z0-9]+(-[a-z0-9]+)*$/.test(value) && !RESERVED.has(value)) project.landing = value;
      else problems.push(`site-landing "${value}" must be lowercase letters, digits and hyphens, and not a reserved address`);
    } else {
      project[key] = plainText(value);
    }
  }
  for (const [key, limit] of [['tagline', TAGLINE_LIMIT], ['description', DESCRIPTION_LIMIT]]) {
    if (project[key].length > limit) problems.push(`site-${key} is longer than ${limit} characters and is shortened`);
    project[key] = shorten(project[key], limit);
  }
  project.description ||= shorten(firstParagraph(markdown));
  if (project.landing && !project.sections.length) {
    problems.push('site-landing needs at least one site-section, the page is not built');
    project.landing = '';
  }
  return project;
}

// An address from a README as an absolute one: files open on GitHub, images load from raw.githubusercontent.com.
export function resolveUrl(url, { org, name, branch }, { image = false } = {}) {
  if (/^[a-z][a-z\d+.-]*:/i.test(url)) return url;
  const repository = `https://github.com/${org}/${name}`;
  if (url.startsWith('#')) return repository + url;
  const base = image ? `https://raw.githubusercontent.com/${org}/${name}/${branch}/` : `${repository}/blob/${branch}/`;
  const resolved = new URL(url.replace(/^\/+/, ''), base).href;
  return resolved.startsWith(base) ? resolved : repository;
}

// Adapts HTML from the GitHub Markdown API (already sanitized there) to a landing section under an h2.
export function adaptHtml(html, repository) {
  // A diagram arrives as a viewer that works only on github.com; its source is kept as a code block.
  html = html.replace(/<section class="js-render-needs-enrichment[\s\S]*?<\/section>/g, viewer => /<pre\b[\s\S]*?<\/pre>/.exec(viewer)?.[0] ?? '');
  const levels = [...html.matchAll(/<h([1-6])\b/g)].map(match => Number(match[1]));
  const shift = levels.length ? 3 - Math.min(...levels) : 0;
  return html
    .replace(/<(\/?)h([1-6])\b/g, (_, slash, level) => `<${slash}h${Math.min(6, Number(level) + shift)}`)
    .replace(/<\/?markdown-accessiblity-table>/g, '')
    .replace(/<table\b/g, '<div class="table-scroll" tabindex="0"><table').replace(/<\/table>/g, '</table></div>')
    .replace(/<img\b/g, '<img loading="lazy"')
    .replace(/(<img\b[^>]*?\ssrc=")([^"]*)"/g, (_, start, url) => `${start}${resolveUrl(url, repository, { image: true })}"`)
    .replace(/(<a\b[^>]*?\shref=")([^"]*)"/g, (_, start, url) => `${start}${resolveUrl(url, repository)}"`);
}

// Why a landing address cannot be used, or an empty string. GitHub Pages of a repository with the same name
// is served at that address instead of the landing page.
export function landingConflict(slug, repositories, taken) {
  if (taken.has(slug)) return `site-landing "${slug}" is already used by ${taken.get(slug)}`;
  const pages = repositories.find(repository => repository.has_pages && repository.name.toLowerCase() === slug);
  return pages ? `site-landing "${slug}" is occupied by the GitHub Pages site of ${pages.name}` : '';
}
