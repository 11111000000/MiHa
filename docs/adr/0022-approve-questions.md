# ADR 0022: The approve seam is asked about several calls at once

- **Status:** Proposed
- **Date:** 2026-12-03
- **Owner:** petr p.b.kosov@yandex.ru
- **Refines:** [ADR 0005](./0005-core-harness.md) D44 · [ADR 0008](./0008-final-architecture.md) · [ADR 0018](./0018-fieldwork.md)
- **The design:** [docs/architecture.md](../architecture.md) §2.3 — the driver, and [src/core/approvals.ts](../../src/core/approvals.ts)

## Context

The dispatch plan runs a group's calls in parallel: calls that may run together
start together, and the driver asks the host's approve seam before each one
(ADR 0005 D44). A group of three reads is therefore three questions in flight
at once, and nothing in the seam's contract said so.

A host that shows one question at a time — one dialog, one prompt, one person
— answered them badly. Driving the example from a real browser found it: the
model asked for two files at once, the page's second question took the first
one's place, the first question was never answered, and the run hung with two
calls in the journal and no result. ADR 0018 recorded the gap honestly: the
run had never been driven from the page, and the page's own wiring had never
been asked for two things at once.

## Decision

### D113. The concurrency is the harness's, and so is the queue

The approve seam may be asked about several calls before any of them is
answered. That is a fact about the driver, not a host's choice — and because
the harness causes the concurrency, the harness hands the host the answer:
`askInTurn` (`src/core/approvals.ts`) turns a stream of questions into
questions shown one at a time. A second question waits for the first answer.
None is lost, none is shown in place of another, and none is answered twice.

A host that wants to batch its questions into one prompt may not use it. The
harness does not impose the queue; it declines to leave the common case to be
rediscovered per host — the example rediscovered it, and the discovery cost a
hang.

### D114. A question that cannot be shown is refused, and the run continues

`askInTurn` does not answer for the human. When the host's question fails — a
dialog that cannot open, a page that is going away — the failure is the
question's own, and it goes back to the caller: the host turns it into the
refusal the model reads (ADR 0008 D44 — a denial is an ordinary tool result),
and the run continues. A question that was never asked may not hold the run
open.

## Consequences

**Positive**

- A host that shows one question at a time is correct by construction: it
  takes `askInTurn` and the concurrency becomes the queue's problem.
- The example's page lost its own queue, and with it the hang.
- The seam's contract is stated where the concurrency is created, instead of
  being rediscovered per host.
- The claim `page-asks-one-at-a-time` holds the queue's law, with a control
  that shows a second question in place of the first.

**Negative**

- The harness's public API grows by a function that is not a law of the core:
  it is a convenience for hosts, and a barrel that exports it exports a
  policy.
- The example's bundle grew by about a hundred bytes; the ceiling has the
  room (ADR 0004 D19).
