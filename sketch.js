/*
  Plinko board — a Galton board in Life Aquatic (Zissou) colours.
  p5.js port of plinko_board.pde. Open index.html in a browser.

  Mouse/touch: drag the sliders, click the chips and buttons on the right.
  Keys:  SPACE drop balls   R reset   E toggle expected numbers
         1-4 speed (slow / normal / fast / instant)
         UP/DOWN rows   LEFT/RIGHT left-odds (1%)   [ ] balls -/+1
*/

// ---------- palette ----------
const BLUE = '#3B9AB2', POWDER = '#78B7C5', RED = '#F21A00', YELLOW = '#EBCC2A',
      MUSTARD = '#E1AF00', BG = '#CFE5EA', INK = '#123744', MUT = '#3F6874',
      PANEL = '#F4F8F6', LINE = '#9FC8D1', PEG = '#F4F8F6';
const FONT = 'Jost, Futura, "Century Gothic", sans-serif';

// ---------- settings ----------
let n = 11, pL = 0.5, N = 100, speed = 1, showE = false;
const SEG = [0.42, 0.20, 0.075];   // seconds per peg row
const RATE = [4, 14, 70];          // balls released per second

// ---------- state ----------
let counts = [], resv = [], balls = [], P = [];
let toSpawn = 0, dropped = 0, acc = 0, sK = 0, sK2 = 0, running = false;

// ---------- geometry ----------
let bx, by, bw, bh, top_, dx, dy, cx, histTop, histBot, pr, br;
let sc = 1, sd = 1, sbw = 1;
// layout mode: wide (panel on the right) or narrow/phone (panel below the board)
let narrow = false, bt = 14, pX, pY, pW, pH, lastW = 0;
const PANEL_NARROW_H = 690;

// ---------- UI hit areas (rebuilt every frame) ----------
let hits = [];
const sliders = [[0, 0, 1], [0, 0, 1], [0, 0, 1]];
let dragging = -1;

class Ball {
  constructor() {
    this.path = [0]; let j = 0;
    for (let i = 0; i < n; i++) { if (random() >= pL) j++; this.path.push(j); }
    this.seg = -1; this.s = 0; this.fall = false; this.done = false; this.k = 0; this.slot = 0;
  }
}

// Works out the board and panel rectangles, returns the canvas size
function computeLayout() {
  const W = windowWidth;
  narrow = W < 900;
  if (narrow) {
    bx = 10; by = 108; bw = W - 20; bh = constrain(Math.round(W * 1.25), 360, 600); bt = 8;
    pX = 10; pY = by + bh + 14; pW = W - 20; pH = PANEL_NARROW_H;
    return [W, pY + pH + 16];
  }
  const H = Math.max(windowHeight, 800);
  bx = 20; by = 104; bw = W - 380; bh = H - by - 20; bt = 14;
  pX = W - 340; pY = by; pW = 320; pH = H - by - 20;
  return [W, H];
}

function setup() {
  const [w, h] = computeLayout();
  lastW = windowWidth;
  createCanvas(w, h);
  textFont(FONT);
  clearBoard();
}

function windowResized() {
  // phones fire resize when the address bar hides/shows; only width matters there
  if (windowWidth < 900 && windowWidth === lastW) return;
  lastW = windowWidth;
  const [w, h] = computeLayout();
  resizeCanvas(w, h); layoutBoard(); stackCalc();
}

// ---------- maths ----------
function pmf() {
  const pR = 1 - pL, out = []; let lc = 0;
  for (let k = 0; k <= n; k++) {
    if (k > 0) lc += Math.log(n - k + 1) - Math.log(k);
    if ((pR === 0 && k > 0) || (pL === 0 && k < n)) { out.push(0); continue; }
    const lp = lc + (k ? k * Math.log(pR) : 0) + (n - k ? (n - k) * Math.log(pL) : 0);
    out.push(Math.exp(lp));
  }
  return out;
}

// ---------- layout ----------
function layoutBoard() {
  const f = bt + 4, inX = bx + f, inW = bw - 2 * f, inY = by + f, inH = bh - 2 * f;
  top_ = inY + Math.max(narrow ? 18 : 24, inH * 0.06);
  dx = Math.min((inW - (narrow ? 8 : 20)) / (n + 1), inH * 0.52 / (Math.max(n, 1) * 0.87), 70);
  dy = dx * 0.87;
  cx = inX + inW / 2;
  histTop = top_ + n * dy + Math.max(10, dy * 0.5);
  histBot = inY + inH - 26;
  pr = constrain(dx * 0.09, 1.6, 5);
  br = constrain(dx * 0.2, 2.4, 9);
}

