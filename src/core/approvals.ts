/**
 * The questions for the human, one at a time.
 *
 * The harness asks the host about the calls of a group together: the driver
 * runs a group's calls in parallel, so the approve seam may be asked about
 * several of them before any of them is answered (ADR 0005, the dispatch
 * plan). A host that shows one question at a time — one dialog, one prompt,
 * one person — must therefore queue the questions it is asked.
 *
 * This is that queue, in the harness rather than in every host, because the
 * concurrency is the harness's doing: a host that does not know about it will
 * lose a question. Driving the example from a browser found it — the second
 * question took the first one's place and the run hung.
 *
 * A question that cannot be shown fails, as a question that could not be asked
 * fails: the host turns the failure into the refusal the model reads, and the
 * run continues.
 */

/**
 * A queue of questions: one is shown at a time, and every one is answered.
 *
 * The `show` function is what puts a question in front of the human. It
 * answers with the decision, or it fails — and a failure is the question's
 * own failure, not the queue's: the queue moves on and the caller sees it.
 */
export function askInTurn<TQuestion, TDecision>(
	show: (question: TQuestion) => Promise<TDecision>,
): (question: TQuestion) => Promise<TDecision> {
	const queue: {
		readonly question: TQuestion;
		readonly resolve: (decision: TDecision) => void;
		readonly reject: (error: unknown) => void;
	}[] = [];
	let asking = false;

	const askNext = async (): Promise<void> => {
		if (asking) return;
		const head = queue.shift();
		if (!head) return;
		asking = true;
		try {
			head.resolve(await show(head.question));
		} catch (error) {
			head.reject(error);
		} finally {
			asking = false;
		}
		await askNext();
	};

	return (question: TQuestion): Promise<TDecision> =>
		new Promise<TDecision>((resolve, reject) => {
			queue.push({ question, resolve, reject });
			void askNext();
		});
}
