// Virtual Adventures Scene Engine — bronsonwalker.com
import { scenes, initialScene } from './data/scenes.js';
import { mountTree } from './tree/tree.js';

// ── Scene map + pre-built containers ─────────────────────────────────────────
const sceneMap = {};
scenes.forEach(s => { sceneMap[s.id] = s; });

// Each scene gets its own .cockpit-bg div built once at startup.
// navigate() just toggles display — no DOM rebuild, instant transitions.
const builtContainers = {};

// ── Persistent audio buttons (re-parented on each navigate, never destroyed) ──
const audioUnmuteBtn = (() => {
    const b = document.createElement('button');
    b.className = 'headphones-btn';
    b.setAttribute('aria-label', 'Toggle ambient sound');
    b.textContent = 'Unmute';
    return b;
})();
const audioMuteBtn = (() => {
    const b = document.createElement('button');
    b.className = 'mute-btn';
    b.textContent = 'Mute';
    return b;
})();

// ── Shared tick sound (used by episode-dial and window arrow) ────────────────
let _tickCtx = null;
function playTick() {
    try {
        if (!_tickCtx) _tickCtx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = _tickCtx.createOscillator(), gain = _tickCtx.createGain();
        osc.type = 'sine'; osc.frequency.value = 420;
        gain.gain.setValueAtTime(0.0001, _tickCtx.currentTime);
        gain.gain.linearRampToValueAtTime(0.022, _tickCtx.currentTime + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, _tickCtx.currentTime + 0.28);
        osc.connect(gain); gain.connect(_tickCtx.destination);
        osc.start(_tickCtx.currentTime); osc.stop(_tickCtx.currentTime + 0.28);
    } catch(e) {}
}

// ── Compressor/limiter for door tick (created once) ───────────────────────────
let _doorCompressor = null;
function getDoorCompressor() {
    if (_doorCompressor) return _doorCompressor;
    _doorCompressor = _tickCtx.createDynamicsCompressor();
    _doorCompressor.threshold.value = -6;
    _doorCompressor.knee.value = 3;
    _doorCompressor.ratio.value = 12;
    _doorCompressor.attack.value = 0.003;
    _doorCompressor.release.value = 0.1;
    _doorCompressor.connect(_tickCtx.destination);
    return _doorCompressor;
}

// ── Door swipe tick — 110 Hz + 52.5 Hz sub ───────────────────────────────────
function playDoorTick() {
    try {
        if (!_tickCtx) _tickCtx = new (window.AudioContext || window.webkitAudioContext)();
        const t = _tickCtx.currentTime;
        const comp = getDoorCompressor();
        const osc1 = _tickCtx.createOscillator(), g1 = _tickCtx.createGain();
        osc1.type = 'sine'; osc1.frequency.value = 110;
        g1.gain.setValueAtTime(0.0001, t);
        g1.gain.linearRampToValueAtTime(0.102, t + 0.04);
        g1.gain.exponentialRampToValueAtTime(0.00001, t + 0.32);
        osc1.connect(g1); g1.connect(comp);
        osc1.start(t); osc1.stop(t + 0.34);
        const osc2 = _tickCtx.createOscillator(), g2 = _tickCtx.createGain();
        osc2.type = 'sine'; osc2.frequency.value = 52.5;
        g2.gain.setValueAtTime(0.0001, t);
        g2.gain.linearRampToValueAtTime(0.066, t + 0.04);
        g2.gain.exponentialRampToValueAtTime(0.00001, t + 0.32);
        osc2.connect(g2); g2.connect(comp);
        osc2.start(t); osc2.stop(t + 0.34);
    } catch(e) {}
}

// ── Episode data (loaded once, persists across scene changes) ─────────────────
let episodes = {};
let maxEpisode = 192;
let currentEpisodeNumber = 0;

async function loadEpisodes() {
    try {
        const m = await import('./data/generatedEpisodes.js?t=' + Math.random());
        episodes = m.episodes;
        maxEpisode = episodes.length - 1;
    } catch (e) {
        try {
            const m = await import('./data/generatedEpisodes.js');
            episodes = m.episodes;
            maxEpisode = episodes.length - 1;
        } catch (e2) { console.error('Failed to load episodes:', e2); }
    }
}

// ── Scene builder (lazy) ──────────────────────────────────────────────────────
// Initial scene reuses the static HTML container from index.html.
// All other scenes are built on demand and cached — never rebuilt.
const building = new Set();

function buildScene(sceneId) {
    if (builtContainers[sceneId] || building.has(sceneId)) return;
    building.add(sceneId);

    const scene = sceneMap[sceneId];
    if (!scene) { building.delete(sceneId); return; }

    // Reuse existing static HTML container if present, otherwise create one
    let container = document.querySelector(`[data-scene="${sceneId}"]`);
    if (!container) {
        container = document.createElement('div');
        container.className = 'cockpit-bg';
        container.setAttribute('data-scene', sceneId);
        container.style.display = 'none';
        const img = document.createElement('img');
        img.src = scene.image;
        img.alt = scene.imageAlt || sceneId;
        img.className = 'cockpit-img';
        container.appendChild(img);
        document.body.appendChild(container);
    }

    (scene.props || []).forEach(p => {
        const img = document.createElement('img');
        img.src = p.image;
        img.alt = p.alt;
        img.className = 'scene-prop' + (p.under ? ' under' : '');
        Object.assign(img.style, { left: p.left + '%', top: p.top + '%', width: p.width + '%' });
        if (p.showOnFloor !== undefined) { img.dataset.showFloor = p.showOnFloor; img.hidden = true; }
        if (p.hideOnFloor !== undefined) img.dataset.hideFloor = p.hideOnFloor;
        container.appendChild(img);
    });

    if (scene.overlay && overlayHandlers[scene.overlay]) {
        overlayHandlers[scene.overlay].mount(container, scene);
    }
    (scene.buttons || []).forEach(cfg => container.appendChild(buildButton(cfg)));

    builtContainers[sceneId] = container;
    building.delete(sceneId);
}

