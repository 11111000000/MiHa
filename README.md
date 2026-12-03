# MiHa

<p align="center">
  <img src="site/assets/logo.svg" width="96" alt="the MiHa mark: a page holding three journal entries, the newest in the accent colour">
</p>

**A minimal agent harness for the frontend, with a symmetric peer on the backend.**

MiHa is a small library an application embeds so it can run an agent loop, call tools,
and stream results into its own interface. Genium and Geopulse are the target kind of
application: rich domain products (genealogy, travel) with a real agent embedded.

MiHa is frontend-first. It is built knowing that a backend agent exists and that the two
must be able to hand work to each other:

- The frontend agent delegates to the backend agent what belongs on a server — heavy
  computation, data the browser does not hold, long jobs, credentials the browser must
  not see.
- The backend agent delegates back what needs browser context — reading the rendered
  interface, driving the UI, using local storage.
- The same MiHa code runs in both places, and the task exchange is symmetric.

In the browser MiHa normally runs in a **Web Worker**, so a slow turn never freezes the
interface. The main thread is the host for everything privileged: DOM, storage, browser
APIs.

## Why our own core, and not pi's

Measured, for the browser target, minified and gzipped:

| | gzip | Of the 30 KB ceiling |
|---|---|---|
| `@earendil-works/pi-agent-core` | **22 638 B** | 75 % |
| MiHa's core | **8 486 B** | 28 % |
| MiHa's core + the provider layer | **10 079 B** | 34 % |

Pi's core does not fit the ceiling: the layers MiHa still needs on top of it (the
worker host, the peer exchange, the trace, the interface) would take it to about
31 KB. Pi's model also lets the peer reach into the browser's tools. MiHa keeps the
boundary that A2A, MCP and AG-UI all draw
([ADR 0007](docs/adr/0007-peer-boundary.md)).

The full comparison, with what it costs us, is in
[docs/research/04-build-vs-use.md](docs/research/04-build-vs-use.md).

## The architecture, in one document

**[docs/architecture.md](docs/architecture.md)** — the final architecture: the five
parts, a run end to end, the laws, the five budgets, and what is deliberately absent.

[docs/target-architecture.md](docs/target-architecture.md) — the derivation by four
qualities of the harness itself: **effective · reliable · small · frugal**.

## Where things are

| Path | What |
|---|---|
| `docs/plan.md` | **the route through the work**: what is built, in what order, how each piece is proved |
| `docs/tooling-gaps.md` | two gaps in `mathc` found by running the method here, for the tool's owner |
| `docs/architecture.md` | **the final architecture**: how everything works |
| `docs/target-architecture.md` | the derivation: four qualities, five budgets, one memory law |
| `docs/method.md` | **how this repository is developed**: the claim → code → proof → commit loop and the gate |
| `docs/adr/0005-core-harness.md` | the core harness: the state machine, the tool contract, dispatch, the peer exchange |
| `docs/adr/0006-alternatives.md` | the alternatives, and what we take from them |
| `docs/adr/0007-peer-boundary.md` | a peer may be given a task, never a handle on our tools |
| `docs/adr/0008-final-architecture.md` | the decision that fixed the final architecture |
| `docs/adr/0009-policy-defaults.md` | the three policy defaults: result 8 192 B, turns 32, window 64 |
| `docs/adr/0010-context-policy.md` | the context policy: 128 KiB, and what does not fit is collapsed |
| `docs/adr/0011-receiving-side.md` | the optional peer: the receiving side runs the task with its own tools |
| `docs/adr/0012-cassette.md` | the cassette: the provider's responses under the hash of the request |
| `docs/adr/0015-provider-defects.md` | what a discriminator found in the wire, the seam and the cancellation |
| `docs/adr/0016-interface-layer.md` | the interface layer: the registry, the flat spec, the patches |
| `docs/adr/0017-tool-timeout-and-host-digest.md` | the tool timeout (120 s) and the host's better digest |
| `docs/adr/0018-fieldwork.md` | the fieldwork: a live run against MiniMax, and the bundle measured in situ |
| `docs/adr/0019-worker-placement.md` | where the journal lives when the harness runs in a worker |
| `docs/adr/0020-embeddable-first.md` | the peer is an optional layer; the wire is an interface between two instances of this harness |
| `docs/adr/0021-peer-auth.md` | the peer link authenticates: the handshake before any task frame |
| `docs/adr/0022-approve-questions.md` | the approve seam is asked about several calls at once: the harness hands the host the queue (D113, D114) |
| `docs/adr/0023-summarizer-and-window.md` | the summarizer is handed what the driver holds; the full range is the host's, from its own journal (D115) |
| `docs/adr/0004-quality-bar.md` | the quality bar and the budgets it is measured against |
| `docs/adr/0003-core-scope.md` | how much of pi to take, and what "parity" means |
| `docs/adr/0002-core-harness.md` | the architecture |
| `docs/adr/0001-core-architecture.md` | superseded; kept as the decision trail, with its own critique |
| `docs/research/01-reference-landscape.md` | the reference harnesses, read and measured |
| `docs/research/02-scenario-runtime-landscape.md` | browser isolation, WASM, runtime interface generation, stochastic evaluation |
| `docs/research/03-pi-core-teardown.md` | pi's core taken apart, and the reachability of parity |
| `docs/research/04-build-vs-use.md` | our core against pi's: the measured comparison, the pros and the cons |
| `docs/research/05-alternative-architectures.md` | the alternative architectures, and what the evidence says about ours |
| `docs/research/06-measurements.md` | a hundred and thirteen tasks against MiniMax: what our own defaults cost |
| `docs/research/07-long-tasks.md` | long tasks against MiniMax: where the bounds fire, and what firing them costs |

