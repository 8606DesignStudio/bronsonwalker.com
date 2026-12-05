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

// filled only while describe() is listening, for the sound design graphs
let log = null, label = null;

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

function hiss(ctx, noise, out, t, type, freq, q, peak, attack, decay, drift = .1) {
    log?.push({ kind: 'ring', label, t, freq, peak, attack, decay });
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    s.buffer = noise;
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(vary(freq, drift), t);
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

// How bright the ring is, moment to moment, as hud.css steps it on: [seconds, level]
export const FLICKER = [[0, .15], [.04, .3], [.08, .5], [.12, .65], [.16, .8], [.2, .9], [.22, .75], [.24, .6], [.26, .45], [.28, .3], [.3, .2], [.34, .35], [.38, .55], [.42, .7], [.46, .85], [.5, 1]];

// The first version (live): a separate stack of events for every label.
const perLabel = {
    tube(ctx, out, noise, t) {
        // the arm growing outward: air opening up
        const air = hiss(ctx, noise, out, t, 'bandpass', 520, 3, .05, .22, .34);
        air.frequency.exponentialRampToValueAtTime(vary(2400), t + .5);

        // tink ... tink: the starter striking glass
        [[.05, .55], [.19, 1]].forEach(([at, force]) => {
            const when = t + vary(at, .08);
            hiss(ctx, noise, out, when, 'bandpass', 2300, 30, .75 * force, .002, .07);
            hiss(ctx, noise, out, when, 'bandpass', 3850, 40, .38 * force, .002, .045);
        });

        // the tube catches: relay click, hull thump, ballast hum
        const c = t + vary(.36, .05);
        hiss(ctx, noise, out, c, 'lowpass', 1300, 1, .09, .002, .03);
        tone(ctx, out, c, 110, .04, .012, .2);
        tone(ctx, out, c, 52.5, .03, .02, .26);
        hiss(ctx, noise, out, c, 'bandpass', 120, 14, .32, .05, .6);
        hiss(ctx, noise, out, c, 'bandpass', 240, 18, .2, .07, .45);
    }
};

// Candidates: ONE continuous sound for the whole HUD. All the labels' flickers
// are summed into a single brightness curve, and that curve plays the sound, so
// they run into each other the way the light does.
const STEP = .005;

// Uneven on purpose: each label strikes a little early or late, strong or weak,
// within about 10% (docs: toolkit/notes/sound-design.md).
function brightness(count) {
    const strikes = Array.from({ length: count }, (_, n) => ({
        at: n * STAGGER + (Math.random() - .5) * .036, stretch: vary(1), force: vary(1, .15)
    }));
    const length = count * STAGGER + 1.5, curve = new Float32Array(Math.ceil(length / STEP));
    let held = 0, top = 0;
    for (let i = 0; i < curve.length; i++) {
        let sum = 0;
        for (const k of strikes) {
            const t = (i * STEP - k.at) / k.stretch;
            if (t < 0) continue;
            const level = t < .5 ? FLICKER.reduce((v, [at, l]) => t >= at ? l : v, 0) : Math.exp(-(t - .5) / .24);
            sum += level * level * k.force;
        }
        held += (sum - held) * (1 - Math.exp(-STEP / .022)); // soften every edge
        curve[i] = held;
        top = Math.max(top, held);
    }
    const fade = Math.floor(.3 / STEP);
    curve.forEach((v, i) => curve[i] = v / top * Math.min(1, (curve.length - 1 - i) / fade));
    return { curve, length: curve.length * STEP, strikes };
}

// a slow, never-straight path around a value
function wander(param, t, length, centre, amount, every = .11) {
    param.setValueAtTime(vary(centre, amount), t);
    for (let at = every; at < length; at += vary(every, .4)) param.linearRampToValueAtTime(vary(centre, amount), t + at);
}

function bed(ctx, noise, out, t, b, type, freq, q, gain, drift = .02) {
    log?.push({ kind: label === null ? 'bed' : 'swell', label, t, freq, gain, curve: b.curve });
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), glow = ctx.createGain();
    s.buffer = noise; s.loop = true;
    f.type = type; f.Q.value = q;
    wander(f.frequency, t, b.length, freq, drift);
    g.gain.value = vary(gain);
    glow.gain.value = 0;
    glow.gain.setValueCurveAtTime(b.curve, t, b.length);
    s.connect(f); f.connect(glow); glow.connect(g); g.connect(out);
    s.start(t, Math.random() * 1.5); s.stop(t + b.length + .05);
    return f;
}

// D's label notes, and a felt blanket to put over them
const GLASS = [622, 831, 740, 1047, 932, 554];

