// Hero motion in the EngiScrolls manner: an engineering grid that follows the mouse and keeps
// drifting after it leaves, and an occasional MicroMascot visitor.
import {
  MascotEngine, buttonHideout, headingEdge, headingVisitor, peekaboo, runner, retreat, dissolve, dive, pop,
} from './vendor/micromascot-0.2.0/index.js';

const hero = document.querySelector('.hero');

const FOLLOW_MS = 60;
// Slower at first, so the grid does not jump to a mouse that has just come in.
const ENTER_MS = 200;
const ENTER_FADE_MS = 160;
// The fastest glide after the mouse has left, in pixels a millisecond.
const MAX_GLIDE = .04;
// The grid repeats every 128px.
const CELL = 128;
const wrap = value => ((value % CELL) + CELL) % CELL;
const limit = value => Math.min(Math.max(value, -MAX_GLIDE), MAX_GLIDE);

// Engineering grid, ported from EngiScrolls useEngineeringGrid (same easing and drift constants).
function engineeringGrid(surface) {
  const motion = matchMedia('(prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)');
  const g = { frame: 0, previous: 0, x: 0, y: 0, tx: 0, ty: 0, gx: 0, gy: 0, dx: 0, dy: 0, driftX: 0, driftY: 0, followX: 0, followY: 0, drifting: false, inside: 0, pointer: null };
  let layer;
  let lines;

  // The moving grid is a layer of its own: a transform repaints nothing, a background position
  // repaints the whole block on every frame. The style sheet draws the still grid without it.
  function raise() {
    if (layer) return;
    layer = document.createElement('span');
    layer.className = 'grid-layer';
    layer.setAttribute('aria-hidden', 'true');
    lines = document.createElement('i');
    layer.append(lines);
    surface.append(layer);
    surface.dataset.gridLayer = '';
  }

  function animate(time) {
    g.frame = 0;
    const elapsed = g.previous ? Math.min(time - g.previous, 50) : 16;
    g.inside += elapsed;
    const followTime = FOLLOW_MS + ENTER_MS * Math.exp(-g.inside / ENTER_FADE_MS);
    const driftTime = 480;
    const easing = 1 - Math.exp(-elapsed / followTime);
    const driftEasing = 1 - Math.exp(-elapsed / driftTime);
    const cruiseX = g.drifting ? g.dx * .006 : 0;
    const cruiseY = g.drifting ? g.dy * .006 : 0;
    // Integrate the easing curve so the first drift frame starts at the exit velocity.
    const distanceX = cruiseX * elapsed + (g.driftX - cruiseX) * driftTime * driftEasing;
    const distanceY = cruiseY * elapsed + (g.driftY - cruiseY) * driftTime * driftEasing;
    // The grid repeats every 128px, so wrapping is visually continuous.
    g.gx = (g.gx + distanceX) % 128;
    g.gy = (g.gy + distanceY) % 128;
    g.driftX += (cruiseX - g.driftX) * driftEasing;
    g.driftY += (cruiseY - g.driftY) * driftEasing;
    g.x += (g.tx - g.x) * easing;
    g.y += (g.ty - g.y) * easing;
    const moving = Math.abs(g.tx - g.x) > .05 || Math.abs(g.ty - g.y) > .05;
    if (!moving) { g.x = g.tx; g.y = g.ty; }
    g.followX = (g.tx - g.x) / followTime;
    g.followY = (g.ty - g.y) / followTime;
    surface.style.setProperty('--hero-x', g.x + 'px');
    surface.style.setProperty('--hero-y', g.y + 'px');
    if (lines) lines.style.transform = `translate3d(${wrap(g.gx + g.x)}px, ${wrap(g.gy + g.y)}px, 0)`;
    const active = moving || g.drifting || Math.hypot(g.driftX, g.driftY) > .0001;
    g.previous = active ? time : 0;
    if (active) g.frame = requestAnimationFrame(animate);
  }

  surface.addEventListener('pointermove', event => {
    if (!motion.matches || event.pointerType !== 'mouse') return;
    raise();
    if (g.pointer) {
      const mx = event.clientX - g.pointer.x;
      const my = event.clientY - g.pointer.y;
      const distance = Math.hypot(mx, my);
      if (distance >= 2) { g.dx = mx / distance; g.dy = my / distance; }
    } else {
      g.inside = 0;
    }
    g.pointer = { x: event.clientX, y: event.clientY };
    g.drifting = false;
    const bounds = surface.getBoundingClientRect();
    g.tx = ((event.clientX - bounds.left) / bounds.width - .5) * 36;
    g.ty = ((event.clientY - bounds.top) / bounds.height - .5) * 24;
    if (!g.frame) g.frame = requestAnimationFrame(animate);
  }, { passive: true });

  surface.addEventListener('pointerleave', () => {
    if (!motion.matches) return;
    g.pointer = null;
    g.driftX = limit(g.driftX + g.followX);
    g.driftY = limit(g.driftY + g.followY);
    g.followX = g.followY = 0;
    g.drifting = g.dx !== 0 || g.dy !== 0;
    g.tx = g.x;
    g.ty = g.y;
    if (!g.frame && (g.drifting || g.driftX || g.driftY)) g.frame = requestAnimationFrame(animate);
  });

  motion.addEventListener('change', () => {
    cancelAnimationFrame(g.frame);
    Object.assign(g, { frame: 0, previous: 0, x: 0, y: 0, tx: 0, ty: 0, gx: 0, gy: 0, dx: 0, dy: 0, driftX: 0, driftY: 0, followX: 0, followY: 0, drifting: false, pointer: null });
    layer?.remove();
    layer = lines = undefined;
    delete surface.dataset.gridLayer;
    for (const property of ['--hero-x', '--hero-y']) surface.style.removeProperty(property);
  });
}

