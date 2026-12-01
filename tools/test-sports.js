// Server-side league routing and team matching, then the Header's actual game parser.
const fs = require("fs"), path = require("path"), vm = require("vm"), assert = require("node:assert/strict");
const fixture = require("./fixtures/pwhl-scoreboard.json");
const repo = path.join(__dirname, "..");
const moduleResult = { exports: {} };
let payload = structuredClone(fixture), status = 200, requested = [], sent = [], header;
vm.runInNewContext(fs.readFileSync(path.join(repo, "modules/MMM-OpenSky-Header/node_helper.js"), "utf8"), {
  module: moduleResult, global: { root_path: repo }, AbortSignal,
  require(name) {
    if (name === "node_helper") return { create: (value) => value };
    if (name === "path") return path;
    if (/[/\\](weather|secrets)\.js$/.test(name)) return {}; // unrelated weather dependencies
    throw new Error(`Unexpected import: ${name}`);
  },
  fetch: async (url) => { requested.push(url); return { ok: status === 200, status, json: async () => payload }; }
});
vm.runInNewContext(fs.readFileSync(path.join(repo, "modules/MMM-OpenSky-Header/MMM-OpenSky-Header.js"), "utf8"), {
  Module: { register: (_name, value) => { header = value; } }
});
const helper = moduleResult.exports;
helper.sendSocketNotification = (name, value) => sent.push({ name, value });
const get = async (league = "pwhl", team = "OTT") => {
  sent = []; await helper.socketNotificationReceived("GAME_FETCH", { league, team, ymd: "20261206" });
  return sent[0]?.value;
};
let passed = 0, failed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log(`PASS  ${name}`); }
  catch (e) { failed++; console.log(`FAIL  ${name}: ${e.message}`); }
};
(async () => {
  await test("PWHL requests its hockey scoreboard and selects the configured team", async () => {
    const result = await get();
    assert.equal(requested.at(-1), "https://site.api.espn.com/apis/site/v2/sports/hockey/pwhl/scoreboard?dates=20261206");
    assert.equal(result.ok, true); assert.equal(result.event.id, "pwhl-test-game");
    const game = header._parseGame(result.event, "OTT");
    assert.equal(game.us.name, "Charge"); assert.equal(game.them.name, "Victoire");
    assert.equal(game.home, false); assert.equal(game.network, "TSN"); assert.equal(game.state, "pre");
  });
  await test("a team with no game gets no pill", async () => {
    assert.equal((await get("pwhl", "TOR")).event, null);
    payload = { events: [] }; assert.equal((await get()).event, null);
    payload = structuredClone(fixture);
  });
  await test("live and final PWHL scores retain the selected team's score and result", async () => {
    const competition = payload.events[0].competitions[0];
    competition.status.type = { name: "STATUS_IN_PROGRESS", state: "in", shortDetail: "8:30 - 3rd" };
    competition.competitors[0].score = "2"; competition.competitors[1].score = "3";
    let game = header._parseGame((await get()).event, "OTT");
    assert.equal(game.state, "in"); assert.equal(game.us.score, "3"); assert.equal(game.them.score, "2");
    competition.status.type = { name: "STATUS_FINAL", state: "post", shortDetail: "Final" };
    competition.competitors[1].winner = true;
    game = header._parseGame((await get()).event, "OTT");
    assert.equal(game.state, "post"); assert.equal(game.us.winner, true);
  });
  await test("PWHL feed errors return a failure without a misleading score", async () => {
    status = 503;
    const result = await get(); assert.equal(result.ok, false); assert.equal(result.error, "HTTP 503");
    status = 200;
  });
  await test("existing NHL routing is unchanged", async () => {
    await get("nhl", "OTT");
    assert.equal(requested.at(-1), "https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates=20261206");
  });
  await test("unknown leagues still return a useful error listing PWHL", async () => {
    const result = await get("unknown"); assert.equal(result.ok, false); assert.match(result.error, /unknown league.*pwhl/);
  });
  console.log(`SUMMARY pass=${passed} fail=${failed}`);
  process.exitCode = failed ? 1 : 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
