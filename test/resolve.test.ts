// The resolve tools on a real worker, with no thread ready: the agent sees an empty list, and a thread that is not
// ready for review is refused rather than archived. (A thread that is ready is a whole turn of the panel, the card and
// the person's answer: `ready.e2e.test.ts`.)
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, Workspace } from "@earendil-works/pi-roam/v1";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { ProjectKind } from "../contract.ts";
import { pluginCopy } from "./plugin-copy.ts";

/** The subagents plugin, so a thread that is not ready is a real one to refuse. */
const SUBAGENTS = fileURLToPath(new URL("../node_modules/@earendil-works/pi-roam/plugins/subagents", import.meta.url));

let t: TestServer;
let h: TestHarness;
let copy: Awaited<ReturnType<typeof pluginCopy>>;
beforeEach(async () => {
	copy = await pluginCopy();
	t = await testServer({ plugins: [copy.dir, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [copy.dir, SUBAGENTS], settings: "agent thing" }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await copy?.remove();
	}
});

/** A step that runs `code`, with the time a model's answer has. */
const script = (code: string) =>
	fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse", timestamp: Date.now() });

it("lists nothing as ready, and refuses a thread that is not ready for review", async () => {
	const principal = await owner(t, context);
	const asOwner = <V>(work: Parameters<typeof t.host.root<V>>[0]) => t.host.root(work, context, { principal });
	await asOwner(async (ctx) => {
		const here = await ctx.get(Workspace, { workspace: h.workspace });
		return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
	});
	h.respond([
		script(
			'const nothing = await tools.benv__projects__project__ready_to_review(); const refused = await tools.benv__projects__project__resolve_ready({ conversations: ["7"] }).then(() => "resolved", String); return { nothing, refused };',
		),
		fauxAssistantMessage([fauxText("Nothing is ready.")], { timestamp: Date.now() }),
	]);
	assert.equal((await h.ask("What is ready for review?", context)).status, "done");
	const answer = h
		.results()
		.map(({ text }) => text)
		.join("\n");
	assert.match(answer, /"threads":\s*\[\]/);
	assert.match(answer, /no thread 7 is ready for review/);
	assert.deepEqual(h.errors, []);
});
