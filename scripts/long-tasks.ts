#!/usr/bin/env bun
/**
 * The measurement: long tasks against the real provider.
 *
 * Research note 06 measured a hundred and thirteen tasks of our own and found that
 * none of the defaults fired - but its tasks were short: a median of two turns, a
 * maximum of four. The literature's real tasks run 16.2 turns and 17.4 tool calls,
 * and a long task's context grows. This measures that shape: a corpus big enough to
 * be worth reading, tasks that demand reading it, and the defaults left exactly as
 * they ship - no turn limit override, no budget override.
 *
 * Two corpora, both deterministic, so the run is reproducible:
 *
 *   lit   twenty reports of about 2 KB each (about 40 KB) - the shape of a real task
 *   big   forty reports of about 4.7 KB each (about 190 KB) - past the 128 KiB
 *         context budget on purpose, to find where it fires and what it costs
 *
 * Usage: bun scripts/long-tasks.ts [--concurrency N] [--limit N] [--out FILE]
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runAgent } from "../src/core/loop.ts";
import type { HarnessConfig, ProviderRequest } from "../src/core/run.ts";
import { toolRegistry } from "../src/core/tools.ts";
import type { JournalEntry } from "../src/core/journal.ts";
import { minimaxProvider, MINIMAX_OPTIONS, MODEL } from "../examples/browser/provider.ts";
import { capabilities, catalogue, seedDirectory } from "../examples/browser/tools.ts";
import type { Directory } from "../examples/browser/tools.ts";

const ROOT = join(import.meta.dir, "..");

/** The repo-local secrets: the provider's key. */
function loadEnv(): void {
	const path = join(ROOT, ".env");
	let text: string;
	try {
		text = readFileSync(path, "utf8");
	} catch {
		return;
	}
	for (const line of text.split("\n")) {
		const match = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
		if (match === null) continue;
		const name = match[1];
		const value = match[2]?.replace(/^["']|["']$/g, "") ?? "";
		if (name !== undefined && value !== "" && process.env[name] === undefined) {
			process.env[name] = value;
		}
	}
}

loadEnv();

const args = process.argv.slice(2);
function argOf(flag: string, fallback: number): number {
	const index = args.indexOf(flag);
	if (index === -1) return fallback;
	const value = Number(args[index + 1]);
	return Number.isFinite(value) ? value : fallback;
}

const concurrency = argOf("--concurrency", 2);
const limit = argOf("--limit", 0);
const outPath =
	args.includes("--out") ? String(args[args.indexOf("--out") + 1]) : join(ROOT, "docs/research/07-long-tasks.json");

const key = process.env["MINIMAX_API_KEY"] ?? "";
if (key.length === 0) {
	console.log("no MINIMAX_API_KEY: put it in .env at the repository's root");
	process.exit(1);
}

/** One task of the measurement: which corpus it runs against, and the ask. */
interface Task {
	readonly corpus: "lit" | "big";
	readonly text: string;
}

const tasks: Task[] = readFileSync(join(ROOT, "scripts", "long-tasks.txt"), "utf8")
	.split("\n")
	.map((line) => line.trim())
	.filter((line) => line.length > 0 && !line.startsWith("#"))
	.flatMap((line) => {
		const match = /^(lit|big):\s*(.*)$/.exec(line);
		if (match === null) return [];
		return [{ corpus: match[1] as "lit" | "big", text: match[2] ?? "" }];
	});
const chosen = limit > 0 ? tasks.slice(0, limit) : tasks;

/**
 * The corpus, made the same way every time: no randomness, no clock, no network.
 *
 * Each report is a small log - a region, an instrument, a reading per day, a wind
 * direction, a signature - so a task that asks about the survey has to read the
 * reports rather than guess from their names.
 */
function corpusOf(kind: "lit" | "big"): Directory {
	const files = kind === "lit" ? 20 : 40;
	const days = kind === "lit" ? 30 : 75;
	const directions = ["north", "north east", "east", "south east", "south", "south west", "west", "north west"];
	const observers = ["ana", "bruno", "clara", "diya", "emil"];
	const instruments = ["alpha", "beta", "gamma"];
	const out = new Map<string, string>();
	for (let file = 1; file <= files; file += 1) {
		const lines: string[] = [];
		lines.push(`report ${String(file).padStart(2, "0")} of the survey`);
		lines.push(`region: ${(file % 7) + 1}`);
		lines.push(`instrument: ${instruments[(file - 1) % 3] ?? "alpha"}`);
		for (let day = 1; day <= days; day += 1) {
			const reading = ((file * 13 + day * 7) % 60) + 10;
			lines.push(`day ${day}: the reading was ${reading}, the wind came from the ${directions[(file + day) % 8]}.`);
		}
		lines.push(`signed by ${observers[(file - 1) % 5]}.`);
		out.set(`report-${String(file).padStart(2, "0")}.txt`, `${lines.join("\n")}\n`);
	}
	return { files: out };
}

/** The text of a capability's answer, as the worker would put it into the context. */
function textOf(value: unknown): string {
	if (typeof value === "string") return value;
	try {
		return JSON.stringify(value) ?? "";
	} catch {
		return String(value);
	}
}

interface Measurement {
	readonly task: string;
	readonly corpus: "lit" | "big";
	readonly outcome: string;
	readonly requests: number;
	readonly turns: number;
	/** The tool calls the run made. */
	readonly calls: number;
	/** The distinct files the run read. */
	readonly filesRead: number;
	readonly entries: number;
	/** The journal as JSON, in bytes - an upper bound for the folded context. */
	readonly journalBytes: number;
	readonly biggestResult: number;
	readonly compactions: number;
	readonly inputTokens: number;
	readonly outputTokens: number;
	readonly milliseconds: number;
}

async function measure(task: Task): Promise<Measurement> {
	const directory = task.corpus === "lit" ? corpusOf("lit") : corpusOf("big");
	const table = capabilities(directory);
	const journal: JournalEntry[] = [];
	let requests = 0;
	let inputTokens = 0;
	let outputTokens = 0;
	const started = Date.now();

	// The defaults, exactly as they ship: no turn limit, no budget, no window.
	const config: HarnessConfig = {
		model: MODEL,
		system:
			"you are the agent of a browser application. the application owns the files you may read, " +
			"and every call you make is shown to the person who uses it before it runs.",
		tools: toolRegistry(
			catalogue().map((offered) => ({
				name: offered.name,
				description: offered.description,
				parameters: offered.parameters,
				execute: async (_call: unknown, args: unknown) => {
					const capability = table[offered.name];
					const value = capability === undefined ? undefined : await capability(args);
					return { content: [{ type: "text", text: textOf(value) }] };
				},
			})),
		),
	};

	const provider = minimaxProvider(key);
	const host = {
		callProvider: async function* (request: ProviderRequest, signal: AbortSignal) {
			requests += 1;
			for await (const event of provider(request, signal)) {
				if (event.type === "done") {
					inputTokens += event.usage.input;
					outputTokens += event.usage.output;
				}
				yield event;
			}
		},
		append: (entry: JournalEntry) => {
			journal.push(entry);
		},
	};

	const run = runAgent(config, host, {
		message: { role: "user", content: task.text },
	});
	for await (const _event of run) {
		// drain
	}
	const outcome = await run.result();

	const calls = journal.filter((entry) => entry.kind === "tool_call");
	const filesRead = new Set(
		calls.flatMap((entry) => {
			if (entry.kind !== "tool_call" || entry.name !== "read_file") return [];
			// The journal holds the arguments as text; the core validated them,
			// but a measurement that crashes on a malformed one is not a measurement.
			try {
				const args = JSON.parse(entry.argumentsText) as Record<string, unknown>;
				const path = args["path"];
				return typeof path === "string" ? [path] : [];
			} catch {
				return [];
			}
		}),
	);
	const results = journal.filter((entry) => entry.kind === "tool_result");
	const biggest = results.reduce(
		(size, entry) => (entry.kind === "tool_result" ? Math.max(size, JSON.stringify(entry.content).length) : size),
		0,
	);

	return {
		task: task.text,
		corpus: task.corpus,
		outcome: outcome.kind,
		requests,
		turns: Math.max(0, requests - 1),
		calls: calls.length,
		filesRead: filesRead.size,
		entries: journal.length,
		journalBytes: JSON.stringify(journal).length,
		biggestResult: biggest,
		compactions: journal.filter((entry) => entry.kind === "compaction").length,
		inputTokens,
		outputTokens,
		milliseconds: Date.now() - started,
	};
}

/** The percentile of a sorted list. */
function percentile(values: readonly number[], p: number): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	const index = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
	return sorted[index] ?? 0;
}

function summarize(items: readonly Measurement[]): Record<string, unknown> {
	const calls = items.map((m) => m.calls);
	const turns = items.map((m) => m.turns);
	const entries = items.map((m) => m.entries);
	const journals = items.map((m) => m.journalBytes);
	const results = items.map((m) => m.biggestResult);
	const input = items.map((m) => m.inputTokens);
	const output = items.map((m) => m.outputTokens);
	const times = items.map((m) => m.milliseconds);
	return {
		tasks: items.length,
		completed: items.filter((m) => m.outcome === "completed").length,
		calls: { median: percentile(calls, 50), p90: percentile(calls, 90), max: Math.max(...calls, 0) },
		turns: { median: percentile(turns, 50), p90: percentile(turns, 90), max: Math.max(...turns, 0) },
		entries: { median: percentile(entries, 50), max: Math.max(...entries, 0) },
		journalBytes: { median: percentile(journals, 50), p90: percentile(journals, 90), max: Math.max(...journals, 0) },
		resultBytes: { median: percentile(results, 50), max: Math.max(...results, 0) },
		compactions: items.reduce((sum, m) => sum + m.compactions, 0),
		tokens: {
			inputMedian: percentile(input, 50),
			inputMax: Math.max(...input, 0),
			outputMedian: percentile(output, 50),
			outputMax: Math.max(...output, 0),
		},
		milliseconds: { median: percentile(times, 50), p90: percentile(times, 90), max: Math.max(...times, 0) },
	};
}

const measurements: Measurement[] = [];
let cursor = 0;

async function worker(): Promise<void> {
	for (;;) {
		const index = cursor;
		cursor += 1;
		const task = chosen[index];
		if (task === undefined) return;
		const measurement = await measure(task);
		measurements.push(measurement);
		process.stdout.write(
			`\r${measurements.length}/${chosen.length} measured (${measurement.corpus}, ${measurement.calls} calls, ${measurement.compactions} compactions)   `,
		);
	}
}

console.log(`measuring ${chosen.length} long tasks against ${MODEL}, ${concurrency} at a time`);
console.log(`corpora: lit = ${corpusOf("lit").files.size} reports, big = ${corpusOf("big").files.size} reports`);
const started = Date.now();
await Promise.all(Array.from({ length: concurrency }, () => worker()));
console.log(`\ndone in ${Math.round((Date.now() - started) / 1000)}s`);

const summary = {
	model: MODEL,
	...summarize(measurements),
	byCorpus: {
		lit: summarize(measurements.filter((m) => m.corpus === "lit")),
		big: summarize(measurements.filter((m) => m.corpus === "big")),
	},
};

console.log(JSON.stringify(summary, null, 2));
writeFileSync(outPath, `${JSON.stringify({ summary, measurements }, null, 2)}\n`);
console.log(`written to ${outPath}`);
