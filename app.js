(function () {
'use strict';
// ============================================================== constants
var GRID = 16, LAYERS = 4, SLOTS = 8;
// New voices go at the end: pattern files store a voice by its number.
var WAVE_NAMES = ['Sine', 'Tri', 'Saw', 'Square', 'Bell', 'Pluck', 'Keys', 'Wood', 'Organ', 'Strings'];
var WAVE_HINTS = ['a pure, soft tone', 'mellow and hollow', 'bright and buzzy', 'reedy, like a game console', 'a struck metal bar',
  'a plucked string', 'an electric piano', 'a marimba bar', 'drawbars, held for the whole note', 'bowed, swells in and holds'];
var KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
var SCALE_NAMES = ['Major', 'Nat Minor', 'Harm Minor', 'Dorian', 'Phrygian', 'Lydian',
  'Mixolydian', 'Major Pent', 'Minor Pent', 'Blues', 'Whole Tone', 'Chromatic'];
// The two looks. app.html has the page's colours as tokens; these are the ones
// drawn on the canvases. On the dark glass light is added; on the white one,
// where adding light shows nothing, colour is laid over it instead.
var LOOKS = {
  dark: { bar: '#171a20', cell: ['#0c0f13', '#12161c'], touch: 'rgba(200,220,245,.07)', line: 'rgba(150,172,205,.17)', beatLine: 'rgba(165,188,222,.24)',
    glass: ['#0a0c10', '#08090c'], tick: 'rgba(123,134,154,.22)', tickBeat: 'rgba(150,162,184,.75)', root: 'rgba(87,224,200,.8)',
    head: 'rgba(165,200,245,.11)', headTick: '#9ff5e4', headGlow: '#57e0c8', halo: 'screen', light: 'lighter', scope: '#57e0c8', scopeMid: 'rgba(87,224,200,.12)', scopeGlow: 4 },
  light: { bar: '#f2f4f7', cell: ['#fbfcfd', '#eef1f5'], touch: 'rgba(60,80,110,.08)', line: 'rgba(70,90,120,.2)', beatLine: 'rgba(60,80,110,.32)',
    glass: ['#eef1f5', '#eef1f5'], tick: 'rgba(70,85,110,.25)', tickBeat: 'rgba(60,75,100,.75)', root: 'rgba(8,112,95,.85)',
    head: 'rgba(30,70,120,.1)', headTick: '#08705f', headGlow: 'rgba(16,195,164,.9)', halo: 'multiply', light: 'source-over', scope: '#15231e', scopeMid: 'rgba(21,35,30,.16)', scopeGlow: 0 }
};
var LOOK, LAYER_COL, LAYER_RGB;
function readLook() {
  LOOK = LOOKS[document.documentElement.dataset.look === 'light' ? 'light' : 'dark'];
  var cs = getComputedStyle(document.documentElement);
  LAYER_COL = [1, 2, 3, 4].map(function (n) { return cs.getPropertyValue('--l' + n).trim(); });
  LAYER_RGB = LAYER_COL.map(function (h) { return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)]; });
}
readLook();
var FILE_MAGIC = 'TENORILOOP', FILE_VER = 1;
var STORE = 'tenori-loop:';
var COARSE = window.matchMedia && matchMedia('(pointer: coarse)').matches;
var CALM = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

var DSP_SRC = document.getElementById('dsp-src').textContent;
var T = window.TENORI;   // the same engine runs here for the fallback and the pitch maths

// ================================================================== state
var S = {
  cells: new Uint8Array(LAYERS * GRID * GRID),
  wave: [5, 0, 1, 4], oct: [0, -1, 1, 0], mute: [0, 0, 0, 0],
  P: { playing: false, bpm: 112, swing: 0.18, noteLen: 0.40, echo: 0.35, master: 0.80, keyRoot: 9, scaleIdx: 8 }
};
var curLayer = 0, curTab = 'voice';
function ci(L, c, r) { return (L * GRID + c) * GRID + r; }

// ================================================================== audio
var A = { ctx: null, node: null, engine: null, analyser: null, ok: false, mode: '', queue: [], starting: false };

function postState() {
  var m = { type: 'state', cells: S.cells.slice(), wave: S.wave.slice(), oct: S.oct.slice(), mute: S.mute.slice(), P: Object.assign({}, S.P) };
  if (A.node && A.mode === 'worklet') A.node.port.postMessage(m);
  else if (A.engine) A.engine.message(m);
}
function audition(L, r) {
  if (!A.ok || S.mute[L]) return;
  var m = { type: 'audition', L: L, row: r };
  if (A.mode === 'worklet') A.node.port.postMessage(m); else A.engine.message(m);
}

function workletSource(maxV) {
  return DSP_SRC + '\nclass TenoriProc extends AudioWorkletProcessor {\n' +
    ' constructor(o) { super(); this.E = TENORI.TenoriEngine(sampleRate, (o.processorOptions && o.processorOptions.maxV) || ' + maxV + ');\n' +
    '   this.port.onmessage = (e) => this.E.message(e.data); }\n' +
    ' process(ins, outs) { const o = outs[0]; if (!o || !o[0]) return true;\n' +
    '   this.E.render(o[0], o[1] || o[0], o[0].length, currentTime);\n' +
    '   if (this.E.events.length) { this.port.postMessage(this.E.events); this.E.events = []; }\n' +
    '   return true; }\n}\nregisterProcessor("tenori-loop", TenoriProc);\n';
}

function ensureAudio() {
  if (A.ctx) { if (A.ctx.state !== 'running') A.ctx.resume(); return; }
  var AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) { toast('This browser has no Web Audio', true); return; }
  try { A.ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { A.ctx = new AC(); }
  var ctx = A.ctx;
  ctx.resume();
  A.analyser = ctx.createAnalyser();
  A.analyser.fftSize = 1024;
  A.analyser.connect(ctx.destination);
  var maxV = COARSE ? 24 : 32;

  function useScriptProcessor(reason) {
    var E = T.TenoriEngine(ctx.sampleRate, maxV);
    var sp = ctx.createScriptProcessor(COARSE ? 2048 : 1024, 0, 2);
    sp.onaudioprocess = function (e) {
      var b = e.outputBuffer;
      E.render(b.getChannelData(0), b.getChannelData(1), b.length, e.playbackTime);
      if (E.events.length) { pushEvents(E.events); E.events = []; }
    };
    sp.connect(A.analyser);
    A.engine = E; A.node = sp; A.mode = 'script'; A.ok = true;
    postState();
    if (reason) console.info('Tenori·Loop: using ScriptProcessor (' + reason + ')');
  }

  if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') { useScriptProcessor('no AudioWorklet'); return; }
  var src = workletSource(maxV);
  var urls = [];
  try { urls.push(URL.createObjectURL(new Blob([src], { type: 'application/javascript' }))); } catch (e) {}
  urls.push('data:application/javascript;charset=utf-8,' + encodeURIComponent(src));
  A.starting = true;
  (function tryNext(i) {
    if (i >= urls.length) { A.starting = false; useScriptProcessor('worklet module refused'); return; }
    ctx.audioWorklet.addModule(urls[i]).then(function () {
      var node = new AudioWorkletNode(ctx, 'tenori-loop', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { maxV: maxV } });
      node.port.onmessage = function (e) { pushEvents(e.data); };
      node.connect(A.analyser);
      A.node = node; A.mode = 'worklet'; A.ok = true; A.starting = false;
      postState();
    }).catch(function () { tryNext(i + 1); });
  })(0);
}

function pushEvents(evs) { for (var i = 0; i < evs.length; i++) A.queue.push(evs[i]); if (A.queue.length > 256) A.queue.splice(0, A.queue.length - 256); }

// The context time now leaving the speaker. Steps are released to the screen
// only when they get here, so the lights match what you hear.
function audibleTime() {
  var ctx = A.ctx;
  if (!ctx) return 0;
  if (ctx.getOutputTimestamp) {
    var ts = ctx.getOutputTimestamp();
    if (ts && ts.contextTime > 0) return ts.contextTime;
  }
  return ctx.currentTime - (ctx.baseLatency || 0) - (ctx.outputLatency || 0);
}

// ================================================================== grid canvas
var cv = document.getElementById('grid'), g = cv.getContext('2d');
var G = { side: 0, dpr: 1, pad: 0, cell: 0, spr: null };
var flash = new Float32Array(LAYERS * GRID * GRID);
var ripples = [];
var displayStep = -1, stepAt = 0, stepLen = 0.125;

function cellX(c) { return G.pad + c * G.cell; }
function cellY(r) { return G.pad + (GRID - 1 - r) * G.cell; }

