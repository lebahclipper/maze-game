// Seeded maze generation for Firefly Hollow.
//
// Every level is grown with a recursive-backtracker walk driven by a mulberry32 RNG, so a given
// (seed, level) pair always produces the identical maze — that is what makes screenshot staging
// and fair timed runs reproducible. A few extra walls are then knocked through ("braiding") so
// the maze has loops to escape a patrolling moth through, instead of only dead ends.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DIRS = [
  { x: 0, y: -1, wall: 'n', opposite: 's' },
  { x: 1, y: 0, wall: 'e', opposite: 'w' },
  { x: 0, y: 1, wall: 's', opposite: 'n' },
  { x: -1, y: 0, wall: 'w', opposite: 'e' },
];

/**
 * Generate a cols x rows maze. Returns { cols, rows, cells, start, exit } where each cell is
 * { x, y, walls: { n, e, s, w } } and start/exit are { x, y }.
 */
export function generateMaze(cols, rows, seed) {
  const rand = mulberry32(seed);
  const cells = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      cells.push({ x, y, walls: { n: true, e: true, s: true, w: true }, seen: false });
    }
  }
  const at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? null : cells[y * cols + x]);

  // Recursive backtracker, written iteratively so big mazes cannot overflow the call stack.
  const stack = [at(0, rows - 1)];
  stack[0].seen = true;
  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const options = DIRS
      .map((d) => ({ d, next: at(current.x + d.x, current.y + d.y) }))
      .filter(({ next }) => next && !next.seen);
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const { d, next } = options[Math.floor(rand() * options.length)];
    current.walls[d.wall] = false;
    next.walls[d.opposite] = false;
    next.seen = true;
    stack.push(next);
  }

  // Braid: remove ~9% of the remaining interior walls to create loops and shortcuts.
  for (const cell of cells) {
    for (const d of DIRS) {
      const next = at(cell.x + d.x, cell.y + d.y);
      if (next && cell.walls[d.wall] && rand() < 0.09) {
        cell.walls[d.wall] = false;
        next.walls[d.opposite] = false;
      }
    }
  }
  for (const cell of cells) delete cell.seen;

  return { cols, rows, cells, start: { x: 0, y: rows - 1 }, exit: { x: cols - 1, y: 0 } };
}

export function cellAt(maze, x, y) {
  if (x < 0 || y < 0 || x >= maze.cols || y >= maze.rows) return null;
  return maze.cells[y * maze.cols + x];
}

/** Open neighbours of a cell (no wall between), optionally treating one cell as blocked. */
export function openNeighbours(maze, x, y, blocked = null) {
  const cell = cellAt(maze, x, y);
  if (!cell) return [];
  const out = [];
  for (const d of DIRS) {
    if (cell.walls[d.wall]) continue;
    const nx = x + d.x;
    const ny = y + d.y;
    if (blocked && blocked.x === nx && blocked.y === ny) continue;
    if (cellAt(maze, nx, ny)) out.push({ x: nx, y: ny });
  }
  return out;
}

/** Breadth-first distances from `from` to every reachable cell, keyed "x,y". */
export function distances(maze, from, blocked = null) {
  const dist = new Map([[`${from.x},${from.y}`, 0]]);
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const d = dist.get(`${cur.x},${cur.y}`);
    for (const next of openNeighbours(maze, cur.x, cur.y, blocked)) {
      const key = `${next.x},${next.y}`;
      if (!dist.has(key)) {
        dist.set(key, d + 1);
        queue.push(next);
      }
    }
  }
  return dist;
}

/** Shortest path from `from` to `to` as a list of cells (excluding `from`), or null. */
export function findPath(maze, from, to, blocked = null) {
  if (from.x === to.x && from.y === to.y) return [];
  const prev = new Map([[`${from.x},${from.y}`, null]]);
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    for (const next of openNeighbours(maze, cur.x, cur.y, blocked)) {
      const key = `${next.x},${next.y}`;
      if (prev.has(key)) continue;
      prev.set(key, cur);
      if (next.x === to.x && next.y === to.y) {
        const path = [];
        let node = next;
        while (node && !(node.x === from.x && node.y === from.y)) {
          path.unshift({ x: node.x, y: node.y });
          node = prev.get(`${node.x},${node.y}`);
        }
        return path;
      }
      queue.push(next);
    }
  }
  return null;
}