// largest stacked-ball size so the tallest expected/actual column still fits
function stackCalc() {
  sbw = dx * 0.86; const hH = histBot - histTop - 16;
  const M = Math.max(1, Math.max(...P) * N * 1.06, ...resv);
  sc = Math.max(1, Math.floor(sbw / (2 * br))); sd = Math.min(2 * br, sbw / sc);
  while (Math.ceil(M / sc) * sd > hH && sc < 4000) { sc++; sd = sbw / sc; }
}

const px = (r, j) => cx + (j - r / 2) * dx;
const py = r => top_ + r * dy;
const binX = k => cx + (k - n / 2) * dx;
function slotXY(k, i) {
  const row = Math.floor(i / sc), col = i % sc;
  const left = binX(k) - sbw / 2 + (sbw - sc * sd) / 2;
  return [left + (col + 0.5) * sd, histBot - (row + 0.5) * sd];
}

// ---------- simulation ----------
function land(k) { counts[k]++; dropped++; sK += k; sK2 += k * k; }

function ballPos(b) {
  const lift = br + pr;
  if (b.fall) {
    const [tx, ty] = slotXY(b.k, b.slot), x0 = binX(b.k), y0 = histTop + 4, s = b.s;
    return [x0 + (tx - x0) * Math.min(1, s * 1.6), y0 + (ty - y0) * s * s, br + (sd / 2 - br) * s];
  }
  if (b.seg < 0) return [cx, top_ - dy * 0.9 + dy * 0.9 * b.s * b.s - lift, br];
  const r = b.seg, j0 = b.path[r], j1 = b.path[r + 1];
  const x0 = px(r, j0), y0 = py(r) - lift;
  const x1 = r + 1 < n ? px(r + 1, j1) : binX(j1);
  const y1 = r + 1 < n ? py(r + 1) - lift : histTop + 4;
  const s = b.s;
  return [x0 + (x1 - x0) * s, y0 + (y1 - y0) * s * s - dy * 0.35 * Math.sin(Math.PI * s), br];
}

function step(dt) {
  acc += dt * RATE[speed];
  while (acc >= 1 && toSpawn > 0) { balls.push(new Ball()); toSpawn--; acc -= 1; }
  if (toSpawn === 0) acc = 0;
  for (const b of balls) {
    if (b.fall) {
      const dist = Math.max(0.25, (histBot - histTop) / bh * 2);
      b.s += dt / (SEG[speed] * dist);
      if (b.s >= 1) { b.done = true; land(b.k); }
      continue;
    }
    b.s += dt / SEG[speed];
    while (b.s >= 1 && !b.fall) {
      b.s -= 1; b.seg++;
      if (b.seg >= n) { b.fall = true; b.k = b.path[n]; b.slot = resv[b.k]++; b.s = 0; stackCalc(); }
    }
  }
  balls = balls.filter(b => !b.done);
  if (toSpawn === 0 && balls.length === 0) running = false;
}

function finishInstant() {
  for (const b of balls) { const k = b.fall ? b.k : b.path[n]; if (!b.fall) resv[k]++; land(k); }
  balls = [];
  while (toSpawn > 0) { const k = new Ball().path[n]; resv[k]++; land(k); toSpawn--; }
  running = false; stackCalc();
}

function clearBoard() {
  counts = new Array(n + 1).fill(0); resv = new Array(n + 1).fill(0); balls = [];
  toSpawn = 0; acc = 0; dropped = 0; sK = 0; sK2 = 0; running = false;
  P = pmf(); layoutBoard(); stackCalc();
}

function dropBalls() {
  clearBoard(); toSpawn = N;
  if (speed === 3) { finishInstant(); return; }
  balls.push(new Ball()); toSpawn--; running = true;
}

// ---------- drawing ----------
function draw() {
  const dt = Math.min(0.05, deltaTime / 1000);
  if (running) step(dt);
  background(BG);
  hits = [];
  drawHeader();
  drawBoard();
  drawPanel();
}

