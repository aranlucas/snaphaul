import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, test } from "vitest";
import { z } from "zod";

const run = promisify(execFile);

const Event = z.looseObject({ event: z.string() });

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "outside-"));
});

afterEach(() => rm(folder, { recursive: true }));

/** Run a module the way the skill runs Next.js: with the file preloaded, in a process of its own. */
async function runGuarded(code: string) {
  const { stdout } = await run(process.execPath, ["--input-type=module", "--eval", code], {
    env: {
      NODE_ENV: "test",
      PATH: process.env.PATH,
      NODE_OPTIONS: `--import=${pathToFileURL("test/verify/outside.mts").href}`,
      VERIFY_LOG: join(folder, "log"),
    },
  });

  const log = await readFile(join(folder, "log"), "utf8");

  const events = log
    .trim()
    .split("\n")
    .map((line) => Event.parse(JSON.parse(line)));

  return { stdout, events: events.filter(({ event }) => event !== "armed") };
}

// 192.0.2.1 and .invalid are reserved for examples, so a broken guard reaches nobody.
test.each([
  ["fetch", `await fetch("https://api.invalid/v1").catch(() => console.log("refused"))`],
  [
    "a fetch by address",
    `await fetch("http://192.0.2.1:443/").catch(() => console.log("refused"))`,
  ],
  [
    "node:https",
    `import { get } from "node:https"; get("https://api.invalid/v1").on("error", () => console.log("refused"))`,
  ],
  [
    "a plain socket",
    `import { connect } from "node:net"; connect(443, "api.invalid").on("error", () => console.log("refused"))`,
  ],
])("%s to another machine is refused and logged", async (_client, code) => {
  const { stdout, events } = await runGuarded(code);
  assert.equal(stdout, "refused\n");
  assert.deepEqual(
    events.map(({ event, to }) => [event, to]),
    [["outside", code.includes("192.0.2.1") ? "192.0.2.1:443" : "api.invalid:443"]],
  );
});

test("a request to this machine goes through and is not logged", async () => {
  const server = createServer((_request, response) => response.end("local"));
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = z.object({ port: z.number() }).parse(server.address());

  try {
    const { stdout, events } = await runGuarded(
      `console.log(await (await fetch("http://127.0.0.1:${port}/")).text())`,
    );

    assert.equal(stdout, "local\n");
    assert.deepEqual(events, []);
  } finally {
    server.close();
  }
});

test("the gateway and eBay are answered in the process, and only at their own addresses", async () => {
  const { stdout, events } = await runGuarded(`
    const ask = (url) => fetch(url, { method: "POST", body: JSON.stringify({ messages: [{ content: "optimized Etsy listing" }] }) });
    const { choices } = await (await ask("http://gateway.invalid/v1/chat/completions")).json();
    console.log(JSON.parse(choices[0].message.content).title);
    console.log((await (await fetch("https://api.ebay.com/identity/v1/oauth2/token", { method: "POST" })).json()).access_token);
    console.log((await (await fetch("https://api.ebay.com/buy/browse/v1/item_summary/search?q=jacket")).json()).itemSummaries.length);
    await fetch("https://api.ebay.com/sell/inventory/v1/offer").catch(() => console.log("refused"));
  `);

  assert.equal(stdout, "Blue jacket for Etsy\nstand-in\n7\nrefused\n");
  assert.deepEqual(
    events.map(({ event }) => event),
    ["model", "ebay", "outside"],
  );
});
