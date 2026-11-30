#!/usr/bin/env node
/**
 * The numbers the site states against the numbers the tree has.
 *
 * The site is the project's public face, and it quotes measurements: the bundle
 * in situ, the core's size, the number of tests, the number of claims. Every one
 * of them is a number the build decides — and a number typed by hand goes stale.
 * The page had five of them at once: 437 tests and 36 claims in its header, 39
 * claims in its first section, nineteen decisions where there were twenty-one, and
 * 14 836 B for a bundle that had grown to 14 842 B.
 *
 * So the page states each of its facts in a marked place — `data-fact` — and this
 * script reads those facts out of the page and compares them with the tree:
 *
 *   fact             where the truth comes from
 *   core-bundle      the build of src/index.ts, gzipped
 *   provider-bundle  the build of src/index.ts with src/llm/index.ts, gzipped
 *   bundle-ceiling   ADR 0004 D19: 30 000 B
 *   in-situ-bundle   the example's two bundles, gzipped and counted together
 *   tests            the suite's own count
 *   claims           the active claims of spec.json
 *   dependencies     the runtime dependencies package.json declares
 *   decisions        the ADR numbering's high mark
 *   research-notes   the notes in docs/research
 *
 * The page may not state a number the tree does not have. The bar under the first
 * section is checked too: its width is the truth, so it may not be a hand-drawn
 * share of the ceiling.
 *
 *   bun scripts/check-site.mjs
 *
 * Exit code 0 means the page agrees with the tree, 1 means it does not.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const SITE = join(ROOT, "site/index.html");
const CEILING = 30_000;

const findings = [];
const fail = (message) => findings.push(message);

/* ----------------------------------------------------------------- measuring */

/** Builds one bundle and returns its gzipped size, the way the budget measures. */
function measure(entries, outDir) {
	const entry = join(outDir, "entry.ts");
	writeFileSync(
		entry,
		`${entries.map((path, index) => `import * as m${index} from ${JSON.stringify(path)};`).join("\n")}\nexport { ${entries.map((_, index) => `m${index}`).join(", ")} };\n`,
	);
	execFileSync(
		"bun",
		["build", "--target=browser", "--minify", "--outfile", join(outDir, "bundle.js"), entry],
		{ cwd: ROOT, stdio: "pipe" },
	);
	return gzipSync(readFileSync(join(outDir, "bundle.js")), { level: 9 }).byteLength;
}

function run(command, args) {
	const result = spawnSync(command, args, { cwd: ROOT, encoding: "utf8" });
	if (result.error) throw result.error;
	return `${result.stdout ?? ""}${result.stderr ?? ""}`;
}

/** The core's size and the size with the provider layer, from the tree itself. */
function harnessBundles() {
	const outDir = mkdtempSync(join(tmpdir(), "miha-site-"));
	try {
		return {
			core: measure([join(ROOT, "src/index.ts")], outDir),
			provider: measure([join(ROOT, "src/index.ts"), join(ROOT, "src/llm/index.ts")], outDir),
		};
	} finally {
		rmSync(outDir, { recursive: true, force: true });
	}
}

/** The example's two bundles, built fresh and counted together, as a browser downloads them. */
function exampleBundle() {
	const built = spawnSync("sh", [join(ROOT, "examples/browser/build.sh")], { cwd: ROOT, encoding: "utf8" });
	if (built.status !== 0) {
		fail(`the example did not build: ${(built.stderr ?? "").trim().split("\n").slice(-1)[0]}`);
		return 0;
	}
	const dist = join(ROOT, "examples/browser/dist");
	let total = 0;
	for (const name of ["app.js", "worker.js"]) {
		total += gzipSync(readFileSync(join(dist, name)), { level: 9 }).byteLength;
	}
	return total;
}