function setText(size, bold) { textSize(size); textStyle(bold ? BOLD : NORMAL); }

function drawHeader() {
  noStroke(); fill(INK); textAlign(LEFT, BASELINE);
  const sub = 'Each ball bounces left or right at every peg. Watch the bins fill toward the yellow marks.';
  if (narrow) {
    setText(32, true); text('Plinko board', 12, 44);
    fill(MUT); setText(14, false); textAlign(LEFT, TOP); textLeading(19);
    text(sub, 13, 56, width - 26, 44);
  } else {
    setText(44, true); text('Plinko board', 22, 58);
    fill(MUT); setText(15, false); text(sub, 24, 86);
  }
}

function drawBoard() {
  noStroke();
  fill(MUSTARD); rect(bx, by, bw, bh, narrow ? 12 : 18);
  fill(POWDER);  rect(bx + bt, by + bt, bw - 2 * bt, bh - 2 * bt, 6);
  fill(BLUE);    rect(bx + bt + 4, by + bt + 4, bw - 2 * bt - 8, bh - 2 * bt - 8, 4);

  // pegs
  fill(PEG);
  for (let r = 0; r < n; r++) for (let j = 0; j <= r; j++) circle(px(r, j), py(r), pr * 2);

  // column walls + floor
  stroke(255, 85); strokeWeight(1);
  for (let j = 0; j <= n + 1; j++) { const x = cx + (j - 0.5 - n / 2) * dx; line(x, histTop, x, histBot); }
  stroke(MUSTARD); strokeWeight(2);
  line(cx - (n / 2 + 0.5) * dx, histBot, cx + (n / 2 + 0.5) * dx, histBot);
  noStroke(); strokeWeight(1);

  // stacked balls
  fill(RED);
  const tiny = sd < 3.2;
  for (let k = 0; k <= n; k++) for (let i = 0; i < counts[k]; i++) {
    const [x, y] = slotXY(k, i);
    if (tiny) rect(x - sd / 2, y - sd / 2, sd + 0.4, sd + 0.4);
    else circle(x, y, sd * 0.92);
  }

  // expected level
  fill(YELLOW);
  for (let k = 0; k <= n; k++) {
    const e = P[k] * N; if (e < 0.05) continue;
    rect(binX(k) - sbw / 2, histBot - (e / sc) * sd - 1.25, sbw, 2.5);
  }

  // labels
  const fs = constrain(dx * 0.36, 10, 13), efs = constrain(dx * 0.32, 9, 13);
  textAlign(CENTER, BASELINE);
  for (let k = 0; k <= n; k++) {
    const x = binX(k), e = P[k] * N; let ey = null;
    if (showE && e >= 0.05 && dx >= 16) {
      ey = Math.max(histTop + efs, histBot - (e / sc) * sd - 5);
      setText(efs, true); fill(YELLOW);
      text(e < 10 ? e.toFixed(1) : Math.round(e).toLocaleString(), x, ey);
    }
    setText(fs, true);
    if (dx >= 24 && counts[k] > 0) {
      let y = Math.max(histTop + fs, histBot - Math.ceil(counts[k] / sc) * sd - 6);
      if (ey !== null && Math.abs(y - ey) < fs + 2) y = Math.max(histTop + fs, ey - efs - 3);
      fill(255); text(counts[k], x, y);
    }
    if (dx >= 18 || k % Math.ceil(18 / dx) === 0) { fill(255, 210); text(k, x, histBot + fs + 4); }
  }

  // balls in flight
  fill(RED);
  for (const b of balls) { const [x, y, r] = ballPos(b); circle(x, y, Math.max(1, r) * 2); }
}

