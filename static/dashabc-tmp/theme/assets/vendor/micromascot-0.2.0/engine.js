import { resolveHabitat, unchanged } from './geometry.js';
import { renderEvent } from './motion.js';
const DEFAULT_EXIT_ON = ['pointer', 'geometry', 'scroll', 'cancelled'];
// These end an event at once even when listed in `exitOn`: the engine is stopping, or motion is no longer allowed.
const IMMEDIATE = new Set(['stopped', 'paused', 'environment']);
export class MascotEngine {
    options;
    mascots = new Map();
    habitats = new Map();
    behaviors = new Map();
    exits = new Map();
    active = new Set();
    interval;
    limit;
    random;
    pointerRadius;
    follow;
    exitOn;
    maxExitDuration;
    running = false;
    paused = false;
    destroyed = false;
    timer;
    document;
    reduced;
    observer;
    mutations;
    pointer;
    lastScroll = -Infinity;
    scrollFrame;
    previous;
    previousExit;
    constructor(options = {}) {
        this.options = options;
        const [min, max] = options.spawnInterval ?? [30000, 180000];
        this.limit = options.maxActiveEvents ?? 1;
        this.pointerRadius = options.pointerRadius ?? 0;
        this.maxExitDuration = options.maxExitDuration ?? 1500;
        if (!Number.isFinite(min) || !Number.isFinite(max) || min < 16 || max < min || max > 2147483647 ||
            !Number.isSafeInteger(this.limit) || this.limit < 1 ||
            !Number.isFinite(this.pointerRadius) || this.pointerRadius < 0 ||
            (options.layerIndex !== undefined && !Number.isSafeInteger(options.layerIndex)) ||
            (options.scroll !== undefined && options.scroll !== 'cancel' && options.scroll !== 'follow') ||
            (options.exitOn !== undefined && (!Array.isArray(options.exitOn) || options.exitOn.some(reason => typeof reason !== 'string'))) ||
            !Number.isFinite(this.maxExitDuration) || this.maxExitDuration < 0 || this.maxExitDuration > 2147483647) {
            throw new RangeError('Invalid MicroMascot options');
        }
        this.interval = [min, max];
        this.random = options.random ?? Math.random;
        this.follow = options.scroll === 'follow';
        this.exitOn = new Set(options.exitOn ?? DEFAULT_EXIT_ON);
    }
    get state() {
        return {
            status: this.destroyed ? 'destroyed' : this.paused ? 'paused' : this.running ? 'running' : 'stopped',
            active: [...this.active].map(event => ({ ...event.candidate.selection })),
            scheduled: this.timer !== undefined,
            mascots: this.mascots.size, behaviors: this.behaviors.size, habitats: this.habitats.size, exits: this.exits.size,
        };
    }
    registerMascot(id, mascot) {
        if (![mascot.width, mascot.height, mascot.scale ?? 1].every(value => Number.isFinite(value) && value > 0) ||
            !Number.isFinite(mascot.width * (mascot.scale ?? 1)) || !Number.isFinite(mascot.height * (mascot.scale ?? 1))) {
            throw new RangeError('Invalid mascot dimensions');
        }
        this.register(this.mascots, id, mascot);
    }
    registerBehavior(id, behavior) {
        if (behavior.weight !== undefined && (!Number.isFinite(behavior.weight) || behavior.weight <= 0))
            throw new RangeError('Invalid behavior weight');
        this.register(this.behaviors, id, behavior);
    }
    registerExit(id, exit) {
        if (exit.weight !== undefined && (!Number.isFinite(exit.weight) || exit.weight <= 0))
            throw new RangeError('Invalid exit weight');
        this.register(this.exits, id, exit);
    }
    registerHabitat(habitat) {
        if (!habitat.geometry && !['horizontal-path', 'button-hideout', 'heading', 'decorative-region'].includes(habitat.type)) {
            throw new Error('Custom habitat types require a geometry resolver');
        }
        this.register(this.habitats, habitat.id, { ...habitat, behaviors: [...new Set(habitat.behaviors)] });
    }
    unregisterMascot(id) { return this.unregister(this.mascots, 'mascot', id); }
    unregisterBehavior(id) { return this.unregister(this.behaviors, 'behavior', id); }
    unregisterHabitat(id) { return this.unregister(this.habitats, 'habitat', id); }
    /** A running exit plays to the end; later exits no longer use this one. */
    unregisterExit(id) { return this.exits.delete(id); }
    start() {
        if (this.destroyed || this.running)
            return;
        this.attach();
        this.running = true;
        this.paused = false;
        this.schedule();
    }
    stop() {
        this.running = false;
        this.paused = false;
        this.clearTimer();
        this.cancelAll('stopped');
        this.detach();
    }
    pause() {
        if (this.destroyed || this.paused)
            return;
        this.paused = true;
        this.clearTimer();
        this.cancelAll('paused');
        this.detach();
    }
    resume() {
        if (this.destroyed || !this.paused)
            return;
        this.paused = false;
        if (this.running) {
            this.attach();
            this.schedule();
        }
    }
    destroy() {
        if (this.destroyed)
            return;
        this.stop();
        this.destroyed = true;
        this.mascots.clear();
        this.behaviors.clear();
        this.habitats.clear();
        this.exits.clear();
    }
    cancelAll(reason = 'cancelled') {
        for (const event of [...this.active])
            event.finish({ status: 'cancelled', reason });
    }
    trigger(request = {}) {
        if (this.destroyed || this.paused || this.active.size >= this.limit)
            return;
        this.attach();
        try {
            if (!this.eligibleEnvironment())
                return;
            const candidates = this.candidates(request);
            if (!candidates.length)
                return;
            const distinct = this.previous ? candidates.filter(({ selection }) => selection.habitat !== this.previous.habitat && selection.behavior !== this.previous.behavior) : [];
            const nonidentical = this.previous ? candidates.filter(({ selection }) => selection.habitat !== this.previous.habitat || selection.behavior !== this.previous.behavior) : [];
            const pool = distinct.length ? distinct : nonidentical.length ? nonidentical : candidates;
            const selected = this.weighted(pool, candidate => candidate.behavior.weight);
            return this.execute(selected);
        }
        catch (error) {
            this.report(error);
        }
        finally {
            if (!this.running && !this.active.size)
                this.detach();
        }
    }
    register(map, id, value) {
        if (this.destroyed)
            throw new Error('MicroMascot engine was destroyed');
        if (!id.trim() || map.has(id))
            throw new Error('Missing or duplicate registration ID');
        map.set(id, value);
    }
    unregister(map, kind, id) {
        const removed = map.delete(id);
        if (removed)
            for (const event of [...this.active]) {
                if (event.candidate.selection[kind] === id)
                    event.finish({ status: 'cancelled', reason: kind + '-removed' });
            }
        return removed;
    }
    weighted(pool, weight) {
        const maximum = pool.reduce((max, item) => Math.max(max, weight(item) ?? 1), 0);
        let ticket = this.sample() * pool.reduce((total, item) => total + (weight(item) ?? 1) / maximum, 0);
        return pool.find(item => (ticket -= (weight(item) ?? 1) / maximum) < 0) ?? pool.at(-1);
    }
    candidates(request) {
        const result = [];
        for (const [habitatId, habitat] of this.habitats) {
            if ((request.habitat && request.habitat !== habitatId) ||
                [...this.active].some(event => event.candidate.habitat.element === habitat.element))
                continue;
            for (const [mascotId, mascot] of this.mascots) {
                if (request.mascot && request.mascot !== mascotId)
                    continue;
                const scale = mascot.scale ?? 1;
                const size = { width: mascot.width * scale, height: mascot.height * scale };
                const bounds = resolveHabitat(habitat, size, this.document);
                if (!bounds || this.isNear(bounds, habitat))
                    continue;
                for (const behaviorId of habitat.behaviors) {
                    if (request.behavior && request.behavior !== behaviorId)
                        continue;
                    const behavior = this.behaviors.get(behaviorId);
                    const selection = Object.freeze({ habitat: habitatId, mascot: mascotId, behavior: behaviorId });
                    if (!behavior || (behavior.habitats && !behavior.habitats.includes(habitat.type)) ||
                        behavior.requires?.some(pose => !mascot.poses || !Object.hasOwn(mascot.poses, pose)) ||
                        behavior.eligible?.({ selection, habitat, mascot }) === false)
                        continue;
                    result.push({ selection, habitat, mascot, behavior, bounds, size });
                }
            }
        }
        return result;
    }
    execute(candidate) {
        const { bounds, size, mascot, selection, behavior } = candidate;
        const controller = new AbortController();
        let resolve;
        const finished = new Promise(done => { resolve = done; });
        let event;
        const rendering = renderEvent(this.document, bounds, size, mascot, selection, controller.signal, {
            layerIndex: this.options.layerIndex ?? 2,
            follow: this.follow,
            exit: async (name) => {
                if (event.exiting || !this.canExit(event, 'behavior', name))
                    return;
                event.exiting = true;
                event.rendering.halt();
                await this.playExit(event, 'behavior', name);
            },
        });
        let pending;
        const settle = (outcome) => {
            if (!this.active.delete(event))
                return;
            controller.abort();
            event.exitController?.abort();
            rendering.dispose();
            this.observer?.unobserve(candidate.habitat.element);
            resolve(outcome);
            if (!this.active.size) {
                this.stopObservers();
                if (!this.running || this.paused)
                    this.detach();
            }
        };
        event = {
            candidate, rendering, exiting: false,
            finish: outcome => {
                if (!this.active.has(event))
                    return;
                const immediate = outcome.status !== 'cancelled' || IMMEDIATE.has(outcome.reason ?? '') ||
                    (outcome.reason ?? '').endsWith('-removed');
                if (event.exiting) {
                    // An exit is playing: only completion of the behavior or an immediate reason ends it early.
                    if (immediate)
                        settle(pending ?? outcome);
                    return;
                }
                const reason = outcome.status === 'cancelled' ? outcome.reason ?? 'cancelled' : '';
                if (!immediate && this.exitOn.has(reason) && this.canExit(event, reason)) {
                    pending = outcome;
                    event.exiting = true;
                    controller.abort();
                    rendering.halt();
                    void this.playExit(event, reason).finally(() => settle(outcome));
                    return;
                }
                settle(outcome);
            },
        };
        this.active.add(event);
        this.previous = selection;
        this.observe(event);
        void Promise.resolve().then(() => {
            controller.signal.throwIfAborted();
            return behavior.run(rendering.context);
        }).then(() => event.finish({ status: 'completed' }), error => {
            if (controller.signal.aborted)
                return;
            event.finish({ status: 'error', error });
            this.report(error);
        });
        return { selection, finished, cancel: () => event.finish({ status: 'cancelled', reason: 'cancelled' }) };
    }
    eligibleExits(selection, reason) {
        return [...this.exits].filter(([, exit]) => exit.eligible?.({ selection, reason }) !== false);
    }
    canExit(event, reason, name) {
        if (!this.exits.size || !this.eligibleEnvironment() || !event.rendering.visible())
            return false;
        const eligible = this.eligibleExits(event.candidate.selection, reason);
        return name === undefined ? eligible.length > 0 : eligible.some(([id]) => id === name);
    }
    async playExit(event, reason, name) {
        const { selection, size } = event.candidate;
        const eligible = this.eligibleExits(selection, reason).filter(([id]) => name === undefined || id === name);
        if (!eligible.length)
            return;
        const fresh = eligible.filter(([id]) => id !== this.previousExit);
        const [id, exit] = this.weighted(fresh.length ? fresh : eligible, ([, item]) => item.weight);
        this.previousExit = id;
        const controller = new AbortController();
        event.exitController = controller;
        const view = this.document.defaultView;
        const margin = Math.ceil(Math.max(size.width, size.height) * 1.5);
        let timer;
        try {
            const context = event.rendering.exitContext(controller.signal, reason, () => this.sample(), margin);
            await Promise.race([
                Promise.resolve().then(() => exit.run(context)),
                new Promise(done => { timer = view.setTimeout(done, this.maxExitDuration); }),
            ]);
        }
        catch (error) {
            if (!controller.signal.aborted)
                this.report(error);
        }
        finally {
            if (timer !== undefined)
                view.clearTimeout(timer);
            controller.abort();
            event.rendering.hide();
        }
    }
    sample() {
        const value = this.random();
        return Number.isFinite(value) ? Math.min(Math.max(0, value), 1 - Number.EPSILON) : 0;
    }
    schedule() {
        this.clearTimer();
        if (!this.running || this.paused || !this.document || this.document.hidden ||
            (this.options.respectReducedMotion !== false && this.reduced?.matches))
            return;
        const [min, max] = this.interval;
        this.timer = this.document.defaultView.setTimeout(() => {
            this.timer = undefined;
            if (Date.now() - this.lastScroll >= 180)
                this.trigger();
            this.schedule();
        }, min + this.sample() * (max - min));
    }
    clearTimer() {
        if (this.timer !== undefined)
            this.document?.defaultView?.clearTimeout(this.timer);
        this.timer = undefined;
    }
    attach() {
        if (this.document)
            return;
        const document = this.options.document ?? globalThis.document;
        if (!document?.body || !document.defaultView)
            throw new Error('MicroMascot requires a mounted browser document');
        this.document = document;
        const view = document.defaultView;
        this.reduced = view.matchMedia('(prefers-reduced-motion: reduce)');
        this.reduced.addEventListener('change', this.environmentChanged);
        document.addEventListener('visibilitychange', this.environmentChanged);
        document.addEventListener('scroll', this.scrolled, { capture: true, passive: true });
        document.addEventListener('focusin', this.revalidate);
        view.addEventListener('resize', this.revalidate);
        view.visualViewport?.addEventListener('resize', this.revalidate);
        view.visualViewport?.addEventListener('scroll', this.scrolled, { passive: true });
        if (this.pointerRadius) {
            view.addEventListener('pointermove', this.pointerMoved, { passive: true });
            view.addEventListener('pointerout', this.pointerLeft);
        }
    }
    detach() {
        const document = this.document;
        const view = document?.defaultView;
        if (!document || !view)
            return;
        document.removeEventListener('visibilitychange', this.environmentChanged);
        document.removeEventListener('scroll', this.scrolled, true);
        document.removeEventListener('focusin', this.revalidate);
        view.removeEventListener('resize', this.revalidate);
        view.visualViewport?.removeEventListener('resize', this.revalidate);
        view.visualViewport?.removeEventListener('scroll', this.scrolled);
        if (this.pointerRadius) {
            view.removeEventListener('pointermove', this.pointerMoved);
            view.removeEventListener('pointerout', this.pointerLeft);
        }
        this.reduced?.removeEventListener('change', this.environmentChanged);
        if (this.scrollFrame !== undefined)
            view.cancelAnimationFrame(this.scrollFrame);
        this.scrollFrame = undefined;
        this.stopObservers();
        this.reduced = undefined;
        this.document = undefined;
        this.pointer = undefined;
    }
    eligibleEnvironment() {
        return this.document && !this.document.hidden && (this.options.respectReducedMotion === false || !this.reduced?.matches);
    }
    environmentChanged = () => {
        if (!this.eligibleEnvironment())
            this.cancelAll('environment');
        this.schedule();
    };
    scrolled = (event) => {
        this.lastScroll = Date.now();
        if (!this.follow) {
            this.cancelAll('scroll');
            return;
        }
        // Layers follow the document. A nested scroll container moves its habitats away from their layers.
        const document = this.document;
        const target = event.target;
        if (target === document || target === document?.documentElement || target === document?.body ||
            target === document?.defaultView?.visualViewport) {
            // Habitats that do not move with the document (fixed or sticky) part from their layers: check once a frame.
            if (this.scrollFrame === undefined && document?.defaultView && this.active.size) {
                this.scrollFrame = document.defaultView.requestAnimationFrame(() => {
                    this.scrollFrame = undefined;
                    if (this.document)
                        this.check('scroll');
                });
            }
            return;
        }
        this.check('scroll');
    };
    revalidate = () => this.check('geometry');
    check(reason) {
        for (const event of [...this.active]) {
            if (event.exiting)
                continue;
            const { habitat, size } = event.candidate;
            try {
                if (!unchanged(resolveHabitat(habitat, size, this.document, !this.follow), event.rendering.currentBounds())) {
                    event.finish({ status: 'cancelled', reason });
                }
            }
            catch (error) {
                event.finish({ status: 'error', error });
                this.report(error);
            }
        }
    }
    observe(event) {
        const view = this.document.defaultView;
        if (view.ResizeObserver) {
            this.observer ??= new view.ResizeObserver(this.revalidate);
            this.observer.observe(event.candidate.habitat.element);
        }
        if (!this.mutations) {
            this.mutations = new view.MutationObserver(records => {
                if (records.some(record => ![...this.active].some(active => active.rendering.layer.contains(record.target))))
                    this.revalidate();
            });
            this.mutations.observe(this.document.documentElement, {
                subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'],
            });
        }
    }
    stopObservers() {
        this.observer?.disconnect();
        this.mutations?.disconnect();
        this.observer = undefined;
        this.mutations = undefined;
    }
    isNear(bounds, habitat) {
        if (!this.pointer || habitat.onPointerNear === 'ignore')
            return false;
        const dx = Math.max(bounds.left - this.pointer.x, this.pointer.x - bounds.left - bounds.width, 0);
        const dy = Math.max(bounds.top - this.pointer.y, this.pointer.y - bounds.top - bounds.height, 0);
        return Math.hypot(dx, dy) <= this.pointerRadius;
    }
    pointerMoved = (event) => {
        if (event.pointerType === 'touch')
            return;
        this.pointer = { x: event.clientX, y: event.clientY };
        for (const active of [...this.active]) {
            if (!active.exiting && this.isNear(active.rendering.currentBounds(), active.candidate.habitat)) {
                active.finish({ status: 'cancelled', reason: 'pointer' });
            }
        }
    };
    pointerLeft = (event) => {
        if (!event.relatedTarget)
            this.pointer = undefined;
    };
    report(error) {
        try {
            this.options.onError?.(error);
        }
        catch { /* Reporting cannot interrupt cleanup. */ }
    }
}
//# sourceMappingURL=engine.js.map