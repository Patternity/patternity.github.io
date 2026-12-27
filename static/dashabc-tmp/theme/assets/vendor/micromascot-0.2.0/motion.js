export function renderEvent(document, bounds, size, mascot, selection, signal, options) {
    const view = document.defaultView;
    const layer = document.createElement('div');
    layer.dataset.microMascotLayer = selection.habitat;
    layer.setAttribute('aria-hidden', 'true');
    layer.inert = true;
    Object.assign(layer.style, {
        position: options.follow ? 'absolute' : 'fixed', pointerEvents: 'none', overflow: 'hidden', contain: 'strict',
        zIndex: String(options.layerIndex), width: bounds.width + 'px', height: bounds.height + 'px',
        left: bounds.left + (options.follow ? view.scrollX : 0) + 'px', top: bounds.top + (options.follow ? view.scrollY : 0) + 'px',
    });
    // layer > mover (motion) > actor (exit effects) > figure (facing and poses)
    const mover = document.createElement('div');
    const actor = document.createElement('div');
    const figure = mascot.render(document);
    if (figure.namespaceURI !== 'http://www.w3.org/2000/svg' || figure.localName !== 'svg' || figure.isConnected) {
        throw new TypeError('Mascot render must return a fresh SVG root');
    }
    Object.assign(mover.style, {
        position: 'absolute', left: '0', top: '0', width: size.width + 'px', height: size.height + 'px',
        visibility: 'hidden', pointerEvents: 'none',
    });
    Object.assign(actor.style, { position: 'absolute', inset: '0', transformOrigin: '50% 100%' });
    figure.setAttribute('focusable', 'false');
    figure.setAttribute('aria-hidden', 'true');
    Object.assign(figure.style, { display: 'block', width: '100%', height: '100%', pointerEvents: 'none' });
    actor.append(figure);
    mover.append(actor);
    layer.append(mover);
    const moves = new Set();
    const effects = new Set();
    const timers = new Map();
    let currentPose;
    const transform = ({ x, y }) => {
        if (!Number.isFinite(x) || !Number.isFinite(y))
            throw new TypeError('Invalid motion point');
        return `translate(${x}px, ${y}px)`;
    };
    function show(facing) {
        signal.throwIfAborted();
        figure.style.scale = facing && facing !== (mascot.facing ?? 'right') ? '-1 1' : '1 1';
        mover.style.visibility = 'visible';
    }
    function playPose(name) {
        currentPose?.cancel();
        const pose = mascot.poses && Object.hasOwn(mascot.poses, name) ? mascot.poses[name] : undefined;
        if (!pose)
            return;
        const target = pose.selector ? figure.querySelector(pose.selector) : figure;
        if (!target)
            return;
        const animation = target.animate(pose.keyframes, pose.timing);
        currentPose = animation;
        effects.add(animation);
        void animation.finished.then(() => effects.delete(animation), () => effects.delete(animation));
    }
    function delay(ms, owner) {
        owner.throwIfAborted();
        if (!Number.isFinite(ms) || ms < 0)
            throw new RangeError('Invalid wait duration');
        return new Promise((resolve, reject) => {
            const timer = view.setTimeout(() => { timers.delete(timer); resolve(); }, ms);
            timers.set(timer, reject);
        });
    }
    function rejectTimers(reason) {
        for (const [timer, reject] of timers) {
            view.clearTimeout(timer);
            reject(reason);
        }
        timers.clear();
    }
    const context = {
        selection, signal, size: Object.freeze({ ...size }), area: Object.freeze({ width: bounds.width, height: bounds.height }),
        place(point, facing) {
            show(facing);
            mover.style.transform = transform(point);
        },
        async move(points, { duration, easing = 'linear', facing }) {
            if (!points.length || !Number.isFinite(duration) || duration < 0)
                throw new RangeError('Invalid motion');
            show(facing);
            const frames = points.map(point => ({ transform: transform(point) }));
            mover.style.transform = frames.at(-1).transform;
            const animation = mover.animate(frames, { duration, easing });
            moves.add(animation);
            try {
                await animation.finished;
            }
            finally {
                animation.cancel();
                moves.delete(animation);
            }
            signal.throwIfAborted();
        },
        pose(name) {
            signal.throwIfAborted();
            playPose(name);
        },
        wait(ms) {
            return delay(ms, signal);
        },
        exit(name) {
            signal.throwIfAborted();
            return options.exit(name);
        },
    };
    /** Current viewport bounds of the layer. */
    function currentBounds() {
        const { left, top, width, height } = layer.getBoundingClientRect();
        return { left, top, width, height };
    }
    /** Stops movement where the mascot is now, keeping the current pose, and rejects pending waits. */
    function halt() {
        if (moves.size) {
            const frozen = view.getComputedStyle(mover).transform;
            for (const animation of moves)
                animation.cancel();
            moves.clear();
            mover.style.transform = frozen === 'none' ? '' : frozen;
        }
        rejectTimers(signal.reason ?? new DOMException('Activity finished', 'AbortError'));
    }
    /** Whether at least half of the mascot is shown inside its area. */
    function visible() {
        if (mover.style.visibility !== 'visible')
            return false;
        const box = mover.getBoundingClientRect();
        const area = layer.getBoundingClientRect();
        const width = Math.min(box.right, area.right) - Math.max(box.left, area.left);
        const height = Math.min(box.bottom, area.bottom) - Math.max(box.top, area.top);
        return width > 0 && height > 0 && width * height >= box.width * box.height / 2;
    }
    function exitContext(exitSignal, reason, random, margin) {
        // Let short-lived effects draw outside the area, up to the margin, without affecting page layout.
        Object.assign(layer.style, { overflow: 'clip', overflowClipMargin: margin + 'px' });
        const stage = document.createElement('div');
        Object.assign(stage.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
        mover.append(stage);
        return {
            selection, reason, signal: exitSignal, size: Object.freeze({ ...size }), actor, stage, margin, random,
            pose(name) {
                exitSignal.throwIfAborted();
                playPose(name);
            },
            async animate(target, keyframes, timing) {
                exitSignal.throwIfAborted();
                if (!layer.contains(target))
                    throw new TypeError('Exit animations must target the mascot or its stage');
                const animation = target.animate(keyframes, { fill: 'forwards', ...timing });
                effects.add(animation);
                try {
                    await animation.finished;
                }
                finally {
                    effects.delete(animation);
                }
                exitSignal.throwIfAborted();
            },
            wait(ms) {
                return delay(ms, exitSignal);
            },
        };
    }
    function hide() {
        mover.style.visibility = 'hidden';
    }
    function dispose() {
        layer.remove();
        for (const animation of [...moves, ...effects])
            animation.cancel();
        moves.clear();
        effects.clear();
        rejectTimers(signal.reason ?? new DOMException('Activity finished', 'AbortError'));
    }
    document.body.append(layer);
    if (options.follow) {
        // Correct for a positioned or offset body so that the layer starts exactly over its area.
        const placed = layer.getBoundingClientRect();
        if (Math.abs(placed.left - bounds.left) >= .5)
            layer.style.left = parseFloat(layer.style.left) + bounds.left - placed.left + 'px';
        if (Math.abs(placed.top - bounds.top) >= .5)
            layer.style.top = parseFloat(layer.style.top) + bounds.top - placed.top + 'px';
    }
    return { context, layer, currentBounds, halt, visible, exitContext, hide, dispose };
}
//# sourceMappingURL=motion.js.map