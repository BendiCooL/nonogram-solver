// Nonogram solver: exact line solving (DP over placements) + propagation to a fixed
// point + deterministic depth-first search with a fixed node budget. Written from
// scratch in this session; no baseline or public solver code is used.
// Input: /input/<id>/puzzle.txt ("<width> <height>", then one line of block lengths per
// row top-to-bottom, then one per column left-to-right, space-separated, empty clue "0").
// Output: /output/<id>/solution.txt, one line per row ('#' filled, '.' empty).
// Deterministic: fixed iteration orders, no clock, no randomness, no environment as a
// source of variation. A node budget (not a clock) bounds the search, so two runs on
// the same set write the same bytes.
//
// Search strategy: propagate exact line deductions to a fixed point; if cells are
// still unknown, branch on the line with the fewest consistent placements (each
// branch fixes a whole line, which propagates strongly), falling back to single-cell
// branching when every line has too many placements to enumerate.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Cell states: -1 unknown, 0 empty, 1 filled.

interface Puzzle {
  w: number;
  h: number;
  rows: number[][];
  cols: number[][];
}

function parsePuzzle(text: string): Puzzle {
  const lines = text.split('\n');
  const [w, h] = lines[0].trim().split(/\s+/).map(Number);
  const rows: number[][] = [];
  const cols: number[][] = [];
  for (let r = 0; r < h; r++) {
    const s = (lines[1 + r] ?? '0').trim();
    rows.push(s === '0' ? [] : s.split(/\s+/).map(Number));
  }
  for (let c = 0; c < w; c++) {
    const s = (lines[1 + h + c] ?? '0').trim();
    cols.push(s === '0' ? [] : s.split(/\s+/).map(Number));
  }
  return { w, h, rows, cols };
}

interface LineDP {
  pref: Uint8Array[];
  suff: Uint8Array[];
  fillBad: Int32Array;
  emptyBad: Int32Array;
}

// Placement-feasibility tables for one line. pref[j][i] = first j blocks fit in
// cells [0, i); suff[j][i] = blocks j..k-1 fit in cells [i, n). Returns null when
// no placement is consistent with the known cells.
function lineDP(cells: Int8Array, clue: number[]): LineDP | null {
  const n = cells.length;
  const k = clue.length;
  const fillBad = new Int32Array(n + 1);
  const emptyBad = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    fillBad[i + 1] = fillBad[i] + (cells[i] === 0 ? 1 : 0);
    emptyBad[i + 1] = emptyBad[i] + (cells[i] === 1 ? 1 : 0);
  }
  const canFillRange = (a: number, b: number): boolean => fillBad[b] - fillBad[a] === 0;

  const pref: Uint8Array[] = [];
  for (let j = 0; j <= k; j++) pref.push(new Uint8Array(n + 1));
  for (let i = 0; i <= n; i++) pref[0][i] = emptyBad[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const b = clue[j - 1];
    const pj = pref[j];
    const pjm = pref[j - 1];
    for (let i = 0; i <= n; i++) {
      let ok = 0;
      if (i > 0 && pj[i - 1] === 1 && cells[i - 1] !== 1) ok = 1;
      if (ok === 0 && i >= b) {
        const s = i - b;
        if (canFillRange(s, i) && (s === 0 || cells[s - 1] !== 1)) {
          if (s === 0 ? j - 1 === 0 : pjm[s - 1] === 1) ok = 1;
        }
      }
      pj[i] = ok;
    }
  }

  const suff: Uint8Array[] = [];
  for (let j = 0; j <= k; j++) suff.push(new Uint8Array(n + 1));
  for (let i = 0; i <= n; i++) suff[k][i] = emptyBad[n] - emptyBad[i] === 0 ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const b = clue[j];
    const sj = suff[j];
    const sjp = suff[j + 1];
    for (let i = n; i >= 0; i--) {
      let ok = 0;
      if (i < n && sj[i + 1] === 1 && cells[i] !== 1) ok = 1;
      if (ok === 0 && i + b <= n) {
        const e = i + b;
        if (canFillRange(i, e) && (e === n || cells[e] !== 1)) {
          if (e === n ? j + 1 === k : sjp[e + 1] === 1) ok = 1;
        }
      }
      sj[i] = ok;
    }
  }

  if (pref[k][n] !== 1) return null;
  return { pref, suff, fillBad, emptyBad };
}

