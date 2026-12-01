// Real phone setup selection/save/reload and the Header's PWHL game-day pill, using fictional scores.
const fixture = require("../fixtures/pwhl-scoreboard.json");
const path = require("path");
module.exports = async (page, h, app) => {
  const R = {}, ok = (name, value) => { R[name] = !!value; h.log(`${value ? "PASS" : "FAIL"}  ${name}`); };
  await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Sidebar")[0].sendNotification("OPENSKY_SETUP_OPEN"));
  await page.waitForFunction(() => document.querySelectorAll(".osu-code span").length === 6);
  const code = await page.locator(".osu-code span").allTextContents();
  let phone, phoneContext;
  if (app) {
    const opened = app.waitForEvent("window", { timeout: 20000 });
    await app.evaluate(({ BrowserWindow }) => { new BrowserWindow({ width: 390, height: 844, show: true }).loadURL("http://localhost:8091/"); });
    phone = await opened;
  } else {
    phoneContext = await page.context().browser().newContext({ viewport: { width: 390, height: 844 } });
    phone = await phoneContext.newPage();
  }
  try {
    await phone.setViewportSize({ width: 390, height: 844 });
    await phone.goto("http://localhost:8091/");
    await phone.locator(".code-input").fill(code.join(""));
    await phone.waitForSelector("#extras");
    const league = phone.locator("#extras .field").filter({ has: phone.locator(".label", { hasText: /^Sports league$/ }) }).locator("select");
    const team = phone.locator('#extras input[maxlength="5"]');
    ok("PWHL is offered in Extras", await league.locator('option[value="pwhl"]').textContent() === "PWHL");
    await league.selectOption("pwhl");
    ok("PWHL selection explains team codes", await team.getAttribute("placeholder") === "e.g. OTT" && (await phone.locator("#extras").textContent()).includes("OTT (Ottawa)"));
    await team.fill("ott");
    await phone.locator(".bar button").filter({ hasText: /^Save$/ }).click();
    await phone.waitForFunction(() => /Saved/.test(document.querySelector(".bar")?.textContent));
    const saved = await phone.evaluate(async () => (await (await fetch("/api/state")).json()).settings.header.sports);
    ok("Save persists PWHL and an uppercase team code", saved.league === "pwhl" && saved.team === "OTT");
    await phone.reload(); await phone.waitForSelector("#extras");
    ok("PWHL selection survives reload", await league.inputValue() === "pwhl" && await team.inputValue() === "OTT");
    await team.scrollIntoViewIfNeeded();
    await phone.screenshot({ path: path.join(__dirname, "..", "out", "pwhl-extras.png") });
    // The normal app restart applies saved settings; the fixture starts with the same PWHL/OTT selection.
    ok("settings are wired into the Header", await page.evaluate(() => {
      const sports = MM.getModules().withClass("MMM-OpenSky-Header")[0].config.sports;
      return sports.league === "pwhl" && sports.team === "OTT";
    }));
    await league.selectOption("nhl");
    ok("switching leagues restores the usual team guidance", await team.getAttribute("placeholder") === "e.g. NE" && !(await phone.locator("#extras").textContent()).includes("PWHL: OTT"));
  } finally {
    await phone.close();
    if (phoneContext) await phoneContext.close();
    await h.tap(".osu-close");
  }
  // Feed the same response shape that the server-side provider returns, independent of today's real schedule.
  const deliver = async (state) => {
    await page.evaluate(({ fixture, state }) => {
      const header = MM.getModules().withClass("MMM-OpenSky-Header")[0], event = fixture.events[0], c = event.competitions[0];
      event.date = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      c.status.type = { name: state === "post" ? "STATUS_FINAL" : state === "in" ? "STATUS_IN_PROGRESS" : "STATUS_SCHEDULED", state, shortDetail: state === "post" ? "Final" : "" };
      c.competitors[0].score = "2"; c.competitors[1].score = "3"; c.competitors[1].winner = state === "post";
      header.socketNotificationReceived("GAME_RESULT", { ok: true, event });
    }, { fixture, state });
    await h.sleep(200);
  };
  await deliver("pre");
  ok("scheduled PWHL game shows opponent and channel", /Victoire/.test(await page.locator(".hb-game").textContent()) && /TSN/.test(await page.locator(".hb-game").textContent()));
  ok("game pill is visible on screen", await page.locator(".hb-game").evaluate((e) => {
    // Header intentionally ignores pointer events, so hit testing cannot determine its visibility.
    const r = e.getBoundingClientRect();
    for (let node = e; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    }
    return r.width > 0 && r.height > 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && !document.querySelector(".osu-overlay");
  }));
  await h.shot("pwhl-scheduled");
  await deliver("in");
  ok("live PWHL game shows the selected team's score", await page.locator(".hb-game-live").count() === 1 && await page.locator(".hb-game-score.us").textContent() === "3");
  await deliver("post");
  ok("finished PWHL game shows Final and a win", await page.locator(".hb-game-final").textContent() === "Final" && await page.locator(".hb-game-wl").textContent() === "W");
  await h.shot("pwhl-final");
  await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Header")[0].socketNotificationReceived("GAME_RESULT", { ok: true, event: null }));
  await h.sleep(200);
  ok("no game hides the sports pill", await page.locator(".hb-game").count() === 0);
  const failed = Object.entries(R).filter(([, value]) => !value).map(([name]) => name);
  h.log(`SUMMARY: ${failed.length ? "FAILED: " + failed.join("; ") : "ALL CHECKS PASSED"} (${Object.keys(R).length} checks)`);
};
module.exports.writableSettings = true;
module.exports.patchSettings = (s) => {
  s.header = { holidays: "none", birthdaysFromCalendar: false, sports: { league: "pwhl", team: "OTT" } };
  s.setup = { port: 8091 }; s.photos = { enabled: false };
};