function drawPanel() {
  const x = pX, w = pW;
  let y = pY;
  noStroke(); fill(PANEL); rect(x, y, w, pH, 16);
  fill(RED); rect(x, y, w, 6, 16, 16, 0, 0);
  const ix = x + 18, iw = Math.min(w - 36, 560); y += 34;

  // rows
  label('Rows', String(n), ix, iw, y);
  slider(0, ix, y + 18, iw, (n - 1) / 29); y += 58;

  // odds
  const lp = Math.round(pL * 100);
  label('Bounce odds', `Left ${lp}% · Right ${100 - lp}%`, ix, iw, y);
  slider(1, ix, y + 18, iw, pL); y += 46;
  y = chips(['50/50', '30/70', '70/30', '90/10'], ['pl50', 'pl30', 'pl70', 'pl90'], ix, y) + 22;

  // balls
  label('Balls to drop', N.toLocaleString(), ix, iw, y);
  slider(2, ix, y + 18, iw, Math.log10(N) / 4); y += 46;
  y = chips(['10', '100', '500', '2000'], ['n10', 'n100', 'n500', 'n2000'], ix, y) + 22;

  // speed
  label('Speed', '', ix, iw, y); y += 10;
  const sp = ['Slow', 'Normal', 'Fast', 'Instant'], sw = (iw - 12) / 4;
  for (let i = 0; i < 4; i++) {
    const bx2 = ix + i * (sw + 4), on = speed === i;
    if (on) { noStroke(); fill(BLUE); } else { stroke(LINE); fill(PANEL); }
    rect(bx2, y, sw, 34, 9); noStroke();
    fill(on ? 255 : INK); setText(14, true); textAlign(CENTER, CENTER);
    text(sp[i], bx2 + sw / 2, y + 17);
    hits.push({ x: bx2, y, w: sw, h: 34, id: 'sp' + i });
  }
  y += 48;

  // buttons
  const dw = iw * 0.64;
  fill(RED); rect(ix, y, dw, 44, 11);
  fill(255); setText(16, true); text('Drop balls', ix + dw / 2, y + 22);
  hits.push({ x: ix, y, w: dw, h: 44, id: 'drop' });
  stroke(LINE); fill(PANEL); rect(ix + dw + 8, y, iw - dw - 8, 44, 11); noStroke();
  fill(INK); text('Reset', ix + dw + 8 + (iw - dw - 8) / 2, y + 22);
  hits.push({ x: ix + dw + 8, y, w: iw - dw - 8, h: 44, id: 'reset' });
  y += 60;

  // toggle
  fill(showE ? MUSTARD : LINE); rect(ix, y, 44, 26, 13);
  fill(255); circle(ix + (showE ? 31 : 13), y + 13, 20);
  fill(INK); textAlign(LEFT, CENTER); setText(14, true);
  text('Show expected numbers', ix + 56, y + 13);
  hits.push({ x: ix, y: y - 6, w: iw, h: 38, id: 'toggle' });
  y += 42;

  // legend
  setText(13, false); fill(RED); circle(ix + 6, y, 12);
  fill(MUT); text('Balls landed', ix + 18, y);
  fill(YELLOW); rect(ix + 120, y - 6, 12, 12, 3);
  fill(MUT); text('Expected level', ix + 138, y);
  y += 22;

  // stats
  stroke(LINE); line(ix, y, ix + iw, y); noStroke(); y += 12;
  const pR = 1 - pL, ev = n * pR * pL;
  const m = dropped ? sK / dropped : 0, v = dropped ? Math.max(0, sK2 / dropped - m * m) : 0;
  let bk = 0; for (let k = 0; k <= n; k++) if (counts[k] > counts[bk]) bk = k;
  const cw = iw / 2, has = dropped > 0;
  stat('Dropped', `${dropped.toLocaleString()} / ${N.toLocaleString()}`, '', ix, y);
  stat('Fullest bin', has ? 'Bin ' + bk : '–', has ? counts[bk].toLocaleString() + ' balls' : '', ix + cw, y);
  y += 62;
  stat('Average bin (mean)', has ? m.toFixed(2) : '–', 'expected ' + (n * pR).toFixed(2), ix, y);
  y += 62;
  stat('Variance', has ? v.toFixed(2) : '–', 'expected ' + ev.toFixed(2), ix, y);
  stat('Std deviation', has ? Math.sqrt(v).toFixed(2) : '–', 'expected ' + Math.sqrt(ev).toFixed(2), ix + cw, y);
}

function label(l, val, x, w, y) {
  noStroke(); setText(15, true); fill(INK); textAlign(LEFT, BASELINE); text(l, x, y);
  fill(MUT); textAlign(RIGHT, BASELINE); text(val, x + w, y);
}

