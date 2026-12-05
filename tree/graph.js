// Sound design tool: a timeline of one candidate voice, drawn from the same
// calls that play it (sound.describe), so the picture can't drift from the sound.
import { describe, FLICKER, STAGGER } from './sound.js';

const INK = '#ffffff', SOFT = '#c3c2b7', GRID = '#383835', LIGHT = '#d95926', SOUND = '#3987e5';
const W = 1400, LEFT = 290, RIGHT = 40; // the gap before 0 s holds first captions
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function note(hz) {
    const midi = 69 + 12 * Math.log2(hz / 440), near = Math.round(midi);
    return `${Math.abs(midi - near) > .15 ? 'near ' : ''}${NAMES[near % 12]}${Math.floor(near / 12) - 1}`;
}

const light = u => u < 0 ? 0 : u < .5 ? FLICKER.reduce((v, [at, l]) => u >= at ? l : v, 0) : Math.exp(-(u - .5) / .24);

export function graph(name, title, labels) {
    const events = describe(name, labels.map(() => 0));
    const rings = events.filter(e => e.kind === 'ring');
    const swells = events.filter(e => e.kind === 'swell'), own = [...rings, ...swells];
    const beds = events.filter(e => e.kind === 'bed').sort((a, b) => b.freq - a.freq);
    const end = Math.ceil(10 * Math.max(...rings.map(e => e.t + e.attack + e.decay), ...swells.map(e => e.t + e.curve.length * .005), ...beds.map(e => e.t + e.curve.length * .005))) / 10;
    const X = t => LEFT + t / end * (W - LEFT - RIGHT);
    const out = [];
    const text = (x, y, s, size = 17, fill = INK, anchor = 'start', weight = 400) =>
        out.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" font-weight="${weight}">${s}</text>`);
    const line = (x1, y1, x2, y2, stroke = GRID) => out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}"/>`);
    const area = (points, base, colour) => {
        const d = points.map(([t, h]) => `L ${X(t).toFixed(1)} ${(base - h).toFixed(1)}`).join(' ');
        out.push(`<path d="M ${X(points[0][0])} ${base} ${d} L ${X(points.at(-1)[0])} ${base} Z" fill="${colour}" fill-opacity=".5" stroke="${colour}" stroke-width="2"/>`);
    };

    const LABEL_ROW = own.length ? 96 : 62, BED_ROW = 74;
    const top = 108, bedTop = top + 30 + LABEL_ROW * labels.length + 20;
    const bottom = beds.length ? bedTop + 24 + BED_ROW * beds.length : bedTop;
    const H = bottom + 120;

    text(30, 44, title, 28, INK, 'start', 700);
    const key = own.length ? [[SOUND, 'sound']] : [[LIGHT, 'light from each label (silent by itself)'], [SOUND, 'sound']];
    key.forEach(([colour, s], i) => {
        const x = 30 + i * 360;
        out.push(`<rect x="${x}" y="64" width="16" height="16" rx="3" fill="${colour}"/>`);
        text(x + 24, 78, s, 16, SOFT);
    });
    for (let k = 0; k <= end * 10 + .01; k++) {
        line(X(k / 10), top, X(k / 10), bottom);
        text(X(k / 10), bottom + 24, (k / 10).toFixed(1), 15, SOFT, 'middle');
    }
    text(X(end / 2), bottom + 50, 'seconds after the glasses come on', 15, SOFT, 'middle');

    text(30, top + 14, own.length ? 'EACH LABEL\'S OWN SOUNDS' : 'WHAT DRIVES IT', 14, SOFT, 'start', 700);
    const loudest = Math.max(...rings.map(e => e.peak), 0);
    labels.forEach((label, n) => {
        const base = top + 30 + LABEL_ROW * (n + 1) - 8;
        line(30, base, W - RIGHT, base);
        text(30, base - 18, label, 18, INK, 'start', 700);
        if (!own.length) {
            const points = Array.from({ length: Math.round(end / .005) + 1 }, (_, i) => [i * .005, light(i * .005 - n * STAGGER) ** 2 * 44]);
            return area(points, base, LIGHT);
        }
        const mine = own.filter(e => e.label === n).sort((a, b) => a.t - b.t || a.freq - b.freq);
        for (const e of mine) {
            if (e.kind === 'swell') {
                const tall = e.gain / Math.max(...swells.map(o => o.gain)) * 52;
                area(Array.from(e.curve, (v, k) => [e.t + k * .005, v * tall]), base, SOUND);
                continue;
            }
            const height = e.peak / loudest * 52, points = [[e.t, 0]];
            for (let i = 0; i <= 60; i++) {
                const u = e.decay * i / 60;
                points.push([e.t + e.attack + u, height * Math.pow(.0001 / e.peak, u / e.decay)]);
            }
            area(points, base, SOUND);
        }
        // one caption per moment; notes struck together share it
        const moments = mine.filter((e, i) => !i || e.t - mine[i - 1].t > .02);
        moments.forEach((e, i) => {
            const together = mine.filter(o => Math.abs(o.t - e.t) <= .02).length - 1;
            const x = i ? X(e.t + .27) : X(e.t) - 8, anchor = i ? 'start' : 'end';
            text(x, base - 40, `${Math.round(e.freq)} Hz ${note(e.freq)}${together ? ` +${together}` : ''}`, 14, INK, anchor);
            text(x, base - 22, `at ${e.t.toFixed(2)} s`, 13, SOFT, anchor);
        });
    });

    if (beds.length) {
        text(30, bedTop + 6, own.length ? 'HELD NOTES UNDERNEATH' : 'WHAT YOU HEAR', 14, SOFT, 'start', 700);
        const strongest = Math.max(...beds.map(e => e.gain));
        beds.forEach((e, i) => {
            const base = bedTop + 24 + BED_ROW * (i + 1) - 8;
            line(30, base, W - RIGHT, base);
            text(30, base - 28, `${Math.round(e.freq)} Hz`, 19, INK, 'start', 700);
            text(30, base - 8, note(e.freq), 14, SOFT);
            area(Array.from(e.curve, (v, k) => [e.t + k * .005, v * e.gain / strongest * 58]), base, SOUND);
        });
    }
    text(30, bottom + 84, '"+1" means that many more notes sound at the same moment. Height is each sound\'s strength setting.', 15, SOFT);
    text(30, bottom + 106, `Centre values: every play varies timing and strength${rings.length ? ', and each struck note\'s pitch by up to about 10%' : ''}.`, 15, SOFT);

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Segoe UI, sans-serif" style="background:#1a1a19">${out.join('')}</svg>`;
}
