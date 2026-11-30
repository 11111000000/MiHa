import { describe, expect, test } from "bun:test";
import { askInTurn } from "../examples/browser/approvals.ts";

describe("the questions for the human", () => {
	test("one question is shown at a time, and the next waits for the answer", async () => {
		const shown: string[] = [];
		const answers = new Map<string, (decision: { allow: boolean }) => void>();
		const ask = askInTurn<string>(
			(question) =>
				new Promise((resolve) => {
					shown.push(question);
					answers.set(question, resolve);
				}),
		);

		const first = ask("a");
		const second = ask("b");

		expect(shown).toEqual(["a"]);

		answers.get("a")?.({ allow: true });
		expect(await first).toEqual({ allow: true });
		expect(shown).toEqual(["a", "b"]);

		answers.get("b")?.({ allow: false });
		expect(await second).toEqual({ allow: false });
	});

	test("every question is answered, and a question that cannot be shown is refused", async () => {
		const shown: string[] = [];
		const ask = askInTurn<string>((question) => {
			if (question === "a") return Promise.reject(new Error("no dialog"));
			shown.push(question);
			return Promise.resolve({ allow: true });
		});

		const first = ask("a");
		const second = ask("b");
		const third = ask("c");

		expect(await first).toEqual({
			allow: false,
			reason: "the question could not be asked: no dialog",
		});
		expect(await second).toEqual({ allow: true });
		expect(await third).toEqual({ allow: true });
		expect(shown).toEqual(["b", "c"]);
	});
});