// Exact line solver. Returns the forced value per cell (-1 undetermined, 0 empty,
// 1 filled), or null when no placement is consistent with the known cells.
// A cell can be empty iff some split of the blocks around it is feasible; it can be
// filled iff some block can cover it with feasible blocks on both sides.
function solveLine(cells: Int8Array, clue: number[]): Int8Array | null {
  const n = cells.length;
  const k = clue.length;
  const dp = lineDP(cells, clue);
  if (dp === null) return null;
  const { pref, suff, fillBad } = dp;
  const canFillRange = (a: number, b: number): boolean => fillBad[b] - fillBad[a] === 0;

  const canEmpty = new Uint8Array(n);
  const canFill = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    // A known-filled cell cannot be empty.
    if (cells[c] === 1) continue;
    for (let m = 0; m <= k; m++) {
      if (pref[m][c] === 1 && suff[m][c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  for (let m = 0; m < k; m++) {
    const b = clue[m];
    for (let s = 0; s + b <= n; s++) {
      if (!canFillRange(s, s + b)) continue;
      if (s > 0 && cells[s - 1] === 1) continue;
      if (s + b < n && cells[s + b] === 1) continue;
      const preOk = s === 0 ? m === 0 : pref[m][s - 1] === 1;
      if (!preOk) continue;
      const sufOk = s + b === n ? m + 1 === k : suff[m + 1][s + b + 1] === 1;
      if (!sufOk) continue;
      for (let c = s; c < s + b; c++) canFill[c] = 1;
    }
  }

  const forced = new Int8Array(n);
  for (let c = 0; c < n; c++) {
    if (canFill[c] === 1 && canEmpty[c] === 0) forced[c] = 1;
    else if (canFill[c] === 0 && canEmpty[c] === 1) forced[c] = 0;
    else if (canFill[c] === 0 && canEmpty[c] === 0) return null;
    else forced[c] = -1;
  }
  return forced;
}

// Enumerate every placement of a line consistent with its known cells, up to cap.
// Returns the placements (each an Int8Array of 0/1), or null when there are more
// than cap placements (too many to branch on) or none is feasible.
function linePlacements(cells: Int8Array, clue: number[], cap: number): Int8Array[] | null {
  const n = cells.length;
  const k = clue.length;
  const dp = lineDP(cells, clue);
  if (dp === null) return null;
  const { pref, suff, fillBad, emptyBad } = dp;
  const canFillRange = (a: number, b: number): boolean => fillBad[b] - fillBad[a] === 0;
  const canEmptyRange = (a: number, b: number): boolean => emptyBad[b] - emptyBad[a] === 0;
  const out: Int8Array[] = [];
  const cur = new Int8Array(n);
  const place = (m: number, pos: number): boolean => {
    if (out.length > cap) return false;
    if (m === k) {
      // pos can be n+1 when the last block ends exactly at n; the tail is then
      // empty and there is nothing to check.
      if (pos <= n && !canEmptyRange(pos, n)) return true;
      for (let i = pos; i < n; i++) cur[i] = 0;
      out.push(new Int8Array(cur));
      return out.length <= cap;
    }
    const b = clue[m];
    for (let s = pos; s + b <= n; s++) {
      if (out.length > cap) return false;
      if (!canEmptyRange(pos, s)) {
        if (cells[pos] === 1) break;
        continue;
      }
      if (!canFillRange(s, s + b)) continue;
      if (s > 0 && cells[s - 1] === 1) continue;
      if (s + b < n && cells[s + b] === 1) continue;
      const preOk = s === 0 ? m === 0 : pref[m][s - 1] === 1;
      if (!preOk) continue;
      const sufOk = s + b === n ? m + 1 === k : suff[m + 1][s + b + 1] === 1;
      if (!sufOk) continue;
      for (let i = pos; i < s; i++) cur[i] = 0;
      for (let i = s; i < s + b; i++) cur[i] = 1;
      if (s + b < n) cur[s + b] = 0;
      if (!place(m + 1, s + b + 1)) return false;
      for (let i = s; i < s + b; i++) cur[i] = 0;
    }
    return true;
  };
  place(0, 0);
  if (out.length > cap || out.length === 0) return null;
  return out;
}

// Propagation: solve lines from a work queue until a fixed point. seeds are line ids
// (0..h-1 rows, h..h+w-1 columns). Mutates grid. Returns 'solved', 'contradiction'
// or 'unknown'.
function propagate(
  grid: Int8Array,
  w: number,
  h: number,
  rows: number[][],
  cols: number[][],
  seeds: number[],
): string {
  const total = w + h;
  const inQ = new Uint8Array(total);
  const q: number[] = [];
  const push = (id: number): void => {
    if (inQ[id] === 0) {
      inQ[id] = 1;
      q.push(id);
    }
  };
  for (const s of seeds) push(s);
  const cells = new Int8Array(Math.max(w, h));
  while (q.length > 0) {
    const id = q.pop() as number;
    inQ[id] = 0;
    const isRow = id < h;
    const idx = isRow ? id : id - h;
    const len = isRow ? w : h;
    const clue = isRow ? rows[idx] : cols[idx];
    if (isRow) {
      for (let c = 0; c < w; c++) cells[c] = grid[idx * w + c];
    } else {
      for (let r = 0; r < h; r++) cells[r] = grid[r * w + idx];
    }
    const forced = solveLine(cells.subarray(0, len), clue);
    if (forced === null) return 'contradiction';
    for (let i = 0; i < len; i++) {
      if (forced[i] !== -1 && cells[i] !== -1 && forced[i] !== cells[i]) return 'contradiction';
      if (forced[i] !== -1 && cells[i] === -1) {
        if (isRow) grid[idx * w + i] = forced[i];
        else grid[i * w + idx] = forced[i];
        push(isRow ? h + i : i);
      }
    }
  }
  for (let i = 0; i < w * h; i++) if (grid[i] === -1) return 'unknown';
  return 'solved';
}

let nodeCount = 0;
// Node budget per puzzle (not a clock): bounds the search so a hard instance
// returns its propagated partial grid quickly instead of eating the 60 s wall
// shared by the whole set. The easy instances solve in a handful of nodes
// (i006 in 39); the hard ones need far more nodes than any affordable budget,
// so they fail fast and the whole set stays well inside the wall.
let nodeBudget = 200;
const PLACEMENT_CAP = 64;

// Depth-first search. After propagation, branch on the line with the fewest
// consistent placements (each branch fixes a whole line); fall back to single-cell
// branching when no line is enumerable within the cap. The node budget (not a
// clock) bounds the work, so the search is deterministic.
function search(
  grid: Int8Array,
  w: number,
  h: number,
  rows: number[][],
  cols: number[][],
  seeds: number[],
  depth: number,
): Int8Array | null {
  const st = propagate(grid, w, h, rows, cols, seeds);
  if (st === 'contradiction') return null;
  if (st === 'solved') return grid;
  nodeCount++;
  if (nodeCount > nodeBudget || depth > 512) return null;

  // Try line branching: the line with the fewest placements (at least 2).
  const lineCells = new Int8Array(Math.max(w, h));
  let bestPlacements: Int8Array[] | null = null;
  let bestIsRow = true;
  let bestIdx = -1;
  const considerLine = (isRow: boolean, idx: number): boolean => {
    const len = isRow ? w : h;
    const clue = isRow ? rows[idx] : cols[idx];
    let unk = 0;
    if (isRow) {
      for (let c = 0; c < w; c++) {
        lineCells[c] = grid[idx * w + c];
        if (lineCells[c] === -1) unk++;
      }
    } else {
      for (let r = 0; r < h; r++) {
        lineCells[r] = grid[r * w + idx];
        if (lineCells[r] === -1) unk++;
      }
    }
    if (unk === 0) return false;
    const pls = linePlacements(lineCells.subarray(0, len), clue, PLACEMENT_CAP);
    if (pls === null || pls.length < 2) return false;
    if (bestPlacements === null || pls.length < bestPlacements.length) {
      bestPlacements = pls;
      bestIsRow = isRow;
      bestIdx = idx;
    }
    return bestPlacements !== null && bestPlacements.length === 2;
  };
  // Scan lines in order of increasing unknown count (rows then columns), but
  // enumerate placements for only the few most-constrained lines: enumerating
  // every line each node is the dominant cost on the large puzzles, and lines
  // past the first few almost never have few enough placements to branch on.
  const lineOrder: Array<{ isRow: boolean; idx: number; unk: number }> = [];
  for (let r = 0; r < h; r++) {
    let unk = 0;
    for (let c = 0; c < w; c++) if (grid[r * w + c] === -1) unk++;
    if (unk > 0) lineOrder.push({ isRow: true, idx: r, unk });
  }
  for (let c = 0; c < w; c++) {
    let unk = 0;
    for (let r = 0; r < h; r++) if (grid[r * w + c] === -1) unk++;
    if (unk > 0) lineOrder.push({ isRow: false, idx: c, unk });
  }
  lineOrder.sort((a, b) => a.unk - b.unk);
  const ENUM_LIMIT = 5;
  for (let li = 0; li < lineOrder.length && li < ENUM_LIMIT; li++) {
    const entry = lineOrder[li];
    if (considerLine(entry.isRow, entry.idx)) break;
    if (bestPlacements !== null && bestPlacements.length === 2) break;
  }

  if (bestPlacements !== null && bestIdx >= 0) {
    const isRow = bestIsRow;
    const idx = bestIdx;
    const len = isRow ? w : h;
    for (const pl of bestPlacements) {
      const copy = new Int8Array(grid);
      if (isRow) {
        for (let c = 0; c < w; c++) copy[idx * w + c] = pl[c];
      } else {
        for (let r = 0; r < h; r++) copy[r * w + idx] = pl[r];
      }
      // Seed the branched line and every crossing line (their cells changed).
      const seeds2: number[] = [isRow ? idx : h + idx];
      for (let i = 0; i < len; i++) seeds2.push(isRow ? h + i : i);
      const res = search(copy, w, h, rows, cols, seeds2, depth + 1);
      if (res !== null) return res;
      if (nodeCount > nodeBudget) return null;
    }
    return null;
  }

  // Fallback: single-cell branching on the first unknown cell of the line with
  // the fewest unknown cells.
  let fIsRow = true;
  let fIdx = 0;
  let fUnk = Infinity;
  for (let r = 0; r < h; r++) {
    let unk = 0;
    for (let c = 0; c < w; c++) if (grid[r * w + c] === -1) unk++;
    if (unk > 0 && unk < fUnk) {
      fUnk = unk;
      fIsRow = true;
      fIdx = r;
    }
  }
  for (let c = 0; c < w; c++) {
    let unk = 0;
    for (let r = 0; r < h; r++) if (grid[r * w + c] === -1) unk++;
    if (unk > 0 && unk < fUnk) {
      fUnk = unk;
      fIsRow = false;
      fIdx = c;
    }
  }
  let br = -1;
  let bc = -1;
  if (fIsRow) {
    br = fIdx;
    for (let c = 0; c < w; c++) {
      if (grid[br * w + c] === -1) {
        bc = c;
        break;
      }
    }
  } else {
    bc = fIdx;
    for (let r = 0; r < h; r++) {
      if (grid[r * w + bc] === -1) {
        br = r;
        break;
      }
    }
  }
  for (const v of [1, 0]) {
    const copy = new Int8Array(grid);
    copy[br * w + bc] = v;
    const res = search(copy, w, h, rows, cols, [br, h + bc], depth + 1);
    if (res !== null) return res;
    if (nodeCount > nodeBudget) return null;
  }
  return null;
}

function solvePuzzle(p: Puzzle): { grid: Int8Array; solved: boolean; nodes: number } {
  const grid = new Int8Array(p.w * p.h).fill(-1);
  nodeCount = 0;
  const seeds: number[] = [];
  for (let i = 0; i < p.w + p.h; i++) seeds.push(i);
  const res = search(grid, p.w, p.h, p.rows, p.cols, seeds, 0);
  const nodes = nodeCount;
  if (res !== null) return { grid: res, solved: true, nodes };
  return { grid, solved: false, nodes };
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const { grid, solved, nodes } = solvePuzzle(puzzle);
  const lines: string[] = [];
  for (let r = 0; r < puzzle.h; r++) {
    let s = '';
    for (let c = 0; c < puzzle.w; c++) s += grid[r * puzzle.w + c] === 1 ? '#' : '.';
    lines.push(s);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), lines.join('\n') + '\n');
  console.error(`${id}: ${puzzle.w}x${puzzle.h} solved=${solved} nodes=${nodes}`);
}
