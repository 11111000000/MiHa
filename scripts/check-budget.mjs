#!/usr/bin/env node
/**
 * The budgets of ADR 0004 D19, enforced.
 *
 *   bundle      the browser bundle, minified and gzipped, must fit the ceiling
 *   layer       each layer's code lines must fit its own budget
 *   dependency  the package must declare no runtime dependencies
 *   type        no `any` may appear in the source
 *
 * "Code lines" is counted as: lines that are not blank and do not begin with a
 * comment marker. The metric is simple and reproducible on purpose — a cleverer
 * counter would parse strings, and a counter that can be fooled is not a budget.
 *
 * The bundle is measured the same way everywhere: the entry is written in the
 * project's root and imports by relative path. The minifier names its symbols
 * after the module ids, so a tree that lives at another path would produce
 * another bundle — a byte or two apart — and a measurement that moves with the
 * path is not a measurement. The site quotes these numbers, and its check
 * compares them with the tree, so there is one measurement and two readers.
 */

import { readFileSync, readdirSync, statSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { LAYERS } from "./layers.mjs";

const ROOT = resolve(import.meta.dirname, "..");

const BUNDLE_LIMIT_BYTES = 30_000;
const LAYER_LIMITS = LAYERS;
const DEPENDENCY_LIMIT = 0;

const findings = [];
const fail = (message) => findings.push(message);

function walk(dir, out = []) {
	let entries;
	try {
		entries = readdirSync(dir);
	} catch {
		return out;
	}
	for (const entry of entries) {
		const full = join(dir, entry);
		if (statSync(full).isDirectory()) walk(full, out);
		else if (entry.endsWith(".ts")) out.push(full);
	}
	return out;
}

function isCommentLine(line) {
	const trimmed = line.trim();
	return trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*") || trimmed.startsWith("*/");
}

function codeLines(file) {
	return readFileSync(file, "utf8")
		.split("\n")
		.filter((line) => line.trim() !== "" && !isCommentLine(line));
}

/* ------------------------------------------------------------------ bundle */

/**
 * Measures a bundle and returns its gzipped size.
 *
 * The entry may be several barrels at once: an application that uses the provider
 * layer loads it together with the core, and the ceiling is on what an application
 * loads, not on what one barrel happens to export.
 */
function measure(relativeEntries, outDir) {
	const entry = join(ROOT, ".miha-bundle-entry.ts");
	const names = relativeEntries.map((_, index) => `m${index}`);
	try {
		writeFileSync(
			entry,
			`${relativeEntries.map((path, index) => `import * as m${index} from ${JSON.stringify(path)};`).join("\n")}\nexport { ${names.join(", ")} };\n`,
		);
		execFileSync(
			"bun",
			["build", "--target=browser", "--minify", "--outfile", join(outDir, "bundle.js"), ".miha-bundle-entry.ts"],
			{ cwd: ROOT, stdio: "pipe" },
		);
		return gzipSync(readFileSync(join(outDir, "bundle.js")), { level: 9 }).byteLength;
	} finally {
		rmSync(entry, { force: true });
	}
}

/**
 * The sizes of the harness: the core, and the core with the provider layer.
 *
 * Exported because the site quotes them and its check compares them with the
 * tree: one measurement, two readers.
 */
export function bundleSizes() {
	const outDir = mkdtempSync(join(tmpdir(), "miha-budget-"));
	try {
		return {
			core: measure(["./src/index.ts"], outDir),
			provider: measure(["./src/index.ts", "./src/llm/index.ts"], outDir),
			limit: BUNDLE_LIMIT_BYTES,
		};
	} finally {
		rmSync(outDir, { recursive: true, force: true });
	}
}

function checkBundle() {
	try {
		const { core, provider, limit } = bundleSizes();
		console.log(`bundle   core ${core} B gzip, with the provider layer ${provider} B gzip (limit ${limit} B)`);
		if (provider > limit) {
			fail(`the bundle is ${provider} B gzip, over the ${limit} B ceiling by ${provider - limit} B`);
		}
	} catch (error) {
		fail(`bundle build failed: ${error.message}`);
	}
}

/* ------------------------------------------------------------------- layers */

function checkLayers() {
	const files = walk(join(ROOT, "src"));
	const perLayer = new Map();
	for (const file of files) {
		const relativePath = relative(join(ROOT, "src"), file);
		const segments = relativePath.split("/");
		const layer = segments.length === 1 ? "root" : segments[0];
		perLayer.set(layer, (perLayer.get(layer) ?? 0) + codeLines(file).length);
	}
	for (const [layer, limit] of Object.entries(LAYER_LIMITS)) {
		const used = perLayer.get(layer) ?? 0;
		const state = used > limit ? "over" : "ok";
		console.log(`layer    ${layer.padEnd(9)} ${String(used).padStart(5)} / ${limit} lines ${state}`);
		if (used > limit) fail(`layer ${layer} is ${used} lines, over its budget of ${limit}`);
	}
	for (const layer of perLayer.keys()) {
		if (!(layer in LAYER_LIMITS)) fail(`layer ${layer} has no declared budget`);
	}
}

/* -------------------------------------------------------------- dependencies */

function checkDependencies() {
	const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
	const declared = Object.keys(manifest.dependencies ?? {}).length + Object.keys(manifest.optionalDependencies ?? {}).length;
	console.log(`deps     ${declared} runtime (limit ${DEPENDENCY_LIMIT})`);
	if (declared > DEPENDENCY_LIMIT) {
		fail(`the package declares ${declared} runtime dependencies, the limit is ${DEPENDENCY_LIMIT}`);
	}
}

/* --------------------------------------------------------------------- types */

const ANY_PATTERN = /(:\s*any\b)|(\bas\s+any\b)|(\bany\[\])|(<any>)/;

function checkTypes() {
	const files = walk(join(ROOT, "src"));
	const offenders = [];
	for (const file of files) {
		for (const [index, line] of readFileSync(file, "utf8").split("\n").entries()) {
			if (isCommentLine(line)) continue;
			if (ANY_PATTERN.test(line)) {
				offenders.push(`${relative(ROOT, file)}:${index + 1}`);
			}
		}
	}
	console.log(`types    ${offenders.length} 'any' in source`);
	for (const offender of offenders) fail(`'any' at ${offender}`);
}

/* --------------------------------------------------------------------- main */

// The checks run when this file is the one being run, and not when another
// script imports the measurement it holds.
const invokedDirectly =
	process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
	checkBundle();
	checkLayers();
	checkDependencies();
	checkTypes();

	if (findings.length > 0) {
		console.log("");
		for (const finding of findings) console.log(`FAIL ${finding}`);
		process.exit(1);
	}
	console.log("\nbudget: OK");
}
