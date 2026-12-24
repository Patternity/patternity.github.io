import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adaptHtml, landingConflict, parseReadme, resolveUrl } from '../scripts/readme.mjs';

const repository = { org: 'Patternity', name: 'demo', branch: 'main' };

test('an unmarked README gives its first paragraph and no landing page', () => {
  const project = parseReadme('# Demo\n\n[![CI](a)](b)\n\nA first paragraph that is long enough to use.\n');
  assert.equal(project.description, 'A first paragraph that is long enough to use.');
  assert.equal(project.landing, '');
  assert.deepEqual(project.problems, []);
});

test('reads every field in the hidden and the visible form', () => {
  const project = parseReadme(`<!-- site-name: Demo -->
<!-- site-tagline: One line. -->
<!-- site-status: Draft v1 -->
<!-- site-track: protocol -->
<!-- site-landing: demo -->
<!-- site-image: ![A screen](docs/a.png) -->
<!-- site-links: [Spec](SPEC.md) [Site](https://example.com/) -->
<!-- site-description -->
Text with **bold** and \`code\`.
<!-- /site-description -->
<!-- site-section -->
## How it works
Body.
<!-- /site-section -->
<!-- site-section: Own title -->
## Kept heading
More.
<!-- /site-section -->
<!-- site-section: Hidden
Only on the *site*.
-->`);
  assert.deepEqual(project.problems, []);
  assert.equal(project.name, 'Demo');
  assert.equal(project.description, 'Text with bold and code.');
  assert.deepEqual(project.image, { alt: 'A screen', url: 'docs/a.png' });
  assert.deepEqual(project.links, [{ label: 'Spec', url: 'SPEC.md' }, { label: 'Site', url: 'https://example.com/' }]);
  assert.deepEqual(project.sections, [
    { title: 'How it works', markdown: 'Body.' },
    { title: 'Own title', markdown: '## Kept heading\nMore.' },
    { title: 'Hidden', markdown: 'Only on the *site*.' },
  ]);
});

test('markup shown as code is ignored, code inside a section is kept', () => {
  const project = parseReadme('````markdown\n```\n<!-- site-name: Wrong -->\n```\n````\n`<!-- site-status: Wrong -->`\n<!-- site-section: Run -->\n```sh\nmake\n```\n<!-- /site-section -->');
  assert.equal(project.name, '');
  assert.equal(project.status, '');
  assert.equal(project.sections[0].markdown, '```sh\nmake\n```');
});

test('mistakes are reported and do not throw', () => {
  const project = parseReadme('<!-- site-nmae: X -->\n<!-- site-track: other -->\n<!-- site-landing: Bad Slug -->\n<!-- site-links: [x](javascript:alert) -->\n<!-- site-section: Open -->\ntext');
  assert.equal(project.problems.length, 6);
  assert.equal(project.landing, '');
  assert.deepEqual(project.links, []);
});

test('an unclosed section does not swallow the next one', () => {
  const project = parseReadme('<!-- site-section: A -->\na\n<!-- site-section: B -->\nb\n<!-- /site-section -->');
  assert.deepEqual(project.sections, [{ title: 'B', markdown: 'b' }]);
  assert.equal(project.problems.length, 1);
});

test('a landing page needs a section', () => {
  const project = parseReadme('<!-- site-landing: demo -->');
  assert.equal(project.landing, '');
  assert.equal(project.problems.length, 1);
});

test('addresses are resolved against the repository', () => {
  assert.equal(resolveUrl('docs/a.md', repository), 'https://github.com/Patternity/demo/blob/main/docs/a.md');
  assert.equal(resolveUrl('./a.png', repository, { image: true }), 'https://raw.githubusercontent.com/Patternity/demo/main/a.png');
  assert.equal(resolveUrl('#run', repository), 'https://github.com/Patternity/demo#run');
  assert.equal(resolveUrl('../../../../x', repository), 'https://github.com/Patternity/demo');
  assert.equal(resolveUrl('https://example.com/', repository), 'https://example.com/');
});

test('section HTML is placed under the section heading', () => {
  const html = adaptHtml('<h2 dir="auto">A</h2><h3>B</h3><img src="a.png" alt=""><table></table>', repository);
  assert.match(html, /<h3 dir="auto">A<\/h3><h4>B<\/h4>/);
  assert.match(html, /src="https:\/\/raw\.githubusercontent\.com\/Patternity\/demo\/main\/a\.png"/);
  assert.match(html, /<div class="table-scroll" tabindex="0"><table><\/table><\/div>/);
});

test('a diagram viewer is reduced to its source', () => {
  const html = adaptHtml('<p>a</p><section class="js-render-needs-enrichment x"><div><pre lang="mermaid">A</pre></div><span>Loading</span></section><p>b</p>', repository);
  assert.equal(html, '<p>a</p><pre lang="mermaid">A</pre><p>b</p>');
});

test('a landing address must be free', () => {
  const repositories = [{ name: 'MicroMascot', has_pages: true }, { name: 'demo', has_pages: false }];
  assert.match(landingConflict('micromascot', repositories, new Map()), /GitHub Pages/);
  assert.match(landingConflict('demo', repositories, new Map([['demo', 'other']])), /already used/);
  assert.equal(landingConflict('demo', repositories, new Map()), '');
});
