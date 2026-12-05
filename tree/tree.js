// Berry tree renderer, shared by the live page and the editor.
// Two planes: the WORLD (berries, lit by the photo's light) and the HUD
// (gold rings, leader lines, labels), which ignores scene lighting.
// All positions are in the background image's own pixels.

import * as sound from './sound.js';

const NS = 'http://www.w3.org/2000/svg';
const S = 192; // berry texture size, px
export const LABEL_WIDTH = 285; // underline length, photo px

export function el(tag, attrs = {}, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
}

// Stable per-berry randomness: nothing in nature repeats, but a berry
// shouldn't change between visits either.
function rng(seed) {
    let h = 2166136261;
    for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return () => {
        h = Math.imul(h ^ (h >>> 15), 2246822507);
        h = Math.imul(h ^ (h >>> 13), 3266489909);
        return ((h ^= h >>> 16) >>> 0) / 4294967296;
    };
}

const norm = v => { const m = Math.hypot(...v) || 1; return v.map(n => n / m); };
const lin = c => Math.pow(c / 255, 2.2);
const hex = h => [1, 3, 5].map(i => lin(parseInt(h.slice(i, i + 2), 16)));

const images = {};
function loadImage(src) {
    return images[src] ||= new Promise((ok, no) => {
        const i = new Image();
        i.onload = () => ok(i); i.onerror = no; i.src = src;
    });
}

// The flat circular icon, before any light touches it.
async function face(icon) {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    if (icon.image) {
        g.drawImage(await loadImage(icon.image), 0, 0, S, S);
    } else {
        if (icon.gradient) {
            const gr = g.createRadialGradient(S * .3, S * 1.05, 0, S * .3, S * 1.05, S * 1.35);
            icon.gradient.forEach((col, i) => gr.addColorStop(i / (icon.gradient.length - 1), col));
            g.fillStyle = gr;
        } else g.fillStyle = icon.bg;
        g.fillRect(0, 0, S, S);
        const k = S * icon.scale / 24;
        g.translate(S / 2 - 12 * k, S / 2 - 12 * k);
        g.scale(k, k);
        g.fillStyle = icon.fg;
        g.fill(new Path2D(icon.path));
    }
    return g.getImageData(0, 0, S, S).data;
}

export function lightVector(b, light) {
    return norm([light.x - b.x, light.y - b.y, light.z]);
}

// Shade the icon as a sphere sitting in the photo's light.
const shaded = new Map(); // dragging a label shouldn't re-light every berry
async function shade(b, light) {
    const memo = JSON.stringify([b.id, b.x, b.y, b.icon, light]);
    if (shaded.has(memo)) return shaded.get(memo);
    const tex = await face(b.icon);
    const rand = rng(b.id);
    const gloss = light.gloss * (0.9 + rand() * 0.2);
    const shine = 28 + rand() * 8;
    const L = lightVector(b, light);
    const H = norm([L[0], L[1], L[2] + 1]);
    const key = hex(light.color), amb = hex(light.ambientColor);
    const out = new ImageData(S, S), R = S / 2;
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
        const x = (px + .5 - R) / R, y = (py + .5 - R) / R, d = Math.hypot(x, y);
        const cover = Math.min(1, Math.max(0, (1 - d) * R));
        if (!cover) continue;
        const nz = Math.sqrt(Math.max(0, 1 - d * d));
        // wrap the logo partway around the curve
        const warp = d ? 0.65 + 0.35 * (Math.asin(Math.min(1, d)) / (Math.PI / 2)) / d : 1;
        const tx = Math.min(S - 1, Math.max(0, Math.round(R + x * warp * R * 1.04)));
        const ty = Math.min(S - 1, Math.max(0, Math.round(R + y * warp * R * 1.04)));
        const t = (ty * S + tx) * 4;
        const ndl = x * L[0] + y * L[1] + nz * L[2];
        const diffuse = Math.max(0, (ndl + .2) / 1.2);
        const spec = Math.pow(Math.max(0, x * H[0] + y * H[1] + nz * H[2]), shine) * gloss;
        const rim = Math.pow(1 - nz, 2.5) * Math.max(0, -(x * L[0] + y * L[1])) * .35;
        const edge = .55 + .45 * Math.pow(nz, .4);
        const grain = 1 + (rand() - .5) * .1;
        const o = (py * S + px) * 4;
        for (let i = 0; i < 3; i++) {
            const v = (lin(tex[t + i]) * (light.ambient * amb[i] + light.intensity * diffuse * key[i]) * edge
                + (spec + rim * .5) * key[i]) * grain;
            out.data[o + i] = 255 * Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.2);
        }
        out.data[o + 3] = 255 * cover;
    }
    const c = document.createElement('canvas');
    c.width = c.height = S;
    c.getContext('2d').putImageData(out, 0, 0);
    if (shaded.size > 200) shaded.clear();
    const url = c.toDataURL();
    shaded.set(memo, url);
    return url;
}

