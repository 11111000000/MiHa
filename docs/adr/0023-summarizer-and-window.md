# ADR 0023: The summarizer is handed what the driver holds

- **Status:** Proposed
- **Date:** 2026-12-03
- **Owner:** petr p.b.kosov@yandex.ru
- **Refines:** [ADR 0010](./0010-context-policy.md) D56 · [ADR 0009](./0009-policy-defaults.md) D52
- **The design:** [docs/architecture.md](../architecture.md) §2.2 — the projection

## Context

When a compaction collapses a range, the host's summarizer may replace the
core's mechanical digest with a better one (ADR 0010 D56). A discriminator
asked what the summarizer is handed when the collapsed range is older than
the driver's resident window — and the answer is: a partial range. The
driver holds sixty-four entries, filters them by the compaction's
`firstKeptSeq`, and hands the summarizer what is left. When the range is
older than the window, that is less than the range; when it is much older,
that is nothing.

The window is the memory law. The driver holds the window and not one entry
more, so a run's resident memory does not grow with the run (ADR 0009 D52).
Keeping the whole collapsed range in the driver to feed a summarizer would
break the law the window exists for.

## Decision

### D115. The summarizer is handed the window's share, and the range is the host's

The summarizer is handed exactly what the driver holds: the entries of the
resident window whose `seq` is below the compaction's `firstKeptSeq` —
possibly a partial range, possibly none. The full collapsed range is the
host's to know: the host received every entry as it was written, through its
`append` hook, and a summarizer that needs more than the window holds reads
the journal it already has.

The harness does not grow its memory to make the host's summary easier. A
summary that is worse because the window is small is the price of the memory
law; the host that minds may raise the window, or read its own journal.

## Consequences

**Positive**

- The memory law is untouched: the driver's resident memory stays bounded by
  the window, whatever the summarizer would like to see.
- The contract is stated where the discriminator found it unstated: the
  summarizer's input is defined, and "partial" is a documented shape rather
  than a surprise.

**Negative**

- A summarizer that trusts its input as the whole range writes a summary
  over a range it never saw.
- The host that wants a full-range summary carries a journal reader of its
  own; the harness does not hand the range over.
