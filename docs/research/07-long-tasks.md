# 07 — Measured: long tasks against MiniMax

- **Date:** 2026-12-02
- **Method:** [scripts/long-tasks.ts](../../scripts/long-tasks.ts) over [scripts/long-tasks.txt](../../scripts/long-tasks.txt)
- **Raw data:** [07-long-tasks.json](./07-long-tasks.json)
- **Why:** note 06 measured a hundred and thirteen short tasks and said so plainly: a
  median of two turns. The literature's real tasks run 16.2 turns and 17.4 tool calls
  (arXiv:2509.24002), and a long task's context grows. This measures that shape — and,
  on purpose, one corpus past the context budget, to find where the budget fires and
  what firing it costs.

## What was run

16 long tasks, each one a real request to the real provider: the harness, the example's
own three tools (`read_file`, `list_dir`, `echo`), the real journal. The model was
**MiniMax-M2.5-highspeed**, as in note 06.

Two corpora, both deterministic — the same bytes every run, on every machine:

- **lit** — twenty reports of about 2 KB each, about 40 KB in all. The shape of the
  literature's real task: a run that reads the whole corpus.
- **big** — forty reports of about 4.7 KB each, about 190 KB in all. Past the 128 KiB
  context budget on purpose, to make it fire.

The defaults were left exactly as they ship: the turn limit **32**, the context budget
**128 KiB**, the result budget **8 192 B**, the resident window **64 entries**. No
override in the measurement — the shipped numbers are the ones under test.

## What the literature-shaped corpus cost

Source: measured on this machine on 2026-12-02 against MiniMax-M2.5-highspeed, by scripts/long-tasks.ts over scripts/long-tasks.txt.

| | median | p90 | max |
|---|---|---|---|
| tool calls | 21 | 22 | 22 |
| turns | 4 | 5 | 5 |
| journal entries | 48 | 49 | 50 |
| the journal, bytes | 48 891 | 59 662 | 59 662 |
| the largest tool result, bytes | 1 929 | 1 929 | 1 929 |
| input tokens | 27 253 | — | 39 407 |
| output tokens | 1 678 | — | 7 418 |
| wall time, ms | 23 467 | 67 476 | — |

All ten tasks ended `completed`. Every one of them read all twenty files. None needed a
compaction. The shape is the literature's — twenty-one tool calls against its 17.4 —
but the turns are not: the model asks for the files in batches, so the work is wide
rather than deep.

## What the oversized corpus cost

Source: measured on this machine on 2026-12-02 against MiniMax-M2.5-highspeed, by scripts/long-tasks.ts over scripts/long-tasks.txt.

| | median | p90 | max |
|---|---|---|---|
| tool calls | 106 | 164 | 164 |
| turns | 12 | 31 | 31 |
| journal entries | 236 | 373 | 373 |
| the journal, bytes | 553 142 | 861 143 | 861 143 |
| the largest tool result, bytes | 4 688 | 4 688 | 4 688 |
| compactions | 3 | 12 | 12 |
| input tokens | 303 837 | 913 737 | 913 737 |
| output tokens | 10 949 | 19 165 | 19 165 |
| wall time, ms | 133 969 | 169 148 | — |

Five of the six ended `completed`. One ended **`limitReached`**: the turn limit of 32
fired — the first time any default of this harness has fired in a measurement of our
own.

One task of this corpus never started: the model answered without a single tool call
(zero calls, two journal entries, no tokens reported by the provider), and the run
still ended `completed`. That is the model's behaviour, not the harness's; it is
recorded because a measurement that hides its failures is not a measurement.

## What it says about the defaults

Source: derived from the two tables above, which scripts/long-tasks.ts measured on 2026-12-02.

| Default | Value | Measured, lit | Measured, big | Verdict |
|---|---|---|---|---|
| the turn limit | 32 | max 5 turns | max 31 turns, one `limitReached` | **stays.** It held the literature's shape with room, and it stopped a runaway whose work had multiplied |
| the context budget | 128 KiB | max 59 KB, no compaction | 3 to 12 compactions | **stays.** It fired exactly where it was designed to: past the corpus the page can hold |
| the result budget | 8 192 B | max 1 929 B | max 4 688 B | **stays.** A 4.7 KB file fits; a tool that returns a whole document still would not |
| the resident window | 64 entries | max 50 entries | up to 373 entries | **stays.** The window truncated and the run stayed whole: the context is folded forward, not recomputed |

**The finding that was not in note 06:** compaction is not free. On the oversized
corpus the model read the forty files with **51, 106, 144 and 164 calls** — the
collapses swallowed what it had already read, and it went back for the files again.
The budget bounds the context, and the model answers the bound with work: the runaway
that the turn limit stopped had multiplied its own calls fourfold before it reached
the limit.

## What it does not say

The `lit` corpus is the literature's shape in calls, not in turns: our model batches
its reads, so nothing here measured a run of sixteen sequential turns. The `big`
corpus is deliberately past the budget — it is a probe of the bound, not a claim about
what an application's task looks like. One run of sixteen tasks is a measurement, not
a distribution; the medians above are medians of sixteen, and the honest use of them
is to bound, not to tune.

No price is stated here: the tokens are what the provider reported (2 207 069 input
and 81 536 output for the whole run), and the account's invoice is the account's
business, not a measurement of the harness.

## Reproducing it

```sh
echo 'MINIMAX_API_KEY=…' > .env     # never committed; see .gitignore
bun scripts/long-tasks.ts            # 16 tasks, two at a time
```

The corpora are generated by the script itself, deterministically; the raw data of this
run is in [07-long-tasks.json](./07-long-tasks.json).