// ── Navigate ──────────────────────────────────────────────────────────────────
function navigate(id) {
    if (!sceneMap[id]) { console.warn('Unknown scene:', id); return; }
    if (!builtContainers[id]) buildScene(id);

    Object.values(builtContainers).forEach(c => c.style.display = 'none');
    const target = builtContainers[id];
    target.style.display = '';
    target.appendChild(audioUnmuteBtn);
    target.appendChild(audioMuteBtn);

    // Evict scenes more than one click away, then preload immediate neighbors
    evictDistantScenes(id);
    preloadNeighbors(id);
}

function preloadNeighbors(sceneId) {
    const scene = sceneMap[sceneId];
    if (!scene) return;
    // Preload any scene reachable from this one — nav buttons AND action buttons with a target
    (scene.buttons || [])
        .filter(b => b.target && !builtContainers[b.target])
        .forEach(b => setTimeout(() => buildScene(b.target), 50));
    if (scene.doorway && !builtContainers[scene.doorway.target]) setTimeout(() => buildScene(scene.doorway.target), 50);
}

function evictDistantScenes(currentId) {
    // Keep current scene + its immediate neighbors. Evict everything else.
    const keep = new Set([currentId]);
    const scene = sceneMap[currentId];
    if (scene) {
        (scene.buttons || []).filter(b => b.target).forEach(b => keep.add(b.target));
        if (scene.doorway) keep.add(scene.doorway.target); // the room you get pulled into stays ready
    }
    Object.keys(builtContainers).forEach(id => {
        if (!keep.has(id)) {
            builtContainers[id].remove();
            delete builtContainers[id];
        }
    });
}

// ── Button builder ────────────────────────────────────────────────────────────
const actionHandlers = {
    'go-linktree': () => navigate('linktree')
};

function buildButton(cfg) {
    const el = document.createElement('button');
    el.textContent = cfg.label;
    if (cfg.className) el.className = cfg.className;
    if (cfg.type === 'nav') {
        el.addEventListener('click', e => { e.preventDefault(); navigate(cfg.target); });
    } else if (cfg.type === 'action') {
        el.addEventListener('click', e => { e.preventDefault(); actionHandlers[cfg.action]?.(); });
    }
    return el;
}

// ── Overlay handlers ──────────────────────────────────────────────────────────
// Each handler: { mount(container) → cleanup fn | null }
// mount() appends DOM into container, then wires behavior.
// getTotalLength() and other DOM queries are safe here — container is live.

