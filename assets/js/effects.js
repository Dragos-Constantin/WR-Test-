/* ==========================================================================
   effects.js: the decorative 3D background, card tilt and the quality governor

   The background is a drifting point cloud and a rotating icosahedron drawn on a
   canvas. It is cheap by design:
     - every connection is computed once (rotation never changes distances),
     - each frame is a handful of batched strokes instead of hundreds,
     - it draws at 30 frames per second and pauses while the page scrolls.
   A governor watches the real frame rate and lowers the quality, then switches
   the effects off, on a device that cannot keep up.
   ========================================================================== */
'use strict';

const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)').matches;

const Fx = (() => {
  const canvas = $('fx3d');
  const ctx = canvas.getContext('2d');

  /* Quality levels: 2 full, 1 lite, 0 off. */
  const LEVELS = [null, { points: 24, link: 0.64, fps: 20, dpr: 1 }, { points: 44, link: 0.58, fps: 30, dpr: 1.5 }];
  const TWO_PI = Math.PI * 2;
  const DEPTH = 3; /* camera distance for the perspective divide */

  let enabled = !REDUCED_MOTION; /* the visitor's choice: the 3D button */
  let level = 2; /* what the governor allows right now */
  let rgb = '47,95,208';
  let raf = 0;
  let width = 0;
  let height = 0;
  let pointerX = 0;
  let pointerY = 0;
  let easeX = 0;
  let easeY = 0;
  let lastDraw = 0;
  let scrolling = false;
  let scrollTimer = 0;

  /* ---------- geometry (built once) ---------- */

  const cloud = Array.from({ length: LEVELS[2].points }, () => [
    Math.random() * 2 - 1,
    Math.random() * 2 - 1,
    Math.random() * 2 - 1,
  ]);

  /* Pairs of cloud points that are close enough to be joined, with their distance. */
  const links = [];
  for (let i = 0; i < cloud.length; i++)
    for (let j = i + 1; j < cloud.length; j++) {
      const d = Math.hypot(cloud[i][0] - cloud[j][0], cloud[i][1] - cloud[j][1], cloud[i][2] - cloud[j][2]);
      if (d < LEVELS[1].link) links.push({ i, j, d });
    }

  const PHI = (1 + Math.sqrt(5)) / 2;
  const ICO_VERTICES = [
    [0, 1, PHI],
    [0, -1, PHI],
    [0, 1, -PHI],
    [0, -1, -PHI],
    [1, PHI, 0],
    [-1, PHI, 0],
    [1, -PHI, 0],
    [-1, -PHI, 0],
    [PHI, 0, 1],
    [-PHI, 0, 1],
    [PHI, 0, -1],
    [-PHI, 0, -1],
  ].map((v) => v.map((c) => c / PHI));
  const ICO_EDGES = [];
  for (let i = 0; i < 12; i++)
    for (let j = i + 1; j < 12; j++) {
      const [a, b] = [ICO_VERTICES[i], ICO_VERTICES[j]];
      if (Math.abs(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) - 2 / PHI) < 1e-6) ICO_EDGES.push([i, j]);
    }

  /* ---------- drawing ---------- */

  /* Rotate a point about the vertical axis, then the horizontal one. */
  function rotate(p, yaw, pitch, out) {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const x = p[0] * cy + p[2] * sy;
    const z = -p[0] * sy + p[2] * cy;
    out[0] = x;
    out[1] = p[1] * cp - z * sp;
    out[2] = p[1] * sp + z * cp;
  }

  const tmp = [0, 0, 0];
  const px = new Float32Array(cloud.length);
  const py = new Float32Array(cloud.length);
  const pz = new Float32Array(cloud.length);
  const pk = new Float32Array(cloud.length);
  const vx = new Float32Array(12);
  const vy = new Float32Array(12);
  const vz = new Float32Array(12);

  const color = (alpha) => `rgba(${rgb},${alpha})`;

  /* Stroke a set of segments in one path. */
  function strokeSegments(segments, alpha, lineWidth, xs, ys) {
    if (!segments.length) return;
    ctx.strokeStyle = color(alpha);
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (const [i, j] of segments) {
      ctx.moveTo(xs[i], ys[i]);
      ctx.lineTo(xs[j], ys[j]);
    }
    ctx.stroke();
  }

  function fillDots(indices, alpha, radius, xs, ys) {
    if (!indices.length) return;
    ctx.fillStyle = color(alpha);
    ctx.beginPath();
    for (const i of indices) {
      const r = radius(i);
      ctx.moveTo(xs[i] + r, ys[i]);
      ctx.arc(xs[i], ys[i], r, 0, TWO_PI);
    }
    ctx.fill();
  }

  function frame(t, dt) {
    const L = LEVELS[level];
    ctx.clearRect(0, 0, width, height);

    /* the cloud leans slightly toward the pointer */
    const ease = Math.min(1, (0.04 * dt) / 16.7);
    easeX += (pointerX - easeX) * ease;
    easeY += (pointerY - easeY) * ease;

    const yaw = t * 0.00011 + easeX * 0.45;
    const pitch = easeY * 0.3 + Math.sin(t * 0.0002) * 0.12;
    const scale = Math.max(width, height) * 0.52;
    const cx = width / 2;
    const cy = height / 2;

    for (let i = 0; i < L.points; i++) {
      rotate(cloud[i], yaw, pitch, tmp);
      const k = DEPTH / (DEPTH + tmp[2]);
      px[i] = cx + tmp[0] * scale * k;
      py[i] = cy + tmp[1] * scale * k;
      pz[i] = tmp[2];
      pk[i] = k;
    }

    /* connections, in three strengths (closer pairs are brighter) */
    const strong = [];
    const medium = [];
    const faint = [];
    for (const { i, j, d } of links) {
      if (i >= L.points || j >= L.points || d >= L.link) continue;
      const share = d / L.link;
      (share < 0.34 ? strong : share < 0.67 ? medium : faint).push([i, j]);
    }
    strokeSegments(faint, 0.05, 1, px, py);
    strokeSegments(medium, 0.1, 1, px, py);
    strokeSegments(strong, 0.16, 1, px, py);

    /* points: nearer ones are brighter */
    const near = [];
    const far = [];
    for (let i = 0; i < L.points; i++) (pz[i] < 0 ? near : far).push(i);
    fillDots(far, 0.16, (i) => 1 + 1.6 * pk[i], px, py);
    fillDots(near, 0.34, (i) => 1 + 1.6 * pk[i], px, py);

    /* the icosahedron in the top right corner */
    const small = width < 700;
    const radius = Math.min(width, height) * (small ? 0.1 : 0.15);
    const ox = small ? width * 0.82 : width * 0.86;
    const oy = small ? 110 : height * 0.26;
    const spinYaw = t * 0.0004 + easeX * 0.8;
    const spinPitch = t * 0.00025 + easeY * 0.5;
    for (let i = 0; i < 12; i++) {
      rotate(ICO_VERTICES[i], spinYaw, spinPitch, tmp);
      const k = DEPTH / (DEPTH + tmp[2] * 0.9);
      vx[i] = ox + tmp[0] * radius * 2 * k;
      vy[i] = oy + tmp[1] * radius * 2 * k;
      vz[i] = tmp[2];
    }
    const back = [];
    const front = [];
    for (const edge of ICO_EDGES) ((vz[edge[0]] + vz[edge[1]]) / 2 < 0 ? front : back).push(edge);
    strokeSegments(back, 0.2, 1.3, vx, vy);
    strokeSegments(front, 0.36, 1.3, vx, vy);
    fillDots([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 0.42, () => 2.2, vx, vy);
  }

  /* ---------- sizing, colour, start and stop ---------- */

  function resize() {
    const L = LEVELS[level] || LEVELS[1];
    const dpr = Math.min(window.devicePixelRatio || 1, L.dpr);
    width = document.documentElement.clientWidth || innerWidth;
    height = innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /* The lines take the page's accent colour, which changes with the theme. */
  function recolor() {
    const hex = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (m) {
      const n = parseInt(m[1], 16);
      rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(',');
    }
  }

  const isActive = () => enabled && level > 0;

  function start() {
    if (isActive() && !raf) raf = requestAnimationFrame(loop);
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  /* Apply the visitor's choice and the current level to the page. */
  function apply() {
    const on = isActive();
    document.body.classList.toggle('nofx', !on);
    $('fxb').setAttribute('aria-pressed', String(on));
    if (on) {
      recolor();
      resize();
      start();
    } else {
      stop();
      ctx.clearRect(0, 0, width, height);
    }
  }

  /* ---------- governor ---------- */

  const WINDOW = 90; /* frames per measurement */
  const WARM_UP_MS = 2500; /* ignore the page's own start-up work */
  const samples = [];
  let previous = 0;
  const bornAt = performance.now();

  function lowerQuality() {
    level -= 1;
    apply();
    savePrefs();
    toast(
      level > 0
        ? 'Visual effects were lightened to keep the page smooth.'
        : 'Visual effects were turned off to keep the page smooth. The 3D button turns them back on.',
    );
  }

  /* Called on every animation frame with its timestamp. */
  function govern(t) {
    const dt = t - previous;
    previous = t;
    if (t - bornAt < WARM_UP_MS || scrolling || document.hidden || dt > 200) {
      samples.length = 0;
      return;
    }
    samples.push(dt);
    if (samples.length < WINDOW) return;
    samples.sort((a, b) => a - b);
    const usual = samples[Math.floor(WINDOW * 0.1)]; /* this screen's normal frame time */
    const average =
      samples.slice(0, WINDOW - 5).reduce((sum, v) => sum + v, 0) / (WINDOW - 5); /* worst frames left out */
    samples.length = 0;
    if (average > Math.max(usual * 1.45, 22)) lowerQuality();
  }

  function loop(t) {
    raf = requestAnimationFrame(loop);
    govern(t);
    const L = LEVELS[level];
    if (!L || document.hidden || scrolling) return;
    if (t - lastDraw < 1000 / L.fps - 2) return;
    const dt = t - lastDraw;
    lastDraw = t;
    frame(t, dt);
  }

  /* ---------- events ---------- */

  function init() {
    addEventListener(
      'pointermove',
      (e) => {
        pointerX = (e.clientX / innerWidth - 0.5) * 2;
        pointerY = (e.clientY / innerHeight - 0.5) * 2;
      },
      { passive: true },
    );
    /* pause drawing while the page scrolls so scrolling gets the whole frame */
    addEventListener(
      'scroll',
      () => {
        scrolling = true;
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => (scrolling = false), 140);
      },
      { passive: true },
    );
    let resizeTimer = 0;
    addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => isActive() && resize(), 150);
    });
    document.addEventListener('visibilitychange', start);
    $('fxb').onclick = () => {
      /* when the effects are on, the button turns them off; otherwise it restores full quality */
      const turnOn = !isActive();
      enabled = turnOn;
      level = 2;
      samples.length = 0;
      apply();
      savePrefs();
    };
  }

  return {
    init,
    apply,
    recolor,
    isActive,
    get enabled() {
      return enabled;
    },
    get level() {
      return level;
    },
    /* restore what the visitor chose last time */
    restore(wasEnabled, lastLevel) {
      if (typeof wasEnabled === 'boolean') enabled = wasEnabled && !REDUCED_MOTION;
      if (lastLevel === 0 || lastLevel === 1 || lastLevel === 2) level = lastLevel;
    },
  };
})();

