// The lamp. The pointer carries a light.
//
// With the lights on, it shows the notebook grid on the paper around the
// pointer, with a short afterglow where it has just been, and each figure it
// passes picks up a wash: a hint that the figure has a receipt.
//
// With the lights off, it is a flashlight. The page goes dark except where the
// light falls, every receipt on the page glints in the dark, and the light
// reads each one out when it lands on it.
//
// Plain DOM and two 2D canvases, no library. Nothing in this file runs until
// LampLoader imports it, on the first pointer move or the first time the
// lights are asked for. After that it redraws only when what it shows has
// changed, and its loop stops when there is nothing left to show.

export const LIGHTS_CHANGE = "pf-lights-change";

export type Lamp = {
  point(x: number, y: number): void;
  toggle(): void;
  set(off: boolean): void;
  destroy(): void;
};

type Sample = { x: number; y: number; t: number }; // page coordinates
type RGB = [number, number, number];

const GRID = 24; // the spacing scale's 24px step
const POOL = 170; // radius of the light with the lights on
const TRAIL_MS = 650; // how long the afterglow lasts
const TRAIL_STEP = 14; // distance between afterglow samples
const TRAIL_MAX = 20;
const REST_AFTER = 1600; // a still pointer lets the light fade, so it never sits on text
const REST_FADE = 900;
const NEAR = 84; // how close the light must be for a figure to pick up its wash
const READ = 72; // how close it must be to a receipt to read it out
const NOTE_CLEAR = 18; // the note keeps this far above the bar
const PAGE_CLEAR = 30; // and the last line of the page this far
const REVEAL_AFTER = 260; // the tags appear once the dark has mostly arrived
const FINISH_AFTER = 4000; // once every receipt is found, the lights come back up
const PULSE_EVERY = 33; // a still flashlight redraws this often, for the glints
const PAPER_PIXELS = 6e6; // most pixels either canvas may hold, so a large
const DARK_PIXELS = 3e6; // or dense screen costs no more per frame than a laptop
const TAGS = ".rcpt-tag, .src-tag";

// Reads a color token as plain sRGB. The tokens are written as hex or oklch,
// so both are worked out here. Nothing is painted to a canvas and read back,
// which privacy browsers treat as fingerprinting. Any other notation gets the
// fallback: the token's value when this was written.
function token(name: string, fallback: RGB): RGB {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const n = parseInt(hex[1].length === 3 ? hex[1].replace(/./g, "$&$&") : hex[1], 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }
  const ok = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*\)$/i.exec(value);
  if (!ok) return fallback;
  const lightness = Number(ok[1]) / (ok[2] ? 100 : 1);
  const chroma = Number(ok[3]);
  const hue = (Number(ok[4]) * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  // OKLab to linear sRGB with the matrices from its reference, then the sRGB curve.
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const [red, green, blue] = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((linear) => {
    const c = Math.min(1, Math.max(0, linear));
    return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
  });
  return Number.isFinite(red + green + blue) ? [red, green, blue] : fallback;
}