const overlayHandlers = {

    // ── Episode dial (cockpit scene) ──────────────────────────────────────────
    'episode-dial': {
        mount(container) {
            // Episode title display
            const epDiv = document.createElement('div');
            epDiv.id = 'episode';
            epDiv.className = 'episode';
            container.appendChild(epDiv);

            // Instruction arrows
            const instruction = document.createElement('div');
            instruction.id = 'dial-instruction';
            instruction.innerHTML = '&lt;-----&gt;';
            container.appendChild(instruction);

            // Dial container + text + touch area
            const dialEl = document.createElement('div');
            dialEl.id = 'dial';
            const dialText = document.createElement('span');
            dialText.id = 'dial-text';
            dialText.textContent = currentEpisodeNumber === 0 ? '<3' : String(currentEpisodeNumber).padStart(3, '0');
            dialEl.appendChild(dialText);
            const touchArea = document.createElement('div');
            touchArea.style.cssText = 'position:absolute;width:225px;height:150px;left:50%;top:50%;transform:translate(-50%,-50%);z-index:10;';
            dialEl.appendChild(touchArea);
            container.appendChild(dialEl);


            function updateDialText() {
                dialText.textContent = currentEpisodeNumber === 0 ? '<3' : String(currentEpisodeNumber).padStart(3, '0');
            }

            function updateEpisodeContent() {
                if (!episodes || episodes.length === 0) {
                    epDiv.innerHTML = 'Loading...';
                    instruction.style.display = 'none';
                    return;
                }
                if (currentEpisodeNumber === 0) {
                    epDiv.innerHTML = '';
                    instruction.style.display = '';
                    return;
                }
                const ep = episodes[currentEpisodeNumber];
                if (!ep) { epDiv.innerHTML = ''; instruction.style.display = 'none'; return; }
                instruction.style.display = 'none';
                epDiv.innerHTML = '<a href="' + ep.link + '" target="_blank" rel="noopener">' + ep.title + '</a>';
            }

            updateEpisodeContent();

            function step(dir) {
                dialEl.classList.add('dialed');
                currentEpisodeNumber = (currentEpisodeNumber + dir + maxEpisode + 1) % (maxEpisode + 1);
                playTick(); updateDialText(); updateEpisodeContent();
            }

            dialEl.addEventListener('click', () => step(1));

            // The slider: the strip along the bottom of the windshield, where the
            // double arrow sits. Drag (mouse or finger) or scroll, like the window
            // by the door. It stays there after the arrow disappears.
            const strip = document.createElement('div');
            strip.id = 'dial-strip';
            container.appendChild(strip);
            const DRAG_STEP = 12, WHEEL_STEP = 60; // screen px per episode
            let dragX = null, wheel = 0;
            strip.addEventListener('pointerdown', e => {
                if (e.button !== 0) return;
                dragX = e.clientX;
                strip.setPointerCapture(e.pointerId);
                e.preventDefault(); // no text selection while dragging
            });
            strip.addEventListener('pointermove', e => {
                if (dragX === null) return;
                while (Math.abs(e.clientX - dragX) >= DRAG_STEP) {
                    const dir = Math.sign(e.clientX - dragX);
                    dragX += dir * DRAG_STEP;
                    step(dir);
                }
            });
            ['pointerup', 'pointercancel'].forEach(type => strip.addEventListener(type, () => { dragX = null; }));
            strip.addEventListener('wheel', e => {
                e.preventDefault();
                wheel += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
                if (Math.abs(wheel) >= WHEEL_STEP) { step(Math.sign(wheel)); wheel = 0; }
            }, { passive: false });

            let touchStartX = 0;
            touchArea.addEventListener('touchstart', e => {
                touchStartX = e.touches[0].clientX;
                e.preventDefault();
            }, { passive: false });
            touchArea.addEventListener('touchmove', e => {
                const dx = e.touches[0].clientX - touchStartX;
                if (Math.abs(dx) > 8) {
                    touchStartX = e.touches[0].clientX;
                    step(dx > 0 ? 1 : -1);
                }
                e.preventDefault();
            }, { passive: false });

            return null; // no document-level listeners to clean up
        }
    },

    // ── Berry tree (linktree scene) ───────────────────────────────────────────
    'berry-tree': {
        mount(container) {
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.id = 'tree';
            svg.setAttribute('preserveAspectRatio', 'xMidYMin slice'); // matches .cockpit-img: cover, top
            const glasses = document.createElement('button');
            glasses.className = 'glasses-btn';
            glasses.textContent = 'Glasses on';
            container.append(svg, glasses);
            mountTree(svg, glasses).catch(e => console.error('Failed to load the tree:', e));
        }
    },

    // ── Arch dial (door scene) ────────────────────────────────────────────────
    'arch-dial': {
        mount(container, scene) {
            const NS = 'http://www.w3.org/2000/svg';
            const ARCH_D = 'M 33.98 50.42 C 33.997 48.547 33.757 42.413 34.08 39.18 C 34.403 35.947 34.763 33.802 35.92 31.02 C 37.077 28.238 39.167 24.667 41.02 22.49 C 42.873 20.313 45.255 18.837 47.04 17.96 C 48.825 17.083 50.167 17.23 51.73 17.23 C 53.293 17.23 54.635 17.083 56.42 17.96 C 58.205 18.837 60.587 20.313 62.44 22.49 C 64.293 24.667 66.383 28.238 67.54 31.02 C 68.697 33.802 69.057 35.947 69.38 39.18 C 69.703 42.413 69.463 48.547 69.48 50.42';

            // Build SVG
            const svg = document.createElementNS(NS, 'svg');
            svg.id = 'door-arch';
            svg.setAttribute('viewBox', '0 0 100 100');
            svg.setAttribute('preserveAspectRatio', 'none');
            svg.setAttribute('xmlns', NS);

            // defs
            const defs = document.createElementNS(NS, 'defs');

            const archGlow = document.createElementNS(NS, 'filter');
            archGlow.id = 'arch-glow';
            archGlow.setAttribute('x', '-20%'); archGlow.setAttribute('y', '-20%');
            archGlow.setAttribute('width', '140%'); archGlow.setAttribute('height', '140%');
            archGlow.innerHTML = '<feGaussianBlur stdDeviation="0.5" result="blur1"/><feGaussianBlur stdDeviation="1.2" result="blur2"/><feMerge><feMergeNode in="blur2"/><feMergeNode in="blur1"/><feMergeNode in="SourceGraphic"/></feMerge>';
            defs.appendChild(archGlow);

            const doorBlur = document.createElementNS(NS, 'filter');
            doorBlur.id = 'door-blur';
            doorBlur.setAttribute('x', '-5%'); doorBlur.setAttribute('y', '-5%');
            doorBlur.setAttribute('width', '110%'); doorBlur.setAttribute('height', '110%');
            doorBlur.innerHTML = '<feGaussianBlur stdDeviation="0.6"/>';
            defs.appendChild(doorBlur);

            const spotBlur = document.createElementNS(NS, 'filter');
            spotBlur.id = 'spot-blur';
            spotBlur.setAttribute('x', '-200%'); spotBlur.setAttribute('y', '-200%');
            spotBlur.setAttribute('width', '500%'); spotBlur.setAttribute('height', '500%');
            spotBlur.innerHTML = '<feGaussianBlur stdDeviation="2"/>';
            defs.appendChild(spotBlur);


            const mask = document.createElementNS(NS, 'mask');
            mask.id = 'arch-mask';
            mask.setAttribute('maskUnits', 'userSpaceOnUse');
            const maskRect = document.createElementNS(NS, 'rect');
            maskRect.setAttribute('x', '0'); maskRect.setAttribute('y', '0');
            maskRect.setAttribute('width', '100'); maskRect.setAttribute('height', '100');
            maskRect.setAttribute('fill', 'white');
            const darkSpot = document.createElementNS(NS, 'circle');
            darkSpot.id = 'arch-dark-spot';
            darkSpot.setAttribute('cx', '-50'); darkSpot.setAttribute('cy', '-50');
            darkSpot.setAttribute('r', '14'); darkSpot.setAttribute('fill', 'black');
            darkSpot.setAttribute('filter', 'url(#spot-blur)');
            mask.appendChild(maskRect); mask.appendChild(darkSpot);
            defs.appendChild(mask);
            svg.appendChild(defs);

            // Door shape (colored fill)
            const doorShape = document.createElementNS(NS, 'path');
            doorShape.id = 'door-shape';
            doorShape.setAttribute('d', 'M 37.5 50.5 C 37.5 35 44.5 24 51.73 24 C 59 24 65.96 35 65.96 50.5 L 65.96 82 L 62.5 88.5 L 40.96 88.5 L 37.5 82 Z');
            doorShape.setAttribute('fill', 'rgba(75,184,233,0.30)');
            doorShape.setAttribute('stroke', '#4bb8e9');
            doorShape.setAttribute('stroke-width', '0.5');
            doorShape.setAttribute('filter', 'url(#door-blur)');
            doorShape.setAttribute('opacity', '0.85');
            doorShape.style.pointerEvents = 'none';
            svg.appendChild(doorShape);

            // Arch path — visible glowing line
            const archPath = document.createElementNS(NS, 'path');
            archPath.id = 'arch-path';
            archPath.setAttribute('d', ARCH_D);
            archPath.setAttribute('fill', 'none');
            archPath.setAttribute('stroke', '#4bb8e9');
            archPath.setAttribute('stroke-width', '0.35');
            archPath.setAttribute('stroke-linecap', 'round');
            archPath.setAttribute('filter', 'url(#arch-glow)');
            archPath.setAttribute('mask', 'url(#arch-mask)');
            archPath.style.pointerEvents = 'none';
            // Arch hidden for now — re-enable by removing the next line
            archPath.style.display = 'none';
            svg.appendChild(archPath);


            // Window hit area — invisible, covers the full window pane
            const windowHit = document.createElementNS(NS, 'rect');
            windowHit.setAttribute('x', '27'); windowHit.setAttribute('y', '29');
            windowHit.setAttribute('width', '7'); windowHit.setAttribute('height', '52');
            windowHit.setAttribute('fill', 'transparent');
            windowHit.style.cssText = 'cursor:ns-resize;pointer-events:all;';
            svg.appendChild(windowHit);

            // Append SVG to container BEFORE calling getTotalLength()
            container.appendChild(svg);

            // Number display
            const archNumber = document.createElement('div');
            archNumber.id = 'arch-number';
            archNumber.textContent = '00';
            container.appendChild(archNumber);

            // Window arrow — large SVG path, CSS drop-shadow for purple glow
            // matches cockpit overlay aesthetic: #4bb8e9, opacity 0.43, purple halo
            const windowArrow = document.createElementNS(NS, 'path');
            windowArrow.setAttribute('d', [
                'M 30.5 35 L 30.5 75',
                'M 29.3 38.5 L 30.5 34 L 31.7 38.5',
                'M 29.3 71.5 L 30.5 76 L 31.7 71.5'
            ].join(' '));
            windowArrow.setAttribute('fill', 'none');
            windowArrow.setAttribute('stroke', '#4bb8e9');
            windowArrow.setAttribute('stroke-width', '0.5');
            windowArrow.setAttribute('stroke-linecap', 'round');
            windowArrow.setAttribute('stroke-linejoin', 'round');
            windowArrow.setAttribute('opacity', '0.55');
            windowArrow.style.filter = [
                'drop-shadow(0 0 3px rgba(147,112,219,0.7))',
                'drop-shadow(0 0 10px rgba(106,90,205,0.4))'
            ].join(' ');
            windowArrow.style.pointerEvents = 'none';
            svg.appendChild(windowArrow);

            // Arch scrubber — DISABLED (arch is decorative; number now driven by window)
            // Keeping arch path and glow active as visual element.
            // archHit removed — arch no longer interactive.

            // ── Window swipe controls the number ─────────────────────────────
            // SVG window y-range: 29 (top=99) to 81 (bottom=0)
            const WIN_TOP = 29, WIN_BOT = 81;
            let winVal = 0;

            function toSVGY(clientY) {
                const p = svg.createSVGPoint();
                p.x = 0; p.y = clientY;
                return p.matrixTransform(svg.getScreenCTM().inverse()).y;
            }

            function setFromSVGY(svgY) {
                const clamped = Math.max(WIN_TOP, Math.min(WIN_BOT, svgY));
                const newVal = Math.round((1 - (clamped - WIN_TOP) / (WIN_BOT - WIN_TOP)) * 13);
                if (newVal !== winVal) { playDoorTick(); winVal = newVal; }
                applyVal(winVal);
            }

            // ── Doorway (floor 1 → shop) ──────────────────────────────────────
            // The doorway photo is full-frame like the ship image, clipped to the door
            // shape, so opening the door shows only the part behind the doorway, seen
            // through a faint shimmering membrane. Clicking the doorway walks you in.
            const doorway = scene.doorway;
            let doorwayLayer = null, doorwayHit = null, openSign = null;
            let doorOpen = false, walking = false;
            if (doorway) {
                const doorD = doorShape.getAttribute('d');
                // head-height point the walk zooms into, % of the frame (?zoom=x,y tries another one)
                const tryPoint = (new URLSearchParams(location.search).get('zoom') || '').split(',').map(Number);
                const [fx, fy] = tryPoint.length === 2 && tryPoint.every(v => v > 0 && v < 100)
                    ? tryPoint : [doorway.focus.x, doorway.focus.y];
                doorwayLayer = document.createElementNS(NS, 'svg');
                doorwayLayer.id = 'doorway';
                doorwayLayer.setAttribute('viewBox', '0 0 100 100');
                doorwayLayer.setAttribute('preserveAspectRatio', 'none');
                doorwayLayer.innerHTML = `
                  <defs>
                    <clipPath id="doorway-clip"><path d="${doorD}"/></clipPath>
                    <filter id="doorway-shimmer" filterUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"
                            color-interpolation-filters="sRGB">
                      <feTurbulence type="fractalNoise" baseFrequency="0.035 0.06" numOctaves="1" seed="3">
                        <animate attributeName="baseFrequency" dur="6s" repeatCount="indefinite"
                                 values="0.035 0.06;0.045 0.075;0.035 0.06"/>
                      </feTurbulence>
                      <feDisplacementMap in="SourceGraphic" scale="0.35" xChannelSelector="R" yChannelSelector="G"/>
                    </filter>
                    <linearGradient id="doorway-sheen-fill" x1="0" y1="0" x2="1" y2="0.35">
                      <stop offset="0" stop-color="#9fdcff" stop-opacity="0"/>
                      <stop offset="0.45" stop-color="#9fdcff" stop-opacity="0.24"/>
                      <stop offset="0.55" stop-color="#c7a8ff" stop-opacity="0.3"/>
                      <stop offset="1" stop-color="#9fdcff" stop-opacity="0"/>
                      <animateTransform attributeName="gradientTransform" type="translate"
                                        values="-1 0;1 0" dur="4.5s" repeatCount="indefinite"/>
                    </linearGradient>
                  </defs>
                  <g class="doorway-photo" clip-path="url(#doorway-clip)">
                    <image class="doorway-room" href="${doorway.photo}" x="0" y="0" width="100" height="100"
                           preserveAspectRatio="none" filter="url(#doorway-shimmer)"/>
                  </g>
                  <path class="doorway-sheen" d="${doorD}" fill="url(#doorway-sheen-fill)"/>
                  <path class="doorway-hit" d="${doorD}" fill="transparent" role="button" tabindex="-1" aria-hidden="true"/>`;
                // (the photo is 16:9 like the frame, so preserveAspectRatio none keeps it lined up)
                doorwayHit = doorwayLayer.querySelector('.doorway-hit');
                container.appendChild(doorwayLayer);

                openSign = document.createElement('button');
                openSign.className = 'open-sign';
                openSign.textContent = 'OPEN';
                openSign.setAttribute('aria-label', 'Open the workshop door');
                container.appendChild(openSign);

                const openDoor = () => {
                    doorOpen = true;
                    container.classList.add('doorway-open');
                    doorwayHit.setAttribute('aria-label', 'Step into the workshop');
                    playDoorFizz();
                };
                const activate = () => {
                    if (winVal !== doorway.floor || walking) return;
                    if (!doorOpen) openDoor();
                    else walkIn();
                };
                openSign.addEventListener('click', e => { e.preventDefault(); activate(); });
                doorwayHit.addEventListener('click', activate);
                doorwayHit.addEventListener('keydown', e => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
                });

                // Pulled in: on click the whole scene lunges toward the door in about half
                // a second, smearing into streaks that fly out from the doorway (a zoom
                // blur), with a rising suck. At the membrane it bloops, and the streaks
                // snap back into the room photo. Drawn on a canvas over the scene.
                function walkIn() {
                    walking = true;
                    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                    const load = src => { const im = new Image(); im.src = src; return im.decode().catch(() => {}).then(() => im); };
                    // the room scene's own photo must be decoded before we switch to it, or it flashes black
                    buildScene(doorway.target);
                    const roomImg = builtContainers[doorway.target]?.querySelector('.cockpit-img');
                    const roomReady = roomImg ? roomImg.decode().catch(() => {}) : Promise.resolve();
                    Promise.all([load(scene.image), load(doorway.photo), load(doorway.inside), roomReady]).then(([bg, far, room]) => {
                        if (reduce) { playMembrane(); navigate(doorway.target); walking = false; return; }

                        // everything but the buttons zooms together
                        const rig = document.createElement('div');
                        rig.className = 'walk-rig';
                        rig.style.transformOrigin = `${fx}% ${fy}%`;
                        const moved = [...container.children].filter(el => el.tagName !== 'BUTTON').map(el => {
                            const mark = document.createComment('');
                            el.replaceWith(mark);
                            rig.appendChild(el);
                            return [el, mark];
                        });
                        container.appendChild(rig);
                        container.classList.add('walking');

                        // the canvas carries the blur, the streaks and the landing
                        const box = container.getBoundingClientRect();
                        const dpr = Math.min(window.devicePixelRatio || 1, 2);
                        const W = Math.round(box.width * dpr), H = Math.round(box.height * dpr);
                        const cv = document.createElement('canvas');
                        cv.className = 'walk-canvas';
                        cv.width = W; cv.height = H;
                        container.appendChild(cv);
                        const ctx = cv.getContext('2d');
                        const px = fx / 100 * W, py = fy / 100 * H;

                        // object-fit: cover, top aligned, like the scene photos
                        const coverTop = (c, im) => {
                            const k = Math.max(W / im.naturalWidth, H / im.naturalHeight);
                            const w = im.naturalWidth * k, h = im.naturalHeight * k;
                            c.drawImage(im, (W - w) / 2, 0, w, h);
                        };
                        // a still of the scene with the door open, to smear
                        const still = document.createElement('canvas');
                        still.width = W; still.height = H;
                        const sc = still.getContext('2d');
                        coverTop(sc, bg);
                        sc.save();
                        sc.scale(W / 100, H / 100);
                        sc.clip(new Path2D(doorShape.getAttribute('d')));
                        sc.setTransform(1, 0, 0, 1, 0, 0);
                        sc.drawImage(far, 0, 0, W, H);
                        sc.restore();
                        const roomStill = document.createElement('canvas');
                        roomStill.width = W; roomStill.height = H;
                        coverTop(roomStill.getContext('2d'), room);

                        const drawAt = (src, k, alpha) => {
                            ctx.globalAlpha = alpha;
                            ctx.setTransform(k, 0, 0, k, px * (1 - k), py * (1 - k));
                            ctx.drawImage(src, 0, 0);
                        };
                        // streaks flying out from the doorway
                        const diag = Math.hypot(W, H);
                        const streaks = Array.from({ length: 160 }, () => ({
                            a: Math.random() * Math.PI * 2,
                            r: (0.04 + Math.random() * 0.75) * diag,
                            w: (0.6 + Math.random() * 1.8) * dpr,
                            hue: Math.random() < 0.7 ? '200,228,255' : '255,214,160'
                        }));
                        const drawStreaks = (grow, len, alpha) => {
                            ctx.setTransform(1, 0, 0, 1, 0, 0);
                            ctx.lineCap = 'round';
                            for (const s of streaks) {
                                const r0 = s.r * grow, r1 = r0 * (1 + len);
                                const c = Math.cos(s.a), si = Math.sin(s.a);
                                ctx.globalAlpha = alpha * Math.min(1, r0 / (0.15 * diag));
                                ctx.strokeStyle = `rgb(${s.hue})`;
                                ctx.lineWidth = s.w;
                                ctx.beginPath();
                                ctx.moveTo(px + c * r0, py + si * r0);
                                ctx.lineTo(px + c * r1, py + si * r1);
                                ctx.stroke();
                            }
                        };

                        // how big the scene gets: enough for every edge of the doorway to leave the view
                        const need = (p, a, b) => Math.max(p / Math.max(p - a, 0.5), (100 - p) / Math.max(b - p, 0.5));
                        const END = Math.min(8, Math.max(3, 1.15 * Math.max(need(fx, 37.5, 65.96), need(fy, 24, 88.5))));
                        const LUNGE = 420, SNAP = 240;     // ms: pulled in, then the streaks snap back into the room
                        let t0 = null, crossed = false;
                        playSuck(LUNGE / 1000);
                        const frame = now => {
                            if (t0 === null) t0 = now;
                            const t = now - t0;
                            ctx.setTransform(1, 0, 0, 1, 0, 0);
                            ctx.clearRect(0, 0, W, H);
                            if (t < LUNGE) {
                                const u = t / LUNGE, e = u * u * u;          // slow start, then whipped in
                                const s = 1 + (END - 1) * e;
                                const blur = Math.min(1, 3 * u * u);         // the smear grows with speed
                                rig.style.transform = `scale(${s})`;
                                for (let i = 6; i >= 1; i--) drawAt(still, s * (1 + 0.07 * i * blur), 0.2 * blur);
                                drawStreaks(1 + 1.5 * e, 0.15 + 2.2 * blur, 0.85 * blur);
                            } else {
                                if (!crossed) { crossed = true; playMembrane(); }
                                const u = Math.min(1, (t - LUNGE) / SNAP), back = (1 - u) * (1 - u);
                                drawAt(roomStill, 1 + 0.6 * back, 1);
                                for (let i = 5; i >= 1; i--) drawAt(roomStill, (1 + 0.6 * back) * (1 + 0.08 * i * back), 0.22 * back);
                                drawStreaks(1 + 1.5 * back, 2.4 * back, 0.85 * back);
                                if (u >= 1) {
                                    navigate(doorway.target);
                                    requestAnimationFrame(() => {
                                        moved.forEach(([el, mark]) => mark.replaceWith(el));
                                        rig.remove(); cv.remove();
                                        container.classList.remove('walking');
                                        walking = false;
                                    });
                                    return;
                                }
                            }
                            requestAnimationFrame(frame);
                        };
                        requestAnimationFrame(frame);
                    });
                }
            }

            function applyFloor(val) {
                container.querySelectorAll('[data-show-floor]').forEach(el => { el.hidden = Number(el.dataset.showFloor) !== val; });
                container.querySelectorAll('[data-hide-floor]').forEach(el => { el.hidden = Number(el.dataset.hideFloor) === val; });
                if (!doorway) return;
                const here = val === doorway.floor;
                container.classList.toggle('doorway-floor', here);
                if (here) { // warm up the shop and the walk photos so stepping in is instant
                    buildScene(doorway.target);
                    builtContainers[doorway.target]?.querySelector('.cockpit-img')?.decode().catch(() => {});
                }
                if (!here && doorOpen) { doorOpen = false; container.classList.remove('doorway-open'); }
                doorwayHit.setAttribute('aria-label', doorOpen ? 'Step into the workshop' : 'Open the workshop door');
                doorwayHit.setAttribute('tabindex', here ? '0' : '-1');
                doorwayHit.setAttribute('aria-hidden', here ? 'false' : 'true');
            }

            function applyVal(val) {
                applyFloor(val);
                archNumber.textContent = String(val).padStart(2, '0');
                const hue = Math.round(val / 99 * 360);
                doorShape.setAttribute('fill', `hsla(${hue},90%,55%,0.35)`);
                doorShape.setAttribute('stroke', `hsl(${hue},100%,70%)`);
                doorShape.setAttribute('stroke-width', '0.5');
                archNumber.style.color = `hsl(${hue},80%,65%)`;
            }

            let winDragging = false;
            const onWinMouseMove = e => { if (winDragging) setFromSVGY(toSVGY(e.clientY)); };
            const onWinMouseUp   = () => { winDragging = false; };

            windowHit.addEventListener('mousedown', e => { winDragging = true; setFromSVGY(toSVGY(e.clientY)); });
            document.addEventListener('mousemove', onWinMouseMove);
            document.addEventListener('mouseup', onWinMouseUp);
            windowHit.addEventListener('touchstart', e => { setFromSVGY(toSVGY(e.touches[0].clientY)); e.preventDefault(); }, { passive: false });
            windowHit.addEventListener('touchmove',  e => { setFromSVGY(toSVGY(e.touches[0].clientY)); e.preventDefault(); }, { passive: false });

            // Listeners stay for the lifetime of the page (overlay is permanent)
        }
    }

};