// The matrix is one sheet of dark glass with a fine grid printed on it. There
// are no keys: a cell is only an area that senses touch, with a light under it.
// Each state of a cell is drawn once per size into a sprite.
function makeSprites(forceCs) {
  var cs = forceCs || Math.max(6, Math.round(G.cell));
  function mk(fn) { var c = document.createElement('canvas'); c.width = cs; c.height = cs; fn(c.getContext('2d')); return c; }
  function mix(c, k, w) { return c.map(function (v) { return Math.min(255, Math.round(v * k + 255 * (w || 0))); }).join(','); }
  var ln = Math.max(1, Math.round(cs * 0.022));                   // the printed line, on the left and top of a cell
  var l = ln, w = cs - ln, mid = l + w / 2;                       // the light fills the cell, up to the lines

  function glass(x, beat, touched) {
    x.fillStyle = LOOK.cell[beat ? 1 : 0]; x.fillRect(0, 0, cs, cs);
    if (touched) { x.fillStyle = LOOK.touch; x.fillRect(ln, ln, cs - ln, cs - ln); }
    x.fillStyle = LOOK.line; x.fillRect(0, 0, cs, ln); x.fillRect(0, ln, ln, cs - ln);
  }
  function radial(x, r, stops) {
    var gr = x.createRadialGradient(mid, mid, 0, mid, mid, r);
    stops.forEach(function (t) { gr.addColorStop(t[0], t[1]); });
    x.fillStyle = gr;
  }

  var spr = { cs: cs, off: [], offDown: [], on: [], onDown: [], dim: [], ghost: [], hot: [], glow: [], halo: [], rim: [] };
  for (var k = 0; k < 2; k++) {
    spr.off.push(mk(function (x) { glass(x, k, false); }));
    spr.offDown.push(mk(function (x) { glass(x, k, true); }));
  }
  LAYER_RGB.forEach(function (c) {
    var rgb = c.join(',');
    function lit(boost) { return function (x) {
      glass(x, 0, false);
      radial(x, w * 0.75, [[0, 'rgb(' + mix(c, 0.72 - boost, 0.28 + boost) + ')'], [0.6, 'rgb(' + rgb + ')'], [1, 'rgb(' + mix(c, 0.86) + ')']]);
      x.fillRect(l, l, w, w);
    }; }
    spr.on.push(mk(lit(0)));
    spr.onDown.push(mk(lit(0.25)));
    // a muted layer's notes: only their outline
    spr.dim.push(mk(function (x) {
      glass(x, 0, false);
      x.fillStyle = 'rgba(' + rgb + ',.13)'; x.fillRect(l, l, w, w);
      x.lineWidth = ln; x.strokeStyle = 'rgba(' + rgb + ',.5)'; x.strokeRect(l + ln / 2, l + ln / 2, w - ln, w - ln);
    }));
    // another layer's note: a small square of its colour
    spr.ghost.push(mk(function (x) {
      radial(x, w * 0.42, [[0, 'rgba(' + rgb + ',.4)'], [1, 'rgba(' + rgb + ',0)']]); x.fillRect(l, l, w, w);
      var q = Math.max(2, Math.round(w * 0.24)), o = Math.round(mid - q / 2);
      x.fillStyle = 'rgb(' + rgb + ')'; x.fillRect(o, o, q, q);
    }));
    // the flash when a note sounds: added on top, so the middle blows out to white
    spr.hot.push(mk(function (x) {
      radial(x, w * 0.75, [[0, 'rgba(255,255,255,.9)'], [0.5, 'rgba(' + mix(c, 0.6, 0.4) + ',.6)'], [1, 'rgba(' + rgb + ',.25)']]);
      x.fillRect(l, l, w, w);
    }));
    // the cell under the mouse
    spr.rim.push(mk(function (x) {
      x.fillStyle = 'rgba(' + rgb + ',.12)'; x.fillRect(l, l, w, w);
      x.lineWidth = ln; x.strokeStyle = 'rgba(' + rgb + ',.9)'; x.strokeRect(l + ln / 2, l + ln / 2, w - ln, w - ln);
    }));
    var gs = cs * 3;
    var gc = document.createElement('canvas'); gc.width = gs; gc.height = gs;
    var gx = gc.getContext('2d'), gg = gx.createRadialGradient(gs / 2, gs / 2, 0, gs / 2, gs / 2, gs / 2);
    gg.addColorStop(0, 'rgba(' + rgb + ',.6)'); gg.addColorStop(0.3, 'rgba(' + rgb + ',.22)'); gg.addColorStop(1, 'rgba(' + rgb + ',0)');
    gx.fillStyle = gg; gx.fillRect(0, 0, gs, gs);
    spr.glow.push(gc);
    // the glow round a lit cell: square like the cell, strongest at its edge
    var hc = document.createElement('canvas'); hc.width = gs; hc.height = gs;
    var hx = hc.getContext('2d');
    hx.fillStyle = 'rgb(' + rgb + ')'; hx.shadowColor = 'rgb(' + rgb + ')'; hx.shadowBlur = cs * 0.75;
    hx.fillRect(cs + l, cs + l, w, w);
    spr.halo.push(hc);
  });
  G.spr = spr;
}

function sizeGrid() {
  var r = cv.getBoundingClientRect();
  var dpr = Math.min(3, window.devicePixelRatio || 1);
  var side = Math.round(r.width * dpr);
  if (side < 16) return;
  if (side === G.side && dpr === G.dpr) return;
  G.side = side; G.dpr = dpr;
  cv.width = side; cv.height = side;
  // whole pixels, so the printed lines stay sharp; on a phone the margin is only
  // as wide as the dots beside the root rows need
  G.cell = Math.floor(side * (r.width <= 480 && device.dataset.layout === 'port' ? 0.955 : 0.93) / GRID);
  G.pad = Math.floor((side - G.cell * GRID) / 2);
  makeSprites();
}

function rootRows() {
  var steps = T.SCALE_STEPS[S.P.scaleIdx], rows = [];
  for (var r = 0; r < GRID; r++) if (r % steps.length === 0) rows.push(r);
  return rows;
}

// The board at rest: the glass, its printing and all 256 cells. It is kept in
// a canvas of its own and drawn again only when something on it changes, so a
// frame costs one copy plus whatever is sounding.
var board = document.createElement('canvas'), boardKey = '', boardSpr = null, boardCells = new Uint8Array(LAYERS * GRID * GRID);
function boardStale() {
  var key = G.side + ' ' + curLayer + ' ' + S.mute.join('') + ' ' + S.P.scaleIdx, stale = false;
  for (var pid in pointers) key += ' ' + pointers[pid].c + ',' + pointers[pid].r;
  if (key !== boardKey || boardSpr !== G.spr) { boardKey = key; boardSpr = G.spr; stale = true; }
  for (var i = 0; i < boardCells.length; i++) if (boardCells[i] !== S.cells[i]) { boardCells.set(S.cells); return true; }
  return stale;
}
function drawBoard() {
  var s = G.side, cs = G.cell, spr = G.spr, cur = curLayer, c, r, L;
  if (board.width !== s) { board.width = s; board.height = s; }
  var b = board.getContext('2d');
  b.globalAlpha = 1; b.globalCompositeOperation = 'source-over';
  var bg = b.createLinearGradient(0, 0, 0, s);
  bg.addColorStop(0, LOOK.glass[0]); bg.addColorStop(1, LOOK.glass[1]);
  b.fillStyle = bg; b.fillRect(0, 0, s, s);

  // printed on the glass: a tick over every step, brighter on the beat, and a dot beside every root row
  for (c = 0; c < GRID; c++) { b.fillStyle = c % 4 ? LOOK.tick : LOOK.tickBeat; tick(b, c); }
  b.fillStyle = LOOK.root;
  rootRows().forEach(function (r) { b.beginPath(); b.arc(G.pad * 0.5, cellY(r) + cs / 2, Math.max(1.2, G.pad * 0.13), 0, Math.PI * 2); b.fill(); });

  var held = {}, lit = [];
  for (var pid in pointers) held[pointers[pid].c * GRID + pointers[pid].r] = 1;
  for (c = 0; c < GRID; c++) {
    var beat = (c % 4 === 0) ? 1 : 0;
    for (r = 0; r < GRID; r++) {
      var x = cellX(c), y = cellY(r), down = held[c * GRID + r], on = S.cells[ci(cur, c, r)];
      if (on && S.mute[cur]) { b.drawImage(spr.dim[cur], x, y, cs, cs); continue; }
      if (on) { lit.push(x, y, down ? 1 : 0); continue; }
      b.drawImage(down ? spr.offDown[beat] : spr.off[beat], x, y, cs, cs);
      for (L = 0; L < LAYERS; L++) if (L !== cur && S.cells[ci(L, c, r)] && !S.mute[L]) { b.globalAlpha = 0.6; b.drawImage(spr.ghost[L], x, y, cs, cs); b.globalAlpha = 1; break; }
    }
  }
  // a heavier line on every beat, and the two edges the cells don't draw
  var ln = Math.max(1, Math.round(cs * 0.022)), end = cs * GRID;
  b.fillStyle = LOOK.beatLine;
  for (c = 0; c <= GRID; c += 4) b.fillRect(G.pad + c * cs, G.pad, ln, end);
  b.fillStyle = LOOK.line; b.fillRect(G.pad, G.pad + end, end + ln, ln);
  // lit cells glow: a halo close to the edge, and fainter light further out.
  // 'screen' keeps a crowded pattern from washing out.
  b.globalCompositeOperation = LOOK.halo;
  for (var i = 0; i < lit.length; i += 3) {
    b.globalAlpha = 0.6; b.drawImage(spr.halo[cur], lit[i] - cs, lit[i + 1] - cs, cs * 3, cs * 3);
    b.globalAlpha = 0.3; b.drawImage(spr.glow[cur], lit[i] - cs, lit[i + 1] - cs, cs * 3, cs * 3);
  }
  b.globalCompositeOperation = 'source-over'; b.globalAlpha = 1;
  for (i = 0; i < lit.length; i += 3) b.drawImage(lit[i + 2] ? spr.onDown[cur] : spr.on[cur], lit[i], lit[i + 1], cs, cs);
}
function tick(x, c) { x.fillRect(cellX(c) + G.cell * 0.14, G.pad * 0.38, G.cell * 0.72, Math.max(1, G.pad * 0.13)); }

function drawPlayhead(c, k) {                    // the column lights up from behind
  g.globalAlpha = k; g.fillStyle = LOOK.head; g.fillRect(cellX(c), G.pad, G.cell, G.cell * GRID);
  g.fillStyle = LOOK.headTick; g.shadowColor = LOOK.headGlow; g.shadowBlur = G.pad * 0.5; tick(g, c); g.shadowBlur = 0;
  g.globalAlpha = 1;
}

