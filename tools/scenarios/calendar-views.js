// Real hourly/native calendar rendering and taps in all four views, with deterministic events around today.
module.exports = async (page, h) => {
  const R = {}, ok = (name, value, info) => { R[name] = !!value; h.log(`${value ? "PASS" : "FAIL"}  ${name}${info ? " — " + JSON.stringify(info) : ""}`); };
  const dates = await page.evaluate(() => {
    const now = new Date(), at = (days, hour = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour).getTime();
    const event = (title, start, end, allDay = false) => ({ title, startDate: String(start), endDate: String(end), fullDayEvent: allDay, calendarName: "Testers", symbol: [] });
    const events = [
      event("Birthday 🎂", at(0), at(1), true),
      event("🏒 Hockey <club>", at(0, 10), at(0, 11)),
      event("Overnight visit", at(-1, 22), at(0, 2)),
      event("Three-day trip", at(-1), at(2), true),
      event("Tomorrow only", at(1, 10), at(1, 11)),
      event("Ended at midnight", at(-1, 18), at(0)),
      ...Array.from({ length: 24 }, (_, i) => event(`Busy day ${i + 1}`, at(0, 12) + i * 60000, at(0, 13) + i * 60000))
    ];
    MM.getModules().withClass("MMM-OpenSky-Timer")[0].sendNotification("CALENDAR_EVENTS", events);
    const week = new Date(at(0)); week.setDate(week.getDate() - (week.getDay() + 6) % 7);
    return { today: at(0), tomorrow: at(1), monday: week.getTime(), totalToday: 28 };
  });
  const calendar = () => page.evaluate(() => {
    const c = document.querySelector(".os-cal-time-view:not([hidden])") || document.querySelector(".CX3.bodice");
    return { mode: c.dataset.mode, start: Number(c.dataset.beginOfCalendar), end: Number(c.dataset.endOfCalendar),
      cells: c.querySelectorAll(".cell, .os-tg-day").length, rows: c.querySelectorAll(".week").length,
      label: document.querySelector(".os-nav-view").textContent, title: c.querySelector(".headerTitle, .os-tg-title").textContent };
  });
  const waitView = async (mode, cells) => {
    await page.waitForFunction(({ mode, cells }) => {
      const c = document.querySelector(".os-cal-time-view:not([hidden])") || document.querySelector(".CX3.bodice");
      return c?.dataset.mode === mode && (cells ? c.querySelectorAll(".cell, .os-tg-day").length === cells : c.querySelectorAll(".cell, .os-tg-day").length >= 28);
    }, { mode, cells });
    await h.sleep(400); // finish layout, title fitting and popup animations before inspecting or tapping
  };
  const waitStart = (start) => page.waitForFunction((start) => Number((document.querySelector(".os-cal-time-view:not([hidden])") || document.querySelector(".CX3.bodice")).dataset.beginOfCalendar) === start, start);
  const addDays = (time, days) => { const d = new Date(time); d.setDate(d.getDate() + days); return d.getTime(); };
  const closePopup = async () => { await h.tap(".event-close-btn"); await h.sleep(100); };
  const checkLayout = async (label) => {
    const fits = await page.evaluate(() => {
      const c = document.querySelector(".os-cal-time-view:not([hidden])") || document.querySelector(".CX3.bodice"), b = c.getBoundingClientRect(), bar = document.querySelector(".os-cal-nav").getBoundingClientRect();
      const title = document.createRange(); title.selectNodeContents(c.querySelector(".headerTitle, .os-tg-title"));
      return b.bottom <= innerHeight + 1 && bar.right <= innerWidth && title.getBoundingClientRect().right < bar.left &&
        [...document.querySelectorAll(".os-cal-nav button")].every((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); });
    });
    ok(`${label}: grid fits and toolbar is visible and tappable`, fits);
    await h.shot(`calendar-view-${label}`);
  };

  await h.tap(".os-page-calendar"); await h.sleep(1500);
  await waitView("month");
  ok("starts in Month", (await calendar()).label === "Month");
  await checkLayout("month");
  await h.tap(".os-nav-view"); await waitView("day", 1);
  let state = await calendar();
  ok("Day is exactly today, with a one-column grid", state.start === dates.today && state.end === dates.tomorrow - 1 && await page.evaluate(() => {
    const cell = document.querySelector(".os-tg-day").getBoundingClientRect(), grid = document.querySelector(".os-tg-body").getBoundingClientRect();
    return Math.abs(cell.width - (grid.width - 78)) < 2 && document.querySelectorAll(".os-tg-date").length === 1;
  }), state);
  ok("day includes spanning events and excludes other days", await page.evaluate(() => {
    const titles = [...document.querySelectorAll(".os-tg-event")].map((e) => e.dataset.title);
    return titles.includes("Birthday 🎂") && !titles.includes("Overnight visit") && document.querySelector(".os-tg-outside")?.textContent === "1 outside hours" && titles.includes("Three-day trip") && !titles.includes("Tomorrow only") && !titles.includes("Ended at midnight");
  }));
  ok("busy day lays out every timed event", await page.locator(".os-tg-timed-event").count() === 25);
  ok("overlapping cards stay inside their day column", await page.evaluate(() => {
    const day = document.querySelector(".os-tg-day").getBoundingClientRect();
    return [...document.querySelectorAll(".os-tg-timed-event")].every((e) => {
      const b = e.getBoundingClientRect(); return b.left >= day.left && b.right <= day.right && b.bottom <= day.bottom;
    });
  }));
  await checkLayout("day");
  await h.tap('.os-tg-all-day-event[data-title="Birthday 🎂"]'); await h.sleep(300);
  ok("day event tap opens emoji title", await page.locator(".event-view-title").textContent() === "Birthday 🎂");
  await closePopup();
  await h.tap(".os-tg-date"); await h.sleep(300);
  ok("day tap lists every event, including outside hours", await page.locator(".day-event-title").count() === dates.totalToday);
  await closePopup();
  await h.tap(".os-nav-next"); await waitStart(dates.tomorrow);
  ok("day arrow advances one day", (await calendar()).start === dates.tomorrow);
  await h.tap(".os-nav-add"); await h.sleep(300);
  const tomorrow = new Date(dates.tomorrow), ymd = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
  ok("Add Event uses the browsed date", await page.locator("#event-start-date").inputValue() === ymd);
  await closePopup();
  await h.tap(".os-nav-prev"); await waitStart(dates.today);
  ok("day previous arrow returns one day", (await calendar()).start === dates.today);
  await h.tap(".os-nav-next"); await waitStart(dates.tomorrow);
  await h.tap(".os-nav-today"); await waitStart(dates.today);
  ok("Today preserves Day view", (await calendar()).label === "Day");

  for (const [label, cells, days] of [["Week", 7, 7], ["2 Weeks", 14, 14]]) {
    await h.tap(".os-nav-view"); await waitView("week", cells);
    state = await calendar();
    ok(`${label}: correct range, Monday first`, state.label === label && state.start === dates.monday && state.end === addDays(dates.monday, days) - 1, state);
    ok(`${label}: other months are not greyed`, await page.evaluate(() => {
      const hourly = document.querySelector(".os-cal-time-view:not([hidden])");
      return [...document.querySelectorAll(hourly ? ".os-tg-day:not(.is-today)" : ".CX3 .cell:not(.today)")].every((c) =>
        getComputedStyle(c).backgroundColor === (hourly ? "rgba(0, 0, 0, 0)" : "rgb(255, 255, 255)"));
    }));
    await checkLayout(label === "Week" ? "week" : "two-weeks");
    await h.tap(".os-nav-next"); await waitStart(addDays(dates.monday, days));
    ok(`${label}: next advances a whole view`, (await calendar()).start === addDays(dates.monday, days));
    await h.tap(".os-nav-prev"); await waitStart(dates.monday);
    ok(`${label}: previous returns a whole view`, (await calendar()).start === dates.monday);
    await h.tap(".os-nav-next"); await waitStart(addDays(dates.monday, days));
    await h.tap(".os-nav-today"); await waitStart(dates.monday);
    ok(`${label}: Today keeps the selected view`, (await calendar()).label === label);
  }
  await h.tap(".os-page-home"); await h.sleep(500);
  await h.tap(".os-page-calendar"); await h.sleep(1500);
  ok("view is retained when returning from Home", (await calendar()).label === "2 Weeks" && (await calendar()).cells === 14);
  await h.tap(".os-nav-next"); await waitStart(addDays(dates.monday, 14));
  await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Timer")[0].sendNotification("OPENSKY_IDLE_RESET"));
  await waitStart(dates.monday);
  ok("idle reset returns to today and keeps two weeks", (await calendar()).label === "2 Weeks");
  await h.tap(".os-page-calendar"); await h.sleep(1000);
  await h.tap(".os-nav-view"); await waitView("month");
  ok("fourth tap wraps back to Month", (await calendar()).label === "Month");

  // Switching away from a browsed month must retain that date, rather than jumping to today.
  await h.tap(".os-nav-next"); await h.sleep(500);
  const focus = await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Calendar")[0].viewDate.getTime());
  await h.tap(".os-nav-view"); await waitView("day", 1);
  ok("view switch retains the browsed date", (await calendar()).start === focus);
  await h.tap(".os-nav-today"); await waitStart(dates.today);
  await h.tap(".os-nav-view"); await waitView("week", 7);
  await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Timer")[0].sendNotification("CX3_SET_CONFIG", { instanceId: "OPENSKY", firstDayOfWeek: 0 }));
  const sunday = new Date(dates.today); sunday.setDate(sunday.getDate() - sunday.getDay());
  await waitStart(sunday.getTime());
  ok("Sunday-first setting is also honoured", (await calendar()).start === sunday.getTime());
  await h.tap(".os-nav-next"); await waitStart(addDays(sunday.getTime(), 7));
  ok("navigation retains Sunday-first setting", (await calendar()).start === addDays(sunday.getTime(), 7));
  const failed = Object.entries(R).filter(([, value]) => !value).map(([name]) => name);
  h.log(`SUMMARY: ${failed.length ? "FAILED: " + failed.join("; ") : "ALL CHECKS PASSED"} (${Object.keys(R).length} checks)`);
};
module.exports.patchSettings = (s) => {
  s.calendar = { sources: [{ name: "Testers", type: "local", color: "blue" }], holidays: "none" };
  s.locale.firstDayOfWeek = 1;
  s.header = { holidays: "none", sports: { team: "" } };
  s.photos = { enabled: false };
};