function slider(id, x, y, w, t) {
  sliders[id] = [x, y, w];
  t = constrain(t, 0, 1);
  noStroke(); fill(LINE); rect(x, y - 3, w, 6, 3);
  fill(BLUE); rect(x, y - 3, w * t, 6, 3);
  fill(dragging === id ? MUSTARD : BLUE); stroke(255); strokeWeight(3);
  circle(x + w * t, y, narrow ? 26 : 20); noStroke(); strokeWeight(1);
}

function chips(labels, ids, x, y) {
  setText(13, true); let cx2 = x;
  for (let i = 0; i < labels.length; i++) {
    const cw = textWidth(labels[i]) + 24;
    stroke(LINE); fill(PANEL); rect(cx2, y, cw, 30, 15); noStroke();
    fill(INK); textAlign(CENTER, CENTER); text(labels[i], cx2 + cw / 2, y + 15);
    hits.push({ x: cx2, y, w: cw, h: 30, id: ids[i] }); cx2 += cw + 6;
  }
  return y + 30;
}

function stat(l, big, small, x, y) {
  noStroke(); textAlign(LEFT, BASELINE);
  setText(13, false); fill(MUT); text(l, x, y + 12);
  setText(22, true); fill(INK); text(big, x, y + 38);
  setText(13, false); fill(MUT); text(small, x, y + 54);
}

// ---------- input ----------
function setRows(v) { v = constrain(v, 1, 30); if (v !== n) { n = v; clearBoard(); } }
function setPL(v) { v = constrain(v, 0, 1); if (Math.abs(v - pL) > 1e-6) { pL = v; clearBoard(); } }
function setN(v) { v = constrain(v, 1, 10000); if (v !== N) { N = v; if (!running) clearBoard(); else stackCalc(); } }

function applySlider(id, mx) {
  const [x, , w] = sliders[id];
  const t = constrain((mx - x) / w, 0, 1);
  if (id === 0) setRows(Math.round(1 + t * 29));
  if (id === 1) setPL(Math.round(t * 100) / 100);
  if (id === 2) setN(Math.round(Math.pow(10, t * 4)));
}

// returns true when the press hit a control (so the page should not scroll)
function pointerDown(mx, my) {
  const tol = narrow ? 22 : 14;
  for (let i = 0; i < 3; i++) {
    const [x, y, w] = sliders[i];
    if (mx >= x - 12 && mx <= x + w + 12 && Math.abs(my - y) <= tol) { dragging = i; applySlider(i, mx); return true; }
  }
  for (const h of hits) {
    if (mx >= h.x && mx <= h.x + h.w && my >= h.y && my <= h.y + h.h) { action(h.id); return true; }
  }
  return false;
}
function mousePressed() { if (pointerDown(mouseX, mouseY)) return false; }
function mouseDragged() { if (dragging >= 0) { applySlider(dragging, mouseX); return false; } }
function mouseReleased() { dragging = -1; }

// touch: only block scrolling when a finger is on a control
function touchStarted() { const t = touches[0]; if (t && pointerDown(t.x, t.y)) return false; }
function touchMoved() { if (dragging >= 0) { const t = touches[0]; if (t) applySlider(dragging, t.x); return false; } }
function touchEnded() { dragging = -1; }

function action(id) {
  if (id === 'drop') dropBalls();
  else if (id === 'reset') clearBoard();
  else if (id === 'toggle') showE = !showE;
  else if (id.startsWith('pl')) setPL(parseInt(id.slice(2), 10) / 100);
  else if (id.startsWith('n')) setN(parseInt(id.slice(1), 10));
  else if (id.startsWith('sp')) { speed = parseInt(id.slice(2), 10); if (speed === 3 && running) finishInstant(); }
}

function keyPressed() {
  if (key === ' ') { dropBalls(); return false; }
  if (key === 'r' || key === 'R') clearBoard();
  else if (key === 'e' || key === 'E') showE = !showE;
  else if (key >= '1' && key <= '4') action('sp' + (Number(key) - 1));
  else if (key === '[') setN(N - 1);
  else if (key === ']') setN(N + 1);
  else if (keyCode === UP_ARROW) { setRows(n + 1); return false; }
  else if (keyCode === DOWN_ARROW) { setRows(n - 1); return false; }
  else if (keyCode === LEFT_ARROW) { setPL(Math.round(pL * 100 - 1) / 100); return false; }
  else if (keyCode === RIGHT_ARROW) { setPL(Math.round(pL * 100 + 1) / 100); return false; }
}
