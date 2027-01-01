// Ralph runs in the Threads tab: the runs the Ralph plugin recorded for the project's folder, as a section of its
// own below the threads, read through Ralph's `FactoryRead` (mirrored in `contract.ts`). Read-only: nothing here
// starts, stops or edits a loop, and a run opens the Pi Roam session its `ralph.yml` wired in, when one is recorded.
// When Ralph is not installed, or its read is unavailable, the section simply does not show.

import { Button } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useLinks, useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo, useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useMemo, useState } from "react";
import { FactoryRead, type RalphRunStatus } from "../../contract.ts";
import { messages } from "../../messages.ts";
import styles from "../shared/projects.module.css";
import { Heading } from "./heading.tsx";
import { type RalphThread, ralphRunTarget, ralphThreads } from "./ralph-runs.ts";

/** The Ralph runs of the session's folder, when Ralph answers; nothing otherwise. */
export function RalphRuns({
	session,
	query,
	onCount,
}: {
	readonly session: SessionId;
	readonly query: string;
	/** How many runs show, so the list knows whether it is empty at all. */
	readonly onCount?: (count: number) => void;
}) {
	const location = useConversationLocation(session, undefined);
	if (location.kind !== "ready" || location.chosen === null || location.chosen.folder === undefined) {
		onCount?.(0);
		return null;
	}
	return <RalphRunsFor folder={location.chosen.folder} onCount={onCount} query={query} session={session} />;
}

function RalphRunsFor({
	session,
	folder,
	query,
	onCount,
}: {
	readonly session: SessionId;
	readonly folder: string;
	readonly query: string;
	readonly onCount?: (count: number) => void;
}) {
	const { t } = useMessages(messages);
	// Hold only when Ralph contributes its side view: without it, `FactoryRead` is unserved and holding it is an
	// error, not an empty answer.
	const present = useRegistry(SessionParts)?.some(({ part }) => part === "mobrienv.ralph.factory") === true;
	const hold = useHeld(FactoryRead, present ? { session, folder } : undefined, ["runs"]);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const threads = useMemo(
		() => ralphThreads(hold.kind === "ready" ? (hold.held.data.runs ?? []) : [], query),
		[hold, query],
	);
	const [folded, setFolded] = useState(false);
	useEffect(() => onCount?.(threads.length), [onCount, threads.length]);
	if (hold.kind !== "ready" || threads.length === 0) return null;
	const heading = t("groupRalph", threads.length);
	return (
		<section aria-label={heading} className={styles.group} data-projects-group="ralph" key="ralph">
			<div className={styles.ralphHead}>
				<Heading folded={folded} onFold={() => setFolded((now) => !now)}>
					{heading}
				</Heading>
				<Button
					aria-label={t("refresh")}
					data-projects-ralph-refresh=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => void action.run((ctx) => hold.held.plain.refresh({}, ctx))}
					pending={action.pending}
				>
					{t("refresh")}
				</Button>
			</div>
			{folded ? null : threads.map((thread) => <RalphRow key={thread.key} thread={thread} />)}
		</section>
	);
}

function RalphRow({ thread }: { readonly thread: RalphThread }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const target = ralphRunTarget(thread);
	const open =
		target === undefined ? undefined : () => links.open({ kind: "workspace", workspace: target as WorkspaceId });
	const inner = (
		<>
			<span className={styles.threadMark} aria-hidden>
				<span className={styles.ralphStatus} data-projects-ralph-status={thread.status} />
			</span>
			<span className={styles.threadName}>
				{thread.current ? `${t("ralphCurrent")} — ` : ""}
				{thread.name}
			</span>
			<TimeAgo at={thread.startedAt} className={styles.threadTime} />
			{thread.prompt === undefined ? null : <span className={styles.threadLine}>{thread.prompt}</span>}
		</>
	);
	return (
		<div className={styles.threadRow} data-projects-ralph-run={thread.key}>
			{open === undefined ? (
				<div className={styles.thread}>{inner}</div>
			) : (
				<button
					aria-label={t("ralphOpenSession", thread.name)}
					className={styles.thread}
					data-projects-ralph-open={thread.key}
					onClick={open}
					type="button"
				>
					{inner}
				</button>
			)}
			<div className={styles.ralphMeta}>
				<span data-projects-ralph-status-word="">{t(STATUS_WORDS[thread.status])}</span>
				{thread.iteration === undefined ? null : <span>{t("ralphIteration", thread.iteration)}</span>}
				{thread.branch === undefined ? null : <span>{thread.branch}</span>}
				{thread.worktreeRemoved ? <span>{t("ralphWorktreeRemoved")}</span> : <span>{thread.worktree}</span>}
				{target === undefined ? <span>{t("ralphNoSession")}</span> : null}
			</div>
		</div>
	);
}

const STATUS_WORDS = {
	idle: "ralphStatusIdle",
	running: "ralphStatusRunning",
	completed: "ralphStatusCompleted",
	cancelled: "ralphStatusCancelled",
	failed: "ralphStatusFailed",
	unknown: "ralphStatusUnknown",
	prepared: "ralphStatusPrepared",
} as const satisfies Record<RalphRunStatus, string>;