const rgba = (c: RGB, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

// 1 at the center, 0 at the edge, smooth at both ends.
const falloff = (u: number) => (u >= 1 ? 0 : 1 - u * u * (3 - 2 * u));

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

// How far a point is from a box; 0 inside it.
function reach(r: DOMRect, x: number, y: number): number {
  const dx = Math.max(r.left - x, 0, x - r.right);
  const dy = Math.max(r.top - y, 0, y - r.bottom);
  return Math.hypot(dx, dy);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function createLamp(): Lamp {
  const root = document.documentElement;
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduced = motion.matches;

  const ink = token("--color-ink-500", [122, 114, 102]);
  const night = token("--color-ink-900", [33, 29, 24]);
  const accent = token("--color-accent-500", [205, 80, 28]);
  const paperColor = token("--color-paper-0", [253, 251, 248]);

  // Everything the lamp adds to the page is drawn, not read: the receipts it
  // shows are already in the page's own markup for assistive technology.
  const paper = el("canvas", "lamp-paper");
  const dark = el("canvas", "lamp-dark");
  const note = el("div", "lamp-note");
  const noteCard = el("div", "lamp-note-card");
  const noteKind = el("span", "lamp-note-kind");
  const noteText = el("span", "lamp-note-text");
  noteCard.append(noteKind, noteText);
  note.append(noteCard);
  for (const node of [paper, dark, note]) node.setAttribute("aria-hidden", "true");

  const bar = el("div", "lamp-bar");
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Lights off");
  const barText = el("span", "lamp-bar-text");
  const barCount = el("span", "lamp-bar-count");
  // What to do and how many are found: said to a screen reader when they change.
  for (const node of [barText, barCount]) node.setAttribute("role", "status");
  const barOn = el("button", "lamp-bar-on", "Lights on");
  barOn.type = "button";
  bar.append(el("span", "lamp-bar-title", "Lights off"), barText, barCount, barOn);

  document.body.append(paper, dark, note, bar);
  const pctx = paper.getContext("2d");
  const dctx = dark.getContext("2d");

  let w = 0;
  let h = 0;
  let room = 66; // how far the top of the bar is above the foot of the window
  let dpr = 1;
  let ddpr = 1;
  let beam = 230;

  let tx = 0; // where the light is headed (viewport coordinates)
  let ty = 0;
  let lx = 0; // where it is
  let ly = 0;
  let hasPointer = false;
  let seenX = NaN; // the last pointer event's position, whether or not it moved
  let seenY = NaN;
  let keyboard = false;
  let focused: HTMLElement | null = null; // what a keyboard visitor's light is on
  let returnTo: HTMLElement | null = null; // where focus goes when the bar hides
  let moved = 0;
  let darkSince = 0; // when the lights last went off
  let last = 0;
  let raf = 0;

  let lightsOff = false;
  let mix = 0; // 0 lights on, 1 lights off, eased between
  let trail: Sample[] = [];
  let tip: Sample | null = null; // the newest afterglow sample, kept after it fades
  let tags: Element[] = [];
  let figures: HTMLElement[] = [];
  let listed = 0;
  let total = 0;
  let done = false;
  let revealed = false; // the tags are showing, so they can be found
  let covered = false; // a dialog is open over the page
  let reading: Element | null = null;
  const found = new Set<Element>();
  const near = new Set<HTMLElement>();
  let tagTimer = 0;
  let doneTimer = 0;

  // What each canvas last drew. A frame that would draw the same again is skipped.
  let paperBlank = true;
  let paperKey = "";
  let darkKey = "";
  let darkAt = 0;

  function size() {
    w = root.clientWidth;
    h = root.clientHeight;
    const area = Math.max(1, w * h);
    dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(PAPER_PIXELS / area));
    // The dark is soft gradients, so it needs far less resolution than the grid.
    ddpr = Math.min(dpr, 1.25, Math.sqrt(DARK_PIXELS / area));
    beam = clamp(Math.min(w, h) * 0.3, 170, 260);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    const dw = Math.round(w * ddpr);
    const dh = Math.round(h * ddpr);
    if (paper.width === pw && paper.height === ph && dark.width === dw && dark.height === dh) return;
    paper.width = pw;
    paper.height = ph;
    dark.width = dw;
    dark.height = dh;
    // Sizing a canvas wipes it. This runs after the frame's drawing and before
    // its paint, so both are drawn again now: a wiped dark canvas would show
    // the page fully lit for a frame.
    paperBlank = true;
    delete paper.dataset.on;
    paperKey = darkKey = "";
    cancelAnimationFrame(raf);
    raf = 0;
    frame(performance.now());
  }

  // The bar wraps onto more rows in a narrow window, so the room it takes is
  // measured, not assumed. The page is told as well (see lamp.css), so that
  // its last lines can scroll clear of the bar.
  function measureBar() {
    const gap = parseFloat(getComputedStyle(bar).bottom);
    room = Math.ceil(bar.offsetHeight + (Number.isFinite(gap) ? gap : 20));
    root.style.setProperty("--lamp-bar-room", `${room + PAGE_CLEAR}px`);
    darkKey = "";
  }

  function list(now: number) {
    listed = now;
    tags = Array.from(document.querySelectorAll(TAGS)).filter(
      (tag) => !tag.closest(".receipts-bar") && tag.getClientRects().length > 0,
    );
    figures = Array.from(document.querySelectorAll<HTMLElement>(".rcpt"));
    for (const tag of found) if (!tag.isConnected) found.delete(tag);
    total = tags.length;
  }

  // The bar's words are written only when they change. This is called a
  // couple of times a second, and a status message that is written again is
  // read out again.
  function say() {
    let text = "Each glow marks a receipt. Put the light on one to read it.";
    let count = `${Math.min(found.size, total)} of ${total} found`;
    if (!total) {
      text = "Move the light to look around.";
      count = "";
    } else if (done) {
      text = "That is every receipt on this page. Lights up in a moment.";
      count = `${total} of ${total} found`;
    }
    if (barText.textContent !== text) barText.textContent = text;
    if (barCount.textContent !== count) barCount.textContent = count;
  }

  // The receipt the light is on, read out in the dark beside the light. The
  // words are the tag's own: its label, and the note it carries as its title.
  function read(tag: Element | null) {
    if (tag === reading) return;
    reading?.classList.remove("lamp-reading");
    reading = tag;
    if (!tag) {
      delete note.dataset.on;
      return;
    }
    let label = "";
    for (const child of tag.childNodes) if (child.nodeType === Node.TEXT_NODE) label += child.textContent;
    noteKind.textContent = label.trim();
    noteText.textContent = tag.getAttribute("title") ?? "";
    note.dataset.on = "";
    tag.classList.add("lamp-reading");
  }

  // Puts the note where the light cannot reach while it reads this tag, so it
  // never covers lit text: to the right, else left, below, above. Returns the
  // point on the note that a line from the tag should meet.
  function placeNote(radius: number): [number, number] | null {
    if (!reading) return null;
    const r = reading.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const nw = note.offsetWidth;
    const nh = note.offsetHeight;
    const across = r.width / 2 + READ + radius + 12;
    const down = r.height / 2 + READ + radius + 12;
    const floor = h - room - NOTE_CLEAR - nh; // keep clear of the bar
    const fitX = (x: number) => Math.max(12, Math.min(x, w - nw - 12));
    const fitY = (y: number) => Math.max(12, Math.min(y, floor));
    let x: number;
    let y: number;
    let meet: [number, number] | null;
    let side: string; // which way the note sits from its tag; the card grows from the tag
    if (cx + across + nw <= w - 12) {
      x = cx + across;
      y = fitY(cy - nh / 2);
      meet = [x, y + nh / 2];
      side = "right";
    } else if (cx - across - nw >= 12) {
      x = cx - across - nw;
      y = fitY(cy - nh / 2);
      meet = [x + nw, y + nh / 2];
      side = "left";
    } else if (cy + down <= floor) {
      x = fitX(cx - nw / 2);
      y = cy + down;
      meet = [x + nw / 2, y];
      side = "below";
    } else if (cy - down - nh >= 12) {
      x = fitX(cx - nw / 2);
      y = cy - down - nh;
      meet = [x + nw / 2, y + nh];
      side = "above";
    } else {
      // No dark left to put it in: pin it under the tag instead.
      x = fitX(r.left);
      y = r.bottom + 10 > floor ? r.top - nh - 10 : r.bottom + 10;
      meet = null;
      side = "pin";
    }
    if (note.dataset.side !== side) note.dataset.side = side;
    note.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    return meet;
  }

  function clearNear() {
    for (const figure of near) figure.classList.remove("lamp-near");
    near.clear();
  }

  // The paper canvas is hidden while it is empty, so a page with no light on
  // it pays nothing for the canvas.
  function blankPaper() {
    if (paperBlank || !pctx) return;
    pctx.setTransform(1, 0, 0, 1, 0, 0);
    pctx.clearRect(0, 0, paper.width, paper.height);
    paperBlank = true;
    paperKey = "";
    delete paper.dataset.on;
  }

  // ---- the paper: grid, afterglow, and the warm pool ----
  function drawPaper(now: number, power: number, radius: number) {
    if (!pctx) return;
    if (power <= 0.01) {
      blankPaper();
      return;
    }

    const sx = window.scrollX;
    const sy = window.scrollY;
    // A still light with no afterglow left looks the same as it did last frame.
    const key = trail.length ? "" : `${lx},${ly},${radius},${power},${mix},${sx},${sy}`;
    if (key && key === paperKey) return;
    paperKey = key;
    if (paperBlank) {
      paperBlank = false;
      paper.dataset.on = "";
    }
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    pctx.clearRect(0, 0, w, h);

    const xs = [lx];
    const ys = [ly];
    const ws = [1];
    for (const s of trail) {
      const k = 1 - (now - s.t) / TRAIL_MS;
      if (k <= 0) continue;
      xs.push(s.x - sx);
      ys.push(s.y - sy);
      ws.push(k * k);
    }

    if (mix < 0.98) {
      const g = pctx.createRadialGradient(lx, ly, 0, lx, ly, radius);
      const a = 0.075 * power * (1 - mix);
      g.addColorStop(0, rgba(accent, a));
      g.addColorStop(0.55, rgba(accent, a * 0.45));
      g.addColorStop(1, rgba(accent, 0));
      pctx.fillStyle = g;
      pctx.fillRect(lx - radius, ly - radius, radius * 2, radius * 2);
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < xs.length; i++) {
      minX = Math.min(minX, xs[i] - radius);
      maxX = Math.max(maxX, xs[i] + radius);
      minY = Math.min(minY, ys[i] - radius);
      maxY = Math.max(maxY, ys[i] + radius);
    }
    minX = Math.max(minX, -GRID);
    minY = Math.max(minY, -GRID);
    maxX = Math.min(maxX, w + GRID);
    maxY = Math.min(maxY, h + GRID);

    // The grid belongs to the page: centered across, and it scrolls with the text.
    const cx = w / 2;
    const firstCol = Math.ceil((minX + sx - cx) / GRID);
    const lastCol = Math.floor((maxX + sx - cx) / GRID);
    const firstRow = Math.ceil((minY + sy) / GRID);
    const lastRow = Math.floor((maxY + sy) / GRID);
    const inkStyle = rgba(ink, 1);
    const accentStyle = rgba(accent, 1);
    let style = "";

    for (let row = firstRow; row <= lastRow; row++) {
      const gy = row * GRID - sy;
      for (let col = firstCol; col <= lastCol; col++) {
        const gx = cx + col * GRID - sx;
        let lit = 0;
        for (let i = 0; i < xs.length; i++) {
          const dx = gx - xs[i];
          const dy = gy - ys[i];
          const d2 = dx * dx + dy * dy;
          if (d2 >= radius * radius) continue;
          const v = ws[i] * falloff(Math.sqrt(d2) / radius);
          if (v > lit) lit = v;
        }
        if (lit < 0.03) continue;

        // A slight lens: points lean away from the light itself.
        let x = gx;
        let y = gy;
        const dx = gx - lx;
        const dy = gy - ly;
        const d = Math.hypot(dx, dy);
        if (d > 0.5 && d < radius) {
          const t = 1 - d / radius;
          const push = t * t * 7;
          x += (dx / d) * push;
          y += (dy / d) * push;
        }

        const next = lit > 0.8 ? accentStyle : inkStyle;
        if (next !== style) {
          style = next;
          pctx.fillStyle = style;
        }
        pctx.globalAlpha = Math.min(1, lit * 0.7 * power);
        if (row % 5 === 0 && col % 5 === 0) {
          // Every fifth point is a registration cross, as on survey paper.
          const arm = 3 + lit * 2;
          pctx.fillRect(x - arm, y - 0.5, arm * 2, 1);
          pctx.fillRect(x - 0.5, y - arm, 1, arm * 2);
        } else {
          pctx.beginPath();
          pctx.arc(x, y, 0.75 + lit * 0.95, 0, Math.PI * 2);
          pctx.fill();
        }
      }
    }
    pctx.globalAlpha = 1;
  }

  // ---- the dark: night, the glints, and the hole the light cuts ----
  function hole(x: number, y: number, r: number, a: number) {
    if (!dctx || r <= 0 || a <= 0) return;
    const g = dctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${a})`);
    g.addColorStop(0.42, `rgba(0,0,0,${a})`);
    g.addColorStop(0.7, `rgba(0,0,0,${a * 0.55})`);
    g.addColorStop(0.88, `rgba(0,0,0,${a * 0.14})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    dctx.fillStyle = g;
    dctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // The dimmer light a real beam throws around its bright center.
  function spill(x: number, y: number, r: number, a: number) {
    if (!dctx) return;
    const g = dctx.createRadialGradient(x, y, r * 0.35, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${a})`);
    g.addColorStop(0.6, `rgba(0,0,0,${a * 0.45})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    dctx.fillStyle = g;
    dctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  function drawDark(now: number, radius: number) {
    if (!dctx) return;
    const sx = window.scrollX;
    const sy = window.scrollY;
    // With a dialog over the page, the light finds nothing underneath it.
    const seeing = revealed && mix > 0.9 && !covered;

    // The glints pulse, so a still flashlight is still redrawn, but only about
    // thirty times a second. With motion reduced they hold steady, and a still
    // flashlight is redrawn only when the receipts are counted again (see
    // list), a little under twice a second.
    const key = trail.length ? "" : `${lx},${ly},${radius},${mix},${sx},${sy},${found.size},${seeing},${listed}`;
    if (key && key === darkKey && (reduced || now - darkAt < PULSE_EVERY)) return;
    darkKey = key;
    darkAt = now;

    dctx.setTransform(ddpr, 0, 0, ddpr, 0, 0);
    dctx.globalCompositeOperation = "source-over";
    dctx.globalAlpha = 1;
    dctx.fillStyle = rgba(night, 1);
    dctx.fillRect(0, 0, w, h);

    let nearest: Element | null = null;
    let nearestAt = READ;
    let readingAt = Infinity;
    let changed = false;

    tags.forEach((tag, i) => {
      const r = tag.getBoundingClientRect();
      if (!r.width || r.bottom < -40 || r.top > h + 40) return;
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      if (seeing) {
        const d = reach(r, lx, ly);
        if (d < nearestAt) {
          nearestAt = d;
          nearest = tag;
        }
        if (tag === reading) readingAt = d;
        if (!found.has(tag) && d < radius * 0.42) {
          found.add(tag);
          changed = true;
        }
      }
      if (found.has(tag)) {
        dctx.globalAlpha = 0.3;
        dctx.fillStyle = rgba(paperColor, 1);
        dctx.beginPath();
        dctx.arc(x, y, 1.2, 0, Math.PI * 2);
        dctx.fill();
        return;
      }
      const pulse = reduced ? 0.85 : 0.6 + 0.4 * Math.sin(now / 520 + i * 1.7);
      const g = dctx.createRadialGradient(x, y, 0, x, y, 15);
      g.addColorStop(0, rgba(accent, 0.95 * pulse));
      g.addColorStop(0.35, rgba(accent, 0.4 * pulse));
      g.addColorStop(1, rgba(accent, 0));
      dctx.globalAlpha = 1;
      dctx.fillStyle = g;
      dctx.fillRect(x - 15, y - 15, 30, 30);
      dctx.globalAlpha = 0.55 + 0.45 * pulse;
      dctx.fillStyle = rgba(paperColor, 1);
      dctx.beginPath();
      dctx.arc(x, y, 1.5, 0, Math.PI * 2);
      dctx.fill();
    });
    dctx.globalAlpha = 1;
    if (changed && total > 0 && found.size >= total) done = true;

    // The receipt being read holds until the light has clearly moved on, so
    // the note does not flicker at the edge of its range.
    let next: Element | null = seeing ? nearest : null;
    if (seeing && reading && next !== reading && readingAt < READ + 26) {
      const clearlyNearer = next !== null && (nearestAt < readingAt / 2 || readingAt - nearestAt > 12);
      if (!clearlyNearer) next = reading;
    }
    read(next);
    // Once every receipt is found the lights come back up, but never while one
    // is being read: the wait starts when the light leaves the last note, and
    // starts over if it goes back to one.
    if (done && reading) {
      window.clearTimeout(doneTimer);
      doneTimer = 0;
    } else if (done && !doneTimer) {
      doneTimer = window.setTimeout(() => set(false), FINISH_AFTER);
    }
    const meet = placeNote(radius);
    if (reading && meet) {
      // A line from the receipt to its note. It is drawn before the light is
      // cut out, so it shows only in the dark and never crosses lit text.
      const r = reading.getBoundingClientRect();
      dctx.strokeStyle = rgba(accent, 0.7);
      dctx.lineWidth = 1;
      dctx.beginPath();
      dctx.moveTo(r.left + r.width / 2, r.top + r.height / 2);
      dctx.lineTo(meet[0], meet[1]);
      dctx.stroke();
    }

    dctx.globalCompositeOperation = "destination-out";
    for (const s of trail) {
      const k = 1 - (now - s.t) / TRAIL_MS;
      if (k > 0) hole(s.x - sx, s.y - sy, radius * (0.72 + 0.28 * k), k * k * 0.8);
    }
    spill(lx, ly, radius * 1.9, 0.2);
    hole(lx, ly, radius, 1);
    dctx.globalCompositeOperation = "source-over";

    if (changed) say();
  }

  // Figures near the light pick up their wash while the lights are on.
  function washFigures(power: number) {
    if (lightsOff || power <= 0.2) {
      if (near.size) clearNear();
      return;
    }
    // Every figure is measured before any class changes, so nothing is
    // measured against a layout this loop has just disturbed.
    const hits = figures.map((figure) => {
      const r = figure.getBoundingClientRect();
      return r.width > 0 && r.bottom > 0 && r.top < h && reach(r, lx, ly) < NEAR;
    });
    figures.forEach((figure, i) => {
      if (hits[i] === near.has(figure)) return;
      if (hits[i]) near.add(figure);
      else near.delete(figure);
      figure.classList.toggle("lamp-near", hits[i]);
    });
  }

  function frame(now: number) {
    raf = 0;
    const dt = clamp(last ? now - last : 16, 0, 64);
    last = now;

    covered = lightsOff && document.querySelector('[role="dialog"]') !== null;

    // Focusing an element can scroll the page after focus lands, so a keyboard
    // visitor's light keeps to the element itself, not to where it was. If the
    // element leaves the window, the light waits at the nearest edge.
    if (lightsOff && keyboard && focused) {
      if (focused.isConnected) {
        const r = focused.getBoundingClientRect();
        tx = clamp(r.left + r.width / 2, 0, w);
        ty = clamp(r.top + r.height / 2, 0, h);
      } else focused = null;
    }

    const follow = reduced ? 1 : 1 - Math.exp(-dt / 55);
    lx += (tx - lx) * follow;
    ly += (ty - ly) * follow;
    if (Math.abs(tx - lx) < 0.05 && Math.abs(ty - ly) < 0.05) {
      lx = tx;
      ly = ty;
    }

    const goal = lightsOff ? 1 : 0;
    mix += (goal - mix) * (reduced ? 1 : 1 - Math.exp(-dt / 170));
    if (Math.abs(goal - mix) < 0.004) mix = goal;

    // The afterglow, kept in page coordinates so it stays on the paper when
    // the page scrolls under it. A light that has not moved leaves none.
    // Neither does a lamp with no light showing: before the first pointer move
    // it sits at the window's corner, and a sample left there would show as a
    // patch of light in that corner when the dark arrives; and once a resting
    // light has faded, a page that keeps scrolling must not keep the loop
    // awake by laying down samples nobody can see.
    if (reduced) {
      trail = [];
      tip = null;
    } else {
      const px = lx + window.scrollX;
      const py = ly + window.scrollY;
      const lit = lightsOff || mix > 0 || (hasPointer && now - moved < REST_AFTER + REST_FADE);
      if (lit && (!tip || Math.hypot(px - tip.x, py - tip.y) > TRAIL_STEP)) {
        tip = { x: px, y: py, t: now };
        trail.push(tip);
      }
      while (trail.length && now - trail[0].t > TRAIL_MS) trail.shift();
      if (trail.length > TRAIL_MAX) trail = trail.slice(-TRAIL_MAX);
    }

    if (now - listed > 600) {
      list(now);
      if (revealed) say();
    }

    const idle = now - moved;
    const rest = !hasPointer ? 0 : idle < REST_AFTER ? 1 : Math.max(0, 1 - (idle - REST_AFTER) / REST_FADE);
    const power = Math.max(mix, reduced ? 0 : rest);
    const open = 0.55 + 0.45 * mix * mix * (3 - 2 * mix);
    const radius = mix > 0 ? POOL + (beam * open - POOL) * mix : POOL;

    drawPaper(now, power, radius);
    if (mix > 0) drawDark(now, beam * open);
    else if (reading) read(null);
    washFigures(power);

    const settling = lx !== tx || ly !== ty;
    if (lightsOff || mix > 0 || settling || power > 0.01 || trail.length) wake();
    else last = 0;
  }

  function wake() {
    if (raf || document.hidden) return;
    if (reduced && !lightsOff && mix === 0) {
      // With motion reduced, no light follows the pointer. The lamp stays
      // still unless the visitor asks for the dark.
      blankPaper();
      clearNear();
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  function point(x: number, y: number) {
    // The first move places the light, and so does a move after the light has
    // faded out: it should not sweep in from wherever it last rested. If the
    // dark is up, the beam is on screen, so it travels to the pointer instead.
    if (mix === 0 && (!hasPointer || paperBlank)) {
      lx = x;
      ly = y;
      tip = null;
      trail = [];
    }
    hasPointer = true;
    keyboard = false;
    tx = x;
    ty = y;
    moved = performance.now();
    wake();
  }

  function set(off: boolean) {
    if (off === lightsOff) return;
    lightsOff = off;
    window.clearTimeout(tagTimer);
    window.clearTimeout(doneTimer);
    doneTimer = 0;
    if (off) {
      darkSince = performance.now();
      found.clear();
      done = false;
      if (!hasPointer) {
        // No pointer has been seen, so the keyboard asked for this. The light
        // starts on whatever has focus, or near the top of the window.
        const active = document.activeElement;
        if (active instanceof HTMLElement && active !== document.body && !bar.contains(active)) {
          keyboard = true;
          focused = returnTo = active;
          const r = active.getBoundingClientRect();
          tx = lx = clamp(r.left + r.width / 2, 0, w);
          ty = ly = clamp(r.top + r.height / 2, 0, h);
        } else {
          tx = lx = w / 2;
          ty = ly = h * 0.42;
        }
      }
      root.dataset.lights = "off";
      dark.dataset.on = "";
      bar.dataset.on = "";
      barText.textContent = "";
      barCount.textContent = "";
      // The bar is about to cover the foot of the window. If the control that
      // asked for the dark is down there, the page moves it clear (lamp.css
      // gives the page the room to do it).
      const asked = document.activeElement;
      if (asked instanceof HTMLElement && asked !== document.body && !bar.contains(asked)) {
        const r = asked.getBoundingClientRect();
        if (r.top < h && r.bottom > h - room - PAGE_CLEAR) asked.scrollIntoView({ block: "nearest" });
      }
      // The tags appear once it is mostly dark, so the text does not visibly reflow.
      tagTimer = window.setTimeout(() => {
        root.dataset.lampTags = "";
        revealed = true;
        list(performance.now());
        say();
      }, REVEAL_AFTER);
    } else {
      revealed = false;
      read(null);
      delete root.dataset.lampTags;
      delete root.dataset.lights;
      delete dark.dataset.on;
      delete bar.dataset.on;
      moved = performance.now();
      // The bar is about to hide. If focus is on its button, it goes back to
      // where it came from, or to the nav's switch, instead of being dropped.
      if (bar.contains(document.activeElement)) {
        const toggle = document.querySelector<HTMLElement>(".lights-toggle");
        const back = [returnTo, toggle].find((node) => node?.isConnected && node.getClientRects().length > 0);
        back?.focus({ preventScroll: true });
      }
    }
    window.dispatchEvent(new Event(LIGHTS_CHANGE));
    wake();
  }

  // Only a pointer that has really moved counts. Some browsers send a move
  // when the page scrolls under a pointer that is resting; acting on that
  // would take the light away from a keyboard visitor on every Tab that
  // scrolls, and would keep a resting light from ever fading. So the first
  // event only records where the pointer is, and one at the same place as the
  // last is ignored.
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    const still = Number.isNaN(seenX) || (e.clientX === seenX && e.clientY === seenY);
    seenX = e.clientX;
    seenY = e.clientY;
    if (!still) point(e.clientX, e.clientY);
  };
  // The grid is fixed to the page, so it has to follow a scroll, but only
  // while there is light on it to show it.
  const onScroll = () => {
    if (lightsOff || mix > 0 || !paperBlank) wake();
  };
  // Heard on the way down, before the command menu or the specs overlay has
  // handled the same key: an Escape that closes one of those leaves the lights
  // alone. So does that same Escape if it is still held down once the menu
  // has gone: one press closes one layer, and it takes a fresh press to bring
  // the lights up.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Tab") keyboard = true;
    if (e.key === "Escape" && !e.repeat && lightsOff && !document.querySelector('[role="dialog"]')) set(false);
  };
  // A keyboard visitor's light goes wherever focus goes.
  const onFocus = (e: FocusEvent) => {
    const target = e.target;
    if (!(target instanceof HTMLElement) || bar.contains(target)) return;
    returnTo = target;
    if (!keyboard) return;
    focused = target;
    if (lightsOff) wake();
  };
  const onVisible = () => {
    if (document.hidden) {
      cancelAnimationFrame(raf);
      raf = 0;
      last = 0;
    } else wake();
  };
  const onMotion = () => {
    reduced = motion.matches;
    paperKey = darkKey = "";
    wake();
  };
  // The bar can come up right under the pointer, so the second click of a
  // double click on whatever asked for the dark must not land on its button.
  const onBarClick = () => {
    if (performance.now() - darkSince > 500) set(false);
  };

  // The canvas fills the window, so its box changes whenever the window does,
  // and also when a scrollbar comes or goes, which a resize event would miss.
  const resized = new ResizeObserver(size);
  resized.observe(paper);
  const barSized = new ResizeObserver(measureBar);
  barSized.observe(bar);

  // The first-visit intro plays underneath the dark, so replaying it brings
  // the lights up first.
  const intro = new MutationObserver(() => {
    if (root.dataset.intro === "play") set(false);
  });
  intro.observe(root, { attributes: true, attributeFilter: ["data-intro"] });

  window.addEventListener("pointermove", onPointer, { passive: true });
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("keydown", onKey, true);
  document.addEventListener("focusin", onFocus);
  document.addEventListener("visibilitychange", onVisible);
  motion.addEventListener("change", onMotion);
  barOn.addEventListener("click", onBarClick);
  size();

  return {
    point,
    set,
    toggle: () => set(!lightsOff),
    destroy() {
      cancelAnimationFrame(raf);
      window.clearTimeout(tagTimer);
      window.clearTimeout(doneTimer);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", onKey, true);
      resized.disconnect();
      barSized.disconnect();
      intro.disconnect();
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      motion.removeEventListener("change", onMotion);
      barOn.removeEventListener("click", onBarClick);
      clearNear();
      read(null);
      delete root.dataset.lampTags;
      delete root.dataset.lights;
      root.style.removeProperty("--lamp-bar-room");
      paper.remove();
      dark.remove();
      note.remove();
      bar.remove();
      if (lightsOff) window.dispatchEvent(new Event(LIGHTS_CHANGE));
    },
  };
}
