// "Ready for review" as an agent sees it: the threads the panel groups so, the card that asks the person before one is
// resolved, and the words of the answer that belongs to one set of them. No state: the panel's own grouping decides
// what is ready, and a card is made from the threads it names, so an answer names exactly those.

import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { Outputs, PullState } from "../../contract.ts";
import { type ThreadSource, threadGroups } from "../shared/threads.ts";

/** The longest question a person reads, and the longest answer they may choose. */
export const QUESTION_MAX = 4000;
export const CHOICE_MAX = 400;

/** The answer that declines: the card offers it beside the one that resolves. */
export const CANCEL = "Cancel";

/** Why a thread is in the group: it said its work is ready, or it rests with an open pull request of its own. */
export type ReadyWhy = "says-ready" | "pull-request";

/** A pull request a thread has, as GitHub last said. */
export type ReadyPull = {
	readonly number: string;
	readonly state: PullState["state"];
	readonly checks: PullState["checks"];
	readonly title: string;
};

/** A thread the panel shows under "Ready for review", with what resolving it would put away. */
export type ReadyThread = {
	readonly conversation: ConversationKey;
	readonly name: string;
	readonly why: ReadyWhy;
	/** Its own line in the list, when it has one. */
	readonly line: string | undefined;
	readonly pulls: readonly ReadyPull[];
};

/** What resolving a thread does, said once, as the card and the tools say it. */
export const RESOLVE_MEANS =
	"Resolving archives a thread: it moves to Resolved in the Project panel, and Pi stops giving it work. Review " +
	"comments on Pi's Changes pane are a thing of their own: resolving a thread never resolves them.";

/** The threads the panel groups under "Ready for review", the newest activity first. */
export function readyThreads(source: ThreadSource): readonly ReadyThread[] {
	const outputs: Outputs = source.outputs;
	return (threadGroups(source).get("ready") ?? []).map((thread) => ({
		conversation: thread.conversation,
		name: thread.name,
		why: outputs[thread.conversation]?.status === "ready" ? "says-ready" : "pull-request",
		line: thread.line,
		pulls: thread.pulls.map(({ number, is }) => ({
			number,
			state: is?.state ?? "unknown",
			checks: is?.checks ?? "none",
			title: is?.title ?? "",
		})),
	}));
}

/** A pull request as the card says it: its number, what it is and how it stands. */
function pullWords({ number, state, checks, title }: ReadyPull): string {
	const named = title === "" ? `#${number}` : `#${number} "${title}"`;
	const settled = state === "merged" || state === "closed" || checks === "none";
	return `pull request ${named} is ${state}${settled ? "" : `, checks ${checks}`}`;
}

/** One thread as the card lists it: what it is, why it is ready, and what the person would look at. */
export function readyLine(thread: ReadyThread): string {
	const said = [thread.why === "says-ready" ? "says its work is ready" : "rests with an open pull request"];
	said.push(...thread.pulls.map(pullWords));
	if (thread.line !== undefined) said.push(`its line: "${thread.line}"`);
	return `- "${thread.name}" (thread ${thread.conversation}): ${said.join("; ")}`;
}

/** The question the person answers: what is ready, and what resolving it does. */
export function readyCard(threads: readonly ReadyThread[]): string {
	const many = threads.length !== 1;
	return [
		`Resolve ${many ? `these ${threads.length} threads` : "this thread"} that ${many ? "are" : "is"} ready for review?`,
		"",
		RESOLVE_MEANS,
		"",
		...threads.map(readyLine),
	].join("\n");
}

/** The answer that resolves exactly `threads`: it names them, so an answer of another set is another answer. */
export function confirmChoice(threads: readonly ReadyThread[]): string {
	const ids = threads.map(({ conversation }) => conversation).join(", ");
	return `Resolve ${threads.length === 1 ? `thread ${ids}` : `threads ${ids}`}`;
}

/** Whether the card of `threads` fits what a person may be asked, and what they may answer. */
export function cardFits(threads: readonly ReadyThread[]): boolean {
	return (
		readyCard(threads).length <= QUESTION_MAX &&
		confirmChoice(threads).length <= CHOICE_MAX &&
		CANCEL.length <= CHOICE_MAX
	);
}

/** What a person's answer to the card of `threads` says to do: resolving, declining, or an answer of another card. */
export function answerSays(answer: string, threads: readonly ReadyThread[]): "resolve" | "cancel" | "other" {
	if (answer === CANCEL) return "cancel";
	return answer === confirmChoice(threads) ? "resolve" : "other";
}
