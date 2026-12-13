// Firefly Hollow — a lantern-keeper maze game.
//
// You are the keeper of a firefly garden at night. Each level is a fresh procedural hedge maze:
// find the brass key, gather stray fireflies on the way, dodge the shadow moths that patrol the
// paths, and reach the glowing gate before your lantern burns down. The map in the sidebar only
// fills in where you have actually walked, every run is timed and step-counted, and the maze
// grows (with more moths) each level.
//
// Controls: WASD / arrow keys move, Shift sprints, click a cell to walk there, H = hint,
// P/Esc = pause, R = restart level, M = mute, Enter = start / next level.

import { generateMaze, cellAt, openNeighbours, distances, findPath, mulberry32 } from './maze.js';
import { SoundBank } from './audio.js';

const W = 1280;
const H = 800;
const BOARD = { x: 34, y: 92, w: 846, h: 676 };
const SIDE = { x: 904, w: 342 };

const LEVELS = [
  { cols: 15, rows: 11, time: 95, moths: 1, fireflies: 6, name: 'The Outer Hedge' },
  { cols: 19, rows: 13, time: 115, moths: 2, fireflies: 8, name: 'Moonlit Rows' },
  { cols: 23, rows: 15, time: 140, moths: 2, fireflies: 10, name: 'The Deep Garden' },
  { cols: 25, rows: 17, time: 160, moths: 3, fireflies: 12, name: 'Moth Country' },
  { cols: 29, rows: 19, time: 185, moths: 3, fireflies: 14, name: 'The Hollow Heart' },
];

const params = new URLSearchParams(location.search);
const baseSeed = (Number(params.get('seed')) || 20261213) >>> 0;
const shot = params.get('shot'); // start | play | map | end — deterministic screenshot staging
const frozen = Boolean(shot);

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const sound = new SoundBank();

let state = 'title'; // title | playing | paused | won | lost
let levelIndex = 0;
let maze = null;
let cell = 40;
let origin = { x: 0, y: 0 };
let player = null;
let moths = [];
let fireflies = [];
let keyCell = null;
let hasKey = false;
let explored = new Set();
let timeLeft = 0;
let steps = 0;
let score = 0;
let totalScore = 0;
let hearts = 3;
let hintsLeft = 3;
let hintPath = null;
let hintUntil = 0;
let stamina = 1;
let invulnUntil = 0;
let message = '';
let messageUntil = 0;
let particles = [];
let walkQueue = [];
let heldDir = null;
let moveTimer = 0;
let animTime = 0;
let lastWin = null;
let buttons = [];
let rng = mulberry32(baseSeed);

const keyOf = (x, y) => `${x},${y}`;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const fmtTime = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

function levelConfig(i) {
  if (i < LEVELS.length) return LEVELS[i];
  const extra = i - LEVELS.length + 1;
  return { cols: 29 + extra * 2, rows: 19 + extra, time: 185 + extra * 15, moths: 3 + Math.floor(extra / 2), fireflies: 14 + extra, name: `Beyond the Hollow ${extra}` };
}

function setupLevel(index, keepScore = true) {
  levelIndex = index;
  const cfg = levelConfig(index);
  const seed = (baseSeed + index * 7919) >>> 0;
  maze = generateMaze(cfg.cols, cfg.rows, seed);
  rng = mulberry32(seed ^ 0x9e3779b9);
  cell = Math.floor(Math.min(BOARD.w / cfg.cols, BOARD.h / cfg.rows));
  origin = {
    x: BOARD.x + Math.floor((BOARD.w - cell * cfg.cols) / 2),
    y: BOARD.y + Math.floor((BOARD.h - cell * cfg.rows) / 2),
  };
  player = { x: maze.start.x, y: maze.start.y, rx: maze.start.x, ry: maze.start.y, facing: 1 };
  explored = new Set();
  reveal(player.x, player.y);
  hasKey = false;
  steps = 0;
  hearts = 3;
  hintsLeft = 3;
  hintPath = null;
  stamina = 1;
  walkQueue = [];
  particles = [];
  timeLeft = cfg.time;
  if (!keepScore) { score = 0; totalScore = 0; }

  // Place the key in a far corner of the maze (by walking distance, not straight line), the
  // fireflies scattered through dead ends and far cells, and the moths away from the start.
  const dist = distances(maze, maze.start);
  const far = [...maze.cells]
    .filter((c) => !(c.x === maze.exit.x && c.y === maze.exit.y))
    .sort((a, b) => (dist.get(keyOf(b.x, b.y)) || 0) - (dist.get(keyOf(a.x, a.y)) || 0));
  const keyPick = far[Math.floor(rng() * Math.min(6, far.length))];
  keyCell = { x: keyPick.x, y: keyPick.y };

  const taken = new Set([keyOf(maze.start.x, maze.start.y), keyOf(maze.exit.x, maze.exit.y), keyOf(keyCell.x, keyCell.y)]);
  fireflies = [];
  const shuffled = [...maze.cells].sort(() => rng() - 0.5);
  for (const c of shuffled) {
    if (fireflies.length >= cfg.fireflies) break;
    if (taken.has(keyOf(c.x, c.y))) continue;
    if ((dist.get(keyOf(c.x, c.y)) || 0) < 4) continue;
    taken.add(keyOf(c.x, c.y));
    fireflies.push({ x: c.x, y: c.y, got: false, phase: rng() * Math.PI * 2 });
  }

  moths = [];
  for (const c of far) {
    if (moths.length >= cfg.moths) break;
    if ((dist.get(keyOf(c.x, c.y)) || 0) < Math.floor(cfg.cols * 0.7)) continue;
    if (moths.some((m) => Math.abs(m.x - c.x) + Math.abs(m.y - c.y) < 6)) continue;
    moths.push({ x: c.x, y: c.y, rx: c.x, ry: c.y, timer: rng() * 0.4, phase: rng() * Math.PI * 2 });
  }
  say(`Level ${index + 1} — ${cfg.name}. Find the brass key, then the glowing gate!`, 4);
  announce(`Level ${index + 1}, ${cfg.name}. Find the brass key, then reach the gate.`);
}

