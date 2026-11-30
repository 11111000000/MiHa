/**
 * The questions for the human, one at a time.
 *
 * The harness asks the host about the calls of a group together: the driver
 * runs a group's calls in parallel, so the approve seam may be asked about
 * several of them before any of them is answered. A human answers one question
 * at a time, and a page that shows one dialog cannot show two.
 *
 * So the questions wait in a queue here. Each is shown when the one before it
 * has been answered, and none is lost. A question that cannot be shown at all
 * fails the way a question that could not be asked fails: the run continues,
 * and the model reads why.
 *
 * The queue is here, apart from the dialog, because this is the part with a
 * law in it — the dialog is only how a question is put in front of somebody.
 */

import type { HumanDecision } from "./frames.ts";

/**
 * A queue of questions: one is shown at a time, and every one is answered.
 *
 * The `show` function is what puts a question in front of the human — the
 * page's dialog. It answers with the human's decision, or it fails: a
 * failure becomes a refusal, so a question that could not be asked never
 * holds the run open.
 */
export function askInTurn<T>(
	show: (question: T) => Promise<HumanDecision>,
): (question: T) => Promise<HumanDecision> {
	const queue: { readonly question: T; readonly resolve: (decision: HumanDecision) => void }[] = [];
	let asking = false;

	const askNext = async (): Promise<void> => {
		if (asking) return;
		const head = queue.shift();
		if (!head) return;
		asking = true;
		let decision: HumanDecision;
		try {
			decision = await show(head.question);
		} catch (error) {
			decision = { allow: false, reason: `the question could not be asked: ${messageOf(error)}` };
		}
		asking = false;
		head.resolve(decision);
		await askNext();
	};

	return (question: T): Promise<HumanDecision> =>
		new Promise((resolve) => {
			queue.push({ question, resolve });
			void askNext();
		});
}

/** The message of a thrown thing, whatever it was. */
function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