// ── Workshop walk-in sounds (made in code, no sound files) ───────────────────
const clamp01 = v => Math.min(1, Math.max(0, v));
function walkAudio() {
    if (!_tickCtx) _tickCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (_tickCtx.state === 'suspended') _tickCtx.resume();
    return _tickCtx;
}
function noiseSource(ctx, secs) {
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * secs), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    return src;
}
// The door dissolves: a fluttering fizz that rises, with a falling sparkle.
function playDoorFizz() {
    try {
        const ctx = walkAudio(), t = ctx.currentTime, out = getDoorCompressor();
        const n = noiseSource(ctx, 0.9), bp = ctx.createBiquadFilter(), g = ctx.createGain(), flutter = ctx.createGain();
        bp.type = 'bandpass'; bp.Q.value = 3;
        bp.frequency.setValueAtTime(1400, t); bp.frequency.exponentialRampToValueAtTime(6500, t + 0.75);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.09, t + 0.06);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 0.85);
        const lfo = ctx.createOscillator(), lfoAmt = ctx.createGain();
        lfo.frequency.value = 26; lfoAmt.gain.value = 0.5; flutter.gain.value = 0.5;
        lfo.connect(lfoAmt); lfoAmt.connect(flutter.gain);
        n.connect(bp); bp.connect(flutter); flutter.connect(g); g.connect(out);
        const s = ctx.createOscillator(), sg = ctx.createGain();
        s.type = 'triangle';
        s.frequency.setValueAtTime(2600, t); s.frequency.exponentialRampToValueAtTime(700, t + 0.6);
        sg.gain.setValueAtTime(0.0001, t); sg.gain.linearRampToValueAtTime(0.018, t + 0.03);
        sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
        s.connect(sg); sg.connect(out);
        n.start(t); n.stop(t + 0.9); lfo.start(t); lfo.stop(t + 0.9); s.start(t); s.stop(t + 0.62);
    } catch (e) {}
}
// Being pulled in: a rising, hollow suck, like air rushing into something.
function playSuck(secs) {
    try {
        const ctx = walkAudio(), t = ctx.currentTime, out = getDoorCompressor();
        const n = noiseSource(ctx, secs + 0.1), bp = ctx.createBiquadFilter(), g = ctx.createGain();
        bp.type = 'bandpass'; bp.Q.value = 2.2;
        bp.frequency.setValueAtTime(220, t); bp.frequency.exponentialRampToValueAtTime(3200, t + secs);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + secs * 0.95);
        g.gain.exponentialRampToValueAtTime(0.0001, t + secs + 0.06);
        n.connect(bp); bp.connect(g); g.connect(out); n.start(t); n.stop(t + secs + 0.1);
        const o = ctx.createOscillator(), og = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(420, t + secs);
        og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.07, t + secs * 0.9);
        og.gain.exponentialRampToValueAtTime(0.0001, t + secs + 0.05);
        o.connect(og); og.connect(out); o.start(t); o.stop(t + secs + 0.08);
    } catch (e) {}
}
// Through the membrane: a soft whoosh and a bloop.
function playMembrane() {
    try {
        const ctx = walkAudio(), t = ctx.currentTime, out = getDoorCompressor();
        const n = noiseSource(ctx, 0.6), bp = ctx.createBiquadFilter(), g = ctx.createGain();
        bp.type = 'bandpass'; bp.Q.value = 1.2;
        bp.frequency.setValueAtTime(2800, t); bp.frequency.exponentialRampToValueAtTime(260, t + 0.5);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.13, t + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 0.55);
        n.connect(bp); bp.connect(g); g.connect(out); n.start(t); n.stop(t + 0.6);
        const o = ctx.createOscillator(), og = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(560, t + 0.04); o.frequency.exponentialRampToValueAtTime(80, t + 0.38);
        og.gain.setValueAtTime(0.0001, t + 0.04); og.gain.linearRampToValueAtTime(0.16, t + 0.07);
        og.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
        o.connect(og); og.connect(out); o.start(t + 0.04); o.stop(t + 0.47);
    } catch (e) {}
}