function reveal(cx, cy) {
  const R = 2.7;
  for (let y = Math.floor(cy - R); y <= cy + R; y++) {
    for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      if (cellAt(maze, x, y) && Math.hypot(x - cx, y - cy) <= R) explored.add(keyOf(x, y));
    }
  }
}

function say(text, seconds = 2.6) {
  message = text;
  messageUntil = animTime + seconds;
}
function announce(text) { if (statusEl) statusEl.textContent = text; }

function burst(cx, cy, colour, n = 16, speed = 90) {
  const p = cellCentre(cx, cy);
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2;
    const v = speed * (0.3 + rng() * 0.9);
    particles.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, life: 0.7 + rng() * 0.5, max: 1.2, colour, r: 1.6 + rng() * 2.6 });
  }
}

function cellCentre(x, y) {
  return { x: origin.x + (x + 0.5) * cell, y: origin.y + (y + 0.5) * cell };
}

function tryStep(dx, dy) {
  const here = cellAt(maze, player.x, player.y);
  const wall = dy === -1 ? 'n' : dy === 1 ? 's' : dx === 1 ? 'e' : 'w';
  if (here.walls[wall]) { sound.bump(); return false; }
  const nx = player.x + dx;
  const ny = player.y + dy;
  if (nx === maze.exit.x && ny === maze.exit.y && !hasKey) {
    say('The gate is locked. You need the brass key first!', 2.4);
    sound.bump();
    return false;
  }
  player.x = nx;
  player.y = ny;
  if (dx !== 0) player.facing = dx;
  steps++;
  reveal(nx, ny);
  sound.step();

  const fly = fireflies.find((f) => !f.got && f.x === nx && f.y === ny);
  if (fly) {
    fly.got = true;
    const got = fireflies.filter((f) => f.got).length;
    score += 50;
    burst(nx, ny, '#ffe98a', 18);
    sound.firefly(got);
    say(`Firefly gathered! ${got}/${fireflies.length}  (+50)`, 1.8);
  }
  if (!hasKey && keyCell && nx === keyCell.x && ny === keyCell.y) {
    hasKey = true;
    score += 100;
    burst(nx, ny, '#ffd24d', 26, 120);
    sound.key();
    say('Brass key found! Now reach the glowing gate. (+100)', 3);
    announce('Brass key found. Reach the glowing gate.');
  }
  if (nx === maze.exit.x && ny === maze.exit.y && hasKey) winLevel();
  checkMothTouch();
  return true;
}

function checkMothTouch() {
  if (state !== 'playing' || animTime < invulnUntil) return;
  if (!moths.some((m) => m.x === player.x && m.y === player.y)) return;
  hearts--;
  timeLeft = Math.max(0, timeLeft - 5);
  invulnUntil = animTime + 1.6;
  burst(player.x, player.y, '#c792ff', 22, 130);
  sound.hurt();
  if (hearts <= 0) {
    loseLevel('The moths snuffed your lantern out.');
  } else {
    say(`A shadow moth caught you! -1 heart, -5s. ${hearts} heart${hearts === 1 ? '' : 's'} left.`, 2.6);
    announce(`Caught by a moth. ${hearts} hearts left.`);
  }
}

function winLevel() {
  const cfg = levelConfig(levelIndex);
  const timeBonus = Math.round(timeLeft) * 10;
  const flyBonus = fireflies.filter((f) => f.got).length * 25;
  const gained = 500 + timeBonus + flyBonus;
  score += gained;
  totalScore += score;
  lastWin = { level: levelIndex + 1, name: cfg.name, timeUsed: cfg.time - timeLeft, timeLeft, steps, flies: fireflies.filter((f) => f.got).length, totalFlies: fireflies.length, gained, score };
  state = 'won';
  burst(maze.exit.x, maze.exit.y, '#ffe98a', 60, 170);
  sound.unlock();
  sound.win();
  announce(`Level complete in ${fmtTime(lastWin.timeUsed)} with ${steps} steps.`);
}

function loseLevel(reason) {
  state = 'lost';
  lastWin = { reason, level: levelIndex + 1, steps, flies: fireflies.filter((f) => f.got).length, totalFlies: fireflies.length, score };
  sound.lose();
  announce(`Run over. ${reason}`);
}

function useHint() {
  if (state !== 'playing') return;
  if (hintsLeft <= 0) { say('No hints left this level.', 1.8); return; }
  const target = hasKey ? maze.exit : keyCell;
  const path = findPath(maze, player, target, hasKey ? null : maze.exit);
  if (!path) { say('The fireflies cannot find a way…', 1.8); return; }
  hintsLeft--;
  hintPath = path;
  hintUntil = animTime + 2.8;
  sound.hint();
  say(hasKey ? 'The fireflies light the way to the gate…' : 'The fireflies light the way to the key…', 2.2);
}