// The EngiScrolls microbot, drawn in a light stroke for the night band.
const SVG = 'http://www.w3.org/2000/svg';
const STROKE = '#d4d7ff';
const microbot = {
  width: 15, height: 15,
  poses: {
    run: { keyframes: [{ translate: '0 0' }, { translate: '0 -1px' }, { translate: '0 0' }], timing: { duration: 190, iterations: Infinity } },
    walk: { keyframes: [{ rotate: '-4deg' }, { rotate: '4deg' }, { rotate: '-4deg' }], timing: { duration: 260, iterations: Infinity } },
    wave: { selector: '.visitor-arm', keyframes: [{ transform: 'rotate(0)' }, { transform: 'rotate(-95deg)' }, { transform: 'rotate(0)' }], timing: { duration: 350, iterations: 2 } },
  },
  render(document) {
    const figure = document.createElementNS(SVG, 'svg');
    for (const [name, value] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: STROKE, 'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) {
      figure.setAttribute(name, value);
    }
    const append = (tag, attributes) => {
      const element = document.createElementNS(SVG, tag);
      for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
      figure.append(element);
      return element;
    };
    append('rect', { x: '4', y: '7', width: '16', height: '13', rx: '3' });
    append('path', { d: 'M12 7V3M2 12v4M9 16h6M6.25 20v3m11.5-3v3' });
    append('path', { d: 'M22 12v4', class: 'visitor-arm' }).style.transformOrigin = '20px 14px';
    append('path', { d: 'M9 12h.01m5.99 0h.01', 'stroke-width': '2.6' });
    return figure;
  },
};

// Walks in, waves and either walks on or leaves with an exit.
function stroll() {
  return {
    habitats: ['horizontal-path'],
    async run({ area, size, move, pose, wait, exit }) {
      const y = area.height - size.height;
      const stop = Math.round(area.width * (.3 + Math.random() * .4));
      pose('walk');
      await move([{ x: -size.width, y }, { x: stop, y }], { duration: (stop + size.width) * 9, facing: 'right' });
      pose('wave');
      await wait(700);
      if (Math.random() < .5) {
        await exit();
        return;
      }
      pose('walk');
      await move([{ x: stop, y }, { x: area.width, y }], { duration: (area.width - stop) * 9, facing: 'right' });
    },
  };
}

