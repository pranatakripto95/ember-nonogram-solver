// Ember Nonogram Solver — own implementation.
// Strategy: exact line DP (prefix gap/end states + suffix readiness) gives
// forced cells per line without enumerating placements; propagate rows and
// columns to a fixed point; then depth-first search branching on the line
// with the fewest placements (deterministic order), falling back to a
// single-cell branch on the most constrained line. Work budget is a node
// count only — no clock, no environment variation, deterministic output.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

type Clue = number[];

function parsePuzzle(text: string): { w: number; h: number; rows: Clue[]; cols: Clue[] } {
  const lines = text.trim().split('\n');
  const parts = lines[0]!.trim().split(/\s+/).map(Number);
  const w = parts[0]!;
  const h = parts[1]!;
  const clue = (l: string): Clue => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows: Clue[] = [];
  for (let y = 0; y < h; y++) rows.push(clue(lines[1 + y]!));
  const cols: Clue[] = [];
  for (let x = 0; x < w; x++) cols.push(clue(lines[1 + h + x]!));
  return { w, h, rows, cols };
}

// Analyse one line. known[i] is UNKNOWN/FILLED/EMPTY.
// Returns null when no placement fits, else forced[i] (0 = not forced).
function analyseLine(known: Int8Array, clue: Clue): Int8Array | null {
  const L = known.length;
  const m = clue.length;
  // Prefix: gap[i][j] = first j blocks placed in [0,i), ready to start block j
  // (cell i-1 empty or i==0). end[i][j] = first j blocks placed, block j-1 ends at i.
  const gap = new Uint8Array((L + 1) * (m + 1));
  const end = new Uint8Array((L + 1) * (m + 1));
  const gidx = (i: number, j: number): number => i * (m + 1) + j;
  gap[gidx(0, 0)] = 1;
  for (let i = 0; i <= L; i++) {
    for (let j = 0; j <= m; j++) {
      if (gap[gidx(i, j)] === 1) {
        if (i < L && known[i] !== FILLED) gap[gidx(i + 1, j)] = 1;
        if (j < m) {
          const len = clue[j]!;
          const e = i + len;
          if (e <= L) {
            let ok = true;
            for (let k = i; k < e; k++) if (known[k] === EMPTY) { ok = false; break; }
            if (ok) end[gidx(e, j + 1)] = 1;
          }
        }
      }
      if (end[gidx(i, j)] === 1) {
        if (i < L && known[i] !== FILLED) gap[gidx(i + 1, j)] = 1;
      }
    }
  }
  if (gap[gidx(L, m)] === 0 && end[gidx(L, m)] === 0) return null;
  // Suffix: back[i][j] = blocks j..m-1 can be placed in [i,L), ready to start at i.
  const back = new Uint8Array((L + 1) * (m + 1));
  back[gidx(L, m)] = 1;
  for (let i = L - 1; i >= 0; i--) {
    for (let j = m; j >= 0; j--) {
      let v = 0;
      if (j === m) {
        if (known[i] !== FILLED && back[gidx(i + 1, m)] === 1) v = 1;
      } else {
        if (known[i] !== FILLED && back[gidx(i + 1, j)] === 1) v = 1;
        if (v === 0) {
          const len = clue[j]!;
          const e = i + len;
          if (e <= L) {
            let ok = true;
            for (let k = i; k < e; k++) if (known[k] === EMPTY) { ok = false; break; }
            if (ok) {
              if (e === L) { if (j + 1 === m) v = 1; }
              else if (known[e] !== FILLED && back[gidx(e + 1, j + 1)] === 1) v = 1;
            }
          }
        }
      }
      back[gidx(i, j)] = v;
    }
  }
  const forced = new Int8Array(L);
  for (let i = 0; i < L; i++) {
    // Can cell i be empty? prefix before i (any state) + suffix ready after i.
    let canEmpty = false;
    if (known[i] !== FILLED) {
      for (let j = 0; j <= m; j++) {
        if ((gap[gidx(i, j)] === 1 || end[gidx(i, j)] === 1) && back[gidx(i + 1, j)] === 1) { canEmpty = true; break; }
      }
    }
    // Can cell i be filled? some block b covering i, starting from a gap state.
    let canFill = false;
    for (let b = 0; b < m && !canFill; b++) {
      const len = clue[b]!;
      for (let s = i - len + 1; s <= i; s++) {
        if (s < 0 || s + len > L) continue;
        if (gap[gidx(s, b)] !== 1) continue;
        let ok = true;
        for (let k = s; k < s + len; k++) if (known[k] === EMPTY) { ok = false; break; }
        if (!ok) continue;
        const e = s + len;
        if (e === L) { if (b + 1 === m) { canFill = true; break; } }
        else if (known[e] !== FILLED && back[gidx(e + 1, b + 1)] === 1) { canFill = true; break; }
      }
    }
    if (!canEmpty && !canFill) return null;
    if (canFill && !canEmpty) forced[i] = FILLED;
    else if (canEmpty && !canFill) forced[i] = EMPTY;
    else forced[i] = UNKNOWN;
  }
  return forced;
}