## Status

**v0.2** — released on 2026-12-03: [the release](https://github.com/11111000000/MiHa/releases/tag/v0.2),
[the site](https://11111000000.github.io/MiHa/), [a live example](https://11111000000.github.io/MiHa/example/).
Forty claims, each with a falsifier and a negative control that provably breaks it;
444 tests; zero runtime dependencies.

Decided: TypeScript, browser-first; **our own core**, written for the job, with
upstream pi's browser-safe test suite as the conformance specification rather than as a
dependency or a fork; one package, zero runtime dependencies; the browser bundle must
fit **30 KB gzip**; in the browser the core runs in a Worker with the main thread as
host for DOM and storage; the peer layer is **optional**
([ADR 0020](docs/adr/0020-embeddable-first.md)) and, when it is there, it authenticates
before anything crosses it ([ADR 0021](docs/adr/0021-peer-auth.md)).

In place now: the message and event algebras, the event stream with its five laws, our
own tool-parameter schema dialect, the tool contract and dispatch plan, the journal as
durable events, the six-state machine, the driver and the provider layer — an agent runs
end to end against a scripted or an OpenAI-compatible provider — plus the capability
bridge and the worker host, both sides of the peer exchange over a real WebSocket, the
cassette and its replay, and the interface layer.

The numbers, measured: **450 tests** in 30 files, **41 claims**, **8 601 B gzip** for the
core and **10 214 B** with the provider layer; the whole example, measured in a browser,
is **14 993 B** against the 30 000 B ceiling. Zero runtime dependencies, zero `any`.

The harness has run against a real provider, with the human asked before the tool ran
([ADR 0018](docs/adr/0018-fieldwork.md)), and that run is recorded as a cassette that
replays without a network. The measurement of 113 real tasks is in
[research 06](docs/research/06-measurements.md): all three policy defaults are bounds,
and none of them fired once.

**What is not proven.** The thirteen claims declared after the last recorded
discriminator round have not met one: a control proves the verifier is sensitive to a
single mutation, and only a discriminator proves the claim. The live run was driven from
Node over the page's wiring, not from the browser's own window — the page loads, the run
inside its worker does not yet. The measurement covered short tasks (a median of two
turns), so the bounds are unproven for a long run. The protocol of the discriminator is
in [docs/discriminator.md](docs/discriminator.md).

The core is designed as a **pure transition function**: it performs no I/O and emits
intents, the driver performs them, and the laws are properties of that function. The run
is a six-state machine, the journal is append-only with a derived context, and the
tool dispatch policy is ours rather than inherited.

Four decisions of the design pass are settled in ADR 0006: the journal is the durable
record; the provider request is a plain message list the adapter lowers; the core never
reads a clock; the turn limit is a policy with its own value for a delegated task.
The third one had a consequence worth stating — the core cannot stamp time on its own
messages, so messages carry no timestamp and the journal is appended by intent, with
the host doing the writing.

Open, and recorded in the ADRs: whether the dialect ships as its own package; the
coercion default; whether the reference implementation ships a TUI; the backend harness
option; the exchange frames in detail.

## Working method

Development follows **math-coding**: a claim with an explicit falsifier, a machine that
checks it, and a control that proves the check can fail. The method is not next to the
work — it *is* the work:

- `bun run check` is the gate: the budget, the documents, the types, the tests and the
  evidence. It is what the commit hook runs and what CI runs.
- A slice starts by declaring its claims (`mathc add`), before the code.
- `mathc next` says what to do next and why.

How the loop works, what is claimed and what is only gated, and what the method costs
here — in [docs/method.md](docs/method.md). The evidence trail lives in `.math/v5/`.
