// The HUD waking up: a ship's old fluorescent tube, once per label.
// Timed to hud.css: each label starts STAGGER after the last, its arm draws for
// .55s, and its ring and text stutter on (peak .2s, dip .3s, full .5s).
//
// Made from noise and carved with filters, and jittered on every trigger,
// so no two strikes are the same. The low catch and the closing tone borrow the
// door tick (110 / 52.5 Hz) and cockpit dial (420 Hz) so it's the same ship.

export const STAGGER = .14;
const LEVEL = 1; // overall loudness of the whole wake-up

const vary = (v, amount = .1) => v * (1 + (Math.random() * 2 - 1) * amount);

function noiseBuffer(ctx, seconds, decay = 0) {
    const b = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, decay);
    return b;
}

// Everything meets here: softened top, a small metal room, a limiter.
export function room(ctx) {
    const input = ctx.createGain(), soft = ctx.createBiquadFilter(), limit = ctx.createDynamicsCompressor();
    const verb = ctx.createConvolver(), wet = ctx.createGain();
    input.gain.value = LEVEL;
    soft.type = 'lowpass'; soft.frequency.value = 5200;
    verb.buffer = noiseBuffer(ctx, .45, 3.5);
    wet.gain.value = .22;
    limit.threshold.value = -10; limit.ratio.value = 12; limit.attack.value = .003;
    input.connect(soft);
    soft.connect(limit);
    soft.connect(verb); verb.connect(wet); wet.connect(limit);
    limit.connect(ctx.destination);
    return input;
}

function shape(ctx, out, t, peak, attack, decay) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(.0001, t + attack + decay);
    g.connect(out);
    return g;
}

function hiss(ctx, noise, out, t, type, freq, q, peak, attack, decay) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    s.buffer = noise;
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(vary(freq), t);
    s.connect(f); f.connect(shape(ctx, out, t, vary(peak), attack, decay));
    s.start(t, Math.random() * (noise.duration - 1)); s.stop(t + attack + decay + .05);
    return f;
}

function tone(ctx, out, t, freq, peak, attack, decay) {
    const o = ctx.createOscillator();
    o.frequency.value = vary(freq, .02);
    o.connect(shape(ctx, out, t, vary(peak), attack, decay));
    o.start(t); o.stop(t + attack + decay + .05);
}

// positions: each berry's place across the photo, -1 (left) to 1 (right)
export function schedule(ctx, out, positions, start) {
    const noise = noiseBuffer(ctx, 2);
    positions.forEach((x, n) => {
        const t = start + n * STAGGER + Math.random() * .012;
        const side = ctx.createStereoPanner();
        side.pan.value = x * .6;
        side.connect(out);

        // the arm growing outward: air opening up
        const air = hiss(ctx, noise, side, t, 'bandpass', 520, 3, .05, .22, .34);
        air.frequency.exponentialRampToValueAtTime(vary(2400), t + .5);

        // tink ... tink: the starter striking glass
        [[.05, .55], [.19, 1]].forEach(([at, force]) => {
            const when = t + vary(at, .08);
            hiss(ctx, noise, side, when, 'bandpass', 2300, 30, .75 * force, .002, .07);
            hiss(ctx, noise, side, when, 'bandpass', 3850, 40, .38 * force, .002, .045);
        });

        // the tube catches: relay click, hull thump, ballast hum
        const c = t + vary(.36, .05);
        hiss(ctx, noise, side, c, 'lowpass', 1300, 1, .09, .002, .03);
        tone(ctx, side, c, 110, .04, .012, .2);
        tone(ctx, side, c, 52.5, .03, .02, .26);
        hiss(ctx, noise, side, c, 'bandpass', 120, 14, .32, .05, .6);
        hiss(ctx, noise, side, c, 'bandpass', 240, 18, .2, .07, .45);
    });
    // everything lit: one quiet dial tone, the ship acknowledging
    tone(ctx, out, start + (positions.length - 1) * STAGGER + .58, 420, .018, .025, .4);
}

let ctx = null, running = null;

export function stop() {
    if (!running) return;
    running.gain.setTargetAtTime(0, ctx.currentTime, .03);
    running = null;
}

export function wake(positions) {
    stop();
    try {
        ctx ||= new (window.AudioContext || window.webkitAudioContext)();
        const asked = performance.now();
        ctx.resume().then(() => {
            // browsers hold audio until a tap; never play it late, out of step
            if (performance.now() - asked > 150) return;
            running = room(ctx);
            schedule(ctx, running, positions, ctx.currentTime + .02);
        });
    } catch (e) { console.warn('tree sound unavailable:', e); }
}
