// The Ralph runs section in a real, isolated Pi with both plugins installed: the agent seeds a `.ralph` history
// in its folder, the page reloads, and the Threads tab lists the run from Ralph's own read. No live Pi, no
// upstream checkout: each plugin is copied to a temporary folder, as `plugin-copy.ts` does for this one.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, Workspace } from "@earendil-works/pi-roam/v1";
import {
	callAnswer,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { knownConflicts } from "./card-conflicts.ts";
import { pluginCopy } from "./plugin-copy.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

/** The Ralph plugin's checkout, wherever this fork sits: an env override, then the places it lives. */
function ralphSource(): string {
	const candidates = [
		process.env.PI_ROAM_RALPH_DIR,
		join(homedir(), "Projects", "pi-roam-ralph"),
		join(HERE, "..", "..", "pi-roam-ralph"),
		join(HERE, "..", "..", "..", "Projects", "pi-roam-ralph"),
	].filter((each) => each !== undefined);
	for (const candidate of candidates) if (existsSync(join(candidate, "contract.ts"))) return candidate;
	throw new Error(`no pi-roam-ralph checkout found; set PI_ROAM_RALPH_DIR`);
}

/** A copy of the Ralph plugin in a temporary folder, and its removal. */
async function ralphCopy(): Promise<{ readonly dir: string; readonly remove: () => Promise<void> }> {
	const source = ralphSource();
	const base = await mkdtemp(join(tmpdir(), "pi-ralph-"));
	const dir = join(base, "pi-roam-ralph");
	const LEFT_OUT = new Set(["node_modules", "test", ".git"]);
	await cp(source, dir, { recursive: true, filter: (path) => path === source || !LEFT_OUT.has(basename(path)) });
	return { dir, remove: () => rm(base, { recursive: true, force: true }) };
}

let copy: Awaited<ReturnType<typeof pluginCopy>>;
let ralph: Awaited<ReturnType<typeof ralphCopy>>;
let page: OpenedPage;

beforeEach(async () => {
	copy = await pluginCopy();
	ralph = await ralphCopy();
	page = await openPage(
		{
			plugins: [copy.dir, ralph.dir, TEST_MODEL_PROVIDER],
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
		await ralph?.remove();
	}
});

it("lists a Ralph run in the Threads tab, read through Ralph's own state", async () => {
	const { server, browser } = page;
	const pi = await server.host.root(
		async (ctx) => (await ctx.get(Workspace, { workspace: PI_WORKSPACE })).info.value.workspace,
		context,
	);
	// The agent writes a completed loop into its own folder's `.ralph` history, then answers.
	await testModelProvider(
		server,
		{
			workspace: pi,
			by: page.as,
			script: [
				callAnswer("codemode", {
					code: `const here = (await tools.bash({ command: "pwd" })).output.trim(); await tools.bash({ command: "mkdir -p " + here + "/.ralph && printf '%s\\\\n%s\\\\n' '{\\"ts\\":\\"2027-01-01T06:29:05.000Z\\",\\"type\\":{\\"kind\\":\\"loop_started\\",\\"prompt\\":\\"Fix the login redirect\\"}}' '{\\"ts\\":\\"2027-01-01T06:30:10.000Z\\",\\"type\\":{\\"kind\\":\\"loop_completed\\",\\"reason\\":\\"completion_promise\\"}}' > " + here + "/.ralph/history.jsonl" }); return "Seeded.";`,
				}),
				"Seeded.",
			],
		},
		context,
	);
	await page.open(`/w/${pi}?app=pi.coding.app`);
	await browser.settled("[data-projects-new]");
	await browser.click("[data-projects-new]");
	await browser.settled('input[aria-label="Project name"]');
	await browser.type('input[aria-label="Project name"]', "Hermetic Ralph");
	await browser.click('[data-sheet-frame] button[type="submit"]');
	await browser.settled("[data-projects-panel]");
	// Send the work that seeds the history; the answer proves the write happened.
	await browser.type('[data-coding-session] [contenteditable="true"]', "Seed a Ralph run.");
	await browser.enter();
	await browser.wait("document.body.textContent.includes('Seeded.')");
	// The panel's first read predates the write; a reload mounts it again and reads the history.
	await browser.reload();
	await browser.settled("[data-projects-panel]");
	await browser.wait("document.querySelector('[data-projects-group=\"ralph\"]') !== null");
	const section = await browser.text('[data-projects-group="ralph"]');
	assert.match(section, /Ralph runs · 1/);
	assert.match(section, /Fix the login redirect/);
	assert.match(section, /completed/);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});
