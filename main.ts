// nonogram-solver-01 entry: exact line solving by dynamic programming over
// block placements, constraint propagation across rows and columns to a fixed
// point, then depth-first search on the most constrained line. Puzzles are
// attempted smallest first in escalating node-budget rounds, so easy instances
// are banked early and hard ones share the remaining budget. Deterministic:
// budgets are counted in branch nodes, never in wall time, so two runs of the
// same input produce byte-identical output.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

interface Puzzle {
  w: number;
  h: number;
  rows: number[][];
  cols: number[][];
}

function readPuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [w, h] = lines[0]!.split(' ').map(Number) as [number, number];
  const clue = (l: string): number[] => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return {
    w,
    h,
    rows: lines.slice(1, 1 + h).map(clue),
    cols: lines.slice(1 + h, 1 + h + w).map(clue),
  };
}

// Scratch buffers for one line DP, reused across calls (grow on demand).
let capN = 0;
let capK = 0;
let pref: Uint8Array[] = [];
let suff: Uint8Array[] = [];
let validStart: Uint8Array[] = [];
let cntF = new Int32Array(0);
let cntE = new Int32Array(0);

function ensureCap(n: number, k: number): void {
  if (n <= capN && k <= capK) return;
  capN = Math.max(n, capN);
  capK = Math.max(k, capK);
  pref = Array.from({ length: capK + 1 }, () => new Uint8Array(capN + 1));
  suff = Array.from({ length: capK + 1 }, () => new Uint8Array(capN + 1));
  validStart = Array.from({ length: capK }, () => new Uint8Array(capN + 1));
  cntF = new Int32Array(capN + 1);
  cntE = new Int32Array(capN + 1);
}

/**
 * Solve one line exactly against its clue. Returns -1 on contradiction, else
 * the number of cells whose forced value differs from the input; forced
 * values are written into `out`.
 */
function solveLine(cells: Int8Array, clue: number[], out: Int8Array): number {
  const n = cells.length;
  const k = clue.length;
  ensureCap(n, k);
  cntF[0] = 0;
  cntE[0] = 0;
  for (let i = 0; i < n; i++) {
    cntF[i + 1] = cntF[i]! + (cells[i] === FILLED ? 1 : 0);
    cntE[i + 1] = cntE[i]! + (cells[i] === EMPTY ? 1 : 0);
  }
  const noEmpty = (l: number, r: number): boolean => cntE[r]! - cntE[l]! === 0;
  const noFilled = (l: number, r: number): boolean => cntF[r]! - cntF[l]! === 0;

  for (let i = 0; i <= n; i++) pref[0]![i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const b = clue[j - 1]!;
    const pj = pref[j]!;
    const pm = pref[j - 1]!;
    pj[0] = 0;
    for (let i = 1; i <= n; i++) {
      let ok = 0;
      if (cells[i - 1] !== FILLED && pj[i - 1] === 1) ok = 1;
      if (ok === 0 && i >= b && noEmpty(i - b, i)) {
        const s = i - b;
        if (s === 0 ? j === 1 : cells[s - 1] !== FILLED && pm[s - 1] === 1) ok = 1;
      }
      pj[i] = ok;
    }
  }
  for (let i = 0; i <= n; i++) suff[k]![i] = noFilled(i, n) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const b = clue[j]!;
    const sj = suff[j]!;
    const sn = suff[j + 1]!;
    sj[n] = 0;
    for (let i = n - 1; i >= 0; i--) {
      let ok = 0;
      if (cells[i] !== FILLED && sj[i + 1] === 1) ok = 1;
      if (ok === 0 && i + b <= n && noEmpty(i, i + b)) {
        const e = i + b;
        if (e === n ? j === k - 1 : cells[e] !== FILLED && sn[e + 1] === 1) ok = 1;
      }
      sj[i] = ok;
    }
  }
  if (pref[k]![n] === 0) return -1;

  const canFill = new Uint8Array(n);
  for (let j = 0; j < k; j++) {
    const b = clue[j]!;
    const vs = validStart[j]!;
    for (let s = 0; s + b <= n; s++) {
      const startOk = s === 0 ? j === 0 : cells[s - 1] !== FILLED && pref[j]![s - 1] === 1;
      const e = s + b;
      const endOk = e === n ? j === k - 1 : cells[e] !== FILLED && suff[j + 1]![e + 1] === 1;
      vs[s] = startOk && endOk && noEmpty(s, e) ? 1 : 0;
    }
    let run = 0;
    for (let c = 0; c < n; c++) {
      if (c + b <= n && vs[c] === 1) run++;
      if (c - b >= 0 && vs[c - b] === 1) run--;
      if (run > 0) canFill[c] = 1;
    }
  }

  let changed = 0;
  for (let c = 0; c < n; c++) {
    let canEmpty = 0;
    for (let j = 0; j <= k; j++) {
      if (pref[j]![c] === 1 && suff[j]![c + 1] === 1) {
        canEmpty = 1;
        break;
      }
    }
    const f = canFill[c]!;
    if (f === 0 && canEmpty === 0) return -1;
    let v = cells[c]!;
    if (v === UNKNOWN) {
      if (f === 0) v = EMPTY;
      else if (canEmpty === 0) v = FILLED;
      if (v !== UNKNOWN) changed++;
    } else if (v === FILLED && f === 0) return -1;
    else if (v === EMPTY && canEmpty === 0) return -1;
    out[c] = v;
  }
  return changed;
}

interface LineRef {
  clue: number[];
  idx: Int32Array;
}

