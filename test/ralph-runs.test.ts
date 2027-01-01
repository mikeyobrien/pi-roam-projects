// Ralph runs as threads: the mapping from Ralph's recorded runs, newest first, keeping what a run is and
// leaving out rows that do not fit.
import assert from "node:assert/strict";
import { it } from "node:test";
import { ralphRunTarget, ralphThreads } from "../src/panel/ralph-runs.ts";

const run = (over: Record<string, unknown> = {}) => ({
	worktree: "/home/mobrienv/Projects/demo/.worktrees/run-1",
	branch: "ralph/run-1",
	status: "completed",
	startedAt: 100,
	current: false,
	worktreeRemoved: false,
	...over,
});

it("lists runs newest first, by loop id, branch, then folder", () => {
	const threads = ralphThreads([
		run({ startedAt: 10, loopId: "old-1", branch: "ralph/old" }),
		run({ startedAt: 30, loopId: "new-1" }),
		run({ startedAt: 20, branch: "ralph/middle" }),
		run({ startedAt: 5, worktree: "/home/mobrienv/Projects/demo", branch: undefined }),
	]);
	assert.deepEqual(
		threads.map(({ name }) => name),
		["new-1", "ralph/middle", "old-1", "demo"],
	);
	assert.equal(threads[0]?.status, "completed");
});

it("shows no runs for an empty or missing history", () => {
	assert.deepEqual(ralphThreads([]), []);
	assert.deepEqual(ralphThreads(undefined as unknown as readonly unknown[]), []);
});

it("leaves out malformed rows instead of showing them broken", () => {
	const threads = ralphThreads([
		run({ startedAt: "soon" }),
		run({ status: "exploded" }),
		run({ worktree: "" }),
		run({ startedAt: Number.NaN }),
		"not a run",
		null,
		run({ startedAt: 42, loopId: "kept" }),
	]);
	assert.deepEqual(
		threads.map(({ name }) => name),
		["kept"],
	);
});

it("keeps a deleted worktree's run, marked, with its unknown status", () => {
	const [thread] = ralphThreads([
		run({ status: "unknown", worktreeRemoved: true, branch: "ralph/gone", loopId: undefined, session: undefined }),
	]);
	assert.equal(thread?.status, "unknown");
	assert.equal(thread?.worktreeRemoved, true);
	assert.equal(thread?.name, "ralph/gone");
});

it("keeps a running run and its prompt, and matches search on name, prompt and branch", () => {
	const runs = [run({ status: "running", prompt: "Fix the login redirect", branch: "ralph/login" })];
	assert.equal(ralphThreads(runs)[0]?.status, "running");
	assert.deepEqual(
		ralphThreads(runs, "login").map(({ name }) => name),
		["ralph/login"],
	);
	assert.deepEqual(
		ralphThreads(runs, "redirect").map(({ name }) => name),
		["ralph/login"],
	);
	assert.deepEqual(ralphThreads(runs, "unrelated"), []);
});

it("opens a run's recorded session, and no other", () => {
	assert.equal(
		ralphRunTarget(ralphThreads([run({ session: "0193a5b0-0000-7000-8000-0000000000f2" })])[0]!),
		"0193a5b0-0000-7000-8000-0000000000f2",
	);
	assert.equal(ralphRunTarget(ralphThreads([run()])[0]!), undefined);
	assert.equal(ralphRunTarget(ralphThreads([run({ session: "" })])[0]!), undefined);
});