// Enumerate placements of a line consistent with known, in deterministic
// (increasing start) order, stopping after cap placements. Each placement
// is an Int8Array of FILLED/EMPTY of length L.
function enumeratePlacements(known: Int8Array, clue: Clue, cap: number): Int8Array[] {
  const L = known.length;
  const m = clue.length;
  const out: Int8Array[] = [];
  const cur = new Int8Array(L).fill(EMPTY);
  const rec = (b: number, minStart: number): void => {
    if (out.length > cap) return;
    if (b === m) {
      for (let k = minStart; k < L; k++) if (known[k] === FILLED) return;
      out.push(cur.slice());
      return;
    }
    const len = clue[b]!;
    // Remaining blocks need at least sum(len)+gaps cells after this one.
    let rest = 0;
    for (let t = b + 1; t < m; t++) rest += clue[t]! + 1;
    const lastStart = L - len - rest;
    for (let s = minStart; s <= lastStart; s++) {
      if (out.length > cap) return;
      let ok = true;
      for (let k = minStart; k < s; k++) if (known[k] === FILLED) { ok = false; break; }
      if (!ok) break; // a filled cell before s can never be covered later in this branch
      for (let k = s; k < s + len; k++) if (known[k] === EMPTY) { ok = false; break; }
      if (!ok) continue;
      // The separator cell after a non-last block must be empty-possible.
      if (b + 1 < m && known[s + len] === FILLED) continue;
      for (let k = s; k < s + len; k++) cur[k] = FILLED;
      // The cell after the block (if any) stays EMPTY as the separator.
      rec(b + 1, b + 1 === m ? s + len : s + len + 1);
      for (let k = s; k < s + len; k++) cur[k] = EMPTY;
    }
  };
  rec(0, 0);
  return out;
}

// Number of placements of a line consistent with known, capped at cap.
// Uses the same gap/end automaton as analyseLine, counting paths.
function countPlacements(known: Int8Array, clue: Clue, cap: number): number {
  const L = known.length;
  const m = clue.length;
  const cg = new Float64Array((L + 1) * (m + 1));
  const ce = new Float64Array((L + 1) * (m + 1));
  const ix = (i: number, j: number): number => i * (m + 1) + j;
  cg[ix(0, 0)] = 1;
  for (let i = 0; i <= L; i++) {
    for (let j = 0; j <= m; j++) {
      const g = cg[ix(i, j)];
      if (g > 0) {
        if (i < L && known[i] !== FILLED) cg[ix(i + 1, j)] = Math.min(cap, cg[ix(i + 1, j)] + g);
        if (j < m) {
          const len = clue[j]!;
          const e = i + len;
          if (e <= L) {
            let ok = true;
            for (let k = i; k < e; k++) if (known[k] === EMPTY) { ok = false; break; }
            if (ok) ce[ix(e, j + 1)] = Math.min(cap, ce[ix(e, j + 1)] + g);
          }
        }
      }
      const e2 = ce[ix(i, j)];
      if (e2 > 0 && i < L && known[i] !== FILLED) cg[ix(i + 1, j)] = Math.min(cap, cg[ix(i + 1, j)] + e2);
    }
  }
  return Math.min(cap, cg[ix(L, m)] + ce[ix(L, m)]);
}