async function drawBerry(b, light, parent) {
    const url = await shade(b, light);
    const rand = rng(b.id + 'shape');
    const r = b.r * (0.95 + rand() * 0.1);
    const L = lightVector(b, light);
    const g = el('g', { class: 'berry', 'data-id': b.id }, parent);
    el('ellipse', {
        cx: b.x - L[0] * r * .55, cy: b.y - L[1] * r * .55, rx: r * 1.02, ry: r * .96,
        fill: '#000', opacity: .55, filter: 'url(#soft)'
    }, g);
    // stems lean in toward the trunk, which is the side away from the label
    const sx = (b.lx < b.x ? 1 : -1) * r * (.25 + rand() * .2);
    const stem = `M ${b.x} ${b.y - r * .9} q ${sx * .2} ${-r * .45} ${sx} ${-r * .75}`;
    el('path', { d: stem, stroke: '#3b2a17', 'stroke-width': 4, fill: 'none', 'stroke-linecap': 'round' }, g);
    el('path', { d: stem, stroke: light.color, 'stroke-width': 1.2, opacity: .45, fill: 'none', transform: `translate(${Math.sign(L[0]) * 1.2} 0)` }, g);
    el('image', { href: url, x: b.x - r, y: b.y - r, width: r * 2, height: r * 2 }, g);
}

function drawLabel(b, n, parent, editing) {
    const g = el('g', { class: 'tag', 'data-id': b.id, style: `--d:${n * sound.STAGGER}s` }, parent);
    const ring = b.r + 8, left = b.lx < b.x, w = LABEL_WIDTH;
    el('circle', { cx: b.x, cy: b.y, r: ring, class: 'ring' }, g);
    const a = Math.atan2(b.ly - b.y, b.lx - b.x);
    const end = b.lx + (left ? -w : w);
    el('path', {
        d: `M ${b.x + Math.cos(a) * ring} ${b.y + Math.sin(a) * ring} L ${b.lx} ${b.ly} L ${end} ${b.ly}`,
        class: 'leader', pathLength: 1
    }, g);
    el('circle', { cx: b.lx, cy: b.ly, r: 3.5, class: 'node' }, g);
    el('rect', { x: Math.min(b.lx, end), y: b.ly - 55, width: w, height: 104, class: 'hit' }, g);
    const text = (cls, y, str, hint) => {
        const blank = !str && editing && hint;
        el('text', { x: end, y, class: blank ? `${cls} blank` : cls, 'text-anchor': left ? 'start' : 'end' }, g).textContent = blank || str;
    };
    text('name', b.ly - 13, b.name, 'add label');
    text('sub', b.ly + 36, b.sub, 'add description');
}

let generation = 0;
export async function render(svg, data, editing = false) {
    const mine = ++generation;
    const next = document.createDocumentFragment();
    const defs = el('defs', {}, next);
    el('feGaussianBlur', { stdDeviation: 7 }, el('filter', { id: 'soft', x: '-60%', y: '-60%', width: '220%', height: '220%' }, defs));
    el('image', { href: new URL(data.image, import.meta.url).href, x: 0, y: 0, width: data.width, height: data.height }, next);
    const world = el('g', { id: 'world' }, next);
    const hud = el('g', { id: 'hud' }, next);
    for (const b of data.berries) await drawBerry(b, data.light, world);
    data.berries.forEach((b, i) => drawLabel(b, i, hud, editing));
    if (mine !== generation) return; // a newer render started while we shaded
    svg.setAttribute('viewBox', `0 0 ${data.width} ${data.height}`);
    svg.replaceChildren(next);
}

// Everything a visitor can do. Used by /tree and by the main site's Linktree scene.
export async function mountTree(svg, button) {
    const res = await fetch(new URL('tree.json', import.meta.url), { cache: 'no-store' });
    const data = await res.json();
    await render(svg, data);

    const positions = data.berries.map(b => b.x / data.width * 2 - 1);
    function wear(on) {
        if (on) sound.wake(positions); else sound.stop();
        svg.classList.toggle('on', on);
        button.textContent = on ? 'Glasses off' : 'Glasses on';
    }
    wear(false);
    button.addEventListener('click', () => wear(!svg.classList.contains('on')));
    // a beat of plain tree first, each time the tree comes into view
    let timer;
    new IntersectionObserver(([seen]) => {
        clearTimeout(timer);
        if (seen.isIntersecting) timer = setTimeout(() => wear(true), 800);
        else wear(false);
    }).observe(svg);

    const find = e => {
        const g = e.target.closest('[data-id]');
        return g && data.berries.find(b => b.id === g.dataset.id);
    };
    svg.addEventListener('click', e => {
        const b = find(e);
        if (b && b.url) window.open(b.url, '_blank', 'noopener');
    });
    svg.addEventListener('pointerover', e => {
        const b = find(e);
        svg.querySelectorAll('.tag').forEach(t => t.classList.toggle('hot', !!b && t.dataset.id === b.id));
    });
}
