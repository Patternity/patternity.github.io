const tint = (color, selection) => typeof color === 'function' ? color(selection) : color;
function dot(context, x, y, size, color, outline = false) {
    const element = context.stage.ownerDocument.createElement('div');
    Object.assign(element.style, {
        position: 'absolute', left: x - size / 2 + 'px', top: y - size / 2 + 'px', width: size + 'px', height: size + 'px',
        borderRadius: '50%', opacity: '0', pointerEvents: 'none',
        ...(outline ? { border: '1px solid ' + color } : { background: color }),
    });
    context.stage.append(element);
    return element;
}
/** Runs off into the distance: shrinks and rises toward the horizon while fading out. */
export function retreat({ duration = 760, weight } = {}) {
    return {
        weight,
        async run({ actor, size, margin, pose, animate, random }) {
            pose('run');
            const drift = (random() - .5) * size.width * .8;
            const rise = Math.min(margin, size.height * .7);
            await animate(actor, [
                { transform: 'translate(0, 0) scale(1)', opacity: 1 },
                { transform: `translate(${drift * .6}px, ${-rise * .55}px) scale(.55)`, opacity: .85, offset: .55 },
                { transform: `translate(${drift}px, ${-rise}px) scale(.16)`, opacity: 0 },
            ], { duration, easing: 'cubic-bezier(.35, .1, .45, 1)' });
        },
    };
}
/** Dissolves into specks that drift upward. */
export function dissolve({ duration = 820, color = 'currentColor', specks = 12, weight } = {}) {
    return {
        weight,
        async run(context) {
            const { actor, size, margin, animate, random, selection } = context;
            const color_ = tint(color, selection);
            const effects = [animate(actor, [
                    { opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' },
                    { opacity: 0, filter: 'blur(3px)', transform: 'scale(1.12)' },
                ], { duration: duration * .7, easing: 'ease-out' })];
            const speck = Math.max(1.5, size.width / 12);
            for (let index = 0; index < specks; index++) {
                const element = dot(context, random() * size.width, size.height * (.15 + random() * .7), speck, color_);
                const drift = (random() - .5) * size.width;
                const lift = Math.min(margin, size.height * (.5 + random() * .7));
                effects.push(animate(element, [
                    { opacity: 0, transform: 'translate(0, 0)' },
                    { opacity: .9, offset: .2 },
                    { opacity: 0, transform: `translate(${drift}px, ${-lift}px) scale(.5)` },
                ], { duration: duration * (.65 + random() * .35), delay: random() * duration * .3, easing: 'ease-out' }));
            }
            await Promise.all(effects);
        },
    };
}
/** Hops and dives under the surface it stands on, leaving ripples. */
export function dive({ duration = 620, color = 'currentColor', weight } = {}) {
    return {
        weight,
        async run(context) {
            const { actor, size, animate, selection } = context;
            const color_ = tint(color, selection);
            // The clip inset grows exactly as fast as the mascot sinks, so the surface line stays put.
            const sink = animate(actor, [
                { transform: 'translateY(0)', clipPath: 'inset(0 0 0 0)', easing: 'ease-out' },
                { transform: 'translateY(-30%)', clipPath: 'inset(0 0 0 0)', offset: .32, easing: 'ease-in' },
                { transform: 'translateY(0%)', clipPath: 'inset(0 0 0% 0)', offset: .56, easing: 'cubic-bezier(.45, 0, .9, .6)' },
                { transform: 'translateY(100%)', clipPath: 'inset(0 0 100% 0)' },
            ], { duration });
            const ripples = [0, 1].map(index => {
                const ring = dot(context, size.width / 2, size.height, 1, color_, true);
                return animate(ring, [
                    { opacity: .7, width: '0px', height: '0px', transform: 'translate(0, 0)' },
                    {
                        opacity: 0, width: size.width * (1.2 + index * .5) + 'px', height: size.height * (.22 + index * .1) + 'px',
                        transform: `translate(${-size.width * (.6 + index * .25)}px, ${-size.height * (.11 + index * .05)}px)`,
                    },
                ], { duration: duration * .7, delay: duration * (.52 + index * .14), easing: 'ease-out' });
            });
            await Promise.all([sink, ...ripples]);
        },
    };
}
/** Swells and pops, scattering droplets. */
export function pop({ duration = 480, color = 'currentColor', droplets = 10, weight } = {}) {
    return {
        weight,
        async run(context) {
            const { actor, size, margin, animate, random, selection } = context;
            const color_ = tint(color, selection);
            actor.style.transformOrigin = '50% 55%';
            const effects = [animate(actor, [
                    { transform: 'scale(1, 1)', opacity: 1 },
                    { transform: 'scale(1.2, .84)', opacity: 1, offset: .38 },
                    { transform: 'scale(1.4)', opacity: 0, offset: .52 },
                    { transform: 'scale(1.4)', opacity: 0 },
                ], { duration, easing: 'ease-out' })];
            const drop = Math.max(2, size.width / 9);
            for (let index = 0; index < droplets; index++) {
                const angle = (index / droplets) * Math.PI * 2 + random() * .5;
                const distance = Math.min(margin * .9, size.width * (.65 + random() * .45));
                const element = dot(context, size.width / 2, size.height * .55, drop * (.6 + random() * .6), color_);
                effects.push(animate(element, [
                    { opacity: 1, transform: 'translate(0, 0) scale(1)' },
                    {
                        opacity: 0,
                        transform: `translate(${Math.cos(angle) * distance}px, ${Math.sin(angle) * distance + size.height * .25}px) scale(.4)`,
                    },
                ], { duration: duration * (.7 + random() * .3), delay: duration * .36, easing: 'cubic-bezier(.2, .7, .4, 1)' }));
            }
            await Promise.all(effects);
        },
    };
}
//# sourceMappingURL=exits.js.map