/** How many tests the suite ran, from the suite's own mouth. */
function testCount() {
	const out = run("bun", ["test"]);
	const match = out.match(/Ran (\d+) tests across (\d+) files\./);
	if (!match) {
		fail("the suite did not say how many tests it ran");
		return null;
	}
	return Number(match[1]);
}

/** The active claims of the specification. */
function claimCount() {
	const spec = JSON.parse(readFileSync(join(ROOT, "spec.json"), "utf8"));
	return spec.claims.filter((claim) => !claim.archived).length;
}

/** The runtime dependencies the package declares. */
function dependencyCount() {
	const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
	return Object.keys(manifest.dependencies ?? {}).length + Object.keys(manifest.optionalDependencies ?? {}).length;
}

/** The ADR numbering's high mark: how many decisions there are. */
function decisionCount() {
	const numbers = new Set();
	for (const entry of readdirSync(join(ROOT, "docs/adr"))) {
		const match = entry.match(/^(\d{4})-/);
		if (match) numbers.add(Number(match[1]));
	}
	return Math.max(...numbers);
}

/** The research notes: the markdown ones. The JSON beside note 06 is its data. */
function researchNoteCount() {
	return readdirSync(join(ROOT, "docs/research")).filter((name) => name.endsWith(".md")).length;
}

/* ------------------------------------------------------------------- the site */

const FACT = /<(\w+)[^>]*data-fact="([a-z-]+)"[^>]*>([\s\S]*?)<\/\1>/g;
const NUMBER = /\d[\d\u00a0\u2009\u202f ]*/g;

/** The numbers a fact states, with every kind of space a number may carry. */
function numbersIn(text) {
	const plain = text.replace(/<[^>]*>/g, "");
	return [...plain.matchAll(NUMBER)].map((match) => Number(match[0].replace(/[\s\u00a0\u2009\u202f]/g, "")));
}

function main() {
	const site = readFileSync(SITE, "utf8");
	const bundles = harnessBundles();
	const truth = {
		"core-bundle": [bundles.core],
		"provider-bundle": [bundles.provider],
		"bundle-ceiling": [CEILING],
		"in-situ-bundle": [exampleBundle()],
		"tests": [testCount()],
		"claims": [claimCount()],
		"dependencies": [dependencyCount()],
		"decisions": [decisionCount()],
		"research-notes": [researchNoteCount()],
	};
	truth["in-situ-bar"] = [truth["in-situ-bundle"][0], CEILING];

	const seen = new Set();
	for (const match of site.matchAll(FACT)) {
		const [, , name, inner] = match;
		seen.add(name);
		if (!(name in truth)) {
			fail(`the site states an unknown fact "${name}"`);
			continue;
		}
		const stated = numbersIn(inner);
		const expected = truth[name];
		if (stated.length !== expected.length || stated.some((value, index) => value !== expected[index])) {
			fail(`the site states ${name} as ${stated.join(" / ")}, the tree says ${expected.join(" / ")}`);
		}
	}

	for (const name of Object.keys(truth)) {
		if (!seen.has(name)) fail(`the site states no ${name}, so the page and the tree can drift apart`);
	}

	const bar = site.match(/class="bar"><i style="width: ([\d.]+)%">/);
	if (!bar) {
		fail("the site has no bar whose width could be checked");
	} else {
		const expected = Math.round((truth["in-situ-bundle"][0] / CEILING) * 1000) / 10;
		if (Number(bar[1]) !== expected) {
			fail(`the bar is ${bar[1]}% wide, the bundle says ${expected}%`);
		}
	}

	for (const [name, value] of Object.entries(truth)) {
		console.log(`site     ${name.padEnd(16)} ${value.join(" / ")}`);
	}
}

try {
	main();
} catch (error) {
	fail(`the measurement failed: ${error.message}`);
}

if (findings.length > 0) {
	console.log("");
	for (const finding of findings) console.log(`FAIL ${finding}`);
	console.log(`\nsite: ${findings.length} finding(s)`);
	process.exit(1);
}

console.log("\nsite: OK");
