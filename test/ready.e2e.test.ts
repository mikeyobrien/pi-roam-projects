// "Ready for review" resolved the agent's way, in the real app with real workers and scripted models: the orchestrator
// lists what is ready, puts a card in the conversation saying what resolving does, and archives the thread only once
// the person chooses to on that card.
// `PROJECTS_SHOTS=<folder>` keeps a screenshot of each step.
import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	PI_WORKSPACE,
	Request,
	RequestInbox,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { callAnswer, DESKTOP, type OpenedPage, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { knownConflicts } from "./card-conflicts.ts";
import { MODELS, modelsByTask } from "./models-by-task.ts";
import { pluginCopy } from "./plugin-copy.ts";

let base: string;
let copy: Awaited<ReturnType<typeof pluginCopy>>;
let page: OpenedPage;

beforeEach(async () => {
	base = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-ready-")));
	copy = await pluginCopy();
	page = await openPage(
		{
			plugins: [copy.dir, await modelsByTask(join(base, "models"))],
			as: owner,
			viewport: DESKTOP,
			colorScheme: "dark",
			ownServer: "each case builds its own copy",
		},
		context,
	);
	await knownConflicts(page.browser);
});
afterEach(async () => {
	try {
		await page?.close(context);
	} finally {
		await copy?.remove();
		await rm(base, { recursive: true, force: true });
	}
});

const NAME = "Export review comments";

/** A conversation's code, as the scripted models take it. */
const code = (body: string) => callAnswer("codemode", { code: body });

/** Lists what is ready and puts the card about it in the conversation, as the orchestrator does. */
const ASK = code(`const ready = await tools.benv__projects__project__ready_to_review();
	return await tools.benv__projects__project__resolve_ready({ conversations: ready.threads.map((one) => one.conversation) });`);

/** Resolves the thread the card named, with the answer the person picked on it. */
const RESOLVE = code(`const page = await tools.pi__things__workspace__requests({ closed: true });
	const card = page.rows.find((row) => row.status === "resolved");
	const list = await tools.pi__subagents__tools__list();
	const thread = list.agents.find((one) => one.name === ${JSON.stringify(NAME)});
	return await tools.benv__projects__project__resolve_ready({
		conversations: [thread.conversation],
		request: card.request,
		answer: "Resolve thread " + thread.conversation,
	});`);

const scripts = () => ({
	main: [
		code(
			`await tools.pi__subagents__tools__spawn({ name: ${JSON.stringify(NAME)}, task: "export: " + "Everything it needs to know. ".repeat(40) });`,
		),
		"I started a thread for the export.",
		ASK,
		"The export is ready for review. Should I resolve it?",
		RESOLVE,
		"Resolved it.",
	],
	export: [
		code('await tools.benv__projects__project__note({ line: "Export works", status: "ready" });'),
		"The export works.",
	],
});

const shot = async (name: string) => {
	const folder = process.env.PROJECTS_SHOTS;
	if (folder === undefined) return;
	await page.browser.evaluate("new Promise((done) => setTimeout(done, 500))");
	await page.browser.screenshot(`${folder}/${name}.png`);
};

/** Pi's own workspace, with the scripted models in it. */
const withModels = () =>
	page.server.host.root(
		async (ctx) => {
			const place = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
			const input = { script: [JSON.stringify(scripts())] };
			await place.makeThing!({ kind: `${MODELS}.faux` as KindName, name: "Faux", input }, ctx);
			return place.info.value.workspace;
		},
		context,
		{ principal: page.as },
	);

it("offers what is ready for review in a card, and archives a thread only once the person chose to", async () => {
	const { server, browser } = page;
	const pi = await withModels();
	await page.open(`/w/${pi}?app=pi.coding.app`);
	await browser.settled("[data-projects-new]");
	await browser.click("[data-projects-new]");
	await browser.settled('input[aria-label="Project name"]');
	await browser.type('input[aria-label="Project name"]', "Hunk comments");
	await browser.click('[data-sheet-frame] button[type="submit"]');
	await browser.settled("[data-projects-panel]");
	await browser.type('[data-coding-session] [contenteditable="true"]', "Export the review comments.");
	await browser.enter();

	// The thread rests, saying its work is ready: the panel shows it under "Ready for review".
	await browser.settled('[data-projects-group="ready"] [data-projects-thread]');
	assert.match(await browser.text('[data-projects-group="ready"]'), new RegExp(NAME));
	await shot("1-ready");

	// The orchestrator puts the card in the conversation: what is ready, and what resolving does.
	await browser.wait(`document.body.textContent.includes("ready for review?")`);
	assert.match(await browser.text("body"), /never resolves them/, "review comments are said to be another thing");
	await browser.wait(`document.querySelector('[data-projects-group="resolved"]') === null`);
	await shot("2-card");

	// Nothing is archived while the card waits for the person.
	const card = await server.host.root(
		async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			const rows = (await inbox.page({ closed: false, limit: 20 }, ctx)).rows;
			return rows.find((row) => row.type === "pi.things.question");
		},
		context,
		{ principal: page.as },
	);
	assert.ok(card !== undefined, "a question waiting in the person's Inbox");
	const choices = (card.input as { readonly choices?: readonly string[] }).choices ?? [];
	assert.equal(choices.length, 2, "resolving, or not");
	assert.match(choices[0] ?? "", /^Resolve thread \d+$/);
	assert.equal(choices[1], "Cancel");
	assert.match(JSON.stringify(card.input), /Export review comments/);
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-group=\"resolved\"]')"),
		null,
		"no thread is resolved before the person answers",
	);

	// The person chooses to resolve it: the orchestrator then archives the thread the card named.
	await server.host.root(
		async (ctx) => {
			const request = await ctx.get(Request, { request: card.request });
			await request.answer!({ answer: { text: choices[0] } }, ctx);
		},
		context,
		{ principal: page.as },
	);
	// The panel shows it under "Resolved", folded; unfolded, the thread is there to read.
	await browser.wait(
		`document.querySelector('[data-projects-group="resolved"]')?.textContent.includes("Resolved · 1")`,
	);
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-group=\"ready\"]')"),
		null,
		"nothing is left ready for review",
	);
	await browser.click('[data-projects-group="resolved"] button');
	await browser.settled('[data-projects-group="resolved"] [data-projects-thread]');
	assert.match(await browser.text('[data-projects-group="resolved"]'), new RegExp(NAME));
	await shot("3-resolved");
});