function microbots(root) {
  const rail = root.querySelector('[data-microbot-site="stack-rail"]');
  const edge = root.querySelector('[data-microbot-site="hero-edge"]');
  const title = root.querySelector('[data-microbot-site="hero-heading"]');
  const leadIn = root.querySelector('.hero-text .eyebrow');
  const tint = () => '#a5adff';
  const engine = new MascotEngine({ spawnInterval: [12000, 36000], maxActiveEvents: 1, pointerRadius: 28, scroll: 'follow' });
  engine.registerMascot('microbot', microbot);
  for (const [id, exit] of Object.entries({ retreat: retreat(), dissolve: dissolve({ color: tint }), dive: dive({ color: tint }), pop: pop({ color: tint }) })) {
    engine.registerExit(id, exit);
  }
  engine.registerBehavior('run', runner({ duration: 1850 }));
  engine.registerBehavior('run-left', runner({ direction: 'left', duration: 1850 }));
  engine.registerBehavior('stroll', stroll());
  engine.registerBehavior('peek', peekaboo({ hold: 650 }));
  engine.registerBehavior('visit', headingVisitor({ hold: 520 }));
  if (rail) engine.registerHabitat({ id: 'stack-rail', element: rail, type: 'horizontal-path', behaviors: ['run', 'run-left', 'stroll'] });
  if (edge) engine.registerHabitat({
    id: 'hero-edge', element: edge, type: 'button-hideout', behaviors: ['peek'],
    geometry(anchor, size) {
      const area = buttonHideout(anchor, size);
      return area && area.left + area.width <= root.getBoundingClientRect().right ? area : undefined;
    },
  });
  if (title && leadIn) engine.registerHabitat({
    id: 'hero-heading', element: title, type: 'heading', behaviors: ['visit'],
    geometry(anchor, size) {
      const area = headingEdge(anchor, size);
      if (!area) return;
      const text = document.createRange();
      text.selectNodeContents(leadIn);
      const left = Math.max(anchor.left, text.getBoundingClientRect().right + 10);
      const width = Math.min(115, anchor.right - left);
      return width >= size.width * 4 ? { ...area, left, width } : undefined;
    },
  });
  engine.start();
  addEventListener('pagehide', event => { if (!event.persisted) engine.destroy(); });
}

// The team strip scrolls as a carousel only when the people do not fit; clones keep the loop seamless.
function teamCarousel(marquee) {
  const list = marquee.querySelector('.people');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let clones = [];
  function update() {
    for (const clone of clones) clone.remove();
    clones = [];
    marquee.classList.remove('is-moving');
    const overflowing = list.scrollWidth > marquee.clientWidth + 1;
    marquee.classList.toggle('is-overflowing', overflowing);
    if (!overflowing || reduced.matches) return;
    const gap = parseFloat(getComputedStyle(list).columnGap) || 0;
    const width = list.scrollWidth + gap;
    for (const item of [...list.children]) {
      const clone = item.cloneNode(true);
      clone.setAttribute('aria-hidden', 'true');
      clone.querySelector('a')?.setAttribute('tabindex', '-1');
      list.append(clone);
      clones.push(clone);
    }
    marquee.style.setProperty('--marquee-duration', Math.max(12, width / 40) + 's');
    marquee.classList.add('is-moving');
  }
  new ResizeObserver(update).observe(marquee);
  reduced.addEventListener('change', update);
}

if (hero) {
  engineeringGrid(hero);
  microbots(hero);
}
const marquee = document.querySelector('.team-strip .marquee');
if (marquee) teamCarousel(marquee);