function update(dt) {
  animTime += dt;
  // Smooth render positions chase the logical cells.
  const ease = 1 - Math.exp(-dt * 14);
  player.rx += (player.x - player.rx) * ease;
  player.ry += (player.y - player.ry) * ease;
  for (const m of moths) {
    m.rx += (m.x - m.rx) * (1 - Math.exp(-dt * 7));
    m.ry += (m.y - m.ry) * (1 - Math.exp(-dt * 7));
  }
  particles = particles.filter((p) => (p.life -= dt) > 0);
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 60 * dt; }
  if (state !== 'playing') return;

  timeLeft -= dt;
  if (timeLeft <= 0) { timeLeft = 0; loseLevel('Your lantern burned down to nothing.'); return; }

  const sprinting = keys.has('shift') && stamina > 0.02;
  stamina = clamp(stamina + (sprinting && (heldDir || walkQueue.length) ? -dt * 0.45 : dt * 0.3), 0, 1);
  moveTimer -= dt;
  if (moveTimer <= 0) {
    let moved = false;
    if (heldDir) moved = tryStep(heldDir.x, heldDir.y);
    else if (walkQueue.length) {
      const next = walkQueue[0];
      moved = tryStep(next.x - player.x, next.y - player.y);
      if (moved) walkQueue.shift(); else walkQueue = [];
    }
    moveTimer = moved ? (sprinting ? 0.085 : 0.155) : 0.05;
  }

  // Moths: drift on patrol, but hunt when the keeper is within smelling distance.
  for (const m of moths) {
    m.timer -= dt;
    if (m.timer > 0) continue;
    m.timer = 0.44;
    const dist = distances(maze, m);
    const toPlayer = dist.get(keyOf(player.x, player.y));
    let next = null;
    if (toPlayer !== undefined && toPlayer <= 6 && toPlayer > 0) {
      const path = findPath(maze, m, player);
      if (path && path.length) next = path[0];
    }
    if (!next) {
      const options = openNeighbours(maze, m.x, m.y, maze.exit);
      if (options.length) next = options[Math.floor(rng() * options.length)];
    }
    if (next) { m.x = next.x; m.y = next.y; }
  }
  checkMothTouch();
}

