// What is ready for review as an agent lists it, the card that asks the person, and the answer that belongs to it.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import {
	answerSays,
	CANCEL,
	cardFits,
	confirmChoice,
	RESOLVE_MEANS,
	readyCard,
	readyThreads,
} from "../src/agents/ready.ts";

const row = (key: string, name: string, run: SubagentRow["run"], at: number): SubagentRow => ({
	conversation: key as ConversationKey,
	name,
	run,
	lastActivityAt: at as EpochMs,
	model: null,
	location: null,
	forked: false,
});

const open = { state: "open", checks: "failed", title: "Export comments" } as const;

const source = {
	open: [
		row("2", "Render threads", { kind: "busy" }, 10),
		row("3", "Export comments", { kind: "idle" }, 20),
		row("4", "Test terminals", { kind: "idle" }, 30),
		row("5", "Write docs", { kind: "idle" }, 40),
	],
	archived: [row("6", "Data model", { kind: "idle" }, 5)],
	notes: { 3: { line: "Export works", at: 1 as EpochMs }, 5: { line: "Notes done", at: 1 as EpochMs } },
	outputs: {
		3: { status: "ready" as const, files: [], pulls: ["https://github.com/acme/films/pull/42"] },
		5: { status: "waiting" as const, files: [], pulls: [] },
	},
	pulls: { "https://github.com/acme/films/pull/42": { is: open, at: 1 as EpochMs } },
	questions: new Map<string, string>(),
};

it("lists only the threads the panel groups as ready for review, with what resolving would put away", () => {
	const ready = readyThreads(source);
	assert.deepEqual(
		ready.map(({ name }) => name),
		["Export comments"],
		"one that is at work, one on hold and a resolved one are not ready",
	);
	assert.deepEqual(ready[0], {
		conversation: "3" as ConversationKey,
		name: "Export comments",
		why: "says-ready",
		line: "Export works",
		pulls: [{ number: "42", state: "open", checks: "failed", title: "Export comments" }],
	});
});

it("counts a resting thread with an open pull request as ready, and one with a merged one as not", () => {
	const merged = {
		...source,
		outputs: { 3: { status: undefined, files: [], pulls: ["https://github.com/acme/films/pull/42"] } },
		pulls: {
			"https://github.com/acme/films/pull/42": {
				is: { state: "merged", checks: "none", title: "Export comments" } as const,
				at: 1 as EpochMs,
			},
		},
	};
	assert.deepEqual(readyThreads(merged), []);
	const pulled = readyThreads({
		...merged,
		outputs: { ...source.outputs, 3: { status: undefined, files: [], pulls: [] } },
	});
	assert.deepEqual(pulled, []);
});

it("asks the person with what is ready and what resolving does, never saying it resolves review comments", () => {
	const ready = readyThreads(source);
	const card = readyCard(ready);
	assert.match(card, /^Resolve this thread that is ready for review\?/);
	assert.ok(card.includes(RESOLVE_MEANS));
	assert.match(card, /never resolves them/);
	assert.match(
		card,
		/- "Export comments" \(thread 3\): says its work is ready; pull request #42 "Export comments" is open, checks failed; its line: "Export works"/,
	);
	assert.ok(card.length <= 4000);
});

it("names the threads in the answer that resolves them, so another set is another answer", () => {
	const ready = readyThreads(source);
	assert.equal(confirmChoice(ready), "Resolve thread 3");
	assert.equal(answerSays(confirmChoice(ready), ready), "resolve");
	assert.equal(answerSays(CANCEL, ready), "cancel");
	assert.equal(answerSays("Yes", ready), "other");
	// A card of two threads and an answer naming one of them resolves neither.
	const two = [...ready, { ...ready[0]!, conversation: "9" as ConversationKey, name: "Export subtitles" }];
	assert.equal(confirmChoice(two), "Resolve threads 3, 9");
	assert.equal(answerSays(confirmChoice(ready), two), "other");
	assert.equal(answerSays(confirmChoice(two), two), "resolve");
	assert.match(readyCard(two), /^Resolve these 2 threads that are ready for review\?/);
});

it("refuses a card of more threads than a person may be asked about at once", () => {
	const ready = readyThreads(source);
	const many = Array.from({ length: 12 }, (_, at) => ({
		...ready[0]!,
		conversation: `${100 + at}` as ConversationKey,
		name: "A thread whose name says what it does, at length".padEnd(100, " "),
		line: "A line that says where the work stands, as long as a line may be".padEnd(160, " "),
	}));
	assert.equal(cardFits(ready), true);
	assert.equal(cardFits(many), false, "over 4000 characters, or an answer over 400");
});
