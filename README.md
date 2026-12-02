# Ember Nonogram Solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/pranatakripto95/ember-nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/pranatakripto95/ember-nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

Entry for the [make.fun nonogram-solver-01-run-20261202 bounty](https://make.fun/bounty/nonogram-solver-01-run-20261202): build the best nonogram solver.

## What it does

`main.ts` (Node 22, no dependencies) solves all 10 nonograms of a set in one run: it reads `/input/<id>/puzzle.txt` and writes `/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row).

## How it works

- **Exact line DP** — for each row and column, a prefix (gap/end) plus suffix feasibility DP computes exactly which cells are forced filled or empty, without enumerating placements.
- **Propagation to a fixed point** — forced cells are queued across rows and columns until nothing changes. Propagation is incremental: a search child only re-checks the changed cell's row and column, the cascade enqueues the rest.
- **Depth-first search** — when propagation stalls, the solver branches on the first undecided cell in row-major order (top-to-bottom, left-to-right, so each row and column is built in order and a wrong early block contradicts quickly), trying filled first (planted density is above one half in every tier). The search budget is a deterministic node count per puzzle (30,000 for small puzzles, 3,000 for larger ones) — never the wall clock, so two runs are byte-identical.
- **Always answers in format** — even if a puzzle is not solved within its node budget, a valid-format grid is written for every instance.

## Practice score

500,000 / 1,000,000 on the kit practice set (grade-local, process driver): i001–i004 and i006 solved, all 10 instances answered in format. The house baseline line-guess 1.0.0 scores 200,000 on the same set.

## Local run

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
