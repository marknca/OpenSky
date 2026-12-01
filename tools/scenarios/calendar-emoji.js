// A title surviving in the DOM does not prove it renders: inspect the actual glyph fonts as well.
// Uses synthetic calendar events, with no external calendar or personal data.
module.exports = async (page, h) => {
  const R = {}, ok = (k, v, info) => { R[k] = !!v; h.log(`${v ? "PASS" : "FAIL"}  ${k}${info ? " — " + JSON.stringify(info) : ""}`); };
  const titles = ["🏒 Hockey <club> & 3 friends", "🎂", "👍🏽", "👨‍👩‍👧‍👦", "🇨🇦", "☀️", "1️⃣"];
  const nextWeek = "🚗 Driving lesson";
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const glyphFonts = async (selector) => {
    const { root } = await cdp.send("DOM.getDocument");
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    if (!nodeId) return [];
    return (await cdp.send("CSS.getPlatformFontsForNode", { nodeId })).fonts;
  };
  const isEmoji = (f) => /Noto Color Emoji|Apple Color Emoji|Segoe UI Emoji/i.test(f.familyName) && f.glyphCount > 0;
  try {
    await page.evaluate(({ titles, nextWeek }) => {
      const today = new Date();
      const events = [...titles, nextWeek].map((title, i) => ({
        title, calendarName: "Testers", symbol: [], fullDayEvent: true,
        startDate: String(new Date(today.getFullYear(), today.getMonth(), today.getDate() + i).getTime()),
        endDate: String(new Date(today.getFullYear(), today.getMonth(), today.getDate() + i + 1).getTime())
      }));
      MM.getModules().withClass("MMM-OpenSky-Timer")[0].sendNotification("CALENDAR_EVENTS", events);
    }, { titles, nextWeek });
    await page.waitForFunction((title) => document.querySelector(".hd-event-title")?.textContent === title, titles[0]);
    await page.evaluate(() => document.fonts.ready);
    for (let i = 0; i < titles.length; i++) {
      const sel = `.hd-day:nth-child(${i + 1}) .hd-event-title`;
      ok(`Home preserves title ${i + 1}`, await page.locator(sel).textContent() === titles[i]);
      const fonts = await glyphFonts(sel);
      ok(`Home renders emoji ${i + 1} with a color font`, fonts.some(isEmoji), fonts);
      if (i === 0) ok("ordinary digits stay in the text font", fonts.filter(isEmoji).reduce((n, f) => n + f.glyphCount, 0) === 1, fonts);
      if (i > 0) ok(`emoji ${i + 1} forms one glyph`, fonts.reduce((n, f) => n + f.glyphCount, 0) === 1, fonts);
    }
    ok("title markup stays plain text", await page.locator(".hd-event-title club").count() === 0);
    ok("Next Week preserves emoji title", await page.locator(".hd-nw-name").textContent() === nextWeek);
    ok("Next Week uses a color emoji font", (await glyphFonts(".hd-nw-name")).some(isEmoji));
    await h.shot("calendar-emoji-home");

    await h.tap(".hd-is-today .hd-day-head");
    await page.waitForSelector(".day-event-title");
    await h.sleep(300); // Let the popup's slide-in finish before tapping its contents.
    ok("day list preserves emoji title", await page.locator(".day-event-title").textContent() === titles[0]);
    ok("day list uses a color emoji font", (await glyphFonts(".day-event-title")).some(isEmoji));
    await h.tap(".day-event-row");
    await h.sleep(300);
    ok("event details preserve emoji title", await page.locator(".event-view-title").textContent() === titles[0]);
    ok("event details use a color emoji font", (await glyphFonts(".event-view-title")).some(isEmoji));
    await h.tap(".event-edit-btn");
    await h.sleep(300);
    ok("edit field preserves emoji title", await page.locator("#event-title").inputValue() === titles[0]);
    ok("edit field inherits emoji fallback", await page.locator("#event-title").evaluate((e) => getComputedStyle(e).fontFamily.includes("Noto Color Emoji")));
    await h.shot("calendar-emoji-editor");
    await h.tap(".event-close-btn");

    await h.tap(".os-page-calendar");
    await h.sleep(1500); // MMM-pages fades modules; DOM content can exist while still hidden.
    await page.waitForFunction((title) => [...document.querySelectorAll(".CX3 .event .title")].some((e) => e.textContent === title), titles[0]);
    // Select through textContent: CX3's data-title contains the HTML-escaped form of the title.
    await page.evaluate((title) => {
      [...document.querySelectorAll(".CX3 .event .title")].find((e) => e.textContent === title).id = "emoji-calendar-title";
    }, titles[0]);
    ok("Calendar uses a color emoji font", (await glyphFonts("#emoji-calendar-title")).some(isEmoji));
    ok("Calendar title markup stays plain text", await page.locator("#emoji-calendar-title club").count() === 0);
    await h.shot("calendar-emoji-month");
    await h.tap("#emoji-calendar-title");
    await page.waitForSelector(".event-view-title");
    ok("Calendar tap round-trips emoji and literal markup", await page.locator(".event-view-title").textContent() === titles[0]);
    await h.tap(".event-close-btn");
  } finally {
    await cdp.detach();
  }
  const failed = Object.entries(R).filter(([, v]) => !v).map(([k]) => k);
  h.log(`SUMMARY: ${failed.length ? "FAILED: " + failed.join("; ") : "ALL CHECKS PASSED"} (${Object.keys(R).length} checks)`);
};

// Only our deterministic test events: no holiday requests or fixture feeds to crowd the titles out of view.
module.exports.patchSettings = (s) => {
  s.calendar = { sources: [{ name: "Testers", type: "local", color: "blue" }], holidays: "none" };
  s.header = { holidays: "none", sports: { team: "" } };
  s.photos = { enabled: false };
};