function buildLines(p: Puzzle): LineRef[] {
  const lines: LineRef[] = [];
  for (let y = 0; y < p.h; y++) {
    const idx = new Int32Array(p.w);
    for (let x = 0; x < p.w; x++) idx[x] = y * p.w + x;
    lines.push({ clue: p.rows[y]!, idx });
  }
  for (let x = 0; x < p.w; x++) {
    const idx = new Int32Array(p.h);
    for (let y = 0; y < p.h; y++) idx[y] = y * p.w + x;
    lines.push({ clue: p.cols[x]!, idx });
  }
  return lines;
}

/** Propagate line solutions to a fixed point. Returns false on contradiction. */
function propagate(p: Puzzle, lines: LineRef[], grid: Int8Array, seedLines: number[]): boolean {
  const total = p.h + p.w;
  const inQueue = new Uint8Array(total);
  const queue: number[] = [];
  for (const l of seedLines) {
    if (inQueue[l] === 0) {
      inQueue[l] = 1;
      queue.push(l);
    }
  }
  const cells = new Int8Array(128);
  const out = new Int8Array(128);
  let head = 0;
  while (head < queue.length) {
    const li = queue[head++]!;
    inQueue[li] = 0;
    const line = lines[li]!;
    const n = line.idx.length;
    for (let i = 0; i < n; i++) cells[i] = grid[line.idx[i]!]!;
    const changed = solveLine(cells.subarray(0, n), line.clue, out);
    if (changed < 0) return false;
    if (changed > 0) {
      for (let i = 0; i < n; i++) {
        const gi = line.idx[i]!;
        if (out[i] !== cells[i]) {
          grid[gi] = out[i]!;
          const cross = li < p.h ? p.h + (gi % p.w) : (gi / p.w) | 0;
          if (inQueue[cross] === 0) {
            inQueue[cross] = 1;
            queue.push(cross);
          }
        }
      }
    }
  }
  return true;
}

let attemptNodes = 0;
let attemptLimit = 0;

/** Depth-first search with propagation. On success grid holds a solution. */
function search(p: Puzzle, lines: LineRef[], grid: Int8Array): boolean {
  let bestLine = -1;
  let bestUnknowns = Infinity;
  let firstUnknown = -1;
  for (let li = 0; li < lines.length; li++) {
    const idx = lines[li]!.idx;
    let unknowns = 0;
    let first = -1;
    for (let i = 0; i < idx.length; i++) {
      if (grid[idx[i]!] === UNKNOWN) {
        unknowns++;
        if (first < 0) first = idx[i]!;
      }
    }
    if (unknowns > 0 && unknowns < bestUnknowns) {
      bestUnknowns = unknowns;
      bestLine = li;
      firstUnknown = first;
      if (unknowns === 1) break;
    }
  }
  if (bestLine < 0) return true;
  if (attemptNodes >= attemptLimit) return false;
  attemptNodes++;
  const cell = firstUnknown;
  const cross = bestLine < p.h ? p.h + (cell % p.w) : (cell / p.w) | 0;
  for (const value of [FILLED, EMPTY]) {
    const copy = Int8Array.from(grid);
    copy[cell] = value;
    if (propagate(p, lines, copy, [bestLine, cross])) {
      if (search(p, lines, copy)) {
        grid.set(copy);
        return true;
      }
    }
    if (attemptNodes >= attemptLimit) return false;
  }
  return false;
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

interface Job {
  id: string;
  p: Puzzle;
  lines: LineRef[];
  base: Int8Array;
  solved: Int8Array | null;
}

const jobs: Job[] = [];
for (const id of readdirSync(I).sort()) {
  const p = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const lines = buildLines(p);
  const base = new Int8Array(p.w * p.h);
  propagate(p, lines, base, lines.map((_, i) => i));
  let solved: Int8Array | null = null;
  if (!base.includes(UNKNOWN)) solved = base;
  jobs.push({ id, p, lines, base, solved });
}
jobs.sort((a, b) => a.p.w * a.p.h - b.p.w * b.p.h || (a.id < b.id ? -1 : 1));

function writeSolution(job: Job, grid: Int8Array): void {
  const rows: string[] = [];
  for (let y = 0; y < job.p.h; y++) {
    let row = '';
    for (let x = 0; x < job.p.w; x++) row += grid[y * job.p.w + x] === FILLED ? '#' : '.';
    rows.push(row);
  }
  mkdirSync(join(O, job.id), { recursive: true });
  writeFileSync(join(O, job.id, 'solution.txt'), rows.join('\n') + '\n');
}
for (const job of jobs) if (job.solved) writeSolution(job, job.solved);

// Escalating rounds share one global, deterministic node budget.
const ROUNDS = [120, 480, 1920, 7680, 30720];
const GLOBAL_NODE_CAP = 13000;
let usedNodes = 0;
for (const roundBudget of ROUNDS) {
  for (const job of jobs) {
    if (job.solved) continue;
    const allowance = Math.min(roundBudget, GLOBAL_NODE_CAP - usedNodes);
    if (allowance <= 0) break;
    attemptNodes = 0;
    attemptLimit = allowance;
    const grid = Int8Array.from(job.base);
    if (search(job.p, job.lines, grid)) {
      job.solved = grid;
      writeSolution(job, grid);
    }
    usedNodes += attemptNodes;
  }
  if (usedNodes >= GLOBAL_NODE_CAP) break;
}
for (const job of jobs) if (!job.solved) writeSolution(job, job.base);
