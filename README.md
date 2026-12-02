# Nonogram Solver

[![Nonogram Solver](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Rank](https://make.fun/badge/nonogram-solver-01-run-20261202/BendiCooL/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![Reward](https://make.fun/badge/nonogram-solver-01-run-20261202/BendiCooL/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

A deterministic Nonogram solver written from scratch in TypeScript (Node 22,
standard library only, no network). It reads each puzzle from
`/input/<id>/puzzle.txt` and writes the solved grid to
`/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row).

## How it works

- **Exact line solving.** For every row and column, a dynamic program over the
  block placements computes which cells are forced in *all* placements
  consistent with the known cells (prefix/suffix feasibility tables). This is
  the exact line deduction, not just the leftmost/rightmost overlap.
- **Propagation to a fixed point.** Forced cells are applied through a
  dirty-line work queue: setting a cell re-solves only the crossing line, so
  deductions cascade until no line changes.
- **Deterministic search.** If cells stay unknown, the solver branches on the
  line with the fewest consistent placements (each branch fixes a whole line),
  falling back to single-cell branching when no line is enumerable within the
  cap. A fixed node budget (not a clock) bounds the search, so two runs on the
  same set write byte-identical output. If the budget is exhausted, the
  propagated partial grid is answered (unknown cells as `.`).
- **Placement enumeration** reuses the same feasibility tables and is verified
  against brute force on thousands of random small lines; the line solver is
  likewise verified against brute force.

## Practice results

Practice score **500,000** (5 of 10 instances solved: i001, i002, i003, i004,
i006) versus the house baseline line-guess **200,000** (2 of 10). Each run
takes about 7.5 s of the 60 s wall budget, and two runs are byte-identical.

## Run

```sh
MAKEFUN_INPUT_DIR=<input dir> MAKEFUN_OUTPUT_DIR=<output dir> node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