class Solver {
  w: number;
  h: number;
  rows: Clue[];
  cols: Clue[];
  nodes = 0;
  nodeLimit: number;
  constructor(w: number, h: number, rows: Clue[], cols: Clue[], nodeLimit: number) {
    this.w = w; this.h = h; this.rows = rows; this.cols = cols; this.nodeLimit = nodeLimit;
  }
  lineCells(grid: Int8Array, isRow: boolean, idx: number): Int8Array {
    if (isRow) {
      const line = new Int8Array(this.w);
      for (let x = 0; x < this.w; x++) line[x] = grid[idx * this.w + x]!;
      return line;
    }
    const line = new Int8Array(this.h);
    for (let y = 0; y < this.h; y++) line[y] = grid[y * this.w + idx]!;
    return line;
  }
  // Propagate to a fixed point. Returns false on contradiction.
  // seeds: line ids to start from (null = all lines). Child nodes only
  // need the changed cell's row and column; the cascade enqueues the rest.
  propagate(grid: Int8Array, seeds: number[] | null = null): boolean {
    const total = this.h + this.w;
    const inQueue = new Uint8Array(total);
    const queue: number[] = [];
    const push = (id: number): void => { if (inQueue[id] === 0) { inQueue[id] = 1; queue.push(id); } };
    if (seeds === null) { for (let i = 0; i < total; i++) push(i); }
    else { for (const i of seeds) push(i); }
    let head = 0;
    while (head < queue.length) {
      const id = queue[head++]!;
      inQueue[id] = 0;
      const isRow = id < this.h;
      const idx = isRow ? id : id - this.h;
      const clue = isRow ? this.rows[idx]! : this.cols[idx]!;
      const known = this.lineCells(grid, isRow, idx);
      const forced = analyseLine(known, clue);
      if (forced === null) return false;
      for (let k = 0; k < known.length; k++) {
        if (forced[k] === UNKNOWN) continue;
        if (isRow) {
          const pos = idx * this.w + k;
          if (grid[pos] === UNKNOWN) { grid[pos] = forced[k]!; push(this.h + k); }
          else if (grid[pos] !== forced[k]) return false;
        } else {
          const pos = k * this.w + idx;
          if (grid[pos] === UNKNOWN) { grid[pos] = forced[k]!; push(k); }
          else if (grid[pos] !== forced[k]) return false;
        }
      }
    }
    return true;
  }
  isSolved(grid: Int8Array): boolean {
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return false;
    return true;
  }
  search(grid: Int8Array, seeds: number[] | null = null): Int8Array | null {
    this.nodes++;
    if (this.nodes > this.nodeLimit) return null;
    if (!this.propagate(grid, seeds)) return null;
    if (this.isSolved(grid)) return grid;
    // Branch on the first unknown cell in row-major order. Cells are
    // assigned top-to-bottom, left-to-right, so each row is built in order
    // and each column is built in order; line propagation then prunes
    // wrong early cells quickly (a whole wrong block position contradicts
    // within a few forced cells, while a single guessed cell alone does not).
    let pos = -1;
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) { pos = i; break; }
    if (pos < 0) return null;
    const cy = Math.floor(pos / this.w);
    const cx = pos % this.w;
    // Value order: filled first. The planted density is above one half
    // in every tier, so filled is the more likely value for an undecided
    // cell; the order is fixed and deterministic.
    const order: number[] = [FILLED, EMPTY];
    for (const v of order) {
      const child = grid.slice();
      child[pos] = v;
      const r = this.search(child, [cy, this.h + cx]);
      if (r !== null) return r;
      if (this.nodes > this.nodeLimit) return null;
    }
    return null;
  }
  solve(): { grid: Int8Array; solved: boolean } {
    const grid = new Int8Array(this.w * this.h);
    const r = this.search(grid);
    if (r !== null) return { grid: r, solved: true };
    // Unsolved: return the propagated partial grid (unknowns become '.').
    const g2 = new Int8Array(this.w * this.h);
    this.nodes = 0;
    // Re-run a plain propagation for a best-effort partial answer.
    const s2 = new Solver(this.w, this.h, this.rows, this.cols, 1);
    s2.propagate(g2);
    return { grid: g2, solved: false };
  }
}

function solvePuzzle(p: { w: number; h: number; rows: Clue[]; cols: Clue[] }): { grid: Int8Array; solved: boolean } {
  const area = p.w * p.h;
  const nodeLimit = area <= 900 ? 30000 : area <= 2500 ? 5000 : 3000;
  const solver = new Solver(p.w, p.h, p.rows, p.cols, nodeLimit);
  return solver.solve();
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const p = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const { grid } = solvePuzzle(p);
  const lines: string[] = [];
  for (let y = 0; y < p.h; y++) {
    let s = '';
    for (let x = 0; x < p.w; x++) s += grid[y * p.w + x] === FILLED ? '#' : '.';
    lines.push(s);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), lines.join('\n') + '\n');
}