/* ---------- cards lean toward the pointer ---------- */

const TILT_TARGETS = '#side .card,#mlists .card,#slists .card,#chres .card,#hglance .card,#spot .card';
let tiltEl = null;
let tiltFrame = 0;

function tiltOff() {
  if (!tiltEl) return;
  tiltEl.style.setProperty('--rx', '0deg');
  tiltEl.style.setProperty('--ry', '0deg');
  tiltEl.style.setProperty('--gl', '0');
  tiltEl = null;
}

function initTilt() {
  document.addEventListener(
    'pointermove',
    (e) => {
      if (!Fx.isActive() || e.pointerType !== 'mouse') return;
      const hovered = e.target.closest?.(TILT_TARGETS);
      if (!hovered) return tiltOff();
      if (tiltEl && tiltEl !== hovered) tiltOff();
      tiltEl = hovered;
      if (tiltFrame) return;
      tiltFrame = requestAnimationFrame(() => {
        tiltFrame = 0;
        if (tiltEl !== hovered) return;
        const box = hovered.getBoundingClientRect();
        const x = (e.clientX - box.left) / box.width;
        const y = (e.clientY - box.top) / box.height;
        hovered.classList.add('tilt');
        hovered.style.setProperty('--ry', ((x - 0.5) * 8).toFixed(2) + 'deg');
        hovered.style.setProperty('--rx', ((0.5 - y) * 8).toFixed(2) + 'deg');
        hovered.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
        hovered.style.setProperty('--my', (y * 100).toFixed(1) + '%');
        hovered.style.setProperty('--gl', '1');
      });
    },
    { passive: true },
  );
  document.addEventListener('mouseleave', tiltOff);
}