// ---------------------------------------------------------------- drawing

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) ^ baseSeed;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0a1226');
  g.addColorStop(0.55, '#0d1b2e');
  g.addColorStop(1, '#08140f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Stars + a moon, fixed by hash so screenshots are stable.
  for (let i = 0; i < 130; i++) {
    const x = hash2(i, 7) * W;
    const y = hash2(i, 13) * 320;
    ctx.globalAlpha = 0.25 + hash2(i, 21) * 0.6;
    ctx.fillStyle = '#dfe9ff';
    ctx.beginPath(); ctx.arc(x, y, hash2(i, 31) * 1.4 + 0.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  const moon = ctx.createRadialGradient(1196, 52, 6, 1196, 52, 60);
  moon.addColorStop(0, 'rgba(255,244,200,0.95)');
  moon.addColorStop(0.35, 'rgba(255,240,190,0.55)');
  moon.addColorStop(1, 'rgba(255,240,190,0)');
  ctx.fillStyle = moon;
  ctx.beginPath(); ctx.arc(1196, 52, 60, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fdf3cf';
  ctx.beginPath(); ctx.arc(1196, 52, 21, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(230,214,160,0.7)';
  ctx.beginPath(); ctx.arc(1188, 46, 4, 0, Math.PI * 2); ctx.arc(1203, 60, 3, 0, Math.PI * 2); ctx.fill();
  // Drifting ambient fireflies.
  for (let i = 0; i < 26; i++) {
    const x = (hash2(i, 41) * W + Math.sin(animTime * 0.4 + i) * 18 + W) % W;
    const y = 90 + hash2(i, 43) * (H - 140) + Math.cos(animTime * 0.55 + i * 1.7) * 12;
    const glow = 0.35 + 0.65 * Math.abs(Math.sin(animTime * 1.3 + i * 2.1));
    ctx.globalAlpha = glow * 0.8;
    ctx.fillStyle = '#ffe98a';
    ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawMaze() {
  const { cols, rows } = maze;
  // Board frame + floor.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 24;
  roundRect(origin.x - 10, origin.y - 10, cols * cell + 20, rows * cell + 20, 16);
  ctx.fillStyle = '#0c1a14';
  ctx.fill();
  ctx.restore();

  for (const c of maze.cells) {
    const px = origin.x + c.x * cell;
    const py = origin.y + c.y * cell;
    const seen = explored.has(keyOf(c.x, c.y));
    const checker = (c.x + c.y) % 2 === 0;
    ctx.fillStyle = seen ? (checker ? '#1d3a2a' : '#22422f') : (checker ? '#101c26' : '#12202b');
    ctx.fillRect(px, py, cell, cell);
    if (seen) {
      // Grass speckles + the odd tiny flower, deterministic per cell.
      ctx.fillStyle = 'rgba(140,220,150,0.35)';
      for (let i = 0; i < 3; i++) {
        const sx = px + hash2(c.x * 3 + i, c.y) * cell;
        const sy = py + hash2(c.x, c.y * 3 + i) * cell;
        ctx.fillRect(sx, sy, 2, 3);
      }
      if (hash2(c.x, c.y * 7) > 0.86) {
        ctx.fillStyle = 'rgba(255,183,213,0.85)';
        ctx.beginPath(); ctx.arc(px + cell * 0.7, py + cell * 0.3, 2.2, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  // Hint trail.
  if (hintPath && animTime < hintUntil) {
    ctx.fillStyle = 'rgba(255,233,138,0.9)';
    hintPath.forEach((p, i) => {
      if (i % 1 !== 0) return;
      const c = cellCentre(p.x, p.y);
      const pulse = 3 + Math.sin(animTime * 6 - i * 0.7) * 1.2;
      ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(1.6, pulse), 0, Math.PI * 2); ctx.fill();
    });
  }

  drawExit();
  if (!hasKey && keyCell) drawKey();
  for (const f of fireflies) if (!f.got) drawFirefly(f);

  // Hedge walls: thick rounded strokes, lit where explored, silhouetted in the fog.
  ctx.lineCap = 'round';
  for (const c of maze.cells) {
    const px = origin.x + c.x * cell;
    const py = origin.y + c.y * cell;
    const seen = explored.has(keyOf(c.x, c.y));
    ctx.strokeStyle = seen ? '#2f6b3e' : '#1a2c33';
    ctx.lineWidth = Math.max(5, cell * 0.22);
    ctx.beginPath();
    if (c.walls.n) { ctx.moveTo(px, py); ctx.lineTo(px + cell, py); }
    if (c.walls.w) { ctx.moveTo(px, py); ctx.lineTo(px, py + cell); }
    if (c.y === rows - 1 && c.walls.s) { ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell); }
    if (c.x === cols - 1 && c.walls.e) { ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell); }
    ctx.stroke();
    if (seen) {
      ctx.strokeStyle = 'rgba(120,205,130,0.5)';
      ctx.lineWidth = Math.max(2, cell * 0.07);
      ctx.beginPath();
      if (c.walls.n) { ctx.moveTo(px + 2, py - 1); ctx.lineTo(px + cell - 2, py - 1); }
      if (c.walls.w) { ctx.moveTo(px - 1, py + 2); ctx.lineTo(px - 1, py + cell - 2); }
      ctx.stroke();
    }
  }

  // Lantern light pooling around the keeper.
  const pc = cellCentre(player.rx, player.ry);
  const light = ctx.createRadialGradient(pc.x, pc.y, cell * 0.3, pc.x, pc.y, cell * 3.1);
  light.addColorStop(0, 'rgba(255,214,120,0.34)');
  light.addColorStop(0.6, 'rgba(255,190,90,0.13)');
  light.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = light;
  ctx.fillRect(origin.x - cell, origin.y - cell, cols * cell + cell * 2, rows * cell + cell * 2);

  for (const m of moths) drawMoth(m);
  drawPlayer();

  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.colour;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawExit() {
  const c = cellCentre(maze.exit.x, maze.exit.y);
  const pulse = 0.75 + 0.25 * Math.sin(animTime * 3);
  // Beacon of light so the way out is always worth finding, even through fog.
  const beam = ctx.createLinearGradient(0, c.y - cell * 2.4, 0, c.y);
  beam.addColorStop(0, 'rgba(150,255,205,0)');
  beam.addColorStop(1, `rgba(150,255,205,${0.28 * pulse})`);
  ctx.fillStyle = beam;
  ctx.fillRect(c.x - cell * 0.32, c.y - cell * 2.4, cell * 0.64, cell * 2.4);
  const glow = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, cell * 1.15);
  glow.addColorStop(0, `rgba(170,255,215,${0.75 * pulse})`);
  glow.addColorStop(1, 'rgba(170,255,215,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(c.x, c.y, cell * 1.15, 0, Math.PI * 2); ctx.fill();
  // Stone arch + door.
  const w = cell * 0.78;
  const h = cell * 0.92;
  ctx.fillStyle = '#5d6b74';
  roundRect(c.x - w / 2, c.y - h / 2, w, h, cell * 0.3); ctx.fill();
  ctx.fillStyle = hasKey ? '#b8ffd9' : '#33424a';
  roundRect(c.x - w / 2 + 4, c.y - h / 2 + 4, w - 8, h - 4, cell * 0.24); ctx.fill();
  if (!hasKey) {
    ctx.strokeStyle = '#c9d4da';
    ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath(); ctx.moveTo(c.x + i * w * 0.22, c.y - h / 2 + 6); ctx.lineTo(c.x + i * w * 0.22, c.y + h / 2 - 2); ctx.stroke();
    }
    // Padlock.
    ctx.fillStyle = '#ffd24d';
    roundRect(c.x - 6, c.y - 2, 12, 10, 2); ctx.fill();
    ctx.strokeStyle = '#ffd24d';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(c.x, c.y - 2, 5, Math.PI, 0); ctx.stroke();
  }
  ctx.fillStyle = '#dfffee';
  ctx.font = `700 ${Math.max(10, cell * 0.3)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText('EXIT', c.x, c.y - h / 2 - 5);
}

function drawKey() {
  const seen = explored.has(keyOf(keyCell.x, keyCell.y));
  const c = cellCentre(keyCell.x, keyCell.y);
  const bob = Math.sin(animTime * 3.2) * cell * 0.06;
  if (!seen) {
    // A faint sparkle through the fog: worth hunting, not given away.
    ctx.globalAlpha = 0.35 + 0.3 * Math.sin(animTime * 4);
    ctx.fillStyle = '#ffd24d';
    ctx.beginPath(); ctx.arc(c.x, c.y + bob, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    return;
  }
  const glow = ctx.createRadialGradient(c.x, c.y + bob, 1, c.x, c.y + bob, cell * 0.7);
  glow.addColorStop(0, 'rgba(255,210,77,0.65)');
  glow.addColorStop(1, 'rgba(255,210,77,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(c.x, c.y + bob, cell * 0.7, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.translate(c.x, c.y + bob);
  ctx.rotate(-0.6);
  ctx.strokeStyle = '#ffd24d';
  ctx.lineWidth = Math.max(2.6, cell * 0.09);
  ctx.beginPath(); ctx.arc(-cell * 0.16, 0, cell * 0.15, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-cell * 0.03, 0); ctx.lineTo(cell * 0.3, 0);
  ctx.moveTo(cell * 0.2, 0); ctx.lineTo(cell * 0.2, cell * 0.13);
  ctx.moveTo(cell * 0.3, 0); ctx.lineTo(cell * 0.3, cell * 0.16);
  ctx.stroke();
  ctx.restore();
}

function drawFirefly(f) {
  if (!explored.has(keyOf(f.x, f.y))) return;
  const c = cellCentre(f.x, f.y);
  const bob = Math.sin(animTime * 2.6 + f.phase) * cell * 0.09;
  const sway = Math.cos(animTime * 1.9 + f.phase) * cell * 0.08;
  const glow = ctx.createRadialGradient(c.x + sway, c.y + bob, 1, c.x + sway, c.y + bob, cell * 0.52);
  glow.addColorStop(0, 'rgba(255,233,138,0.8)');
  glow.addColorStop(1, 'rgba(255,233,138,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(c.x + sway, c.y + bob, cell * 0.52, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff3b0';
  ctx.beginPath(); ctx.arc(c.x + sway, c.y + bob, Math.max(2.4, cell * 0.09), 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 1.4;
  const flap = Math.sin(animTime * 18 + f.phase) * cell * 0.07;
  ctx.beginPath();
  ctx.moveTo(c.x + sway, c.y + bob); ctx.lineTo(c.x + sway - cell * 0.16, c.y + bob - cell * 0.12 - flap);
  ctx.moveTo(c.x + sway, c.y + bob); ctx.lineTo(c.x + sway + cell * 0.16, c.y + bob - cell * 0.12 - flap);
  ctx.stroke();
}

function drawPlayer() {
  const c = cellCentre(player.rx, player.ry);
  const r = cell * 0.34;
  const blink = animTime < invulnUntil && Math.floor(animTime * 10) % 2 === 0;
  ctx.save();
  if (blink) ctx.globalAlpha = 0.45;
  // Shadow + cloak.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(c.x, c.y + r * 0.95, r * 0.85, r * 0.32, 0, 0, Math.PI * 2); ctx.fill();
  const cloak = ctx.createLinearGradient(c.x, c.y - r, c.x, c.y + r);
  cloak.addColorStop(0, '#3f7fbf');
  cloak.addColorStop(1, '#274b7a');
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(c.x, c.y - r * 1.05);
  ctx.quadraticCurveTo(c.x + r * 1.05, c.y - r * 0.2, c.x + r * 0.8, c.y + r);
  ctx.quadraticCurveTo(c.x, c.y + r * 1.18, c.x - r * 0.8, c.y + r);
  ctx.quadraticCurveTo(c.x - r * 1.05, c.y - r * 0.2, c.x, c.y - r * 1.05);
  ctx.fill();
  // Face in the hood.
  ctx.fillStyle = '#ffd9b3';
  ctx.beginPath(); ctx.arc(c.x, c.y - r * 0.42, r * 0.46, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#26303a';
  ctx.beginPath();
  ctx.arc(c.x - r * 0.16 + player.facing * r * 0.08, c.y - r * 0.46, r * 0.07, 0, Math.PI * 2);
  ctx.arc(c.x + r * 0.16 + player.facing * r * 0.08, c.y - r * 0.46, r * 0.07, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#b06a3b';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(c.x + player.facing * r * 0.08, c.y - r * 0.3, r * 0.16, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  // Lantern in hand.
  const lx = c.x + player.facing * r * 1.05;
  const ly = c.y + r * 0.25 + Math.sin(animTime * 5) * 1.4;
  const glow = ctx.createRadialGradient(lx, ly, 1, lx, ly, r * 2.1);
  glow.addColorStop(0, 'rgba(255,220,130,0.85)');
  glow.addColorStop(1, 'rgba(255,220,130,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(lx, ly, r * 2.1, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#5a4632';
  roundRect(lx - r * 0.24, ly - r * 0.34, r * 0.48, r * 0.68, 3); ctx.fill();
  ctx.fillStyle = '#ffe9a3';
  roundRect(lx - r * 0.15, ly - r * 0.22, r * 0.3, r * 0.44, 2); ctx.fill();
  ctx.restore();
}

function drawMoth(m) {
  if (!explored.has(keyOf(m.x, m.y))) return;
  const c = cellCentre(m.rx, m.ry);
  const r = cell * 0.3;
  const flap = Math.sin(animTime * 16 + m.phase) * 0.55;
  ctx.save();
  ctx.translate(c.x, c.y + Math.sin(animTime * 3 + m.phase) * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(0, r * 1.05, r * 0.8, r * 0.28, 0, 0, Math.PI * 2); ctx.fill();
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.rotate(-0.35 - flap * 0.5);
    const wing = ctx.createLinearGradient(0, 0, r * 1.7, 0);
    wing.addColorStop(0, '#4b3566');
    wing.addColorStop(1, '#7a5aa8');
    ctx.fillStyle = wing;
    ctx.beginPath(); ctx.ellipse(r * 0.85, -r * 0.25, r * 0.9, r * 0.5, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(199,146,255,0.55)';
    ctx.beginPath(); ctx.arc(r * 1.15, -r * 0.45, r * 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#2c2138';
  ctx.beginPath(); ctx.ellipse(0, 0, r * 0.42, r * 0.85, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff5d5d';
  ctx.beginPath();
  ctx.arc(-r * 0.17, -r * 0.55, r * 0.11, 0, Math.PI * 2);
  ctx.arc(r * 0.17, -r * 0.55, r * 0.11, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawMinimap(x, y, w, h) {
  ctx.fillStyle = 'rgba(10,20,28,0.85)';
  roundRect(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(150,220,180,0.35)';
  ctx.lineWidth = 1.5;
  roundRect(x, y, w, h, 12); ctx.stroke();
  const mw = w - 24;
  const mh = h - 52;
  const s = Math.min(mw / maze.cols, mh / maze.rows);
  const ox = x + (w - s * maze.cols) / 2;
  const oy = y + 38 + (mh - s * maze.rows) / 2;
  ctx.fillStyle = '#e8f6ec';
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('MAP — fills as you explore', x + 14, y + 24);
  const pct = Math.round((explored.size / (maze.cols * maze.rows)) * 100);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#9fd8b4';
  ctx.fillText(`${pct}% charted`, x + w - 14, y + 24);
  for (const c of maze.cells) {
    const px = ox + c.x * s;
    const py = oy + c.y * s;
    if (!explored.has(keyOf(c.x, c.y))) {
      ctx.fillStyle = 'rgba(70,90,105,0.16)';
      ctx.fillRect(px, py, s, s);
      continue;
    }
    ctx.fillStyle = '#2c5a3c';
    ctx.fillRect(px, py, s, s);
    ctx.strokeStyle = '#7fc98f';
    ctx.lineWidth = Math.max(1, s * 0.14);
    ctx.beginPath();
    if (c.walls.n) { ctx.moveTo(px, py); ctx.lineTo(px + s, py); }
    if (c.walls.w) { ctx.moveTo(px, py); ctx.lineTo(px, py + s); }
    if (c.walls.s) { ctx.moveTo(px, py + s); ctx.lineTo(px + s, py + s); }
    if (c.walls.e) { ctx.moveTo(px + s, py); ctx.lineTo(px + s, py + s); }
    ctx.stroke();
  }
  const dot = (cx, cy, colour, r) => {
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.arc(ox + (cx + 0.5) * s, oy + (cy + 0.5) * s, r, 0, Math.PI * 2); ctx.fill();
  };
  for (const f of fireflies) if (!f.got && explored.has(keyOf(f.x, f.y))) dot(f.x, f.y, '#ffe98a', 2.2);
  if (!hasKey && keyCell && explored.has(keyOf(keyCell.x, keyCell.y))) dot(keyCell.x, keyCell.y, '#ffd24d', 3.4);
  dot(maze.exit.x, maze.exit.y, '#7dffc4', 3.6);
  ctx.strokeStyle = '#eafff2';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(ox + (maze.exit.x + 0.5) * s, oy + (maze.exit.y + 0.5) * s, 5.4, 0, Math.PI * 2); ctx.stroke();
  dot(player.x, player.y, '#ffffff', 3.8);
  ctx.strokeStyle = '#3f7fbf';
  ctx.beginPath(); ctx.arc(ox + (player.x + 0.5) * s, oy + (player.y + 0.5) * s, 5.6, 0, Math.PI * 2); ctx.stroke();
}

function drawButton(x, y, w, h, label, action, primary = false) {
  buttons.push({ x, y, w, h, action });
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  if (primary) { g.addColorStop(0, '#ffd24d'); g.addColorStop(1, '#e8a93c'); }
  else { g.addColorStop(0, 'rgba(38,62,78,0.95)'); g.addColorStop(1, 'rgba(24,42,54,0.95)'); }
  ctx.fillStyle = g;
  roundRect(x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = primary ? '#fff0bd' : 'rgba(150,220,180,0.45)';
  ctx.lineWidth = 1.5;
  roundRect(x, y, w, h, 10); ctx.stroke();
  ctx.fillStyle = primary ? '#3a2a08' : '#e8f6ec';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 5);
}

function drawSidebar() {
  const x = SIDE.x;
  const cfg = levelConfig(levelIndex);
  ctx.fillStyle = 'rgba(9,18,26,0.82)';
  roundRect(x, BOARD.y, SIDE.w, BOARD.h, 16); ctx.fill();
  ctx.strokeStyle = 'rgba(150,220,180,0.3)';
  ctx.lineWidth = 1.5;
  roundRect(x, BOARD.y, SIDE.w, BOARD.h, 16); ctx.stroke();

  let y = BOARD.y + 34;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fd8b4';
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.fillText(`LEVEL ${levelIndex + 1} · ${cfg.name.toUpperCase()}`, x + 18, y);
  y += 46;
  // Timer — the run is timed, big and unmissable.
  const urgent = timeLeft <= 15 && state === 'playing';
  ctx.fillStyle = urgent && Math.floor(animTime * 2) % 2 === 0 ? '#ff7b7b' : '#ffffff';
  ctx.font = '800 52px system-ui, sans-serif';
  ctx.fillText(fmtTime(timeLeft), x + 18, y);
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillStyle = '#9fd8b4';
  ctx.fillText('LANTERN TIME LEFT', x + 20, y + 20);
  // Lantern fuel bar.
  const fuel = clamp(timeLeft / cfg.time, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  roundRect(x + 18, y + 30, SIDE.w - 36, 10, 5); ctx.fill();
  ctx.fillStyle = urgent ? '#ff7b7b' : '#ffd24d';
  roundRect(x + 18, y + 30, (SIDE.w - 36) * fuel, 10, 5); ctx.fill();
  y += 78;

  const got = fireflies.filter((f) => f.got).length;
  const rows = [
    ['Steps counted', String(steps)],
    ['Score', String(state === 'won' ? totalScore : totalScore + score)],
    ['Fireflies', `${got} / ${fireflies.length}`],
    ['Brass key', hasKey ? 'in hand — go to the gate!' : 'still hidden'],
    ['Hints left', `${hintsLeft}  (H)`],
  ];
  ctx.font = '600 16px system-ui, sans-serif';
  for (const [label, value] of rows) {
    ctx.fillStyle = '#9fb6c4';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 18, y);
    ctx.fillStyle = label === 'Brass key' && hasKey ? '#ffd24d' : '#ffffff';
    ctx.textAlign = 'right';
    ctx.fillText(value, x + SIDE.w - 18, y);
    y += 24;
  }
  // Hearts + sprint stamina.
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9fb6c4';
  ctx.fillText('Hearts', x + 18, y);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < hearts ? '#ff6b8a' : 'rgba(255,255,255,0.18)';
    const hx = x + SIDE.w - 92 + i * 30;
    ctx.beginPath();
    ctx.moveTo(hx, y - 2);
    ctx.bezierCurveTo(hx - 9, y - 13, hx - 3, y - 20, hx, y - 13);
    ctx.bezierCurveTo(hx + 3, y - 20, hx + 9, y - 13, hx, y - 2);
    ctx.fill();
  }
  y += 16;
  ctx.fillStyle = '#9fb6c4';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText('Sprint (Shift)', x + 18, y + 12);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  roundRect(x + 130, y, SIDE.w - 148, 9, 4); ctx.fill();
  ctx.fillStyle = '#7fd0ff';
  roundRect(x + 130, y, (SIDE.w - 148) * stamina, 9, 4); ctx.fill();
  y += 30;

  drawMinimap(x + 14, y, SIDE.w - 28, 168);
  y += 180;

  const bw = (SIDE.w - 44) / 2;
  drawButton(x + 14, y, bw, 38, `Hint (H) · ${hintsLeft}`, 'hint');
  drawButton(x + 30 + bw, y, bw, 38, state === 'paused' ? 'Resume (P)' : 'Pause (P)', 'pause');
  y += 48;
  drawButton(x + 14, y, bw, 38, 'Restart (R)', 'restart');
  drawButton(x + 30 + bw, y, bw, 38, sound.muted ? 'Unmute (M)' : 'Mute (M)', 'mute');
  y += 52;
  ctx.fillStyle = '#8fa9b8';
  ctx.font = '500 13.5px system-ui, sans-serif';
  ctx.textAlign = 'left';
  const lines = [
    'Move: WASD / arrow keys, or click a cell',
    'Sprint: hold Shift · Hint: H · Pause: P',
    'Find the brass key, gather fireflies,',
    'dodge the shadow moths, reach EXIT.',
  ];
  for (const line of lines) { ctx.fillText(line, x + 18, y); y += 19; }
}

function drawHeader() {
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffe9a3';
  ctx.font = '800 34px Georgia, serif';
  ctx.fillText('Firefly Hollow', 34, 48);
  ctx.fillStyle = '#b9d6c2';
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText('A lantern-keeper maze — key, fireflies, moths, and a gate that glows', 36, 72);
  if (message && animTime < messageUntil) {
    ctx.fillStyle = 'rgba(10,22,18,0.88)';
    const w = ctx.measureText(message).width + 90;
    roundRect(BOARD.x + (BOARD.w - w) / 2, BOARD.y + 12, w, 34, 17); ctx.fill();
    ctx.strokeStyle = 'rgba(255,217,120,0.55)';
    ctx.lineWidth = 1.2;
    roundRect(BOARD.x + (BOARD.w - w) / 2, BOARD.y + 12, w, 34, 17); ctx.stroke();
    ctx.fillStyle = '#fff3cf';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(message, BOARD.x + BOARD.w / 2, BOARD.y + 34);
  }
}

function overlayPanel(title, lines, primaryLabel, primaryAction, secondaryLabel, secondaryAction) {
  ctx.fillStyle = 'rgba(5,10,16,0.72)';
  ctx.fillRect(0, 0, W, H);
  const w = 620;
  const h = 150 + lines.length * 30 + 110;
  const x = (W - w) / 2;
  const y = (H - h) / 2;
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(16,34,34,0.97)');
  g.addColorStop(1, 'rgba(10,22,30,0.97)');
  ctx.fillStyle = g;
  roundRect(x, y, w, h, 22); ctx.fill();
  ctx.strokeStyle = 'rgba(255,217,120,0.6)';
  ctx.lineWidth = 2;
  roundRect(x, y, w, h, 22); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe9a3';
  ctx.font = '800 42px Georgia, serif';
  ctx.fillText(title, W / 2, y + 66);
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillStyle = '#dff2e4';
  lines.forEach((line, i) => ctx.fillText(line, W / 2, y + 112 + i * 30));
  const by = y + h - 84;
  if (secondaryLabel) {
    drawButton(W / 2 - 252, by, 240, 50, primaryLabel, primaryAction, true);
    drawButton(W / 2 + 12, by, 240, 50, secondaryLabel, secondaryAction);
  } else {
    drawButton(W / 2 - 140, by, 280, 50, primaryLabel, primaryAction, true);
  }
}

function draw() {
  buttons = [];
  drawBackground();
  drawMaze();
  drawSidebar();
  drawHeader();
  if (state === 'title') {
    overlayPanel('Firefly Hollow', [
      'The garden maze grows fresh every level — and so do the moths.',
      '',
      'Find the brass key, gather the stray fireflies,',
      'and reach the glowing EXIT gate before your lantern dies.',
      'Your map only fills in where you have walked.',
      '',
      'WASD / arrows or click to move · Shift sprints · H hints',
    ], 'Start the run  (Enter)', 'start');
  } else if (state === 'paused') {
    overlayPanel('Paused', [
      `Level ${levelIndex + 1} · ${fmtTime(timeLeft)} of lantern time left`,
      `${steps} steps · ${fireflies.filter((f) => f.got).length}/${fireflies.length} fireflies · score ${totalScore + score}`,
    ], 'Resume  (P)', 'pause', 'Restart level  (R)', 'restart');
  } else if (state === 'won' && lastWin) {
    const champion = lastWin.level >= LEVELS.length;
    overlayPanel(champion ? 'The Hollow is lit!' : 'Gate reached!', [
      `Level ${lastWin.level} — ${lastWin.name} cleared`,
      `Time ${fmtTime(lastWin.timeUsed)} used · ${fmtTime(lastWin.timeLeft)} to spare · ${lastWin.steps} steps`,
      `Fireflies ${lastWin.flies}/${lastWin.totalFlies} · level bonus +${lastWin.gained}`,
      `Total score ${totalScore}`,
      champion ? 'You lit every row of the garden. Keep going into bigger mazes?' : 'The next hedge is taller, and the moths are hungrier…',
    ], champion ? 'Keep going  (Enter)' : 'Next level  (Enter)', 'next', 'Replay level  (R)', 'replay');
  } else if (state === 'lost' && lastWin) {
    overlayPanel('The lantern fades…', [
      lastWin.reason,
      `Level ${lastWin.level} · ${lastWin.steps} steps · fireflies ${lastWin.flies}/${lastWin.totalFlies}`,
      `Score this run ${totalScore + score}`,
      'The maze regrows the same way — learn it, then beat it.',
    ], 'Try again  (Enter)', 'retry', 'Back to title', 'title');
  }
}

// ---------------------------------------------------------------- input

const keys = new Set();
const DIR_KEYS = {
  arrowup: { x: 0, y: -1 }, w: { x: 0, y: -1 },
  arrowdown: { x: 0, y: 1 }, s: { x: 0, y: 1 },
  arrowleft: { x: -1, y: 0 }, a: { x: -1, y: 0 },
  arrowright: { x: 1, y: 0 }, d: { x: 1, y: 0 },
};

function refreshHeldDir() {
  heldDir = null;
  for (const k of keys) if (DIR_KEYS[k]) heldDir = DIR_KEYS[k];
}

function doAction(action) {
  sound.ensure();
  if (action === 'start') { setupLevel(0, false); state = 'playing'; }
  else if (action === 'next') { score = 0; setupLevel(levelIndex + 1); state = 'playing'; }
  else if (action === 'replay' || action === 'retry') { totalScore -= lastWin && state === 'won' ? lastWin.score : 0; score = 0; setupLevel(levelIndex); state = 'playing'; }
  else if (action === 'restart') { score = 0; setupLevel(levelIndex); state = 'playing'; }
  else if (action === 'pause') { if (state === 'playing') state = 'paused'; else if (state === 'paused') state = 'playing'; }
  else if (action === 'hint') useHint();
  else if (action === 'mute') { sound.toggleMute(); say(sound.muted ? 'Sound off.' : 'Sound on.', 1.2); }
  else if (action === 'title') { setupLevel(0, false); state = 'title'; }
}

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  sound.ensure();
  if (k === 'shift') keys.add('shift');
  if (DIR_KEYS[k]) { keys.add(k); walkQueue = []; refreshHeldDir(); }
  if (k === 'enter') {
    if (state === 'title') doAction('start');
    else if (state === 'won') doAction('next');
    else if (state === 'lost') doAction('retry');
  }
  if (k === 'h') useHint();
  if (k === 'p' || k === 'escape') doAction('pause');
  if (k === 'r' && state !== 'title') doAction(state === 'won' ? 'replay' : 'restart');
  if (k === 'm') doAction('mute');
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  keys.delete(k);
  refreshHeldDir();
});

canvas.addEventListener('pointerdown', (e) => {
  sound.ensure();
  const rect = canvas.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * W;
  const y = ((e.clientY - rect.top) / rect.height) * H;
  for (const b of buttons) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) { doAction(b.action); return; }
  }
  if (state !== 'playing') return;
  const cx = Math.floor((x - origin.x) / cell);
  const cy = Math.floor((y - origin.y) / cell);
  if (!cellAt(maze, cx, cy)) return;
  const path = findPath(maze, player, { x: cx, y: cy }, hasKey ? null : maze.exit);
  if (path) {
    walkQueue = path;
    say(cx === maze.exit.x && cy === maze.exit.y ? 'To the gate!' : 'Walking there… (any key takes over)', 1.4);
  } else if (cx === maze.exit.x && cy === maze.exit.y && !hasKey) {
    say('The gate is locked — find the brass key first!', 2.2);
  }
});

// ---------------------------------------------------------------- staging + loop

function stageShot(name) {
  animTime = 12.4;
  if (name === 'start') {
    setupLevel(0, false);
    state = 'title';
    // Chart a little of the garden behind the title so the maze reads immediately.
    const path = findPath(maze, maze.start, keyCell, maze.exit) || [];
    for (const p of path.slice(0, 14)) reveal(p.x, p.y);
    message = '';
    return;
  }
  if (name === 'play') {
    setupLevel(1, false);
    state = 'playing';
    const path = findPath(maze, maze.start, keyCell, maze.exit) || [];
    const upto = Math.min(path.length - 2, 26);
    for (let i = 0; i < upto; i++) {
      player.x = path[i].x; player.y = path[i].y;
      reveal(player.x, player.y);
      steps++;
    }
    player.rx = player.x; player.ry = player.y;
    fireflies.slice(0, 3).forEach((f) => { f.got = true; reveal(f.x, f.y); });
    score = 150;
    timeLeft = 83;
    stamina = 0.72;
    if (moths[0]) { const near = path[Math.min(path.length - 1, upto + 5)]; if (near) { moths[0].x = near.x; moths[0].y = near.y; moths[0].rx = near.x; moths[0].ry = near.y; reveal(near.x, near.y); } }
    say('Brass key still hidden — follow the sparkle, dodge the moth!', 99);
    return;
  }
  if (name === 'map') {
    setupLevel(2, false);
    state = 'playing';
    // Walk most of the way to the key so the minimap is well charted, then fire a hint.
    const path = findPath(maze, maze.start, keyCell, maze.exit) || [];
    const upto = Math.max(1, path.length - 4);
    for (let i = 0; i < upto; i++) {
      player.x = path[i].x; player.y = path[i].y;
      reveal(player.x, player.y);
      steps++;
    }
    player.rx = player.x; player.ry = player.y;
    fireflies.slice(0, 6).forEach((f) => { f.got = true; reveal(f.x, f.y); });
    score = 400;
    timeLeft = 96;
    hintsLeft = 2;
    hintPath = findPath(maze, player, keyCell, maze.exit);
    hintUntil = animTime + 99;
    say('Hint lit: the fireflies show the way to the key…', 99);
    return;
  }
  // end: the moment after stepping through the gate.
  setupLevel(1, false);
  state = 'playing';
  const path = findPath(maze, maze.start, keyCell, maze.exit) || [];
  for (const p of path) reveal(p.x, p.y);
  const toExit = findPath(maze, keyCell, maze.exit) || [];
  for (const p of toExit) reveal(p.x, p.y);
  fireflies.slice(0, 6).forEach((f) => { f.got = true; reveal(f.x, f.y); });
  hasKey = true;
  player.x = maze.exit.x; player.y = maze.exit.y;
  player.rx = player.x; player.ry = player.y;
  steps = 74;
  score = 400;
  timeLeft = 41;
  message = '';
  winLevel();
}

function fitCanvas() {
  const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.width = W;
  canvas.height = H;
  canvas.style.width = `${Math.floor(W * scale)}px`;
  canvas.style.height = `${Math.floor(H * scale)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

if (shot) {
  stageShot(shot);
  draw();
} else {
  setupLevel(0, false);
  state = 'title';
  message = '';
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