function drawGrid(now) {
  if (!G.spr) return;
  var cs = G.cell, spr = G.spr, cur = curLayer, glowList = [], L, c, r;
  if (boardStale()) drawBoard();
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  g.drawImage(board, 0, 0);
  for (var q = 0; q < flash.length; q++) if (flash[q] > 0.02) glowList.push(q >> 8, (q >> 4) & 15, q & 15, flash[q]);

  g.globalCompositeOperation = LOOK.light;
  if (displayStep >= 0 && S.P.playing) {
    // the column just left fades over the step, like a phosphor
    var fade = 1 - (now - stepAt) / (1000 * stepLen);
    if (fade > 0 && !CALM.matches) drawPlayhead((displayStep + GRID - 1) % GRID, fade * 0.45);
    drawPlayhead(displayStep, 1);
    // laid over a note, the light look's column would dull it: draw those notes again
    if (LOOK === LOOKS.light && !S.mute[cur]) for (r = 0; r < GRID; r++) for (c = 0; c < 2; c++) {
      var pc = (displayStep + GRID - c) % GRID;
      if (S.cells[ci(cur, pc, r)]) { g.globalAlpha = 1; g.drawImage(spr.on[cur], cellX(pc), cellY(r), cs, cs); }
    }
  }
  if (hover && !S.cells[ci(cur, hover[0], hover[1])]) g.drawImage(spr.rim[cur], cellX(hover[0]), cellY(hover[1]), cs, cs);

  for (var i = 0; i < glowList.length; i += 4) {
    var gl = glowList[i], gc = glowList[i + 1], gr = glowList[i + 2], gf = glowList[i + 3];
    var gx = cellX(gc) + cs / 2, gy = cellY(gr) + cs / 2, gsz = cs * 3 * (0.75 + 0.25 * gf);
    g.globalAlpha = Math.min(1, gf);
    g.drawImage(spr.glow[gl], gx - gsz / 2, gy - gsz / 2, gsz, gsz);
    if (gl === cur) { g.globalAlpha = Math.min(1, gf) * 0.7; g.drawImage(spr.hot[gl], cellX(gc), cellY(gr), cs, cs); }
    else { g.globalAlpha = Math.min(1, gf) * 0.8; g.drawImage(spr.ghost[gl], cellX(gc) - cs * 0.25, cellY(gr) - cs * 0.25, cs * 1.5, cs * 1.5); }
  }
  // the glass glows where a finger rests on it, exactly under the finger
  for (var id in touches) {
    var tc = touches[id], ts = cs * 5;
    g.globalAlpha = tc.life * 0.75; g.drawImage(spr.glow[tc.L], tc.x - ts / 2, tc.y - ts / 2, ts, ts);
  }
  g.lineWidth = Math.max(1, cs * 0.04);
  for (i = 0; i < ripples.length; i++) {
    var rp = ripples[i];
    g.globalAlpha = rp.life * 0.7;
    g.strokeStyle = LAYER_COL[rp.L];
    g.beginPath(); g.arc(rp.x, rp.y, rp.rad, 0, Math.PI * 2); g.stroke();
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

function spawnRipple(L, c, r) {
  if (CALM.matches) return;
  if (ripples.length > 120) ripples.shift();
  ripples.push({ L: L, x: cellX(c) + G.cell / 2, y: cellY(r) + G.cell / 2, rad: G.cell * 0.3, life: 1 });
}

// ================================================================== painting
var touches = {};                     // where each finger is, and the glow it leaves for a moment
function track(ev) {
  var r = cv.getBoundingClientRect(), k = G.side / r.width;
  touches[ev.pointerId] = { x: (ev.clientX - r.left) * k, y: (ev.clientY - r.top) * k, L: curLayer, life: 1 };
}
var pointers = {}, hover = null;      // hover: the cell under the mouse, or being painted
function setHover(hit) {
  if (hit === hover || (hit && hover && hit[0] === hover[0] && hit[1] === hover[1])) return;
  hover = hit; updateNote();
}
function cellAt(ev) {
  var rect = cv.getBoundingClientRect();
  var x = (ev.clientX - rect.left) * (G.side / rect.width), y = (ev.clientY - rect.top) * (G.side / rect.height);
  var c = Math.floor((x - G.pad) / G.cell), rr = GRID - 1 - Math.floor((y - G.pad) / G.cell);
  if (c < 0 || c >= GRID || rr < 0 || rr >= GRID) return null;
  return [c, rr];
}
function paint(c, r, v) {
  var k = ci(curLayer, c, r);
  if (S.cells[k] === v) return false;
  S.cells[k] = v;
  if (v) { audition(curLayer, r); flash[k] = Math.max(flash[k], 0.8); spawnRipple(curLayer, c, r); }
  return true;
}
cv.addEventListener('pointerdown', function (ev) {
  ensureAudio();
  var hit = cellAt(ev);
  if (!hit) return;
  ev.preventDefault();
  try { cv.setPointerCapture(ev.pointerId); } catch (e) {}
  var v = S.cells[ci(curLayer, hit[0], hit[1])] ? 0 : 1;
  pointers[ev.pointerId] = { v: v, c: hit[0], r: hit[1] };
  setHover(hit); track(ev);
  if (paint(hit[0], hit[1], v)) changed();
});
cv.addEventListener('pointermove', function (ev) {
  var p = pointers[ev.pointerId], hit = cellAt(ev);
  if (p || ev.pointerType === 'mouse') setHover(hit);
  if (!p) return;
  track(ev);
  if (!hit || (hit[0] === p.c && hit[1] === p.r)) return;
  // walk the cells between the last sample and this one, so a fast drag leaves no gaps
  var dc = hit[0] - p.c, dr = hit[1] - p.r, n = Math.max(Math.abs(dc), Math.abs(dr)), any = false;
  for (var i = 1; i <= n; i++) any = paint(Math.round(p.c + dc * i / n), Math.round(p.r + dr * i / n), p.v) || any;
  p.c = hit[0]; p.r = hit[1];
  if (any) changed();
});
function endPointer(ev) { delete pointers[ev.pointerId]; if (ev.pointerType !== 'mouse') setHover(null); }
cv.addEventListener('pointerleave', function () { setHover(null); });
cv.addEventListener('pointerup', endPointer);
cv.addEventListener('pointercancel', endPointer);
cv.addEventListener('lostpointercapture', endPointer);

// ================================================================== controls
var $ = function (id) { return document.getElementById(id); };
var device = $('device');

var WAVE_ICONS = [
  'M2 7 C5 -1, 9 -1, 12 7 S19 15, 22 7 S 28 -1, 28 7',
  'M2 7 L7 2 L17 12 L22 7 L27 2',
  'M2 12 L13 2 L13 12 L24 2 L24 12 L28 8',
  'M2 12 L2 2 L10 2 L10 12 L18 12 L18 2 L26 2 L26 12',
  'M11 11 C11 4 12 2 15 2 C18 2 19 4 19 11 L21 12 L9 12 Z M14 13 L16 13',
  'M2 7 C4 1 6 1 7 7 S10 12 11 7 S14 4 15 7 S18 9 19 7 S22 6 23 7 L28 7',
  'M5 2 H25 V12 H5 Z M11.7 12 V8.4 M18.3 12 V8.4 M10 2 V8.4 H13.4 V2 M16.6 2 V8.4 H20 V2',
  'M4 1.5 H7.4 V12.5 H4 Z M10.2 2.7 H13.6 V11.3 H10.2 Z M16.4 3.9 H19.8 V10.1 H16.4 Z M22.6 5 H26 V9 H22.6 Z',
  'M5 12.5 V7 M9 12.5 V4.5 M13 12.5 V2 M17 12.5 V2 M21 12.5 V4.5 M25 12.5 V7 M3 12.5 H27',
  'M3 7 C3 3.4 5.4 2 8 2.4 C10.2 2.8 10 4.8 11.6 4.8 C13 4.8 13 2.8 15 2.8 C17.6 2.8 19 4.8 19 7 C19 9.2 17.6 11.2 15 11.2 C13 11.2 13 9.2 11.6 9.2 C10 9.2 10.2 11.2 8 11.6 C5.4 12 3 10.6 3 7 Z M14 7 H28 M26 5.2 V8.8'
];

function buildLayers() {
  var box = $('layers'); box.innerHTML = '';
  for (var L = 0; L < LAYERS; L++) {
    var b = document.createElement('button');
    b.className = 'key lkey'; b.dataset.l = L; b.style.setProperty('--lc', 'var(--l' + (L + 1) + ')');
    b.innerHTML = '<span class="leds"><span class="led m"></span><span class="led s" style="--lc:var(--l' + (L + 1) + ')"></span></span><span class="num">' + (L + 1) + '</span><span class="sub"></span><span class="bar"><i></i></span>';
    b.title = 'Layer ' + (L + 1) + ' (' + (L + 1) + '). Tap the selected layer again to mute it.';
    b.addEventListener('click', (function (L) { return function () {
      if (L === curLayer) { toggleMute(); return; }
      curLayer = L; syncUI();
    }; })(L));
    box.appendChild(b);
  }
  var m = document.createElement('button');
  m.className = 'key mkey'; m.id = 'btMute'; m.title = 'Mute this layer (m)';
  m.innerHTML = '<span class="led"></span>MUTE';
  m.addEventListener('click', toggleMute);
  box.appendChild(m);
}
function buildWaves() {
  var box = $('waves'); box.innerHTML = '';
  WAVE_NAMES.forEach(function (n, w) {
    var b = document.createElement('button');
    b.className = 'key wkey'; b.dataset.w = w; b.title = n + ': ' + WAVE_HINTS[w];
    b.innerHTML = '<span class="led"></span><svg viewBox="0 0 30 14" aria-hidden="true"><path d="' + WAVE_ICONS[w] + '"/></svg>' + n;
    b.addEventListener('click', function () { S.wave[curLayer] = w; changed(); syncUI(); audition(curLayer, 7); });
    box.appendChild(b);
  });
}
function buildPiano() {
  var box = $('piano'); box.innerHTML = '';
  var whites = [0, 2, 4, 5, 7, 9, 11], blacks = [1, 3, 6, 8, 10];
  var bpos = { 1: 1, 3: 2, 6: 4, 8: 5, 10: 6 };
  whites.forEach(function (k) {
    var b = document.createElement('button'); b.className = 'pk w'; b.dataset.k = k; b.textContent = KEY_NAMES[k];
    b.setAttribute('aria-label', 'Key ' + KEY_NAMES[k]);
    box.appendChild(b);
  });
  blacks.forEach(function (k) {
    var b = document.createElement('button'); b.className = 'pk b'; b.dataset.k = k; b.textContent = KEY_NAMES[k];
    b.setAttribute('aria-label', 'Key ' + KEY_NAMES[k]);
    b.style.left = 'calc(4px + (100% - 8px) * ' + (bpos[k] / 7) + ')';
    box.appendChild(b);
  });
  box.addEventListener('click', function (e) {
    var t = e.target.closest('.pk'); if (!t) return;
    S.P.keyRoot = +t.dataset.k; changed(); syncUI();
  });
}
function buildSlots() {
  var box = $('slots'); box.innerHTML = '';
  for (var i = 0; i < SLOTS; i++) {
    var b = document.createElement('button');
    b.className = 'key skey'; b.dataset.i = i;
    b.innerHTML = '<span class="led"></span>' + (i + 1);
    b.addEventListener('click', (function (i) { return function () {
      if (saveArmed) { saveSlot(i); setArmed(false); } else loadSlot(i);
    }; })(i));
    box.appendChild(b);
  }
}

// faders -----------------------------------------------------------------
var faders = {};
function fader(id, get, set) {
  var el = $(id), min = +el.dataset.min, max = +el.dataset.max, unit = el.dataset.unit;
  var slot = el.querySelector('.slot'), cap = el.querySelector('.capf'), fill = el.querySelector('.fill'), out = el.querySelector('output');
  el.setAttribute('aria-valuemin', min); el.setAttribute('aria-valuemax', max);
  function show() {
    var v = get(), t = (v - min) / (max - min);
    var pct = 'calc(11px + (100% - 22px) * ' + t + ')';
    cap.style.left = pct; fill.style.width = 'calc((100% - 22px) * ' + t + ' + 9px)';
    out.textContent = Math.round(v) + unit;
    el.setAttribute('aria-valuenow', Math.round(v));
  }
  function fromX(clientX) {
    var r = slot.getBoundingClientRect();
    var t = (clientX - r.left - 11) / (r.width - 22);
    t = Math.max(0, Math.min(1, t));
    var v = Math.round(min + t * (max - min));
    if (v !== Math.round(get())) { set(v); changed(); show(); updateReadout(); }
  }
  var drag = null;
  el.addEventListener('pointerdown', function (e) { ensureAudio(); drag = e.pointerId; el.classList.add('drag'); try { el.setPointerCapture(e.pointerId); } catch (x) {} fromX(e.clientX); e.preventDefault(); });
  el.addEventListener('pointermove', function (e) { if (drag === e.pointerId) fromX(e.clientX); });
  function drop() { drag = null; el.classList.remove('drag'); }
  el.addEventListener('pointerup', drop);
  el.addEventListener('pointercancel', drop);
  el.addEventListener('keydown', function (e) {
    var d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
    if (e.key === 'Home') d = min - get(); if (e.key === 'End') d = max - get();
    if (d === undefined) return;
    e.preventDefault(); e.stopPropagation();
    set(Math.max(min, Math.min(max, Math.round(get()) + d))); changed(); show(); updateReadout();
  });
  faders[id] = show;
  show();
}

// ================================================================== actions
function changed() { postState(); scheduleAutosave(); }
function toggleMute() { S.mute[curLayer] = S.mute[curLayer] ? 0 : 1; changed(); syncUI(); }
function clearLayer(L) { for (var c = 0; c < GRID; c++) for (var r = 0; r < GRID; r++) S.cells[ci(L, c, r)] = 0; }
function randomLayer(L) {
  clearLayer(L);
  // a playable random line, not noise: one or two notes per beat, mostly
  // stepwise, leaning on the lower half for low layers
  var r = Math.floor(Math.random() * 8) + 2;
  for (var c = 0; c < GRID; c++) {
    if (Math.random() < (c % 4 === 0 ? 0.85 : c % 2 === 0 ? 0.5 : 0.28)) {
      r = Math.max(0, Math.min(GRID - 1, r + Math.round((Math.random() - 0.5) * 5)));
      S.cells[ci(L, c, r)] = 1;
      if (Math.random() < 0.12) S.cells[ci(L, c, Math.min(GRID - 1, r + 2 + Math.floor(Math.random() * 3)))] = 1;
    }
  }
}
function setPlaying(on) {
  ensureAudio();
  S.P.playing = on;
  if (on) { displayStep = -1; A.queue.length = 0; }
  changed(); syncUI();
}
function nudgeBpm(d) { S.P.bpm = Math.max(40, Math.min(240, Math.round(S.P.bpm) + d)); changed(); faders.fBpm(); updateReadout(); }
function cycleScale(d) { S.P.scaleIdx = (S.P.scaleIdx + d + 12) % 12; changed(); syncUI(); }
function shiftKey(d) { S.P.keyRoot = (S.P.keyRoot + d + 12) % 12; changed(); syncUI(); }

$('btPlay').addEventListener('click', function () { setPlaying(!S.P.playing); });
$('octDn').addEventListener('click', function () { S.oct[curLayer] = Math.max(-2, S.oct[curLayer] - 1); changed(); syncUI(); audition(curLayer, 7); });
$('octUp').addEventListener('click', function () { S.oct[curLayer] = Math.min(2, S.oct[curLayer] + 1); changed(); syncUI(); audition(curLayer, 7); });
$('btClear').addEventListener('click', function () { clearLayer(curLayer); changed(); toast('Layer ' + (curLayer + 1) + ' cleared'); });
$('btRand').addEventListener('click', function () { randomLayer(curLayer); changed(); });
$('scDn').addEventListener('click', function () { cycleScale(-1); });
$('scUp').addEventListener('click', function () { cycleScale(1); });
document.querySelectorAll('.tab').forEach(function (t) { t.addEventListener('click', function () { curTab = t.dataset.tab; syncTabs(); saveUIPrefs(); }); });

// ================================================================== readout
var toastT = 0, toastMsg = '', toastBad = false;
function toast(msg, bad, ms) { toastMsg = msg; toastBad = !!bad; toastT = performance.now() + (ms || 2600); updateReadout(); }
function scaleNoteNames() {
  var steps = T.SCALE_STEPS[S.P.scaleIdx];
  return steps.map(function (s) { return KEY_NAMES[(S.P.keyRoot + s) % 12]; }).join(' · ');
}
function updateReadout() {
  $('rdMain').innerHTML = '<b>' + KEY_NAMES[S.P.keyRoot] + '</b> ' + SCALE_NAMES[S.P.scaleIdx].toUpperCase();
  $('rdVoice').innerHTML = 'L' + (curLayer + 1) + ' <b>' + WAVE_NAMES[S.wave[curLayer]].toUpperCase() + '</b>' +
    (S.mute[curLayer] ? ' <span class="muted">MUTE</span>' : '');
  $('rdBpm').textContent = Math.round(S.P.bpm);
  $('rdStep').innerHTML = '<span class="ann' + (S.P.playing ? ' on' : '') + '">▶</span><i>STEP </i>' +
    (displayStep >= 0 && S.P.playing ? String(displayStep + 1).padStart(2, '0') : '--') + '/16';
  var m = $('rdMsg'), now = performance.now(), msg = '', bad = false, hint = false;
  if (now < toastT) { msg = toastMsg; bad = toastBad; }
  else if (!A.ctx) { msg = 'PRESS PLAY'; hint = true; }
  else if (A.ctx.state !== 'running') msg = 'TAP TO WAKE AUDIO';
  if (m.textContent !== msg) m.textContent = msg;       // a live region: only speak when it changes
  m.className = 'rd-msg' + (bad ? ' bad' : '');
  // a message takes the whole line; the standing hint leaves the voice in view
  $('rdSub').className = 'rd-sub' + (msg ? hint ? ' hint' : ' msg' : '');
  syncExport();
}

// the note under the mouse, or under the finger while painting
function updateNote() {
  if (!hover) { $('rdNote').textContent = ''; return; }
  var steps = T.SCALE_STEPS[S.P.scaleIdx], n = steps.length, r = hover[1];
  $('rdNote').textContent = noteName(T.BASE_MIDI + S.P.keyRoot + S.oct[curLayer] * 12 + steps[r % n] + 12 * Math.floor(r / n));
}

function syncTabs() {
  var order = ['voice', 'scale', 'mix', 'file'];
  $('tabs').style.setProperty('--tab', Math.max(0, order.indexOf(curTab)));
  document.querySelectorAll('.tab').forEach(function (t) { t.setAttribute('aria-selected', t.dataset.tab === curTab ? 'true' : 'false'); });
  document.querySelectorAll('.panel').forEach(function (p) { p.classList.toggle('on', p.dataset.tab === curTab); });
}

function syncUI() {
  document.querySelectorAll('.lkey').forEach(function (b) {
    var L = +b.dataset.l;
    b.classList.toggle('latched', L === curLayer);
    b.querySelector('.led.s').classList.toggle('on', L === curLayer);
    b.querySelector('.led.m').classList.toggle('on', !!S.mute[L]);
    b.classList.toggle('is-muted', !!S.mute[L]);
    b.querySelector('.sub').textContent = WAVE_NAMES[S.wave[L]].toUpperCase() + (S.oct[L] ? ' ' + (S.oct[L] > 0 ? '+' : '') + S.oct[L] : '');
    b.setAttribute('aria-pressed', L === curLayer ? 'true' : 'false');
  });
  $('btMute').classList.toggle('lit', !!S.mute[curLayer]);
  $('btMute').setAttribute('aria-pressed', S.mute[curLayer] ? 'true' : 'false');
  document.documentElement.style.setProperty('--accent', 'var(--l' + (curLayer + 1) + ')');
  document.querySelectorAll('.wkey').forEach(function (b) {
    var on = +b.dataset.w === S.wave[curLayer];
    b.classList.toggle('latched', on); b.classList.toggle('lit', on);
    b.style.setProperty('--lc', 'var(--accent)');
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  $('voiceTitle').textContent = 'LAYER ' + (curLayer + 1) + ' · VOICE';
  $('octVal').textContent = (S.oct[curLayer] > 0 ? '+' : '') + S.oct[curLayer];
  document.querySelectorAll('.pk').forEach(function (b) { b.classList.toggle('on', +b.dataset.k === S.P.keyRoot); b.setAttribute('aria-pressed', +b.dataset.k === S.P.keyRoot ? 'true' : 'false'); });
  $('scVal').textContent = SCALE_NAMES[S.P.scaleIdx];
  $('scNotes').textContent = 'Rows climb ' + scaleNoteNames() + ', lowest note ' + noteName(T.BASE_MIDI + S.P.keyRoot + S.oct[curLayer] * 12) + ' on layer ' + (curLayer + 1) + '.';
  $('btPlay').classList.toggle('lit', S.P.playing);
  $('btPlay').setAttribute('aria-pressed', S.P.playing ? 'true' : 'false');
  $('playLabel').textContent = S.P.playing ? 'STOP' : 'PLAY';
  $('playIcon').setAttribute('d', S.P.playing ? 'M4 4 H12 V12 H4 Z' : 'M5 3 L13 8 L5 13 Z');
  for (var k in faders) faders[k]();
  syncSlots();
  updateReadout(); updateNote();
}
function noteName(m) { return KEY_NAMES[m % 12] + (Math.floor(m / 12) - 1); }

// ================================================================== text format
// Same plain format as the LÖVE build: integers only, and each layer's grid
// written as 16 lines of dots and hashes, highest row first, so a file looks
// like the pattern and can't carry code.
function serialize() {
  var o = [FILE_MAGIC + ' ' + FILE_VER,
    'bpm ' + Math.round(S.P.bpm), 'swing ' + Math.round(S.P.swing * 100), 'len ' + Math.round(S.P.noteLen * 100),
    'echo ' + Math.round(S.P.echo * 100), 'master ' + Math.round(S.P.master * 100),
    'key ' + (S.P.keyRoot + 1), 'scale ' + (S.P.scaleIdx + 1)];
  for (var L = 0; L < LAYERS; L++) {
    o.push('layer ' + (L + 1) + ' ' + (S.wave[L] + 1) + ' ' + S.oct[L] + ' ' + (S.mute[L] ? 1 : 0));
    for (var r = GRID - 1; r >= 0; r--) {
      var line = '';
      for (var c = 0; c < GRID; c++) line += S.cells[ci(L, c, r)] ? '#' : '.';
      o.push(line);
    }
  }
  return o.join('\n') + '\n';
}

// Builds a complete new state and checks every field before anything live is
// touched, so a bad file leaves the running pattern alone.
function parse(text) {
  if (typeof text !== 'string') return { err: 'not text' };
  if (text.length > 200000) return { err: 'file is too large to be a pattern' };
  var lines = text.replace(/\r/g, '').split('\n');
  var head = (lines[0] || '').trim().split(/\s+/);
  if (head[0] !== FILE_MAGIC) return { err: 'not a Tenori·Loop pattern' };
  var ver = parseInt(head[1], 10);
  if (!(ver >= 1)) return { err: 'missing version' };
  if (ver > FILE_VER) return { err: 'made by a newer version (' + ver + ')' };
  var st = { cells: new Uint8Array(LAYERS * GRID * GRID), wave: S.wave.slice(), oct: S.oct.slice(), mute: S.mute.slice(), P: {} };
  var RANGE = { bpm: [40, 240], swing: [0, 70], len: [5, 100], echo: [0, 100], master: [0, 100], key: [1, 12], scale: [1, 12] };
  var ALIAS = { notelen: 'len', length: 'len', note: 'len', tempo: 'bpm', mode: 'scale' };
  var L = -1, row = 0, seen = [false, false, false, false];
  for (var i = 1; i < lines.length; i++) {
    var ln = lines[i].trim();
    if (!ln || ln.charAt(0) === ';' || ln.charAt(0) === '-' && ln.charAt(1) === '-') continue;
    if (/^[.#]+$/.test(ln)) {
      if (L < 0) return { err: 'line ' + (i + 1) + ': grid row before any layer' };
      if (ln.length !== GRID) return { err: 'line ' + (i + 1) + ': a grid row must be ' + GRID + ' wide' };
      if (row >= GRID) return { err: 'line ' + (i + 1) + ': layer ' + (L + 1) + ' has more than ' + GRID + ' rows' };
      var r = GRID - 1 - row;
      for (var c = 0; c < GRID; c++) st.cells[ci(L, c, r)] = ln.charAt(c) === '#' ? 1 : 0;
      row++;
      continue;
    }
    var w = ln.split(/\s+/), k = w[0].toLowerCase();
    k = ALIAS[k] || k;
    if (k === 'layer') {
      if (L >= 0 && row !== GRID) return { err: 'layer ' + (L + 1) + ' has ' + row + ' rows, not ' + GRID };
      var n = [1, 2, 3, 4].map(function (j) { return parseInt(w[j], 10); });
      if (!(n[0] >= 1 && n[0] <= LAYERS)) return { err: 'line ' + (i + 1) + ': no layer ' + w[1] };
      if (!(n[1] >= 1 && n[1] <= WAVE_NAMES.length)) return { err: 'line ' + (i + 1) + ': no waveform ' + w[2] };
      if (!(n[2] >= -2 && n[2] <= 2)) return { err: 'line ' + (i + 1) + ': octave must be -2 to 2' };
      if (!(n[3] === 0 || n[3] === 1)) return { err: 'line ' + (i + 1) + ': mute must be 0 or 1' };
      L = n[0] - 1; row = 0; seen[L] = true;
      st.wave[L] = n[1] - 1; st.oct[L] = n[2]; st.mute[L] = n[3];
      continue;
    }
    if (RANGE[k]) {
      var v = Number(w[1]);
      if (!isFinite(v) || v !== Math.floor(v)) return { err: 'line ' + (i + 1) + ': ' + k + ' needs a whole number' };
      if (v < RANGE[k][0] || v > RANGE[k][1]) return { err: 'line ' + (i + 1) + ': ' + k + ' must be ' + RANGE[k][0] + '–' + RANGE[k][1] };
      st.P[k] = v;
      continue;
    }
    // unknown keywords are skipped, so a later version's extras don't break this one
  }
  if (L >= 0 && row !== GRID) return { err: 'layer ' + (L + 1) + ' has ' + row + ' rows, not ' + GRID + ' (truncated?)' };
  if (!seen.some(Boolean)) return { err: 'no layers in this pattern' };
  return { st: st };
}
function applyState(st) {
  S.cells.set(st.cells);
  S.wave = st.wave; S.oct = st.oct; S.mute = st.mute;
  var p = st.P;
  if (p.bpm !== undefined) S.P.bpm = p.bpm;
  if (p.swing !== undefined) S.P.swing = p.swing / 100;
  if (p.len !== undefined) S.P.noteLen = p.len / 100;
  if (p.echo !== undefined) S.P.echo = p.echo / 100;
  if (p.master !== undefined) S.P.master = p.master / 100;
  if (p.key !== undefined) S.P.keyRoot = p.key - 1;
  if (p.scale !== undefined) S.P.scaleIdx = p.scale - 1;
  changed(); syncUI();   // loading never rewinds: patterns swap under the playhead
}
function loadText(text, what) {
  var res = parse(text);
  if (res.err) { toast(what + ': ' + res.err, true); return false; }
  applyState(res.st); toast(what + ' loaded'); return true;
}

// ================================================================== storage
var mem = {}, storageOK = true;
function sget(k) { try { var v = localStorage.getItem(STORE + k); return v === null ? mem[k] || null : v; } catch (e) { storageOK = false; return mem[k] || null; } }
function sset(k, v) { mem[k] = v; try { localStorage.setItem(STORE + k, v); return true; } catch (e) { storageOK = false; return false; } }
function sdel(k) { delete mem[k]; try { localStorage.removeItem(STORE + k); } catch (e) {} }
var autoT = 0;
function scheduleAutosave() { clearTimeout(autoT); autoT = setTimeout(function () { sset('autosave', serialize()); }, 400); }
window.addEventListener('pagehide', function () { sset('autosave', serialize()); });
document.addEventListener('visibilitychange', function () { if (document.hidden) sset('autosave', serialize()); });
// The look: dark unless the light one was chosen. A script at the top of the page
// sets it before the first paint; the choice outlives the page where storage does.
function syncLook() {
  var light = LOOK === LOOKS.light, b = $('btLook');
  b.title = 'Change to the ' + (light ? 'dark' : 'light') + ' look';
  b.setAttribute('aria-label', b.title);
  var bar = document.querySelector('meta[name="theme-color"]');       // the installed app's title bar
  if (bar) bar.content = LOOK.bar;
}
$('btLook').addEventListener('click', function () {
  var light = LOOK !== LOOKS.light;
  if (light) document.documentElement.dataset.look = 'light'; else delete document.documentElement.dataset.look;
  readLook();
  if (G.spr) makeSprites();
  syncLook(); sset('look', light ? 'light' : 'dark');
});
syncLook();
function saveUIPrefs() { sset('ui', JSON.stringify({ tab: curTab, layer: curLayer })); }

var saveArmed = false;
function setArmed(on) {
  saveArmed = on;
  $('btSave').classList.toggle('lit', on);
  document.querySelectorAll('.skey').forEach(function (b) { b.classList.toggle('armed', on); });
  if (on) toast('Tap a slot to store this pattern');
}
$('btSave').addEventListener('click', function () { setArmed(!saveArmed); });
function syncSlots() {
  document.querySelectorAll('.skey').forEach(function (b) {
    var full = !!sget('slot' + (+b.dataset.i + 1));
    b.classList.toggle('lit', full);
    b.title = 'Slot ' + (+b.dataset.i + 1) + (full ? ': tap to load' : ': empty');
  });
}
function saveSlot(i) {
  var ok = sset('slot' + (i + 1), serialize());
  syncSlots();
  toast(ok ? 'Stored in slot ' + (i + 1) : 'Stored in slot ' + (i + 1) + ' until you close this page', !ok);
}
function loadSlot(i) {
  var t = sget('slot' + (i + 1));
  if (!t) { toast('Slot ' + (i + 1) + ' is empty. Press STORE, then the slot', true); return; }
  loadText(t, 'Slot ' + (i + 1));
}

// copy / paste / files ---------------------------------------------------
function showText(on) { $('textBox').hidden = !on; if (on) $('patText').value = serialize(); }
$('btText').addEventListener('click', function () { showText($('textBox').hidden); });
$('btCopy').addEventListener('click', function () {
  var t = serialize();
  var fallback = function () { showText(true); var ta = $('patText'); ta.focus(); ta.select(); toast('Copy the selected text'); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { toast('Pattern copied as text'); }, fallback);
  else fallback();
});
$('btLoadText').addEventListener('click', function () { loadText($('patText').value, 'Text'); });
$('btClearAll').addEventListener('click', function () { for (var L = 0; L < LAYERS; L++) clearLayer(L); changed(); toast('All layers cleared'); });
$('btOpen').addEventListener('click', function () { $('fileIn').click(); });
$('fileIn').addEventListener('change', function () { var f = this.files[0]; if (f) readFile(f); this.value = ''; });
function readFile(f) {
  if (f.size > 200000) { toast(f.name + ': too large to be a pattern', true); return; }
  var fr = new FileReader();
  fr.onload = function () { loadText(String(fr.result), f.name); };
  fr.onerror = function () { toast(f.name + ': could not be read', true); };
  fr.readAsText(f);
}
var dragDepth = 0;
window.addEventListener('dragenter', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') >= 0) { dragDepth++; $('dropHint').hidden = false; e.preventDefault(); } });
window.addEventListener('dragover', function (e) { e.preventDefault(); });
window.addEventListener('dragleave', function () { if (--dragDepth <= 0) { dragDepth = 0; $('dropHint').hidden = true; } });
window.addEventListener('drop', function (e) {
  e.preventDefault(); dragDepth = 0; $('dropHint').hidden = true;
  var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) readFile(f);
});
// ================================================================== audio export
// A second copy of the engine renders the pattern offline, faster than real
// time, so the file is what you hear: the same voices, swing, echo and master
// stage. Muted layers stay out, as they do when playing.
var EXPORT_SR = 48000, LOOP_CHOICES = [1, 2, 4, 8];
var EX = { loops: 2, seamless: false, busy: false };

function loopFrames(sr) { return 4 * 60 / Math.max(20, S.P.bpm) * sr; }   // 16 sixteenths

// Ring out: N loops from silence, then everything left to fade, up to 8 s.
// Seamless: one loop of pre-roll is thrown away, then exactly N loops are
// kept, cut on the samples where step 1 fires, so the file repeats cleanly
// with the echo and the long notes of the previous pass already in it.
function renderPattern(opts, progress) {
  return new Promise(function (resolve) {
    var sr = EXPORT_SR, E = T.TenoriEngine(sr, 32);
    E.message({ type: 'state', cells: S.cells.slice(), wave: S.wave.slice(), oct: S.oct.slice(), mute: S.mute.slice(),
                P: Object.assign({}, S.P, { playing: true }) });
    var lf = loopFrames(sr), B = 512;
    var stopAt = opts.seamless ? Infinity : Math.floor(opts.loops * lf);
    var maxTail = sr * 8, guess = opts.seamless ? (opts.loops + 2) * lf : stopAt + maxTail;
    var chunksL = [], chunksR = [], n = 0, starts = [], quiet = 0, tail = 0;
    var bl = new Float32Array(B), br = new Float32Array(B);
    function slice() {
      var until = performance.now() + 30;
      while (performance.now() < until) {
        var len = B;
        if (n < stopAt && n + len > stopAt) len = stopAt - n;          // stop exactly before the next pass
        if (n === stopAt && E.P.playing) E.message({ type: 'state', P: { playing: false } });
        E.render(bl, br, len, n / sr);
        for (var i = 0; i < E.events.length; i++) if (E.events[i].step === 0) starts.push(Math.round(E.events[i].time * sr));
        E.events.length = 0;
        chunksL.push(bl.slice(0, len)); chunksR.push(br.slice(0, len));
        n += len;
        if (opts.seamless) {
          if (starts.length >= opts.loops + 2) return finish(starts[1], starts[opts.loops + 1]);
        } else if (n > stopAt) {
          var pk = 0;
          for (i = 0; i < len; i++) pk = Math.max(pk, Math.abs(bl[i]), Math.abs(br[i]));
          quiet = pk < 0.0002 ? quiet + len : 0;
          tail += len;
          if (quiet >= sr * 0.25 || tail >= maxTail) return finish(0, n - quiet + Math.min(quiet, Math.round(sr * 0.05)));
        }
      }
      progress(Math.min(0.99, n / guess));
      setTimeout(slice, 0);
    }
    function finish(a, b) {
      var frames = b - a, L = new Float32Array(frames), R = new Float32Array(frames), pos = 0, at = 0;
      for (var c = 0; c < chunksL.length; c++) {
        var cl = chunksL[c], cr = chunksR[c];
        for (var i = 0; i < cl.length; i++, pos++) if (pos >= a && pos < b) { L[at] = cl[i]; R[at] = cr[i]; at++; }
      }
      var peak = 0;
      for (i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
      progress(1);
      resolve({ L: L, R: R, frames: frames, sr: sr, peak: peak, loopStarts: starts });
    }
    slice();
  });
}

// 16-bit PCM WAV, with triangular dither so quiet tails don't turn to grit
function encodeWav(L, R, sr) {
  var n = L.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
  function str(o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); }
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 4, true);
  var o = 44;
  for (var i = 0; i < n; i++) {
    for (var ch = 0; ch < 2; ch++) {
      var x = (ch ? R[i] : L[i]) * 32767 + (Math.random() - Math.random());
      x = Math.max(-32768, Math.min(32767, Math.round(x)));
      v.setInt16(o, x, true); o += 2;
    }
  }
  return new Uint8Array(buf);
}

// A stored (uncompressed) zip: the published page may only hand over files
// on an allowlist, and .zip is on it while .wav is not.
var CRC_T = null;
function crc32(b) {
  if (!CRC_T) { CRC_T = new Uint32Array(256); for (var i = 0; i < 256; i++) { var c = i; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_T[i] = c >>> 0; } }
  var crc = 0xFFFFFFFF;
  for (var j = 0; j < b.length; j++) crc = CRC_T[(crc ^ b[j]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function makeZip(files) {
  var d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  var date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  var parts = [], central = [], off = 0;
  files.forEach(function (f) {
    var name = new TextEncoder().encode(f.name), data = f.data, crc = crc32(data);
    var h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 0, true);
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    var c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true);
    c.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + data.length;
  });
  var cdSize = central.reduce(function (s, p) { return s + p.length; }, 0);
  var e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
  return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), { type: 'application/zip' });
}

function exportName() {
  var key = KEY_NAMES[S.P.keyRoot].replace('#', 's');
  var sc = SCALE_NAMES[S.P.scaleIdx].toLowerCase().replace(/\s+/g, '-');
  return 'tenori-loop_' + key + '-' + sc + '_' + Math.round(S.P.bpm) + 'bpm_' + EX.loops + 'x' + (EX.seamless ? '_loop' : '');
}
function exportSeconds() { return EX.loops * loopFrames(1); }
function syncExport() {
  $('loopsVal').textContent = EX.loops + '×';
  $('btRingOut').classList.toggle('lit', !EX.seamless);
  $('btSeamless').classList.toggle('lit', EX.seamless);
  $('btRingOut').setAttribute('aria-pressed', !EX.seamless ? 'true' : 'false');
  $('btSeamless').setAttribute('aria-pressed', EX.seamless ? 'true' : 'false');
  $('btWav').classList.toggle('lit', EX.busy); $('btWav').disabled = EX.busy;
  $('exNote').textContent = EX.loops + (EX.loops === 1 ? ' pass' : ' passes') + ' · ' + exportSeconds().toFixed(1) + ' s' +
    (EX.seamless ? ', cut to repeat cleanly' : ' + fade-out') + ' · 48 kHz 16-bit stereo WAV';
}

function saveBlob(name, blob) {
  var url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
}

function exportAudio() {
  if (EX.busy) return;
  var silent = true;
  for (var L = 0; L < LAYERS && silent; L++) if (!S.mute[L]) for (var i = L * 256; i < L * 256 + 256; i++) if (S.cells[i]) { silent = false; break; }
  if (silent) { toast('Nothing to render: every unmuted layer is empty', true); return; }
  EX.busy = true; syncExport();
  var opts = { loops: EX.loops, seamless: EX.seamless }, base = exportName();
  renderPattern(opts, function (p) { toast('Rendering ' + Math.round(p * 100) + '%'); }).then(function (r) {
    var wav = encodeWav(r.L, r.R, r.sr);
    var note = r.peak >= 0.99 ? ' (peaks at full scale: lower MASTER for headroom)' : '';
    var host = window.claude && typeof window.claude.use === 'function';
    if (!host) {                                     // standalone page: a plain download works
      saveBlob(base + '.wav', new Blob([wav], { type: 'audio/wav' }));
      toast('Saved ' + base + '.wav' + note);
      EX.busy = false; syncExport();
      return;
    }
    var zip = makeZip([{ name: base + '.wav', data: wav }, { name: base + '.tnl', data: new TextEncoder().encode(serialize()) }]);
    toast('Confirm the save in the dialog');
    window.claude.use('downloads').then(function (dl) {
      if (!dl) throw { code: 'unavailable' };
      return dl.save({ filename: base + '.zip', data: zip });
    }).then(function () { toast('Saved ' + base + '.zip' + note); }, function (e) {
      var code = e && e.code;
      if (code === 'declined') toast('Save cancelled');
      else if (code === 'rate_limited') toast('A save dialog is already open', true);
      else toast('Saving files isn\'t available in this view. The standalone page saves WAV directly', true);
    }).then(function () { EX.busy = false; syncExport(); });
  });
}
$('loopsDn').addEventListener('click', function () { EX.loops = LOOP_CHOICES[Math.max(0, LOOP_CHOICES.indexOf(EX.loops) - 1)]; syncExport(); saveExportPrefs(); });
$('loopsUp').addEventListener('click', function () { EX.loops = LOOP_CHOICES[Math.min(LOOP_CHOICES.length - 1, LOOP_CHOICES.indexOf(EX.loops) + 1)]; syncExport(); saveExportPrefs(); });
$('btRingOut').addEventListener('click', function () { EX.seamless = false; syncExport(); saveExportPrefs(); });
$('btSeamless').addEventListener('click', function () { EX.seamless = true; syncExport(); saveExportPrefs(); });
$('btWav').addEventListener('click', exportAudio);
function saveExportPrefs() { sset('export', JSON.stringify({ loops: EX.loops, seamless: EX.seamless })); }

function editingText(e) { var t = e.target; return t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT'); }
document.addEventListener('copy', function (e) {
  if (editingText(e) || String(window.getSelection())) return;
  e.clipboardData.setData('text/plain', serialize()); e.preventDefault(); toast('Pattern copied as text');
});
document.addEventListener('paste', function (e) {
  if (editingText(e)) return;
  var t = e.clipboardData && e.clipboardData.getData('text/plain');
  if (t) { e.preventDefault(); loadText(t, 'Pasted pattern'); }
});

// ================================================================== keyboard
document.addEventListener('keydown', function (e) {
  if (editingText(e) || e.metaKey || (e.ctrlKey && !/^Digit/.test(e.code))) return;
  var k = e.key, d = /^Digit([1-8])$/.exec(e.code);
  if (d && (e.shiftKey || e.altKey || e.ctrlKey)) {
    var i = +d[1] - 1; e.preventDefault();
    if (e.shiftKey) loadSlot(i); else saveSlot(i);
    return;
  }
  if (k === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); setPlaying(!S.P.playing); return; }
  if (k === ' ') return;
  if (/^[1-4]$/.test(k)) { curLayer = +k - 1; syncUI(); return; }
  if (k === 'm' || k === 'M') { toggleMute(); return; }
  if (k === 'C' && e.shiftKey) { for (var L = 0; L < LAYERS; L++) clearLayer(L); changed(); toast('All layers cleared'); return; }
  if (k === 'c') { clearLayer(curLayer); changed(); toast('Layer ' + (curLayer + 1) + ' cleared'); return; }
  if (k === 'r' || k === 'R') { randomLayer(curLayer); changed(); return; }
  if (k === 'w' || k === 'W') { exportAudio(); return; }
  if (e.target.closest && e.target.closest('.fader')) return;
  if (k === 'ArrowUp') { e.preventDefault(); nudgeBpm(1); return; }
  if (k === 'ArrowDown') { e.preventDefault(); nudgeBpm(-1); return; }
  if (k === 'ArrowLeft') { e.preventDefault(); cycleScale(-1); return; }
  if (k === 'ArrowRight') { e.preventDefault(); cycleScale(1); return; }
  if (k === '[') { shiftKey(-1); return; }
  if (k === ']') { shiftKey(1); return; }
});
// any first touch wakes the audio, as browsers require
document.addEventListener('pointerdown', function () { if (A.ctx && A.ctx.state !== 'running') A.ctx.resume(); }, true);

// ================================================================== layout
// port: one column. land: the matrix takes the full height beside a tabbed
// deck. desk: the matrix beside every control page at once.
function layout() {
  var W = document.documentElement.clientWidth, H = window.innerHeight;
  var mode = (W >= 980 && H >= 820 && W / H >= 1.2) ? 'desk' : (W / H >= 1.05 && W >= 560) ? 'land' : 'port';
  device.dataset.layout = mode;
  var phone = mode === 'port' && W <= 480;         // the same width as in the style sheet
  var gut = 16;
  document.querySelector('.stage').style.paddingBlock = mode === 'desk' ? '12px' : phone ? '0' : '8px';
  var devPad = 14, padV = 40, gap = 12;   // padV: the case's top margin carries the name
  var m;
  if (mode === 'port') {
    var colW = Math.min(W - 2 * gut, 560) - 2 * devPad;
    m = phone ? W - 8 : Math.min(colW, Math.max(260, H * 0.6));
  } else if (mode === 'land') {
    m = Math.min(H - 20 - padV, (Math.min(W, 1240) - 2 * gut - 2 * devPad - gap) * 0.6);
  } else {
    var top = 64;
    m = Math.min(H - 24 - padV - top - gap, Math.min(W, 1600) - 2 * gut - 2 * devPad - gap - 480, 920);
  }
  device.style.setProperty('--m', Math.max(220, Math.floor(m)) + 'px');
  var panels = document.querySelector('.panels');
  panels.style.minHeight = '';
  if (mode === 'port') {
    // The pages differ in height, and the case is centred, so changing page
    // used to move the grid. Every page gets the room of the tallest that fits.
    var tall = {};
    document.querySelectorAll('.panel').forEach(function (p) {
      var was = p.classList.contains('on'); p.classList.add('on');
      tall[p.dataset.tab] = p.offsetHeight; p.classList.toggle('on', was);
    });
    var room = Math.max(tall.voice, tall.scale, tall.mix);
    panels.style.minHeight = room + 'px';
    // give back the few pixels that would push the deck past the screen,
    // but never shrink the matrix below 85% of the column. On a phone the width
    // matters more: trim at most 6%, and only when that makes everything fit
    var floor = Math.floor(document.querySelector('.bezel').getBoundingClientRect().width * (phone ? 0.94 : 0.85));
    var extra = Math.max(0, tall[curTab] - room);          // FILE is longer; the matrix must not depend on the page in use
    for (var it = 0; it < 4; it++) {
      var over = document.documentElement.scrollHeight - H - extra;
      if (over <= 0) break;
      var real = document.querySelector('.bezel').getBoundingClientRect().width;
      if (real <= floor || (phone && over > real - floor)) break;
      device.style.setProperty('--m', Math.max(floor, Math.floor(real - over)) + 'px');
    }
    var spare = H - device.offsetHeight - (phone ? 0 : 16);
    if (tall.file > room && spare > 0) panels.style.minHeight = Math.min(tall.file, room + spare) + 'px';
  }
  requestAnimationFrame(sizeGrid);
}
window.addEventListener('resize', layout);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(layout);
window.addEventListener('load', layout);
if (window.ResizeObserver) new ResizeObserver(function () { sizeGrid(); }).observe(cv);

// ================================================================== frame loop
var sc = $('scope'), sg = sc.getContext('2d'), scopeBuf = null, scopePk = 0, lastT = performance.now();
var playLed = $('btPlay').querySelector('.led'), bars = [];
function drawScope() {
  var r = sc.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (!r.width) return;                              // a message has the line
  var w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (sc.width !== w || sc.height !== h) { sc.width = w; sc.height = h; }
  // the last trace fades like a phosphor instead of vanishing
  sg.globalCompositeOperation = 'destination-out'; sg.fillStyle = 'rgba(0,0,0,.42)'; sg.fillRect(0, 0, w, h);
  sg.globalCompositeOperation = 'source-over';
  sg.strokeStyle = LOOK.scopeMid; sg.lineWidth = 1;
  sg.beginPath(); sg.moveTo(0, h / 2); sg.lineTo(w, h / 2); sg.stroke();
  if (!A.analyser) return;
  if (!scopeBuf) scopeBuf = new Float32Array(A.analyser.fftSize);
  A.analyser.getFloatTimeDomainData(scopeBuf);
  var n = scopeBuf.length, st = 0, pk = 0;
  for (var j = 0; j < n; j++) pk = Math.max(pk, Math.abs(scopeBuf[j]));
  scopePk = Math.max(pk, scopePk * 0.97, 0.001);
  var gain = Math.min(7, 0.44 / scopePk);            // quiet patterns still draw a shape
  for (var i = 1; i < n / 2; i++) if (scopeBuf[i - 1] < 0 && scopeBuf[i] >= 0) { st = i; break; }   // trigger on a rising zero
  sg.strokeStyle = LOOK.scope; sg.lineWidth = Math.max(1, dpr); sg.shadowColor = LOOK.scope; sg.shadowBlur = LOOK.scopeGlow * dpr;
  sg.beginPath();
  var span = n / 2;
  for (i = 0; i < span; i++) {
    var x = i / (span - 1) * w, y = h / 2 - scopeBuf[st + i] * h * gain;
    if (i) sg.lineTo(x, y); else sg.moveTo(x, y);
  }
  sg.stroke(); sg.shadowBlur = 0;
}

function pulse(el, op, ms) { if (el.animate) el.animate([{ opacity: op[0] }, { opacity: op[1] }], { duration: ms, easing: 'ease-out' }); }
// A light stays on about as long as its note: NOTE LENGTH sets both.
function glowRate() { return Math.max(1.8, Math.min(14, 2.8 / (0.05 + S.P.noteLen * S.P.noteLen * 2.2))); }

function frame(now) {
  var dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  // release every step that has reached the speaker
  if (A.ctx) {
    var t = audibleTime(), fired = false;
    while (A.queue.length && A.queue[0].time <= t) {
      var ev = A.queue.shift();
      if (!S.P.playing) continue;
      displayStep = ev.step; stepAt = now; stepLen = ev.len; fired = true;
      if (ev.step % 4 === 0) pulse(playLed, [1, 0.35], ev.len * 3000);
      for (var L = 0; L < LAYERS; L++) {
        if (S.mute[L]) continue;
        for (var r = 0, any = false; r < GRID; r++) if (S.cells[ci(L, ev.step, r)]) {
          flash[ci(L, ev.step, r)] = 1; any = true;
          if (L === curLayer || Math.random() < 0.5) spawnRipple(L, ev.step, r);
        }
        if (any) pulse(bars[L], [1, 0], 2300 / glowRate());
      }
    }
    if (fired) updateReadout();
  }
  var k = Math.exp(-dt * glowRate());
  for (var i = 0; i < flash.length; i++) if (flash[i] > 0) flash[i] = flash[i] * k < 0.01 ? 0 : flash[i] * k;
  for (i = ripples.length - 1; i >= 0; i--) {
    var rp = ripples[i];
    rp.life -= dt * 1.6; rp.rad += G.cell * dt * 3.2;
    if (rp.life <= 0) ripples.splice(i, 1);
  }
  for (var id in touches) if (!pointers[id] && (touches[id].life -= dt * 4) <= 0) delete touches[id];
  drawGrid(now);
  drawScope();
  if (toastT && now > toastT) { toastT = 0; updateReadout(); }
  requestAnimationFrame(frame);
}

// ================================================================== start
function seedDemo() {
  // A minor pentatonic: rows 0,5,10,15 are A in successive octaves
  var put = function (L, list) { list.forEach(function (p) { S.cells[ci(L, p[0], p[1])] = 1; }); };
  put(0, [[0, 5], [2, 7], [3, 8], [5, 7], [6, 9], [8, 10], [10, 9], [11, 8], [13, 7], [14, 6]]);
  put(1, [[0, 0], [3, 0], [6, 1], [8, 2], [11, 2], [12, 3], [14, 4]]);
  put(2, [[2, 5], [5, 7], [9, 6], [13, 8]]);
  put(3, [[0, 10], [6, 12], [10, 11], [14, 13]]);
}
buildLayers(); buildWaves(); buildPiano(); buildSlots();
bars = [].slice.call(document.querySelectorAll('.lkey .bar i'));
fader('fLen', function () { return S.P.noteLen * 100; }, function (v) { S.P.noteLen = v / 100; });
fader('fBpm', function () { return S.P.bpm; }, function (v) { S.P.bpm = v; });
fader('fSwing', function () { return S.P.swing * 100; }, function (v) { S.P.swing = v / 100; });
fader('fEcho', function () { return S.P.echo * 100; }, function (v) { S.P.echo = v / 100; });
fader('fMaster', function () { return S.P.master * 100; }, function (v) { S.P.master = v / 100; });

var restored = false, auto = sget('autosave');
if (auto) { var res = parse(auto); if (res.st) { applyState(res.st); restored = true; } }
if (!restored) seedDemo();
S.P.playing = false;
try { var xp = JSON.parse(sget('export') || '{}'); if (LOOP_CHOICES.indexOf(xp.loops) >= 0) EX.loops = xp.loops; EX.seamless = !!xp.seamless; } catch (e) {}
try { var ui = JSON.parse(sget('ui') || '{}'); if (ui.tab) curTab = ui.tab; if (ui.layer >= 0 && ui.layer < 4) curLayer = ui.layer; } catch (e) {}
syncTabs(); syncUI(); layout();
if (restored) toast('Restored your last pattern');
requestAnimationFrame(frame);

// ================================================================== installable app
// Only the hosted PWA build links a manifest. In the published artifact and
// the single-file page there is none, and none of this runs.
var PWA = !!document.querySelector('link[rel="manifest"]');
var TOP = (function () { try { return window.top === window.self; } catch (e) { return false; } })();
var IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
var INST = { prompt: null, busy: false, done: false };

function runningAsApp() {
  return ['standalone', 'window-controls-overlay', 'fullscreen', 'minimal-ui'].some(function (m) {
    return window.matchMedia && matchMedia('(display-mode: ' + m + ')').matches;
  }) || navigator.standalone === true;
}
// Which way this browser can install the app, if any:
//   web-install  navigator.install(), the Web Install API (Chrome and Edge 158+, desktop)
//   prompt       a saved beforeinstallprompt event (Chromium on Android, older desktop)
//   ios          Safari on iPhone and iPad, which installs only from the Share menu
function installRoute() {
  if (!PWA || !TOP || INST.done || runningAsApp()) return '';
  if (typeof navigator.install === 'function') return 'web-install';
  if (INST.prompt) return 'prompt';
  if (IOS) return 'ios';
  return '';
}
function syncInstall() {
  var route = installRoute(), b = $('btInstall');
  b.hidden = !route;
  device.classList.toggle('can-install', !!route);
  b.title = route === 'ios' ? 'Add Tenori-Loop to your Home Screen' : 'Install Tenori-Loop as an app';
}
function installed() {
  INST.done = true; INST.prompt = null;
  try { sset('installed', '1'); } catch (e) {}
  syncInstall();
}
function installApp() {
  var route = installRoute();
  if (!route || INST.busy) return;
  if (route === 'ios') { toast('In Safari: tap Share, then Add to Home Screen', false, 6000); return; }
  INST.busy = true;
  var p;
  try {
    // Called straight from the click, so the browser sees the tap that asked
    // for it. The current-document form takes no arguments.
    p = route === 'web-install' ? navigator.install()
      : INST.prompt.prompt().then(function () { return INST.prompt.userChoice; })
          .then(function (c) { if (c.outcome !== 'accepted') throw { name: 'AbortError' }; });
  } catch (e) { p = Promise.reject(e); }   // the spec throws some errors before any promise
  Promise.resolve(p).then(function () {
    installed();
    toast('Installed. Open Tenori-Loop from your apps', false, 5000);
  }, function (e) {
    var n = e && e.name;
    if (n === 'AbortError') toast('Install cancelled');
    else if (n === 'NotAllowedError') toast('Install needs a tap or click on the button', true);
    else if (n === 'DataError') { toast('This copy of the app can\'t be installed', true); console.warn('Tenori-Loop install: manifest rejected', e); }
    else if (n === 'SecurityError' || n === 'InvalidStateError') toast('Installing isn\'t allowed on this page', true);
    else { toast('Install didn\'t work here', true); console.warn('Tenori-Loop install:', e); }
    if (route === 'prompt') INST.prompt = null;   // a prompt event can be used only once
  }).then(function () { INST.busy = false; syncInstall(); });
}
if (PWA) {
  $('btInstall').addEventListener('click', installApp);
  window.addEventListener('beforeinstallprompt', function (e) {
    // Keep Chrome on Android from showing its own bar; the INSTALL key does it.
    // Where the Web Install API exists it is used instead, and the event is left alone.
    if (typeof navigator.install === 'function') return;
    e.preventDefault(); INST.prompt = e; syncInstall();
  });
  window.addEventListener('appinstalled', installed);
  if (window.matchMedia) matchMedia('(display-mode: standalone)').addEventListener('change', syncInstall);
  syncInstall();

  // Offline: a service worker keeps the app and its fonts and icons on the
  // device. A new version installs in the background; the page in use keeps
  // running and the display says so.
  if ('serviceWorker' in navigator && TOP && location.protocol !== 'file:') {
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function (e) { console.warn('Tenori-Loop offline support:', e); });
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (hadController) toast('Updated. Reopen Tenori-Loop to use the new version', false, 6000);
      hadController = true;
    });
  }
  // Ask the browser not to clear the slots and the working pattern when space
  // runs low. An installed app is usually granted this without a prompt.
  if (runningAsApp() && navigator.storage && navigator.storage.persist) {
    navigator.storage.persisted().then(function (y) { if (!y) return navigator.storage.persist(); }).catch(function () {});
  }
}

window.__tenori = { installRoute: installRoute, S: S, A: A, serialize: serialize, parse: parse, applyState: applyState, layout: layout, ensureAudio: ensureAudio, flash: flash, setPlaying: setPlaying,
  sprites: function (cs) { G.cell = cs; makeSprites(cs); }, spr: function () { return G.spr; },
  renderPattern: renderPattern, encodeWav: encodeWav, makeZip: makeZip, EX: EX, exportAudio: exportAudio, exportName: exportName };
})();
