// Ralph runs as threads: the mapping from Ralph's recorded runs, newest first. Pure data: the section that
// shows them is in `ralph-runs.tsx`.

import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { matchesWords } from "@earendil-works/pi-roam/v1";
import type { RalphRunStatus } from "../../contract.ts";

const STATUSES: readonly RalphRunStatus[] = [
	"idle",
	"running",
	"completed",
	"cancelled",
	"failed",
	"unknown",
	"prepared",
];

/** One Ralph run as the Threads tab lists it. */
export type RalphThread = {
	readonly key: string;
	readonly name: string;
	readonly status: RalphRunStatus;
	readonly current: boolean;
	readonly startedAt: EpochMs;
	readonly iteration?: number;
	readonly branch?: string;
	/** The session the run's `ralph.yml` wired in, when one is recorded. */
	readonly session?: string;
	readonly worktree: string;
	readonly worktreeRemoved: boolean;
	readonly prompt?: string;
};

/**
 * Ralph's runs as threads, newest first; only those matching `query` when it says something. Rows that do not fit
 * the shape (a torn read, a contract that has moved) are left out rather than shown broken.
 */
export function ralphThreads(runs: readonly unknown[], query = ""): readonly RalphThread[] {
	const threads = (runs ?? []).flatMap((run): RalphThread[] => {
		const thread = toThread(run);
		return thread === undefined ? [] : [thread];
	});
	return threads
		.filter(
			({ name, prompt, branch, worktree, status }) =>
				query.trim() === "" || matchesWords(`${name} ${prompt ?? ""} ${branch ?? ""} ${worktree} ${status}`, query),
		)
		.sort((a, b) => b.startedAt - a.startedAt);
}

/** The session a run opens, when one is recorded; none for a run with no session wired in. */
export const ralphRunTarget = (thread: RalphThread): string | undefined =>
	thread.session === undefined || thread.session === "" ? undefined : thread.session;

function toThread(run: unknown): RalphThread | undefined {
	if (typeof run !== "object" || run === null) return undefined;
	const { worktree, startedAt, status, loopId, branch, session, iteration, current, worktreeRemoved, prompt } =
		run as Record<string, unknown>;
	if (typeof worktree !== "string" || worktree === "") return undefined;
	if (typeof startedAt !== "number" || !Number.isFinite(startedAt) || startedAt < 0) return undefined;
	if (typeof status !== "string" || !(STATUSES as readonly string[]).includes(status)) return undefined;
	const name =
		(typeof loopId === "string" && loopId !== "" ? loopId : undefined) ??
		(typeof branch === "string" && branch !== "" ? branch : undefined) ??
		worktree.split("/").at(-1) ??
		worktree;
	return {
		key: `${worktree}\0${startedAt}\0${name}`,
		name,
		status: status as RalphRunStatus,
		current: current === true,
		startedAt: startedAt as EpochMs,
		...(typeof iteration === "number" && Number.isFinite(iteration) ? { iteration } : {}),
		...(typeof branch === "string" && branch !== "" ? { branch } : {}),
		...(typeof session === "string" && session !== "" ? { session } : {}),
		worktree,
		worktreeRemoved: worktreeRemoved === true,
		...(typeof prompt === "string" && prompt !== "" ? { prompt } : {}),
	};
}