// ── Audio system (wired once to persistent buttons) ───────────────────────────
function initAudio() {
    if (typeof Howl === 'undefined') return;
    const ambient = new Howl({
        src: ['assets/ambient.mp3', 'assets/ambient.ogg'],
        loop: true, volume: 0,
        onloaderror: () => console.warn('bronsonwalker.com: ambient sound not found at assets/ambient.mp3')
    });
    audioUnmuteBtn.addEventListener('click', () => {
        if (!ambient.playing()) ambient.play();
        ambient.fade(0, 0.03, 3000);
        audioUnmuteBtn.style.display = 'none';
        audioMuteBtn.classList.add('visible');
    });
    audioMuteBtn.addEventListener('click', () => {
        ambient.fade(ambient.volume(), 0, 1500);
        setTimeout(() => ambient.pause(), 1600);
        audioMuteBtn.classList.remove('visible');
        audioUnmuteBtn.style.display = '';
    });
}

// ── Fullscreen overlay ────────────────────────────────────────────────────────
function initFullscreenOverlay() {
    const style = document.createElement('style');
    style.textContent = [
        '@keyframes overlayFlicker{0%{opacity:1}5%{opacity:0.1}12%{opacity:1}18%{opacity:0.15}26%{opacity:1}100%{opacity:0}}',
        '.fs-overlay{position:relative;overflow:hidden}',
        '.fs-overlay::after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(to bottom,transparent 0px,transparent 2px,rgba(0,0,0,0.12) 2px,rgba(0,0,0,0.12) 4px);pointer-events:none}',
        '.fs-return::after{display:none}', // no scanlines: just the photo, slightly soft
        '@keyframes enterPulse{0%,100%{box-shadow:0 0 8px rgba(245,184,0,0.3),inset 0 0 0 1.5px #F5B800}50%{box-shadow:0 0 20px rgba(245,184,0,0.7),inset 0 0 0 1.5px #F5B800}}'
    ].join('\n');
    document.head.appendChild(style);

    const overlay = document.createElement('div');
    overlay.className = 'fs-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(10,5,0,0.45);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);display:flex;align-items:center;justify-content:center;';

    const enterBtn = document.createElement('button');
    enterBtn.textContent = 'ENTER';
    enterBtn.style.cssText = 'font-family:Nunito,sans-serif;font-size:clamp(1rem,2vw,1.4rem);font-weight:700;letter-spacing:0.15em;color:#F5B800;background:#000;border:1.5px solid #F5B800;border-radius:8px;width:9em;padding:10px 0;cursor:pointer;box-shadow:0 0 8px rgba(245,184,0,0.3);transform:translateY(0);transition:box-shadow 0.08s,transform 0.08s;animation:enterPulse 2.4s ease-in-out infinite;';
    enterBtn.addEventListener('mousedown', () => {
        enterBtn.style.boxShadow = '0 0 4px rgba(245,184,0,0.2)';
        enterBtn.style.transform = 'translateY(4px)';
    });
    overlay.appendChild(enterBtn);

    function startDefrost() {
        overlay.style.transition = 'backdrop-filter 1.4s ease-out,-webkit-backdrop-filter 1.4s ease-out,background 1.4s ease-out';
        overlay.style.backdropFilter = 'blur(0px)';
        overlay.style.webkitBackdropFilter = 'blur(0px)';
        overlay.style.background = 'rgba(10,5,0,0)';
        setTimeout(() => {
            overlay.style.display = 'none';
            overlay.style.transition = '';
            overlay.style.backdropFilter = 'blur(14px)';
            overlay.style.webkitBackdropFilter = 'blur(14px)';
            overlay.style.background = 'rgba(10,5,0,0.45)';
        }, 1400);
    }

    // Only ever shown again after leaving: barely soft, so the place you're
    // coming back to is visible (blurred) behind a RETURN button.
    function showReturn() {
        overlay.classList.add('fs-return');
        enterBtn.textContent = 'RETURN';
        enterBtn.style.display = '';
        enterBtn.style.transform = 'translateY(0)';
        enterBtn.style.boxShadow = '0 0 8px rgba(245,184,0,0.3)';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:transparent;backdrop-filter:blur(2.5px);-webkit-backdrop-filter:blur(2.5px);display:flex;align-items:center;justify-content:center;';
    }

    function doEnterFullscreen() {
        const el = document.documentElement;
        const rfs = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
        if (rfs) {
            const p = rfs.call(el);
            if (p && p.then) {
                p.then(() => { try { screen.orientation.lock('landscape'); } catch(e) {} applyLandscapeIfNeeded(startDefrost); });
            } else {
                try { screen.orientation.lock('landscape'); } catch(e) {}
                applyLandscapeIfNeeded(startDefrost);
            }
        } else { startDefrost(); }
    }

    enterBtn.addEventListener('click', () => { enterBtn.style.display = 'none'; doEnterFullscreen(); });

    function onFullscreenExit() {
        if (!document.fullscreenElement && !document.webkitFullscreenElement) {
            document.body.style.cssText = '';
            showReturn();
        }
    }
    document.addEventListener('fullscreenchange', onFullscreenExit);
    document.addEventListener('webkitfullscreenchange', onFullscreenExit);
    window.addEventListener('pageshow', e => {
        if (e.persisted && !document.fullscreenElement) showReturn();
    });

    function applyLandscapeIfNeeded(callback) {
        setTimeout(() => {
            if (window.innerHeight > window.innerWidth) {
                const w = window.innerWidth, h = window.innerHeight;
                requestAnimationFrame(() => {
                    document.body.style.transform = 'rotate(-90deg)';
                    document.body.style.transformOrigin = 'top left';
                    document.body.style.width = h + 'px';
                    document.body.style.height = w + 'px';
                    document.body.style.position = 'absolute';
                    document.body.style.top = h + 'px';
                    document.body.style.left = '0';
                    document.body.style.overflow = 'hidden';
                    requestAnimationFrame(() => { requestAnimationFrame(() => { if (callback) callback(); }); });
                });
            } else { if (callback) callback(); }
        }, 50);
    }

    if (screen.orientation) {
        screen.orientation.addEventListener('change', () => {
            if (screen.orientation.type.startsWith('landscape')) {
                document.body.style.transform = '';
                document.body.style.transformOrigin = '';
                document.body.style.width = '';
                document.body.style.height = '';
                document.body.style.position = '';
                document.body.style.top = '';
                document.body.style.left = '';
                document.body.style.overflow = '';
            }
        });
    }

    document.documentElement.appendChild(overlay);
}

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
    loadEpisodes();         // start loading in background, don't block
    initAudio();
    initFullscreenOverlay();
    navigate(initialScene); // takes over static HTML container, starts neighbor preload
}

init();