function muffle(ctx, out, cutoff, stages = 1) {
    let next = out;
    for (let i = 0; i < stages; i++) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = .4;
        f.connect(next);
        next = f;
    }
    return next;
}

// each label's ring and its lower answer, pitched to within about 1% so they
// sit in tune over the held notes
function chime(ctx, noise, out, t, b, loud, slow) {
    b.strikes.forEach((k, n) => {
        label = n;
        const f = GLASS[n % GLASS.length];
        hiss(ctx, noise, out, t + k.at + .03, 'bandpass', f, 90, .7 * loud * k.force, .11 * slow, .75 * slow, .008);
        hiss(ctx, noise, out, t + k.at + vary(.32, .15), 'bandpass', f / 2, 60, .55 * loud * k.force, .08 * slow, .55 * slow, .008);
    });
    label = null;
}

const VOICES = {
    // A: deep sonar. Three low hollow notes that drift and breathe together.
    deep(ctx, noise, out, t, b) {
        [[140, 40, 1.5], [210, 55, 1.3], [315, 65, .8], [423, 70, .35]].forEach(([f, q, g]) => bed(ctx, noise, out, t, b, 'bandpass', f, q, g, .012));
    },
    // D: glass chorus. Each label wakes a soft ringing that overlaps the last.
    glass(ctx, noise, out, t, b) {
        bed(ctx, noise, out, t, b, 'bandpass', 311, 50, .5, .01);
        const notes = [622, 831, 740, 1047, 932, 554];
        b.strikes.forEach((k, n) => {
            label = n;
            hiss(ctx, noise, out, t + k.at + .05, 'bandpass', vary(notes[n % notes.length], .01) , 90, .7 * k.force, .11, .75);
            hiss(ctx, noise, out, t + k.at + vary(.34, .15), 'bandpass', vary(notes[n % notes.length] / 2, .01), 60, .55 * k.force, .08, .55);
        });
    },
    // B: soft glass. A's held notes, D's label notes with the edge taken off.
    softGlass(ctx, noise, out, t, b) {
        VOICES.deep(ctx, noise, out, t, b);
        chime(ctx, noise, muffle(ctx, out, 850), t, b, 1.25, 1.7);
    },
    // C: muffled glass. The same notes heard through a bulkhead, slower still.
    muffledGlass(ctx, noise, out, t, b) {
        VOICES.deep(ctx, noise, out, t, b);
        chime(ctx, noise, muffle(ctx, out, 520, 2), t, b, 1.7, 2.3);
    },
    // E: breathing glass. Nothing is struck: each label's note swells and
    // flutters with its own light, the way the sonar does.
    swellGlass(ctx, noise, out, t, b) {
        VOICES.deep(ctx, noise, out, t, b);
        const soft = muffle(ctx, out, 1100);
        b.strikes.forEach((k, n) => {
            const own = brightness(1), f = GLASS[n % GLASS.length];
            label = n;
            bed(ctx, noise, soft, t + k.at, own, 'bandpass', f, 80, .72 * k.force, .008);
            bed(ctx, noise, soft, t + k.at, own, 'bandpass', f / 2, 60, .46 * k.force, .008);
        });
        label = null;
    }
};

const TRIM = { glass: 2.4 }; // evens out loudness between candidates

let voice = 'tube';
export function use(name) { voice = name; }

// positions: each berry's place across the photo, -1 (left) to 1 (right)
export function schedule(ctx, out, positions, start, name = voice) {
    const noise = noiseBuffer(ctx, 2);
    const panned = x => {
        const side = ctx.createStereoPanner();
        side.pan.value = x * .6;
        side.connect(out);
        return side;
    };
    if (name in perLabel) {
        positions.forEach((x, n) => perLabel[name](ctx, panned(x), noise, start + n * STAGGER + Math.random() * .012));
        tone(ctx, out, start + (positions.length - 1) * STAGGER + .58, 420, .018, .025, .4);
        return;
    }
    // one voice that drifts across the room from label to label
    const side = panned(positions[0] || 0);
    positions.forEach((x, n) => side.pan.setTargetAtTime(x * .5, start + n * STAGGER, .09));
    const trim = ctx.createGain();
    trim.gain.value = TRIM[name] || 1;
    trim.connect(side);
    VOICES[name](ctx, noise, trim, start, brightness(positions.length));
}

// For the graphs: play a voice into nowhere with every random number held at
// its middle, and report what it asked for.
export function describe(name, positions) {
    const random = Math.random;
    log = [];
    try {
        Math.random = () => .5;
        const silent = new OfflineAudioContext(2, 128, 48000);
        schedule(silent, silent.createGain(), positions, 0, name);
        return log;
    } finally {
        Math.random = random;
        log = null;
    }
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
