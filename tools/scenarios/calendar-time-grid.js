// Exercise the visible hourly calendar with fictional events; no personal calendar needed.
module.exports = async (page, h) => {
  const R = {}, ok = (name, value, detail) => { R[name] = !!value; h.log(`${value ? "PASS" : "FAIL"}  ${name}${detail ? " — " + JSON.stringify(detail) : ""}`); };
  const dates = await page.evaluate(() => {
    const now = new Date(), at = (days, hour = 0, minute = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour, minute).getTime();
    const event = (title, start, end, allDay = false, color = "blue") => ({ title, startDate: String(start), endDate: String(end), fullDayEvent: allDay, calendarName: "Testers", colorName: color, symbol: [] });
    const events = [
      event("Birthday 🎂", at(0), at(1), true),
      event("Weekend away", at(-1), at(2), true, "green"),
      event("Early train", at(0, 3), at(0, 4)),
      event("Sunrise walk", at(0, 4, 30), at(0, 5, 30)),
      event("🏒 Practice <club>", at(0, 9), at(0, 10)),
      event("Music lesson", at(0, 9, 30), at(0, 10, 30), false, "green"),
      event("Coffee", at(0, 10, 30), at(0, 11), false, "orange"),
      event("Overnight trip", at(0, 23), at(1, 6), false, "purple")
    ];
    MM.getModules().withClass("MMM-OpenSky-Timer")[0].sendNotification("CALENDAR_EVENTS", events);
    return { today: at(0), tomorrow: at(1) };
  });
  const eventSelector = (title) => `.os-cal-time-view .os-tg-event[data-title=${JSON.stringify(title)}]`;
  const scrollTo = async (top) => { await page.locator(".os-tg-scroll").evaluate((e, y) => { e.scrollTop = y; }, top); await h.sleep(100); };
  const close = async () => { await h.tap(".event-close-btn"); await h.sleep(100); };
  const geometry = () => page.evaluate(() => {
    const rect = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; };
    const day = rect(document.querySelector(".os-tg-day")), cards = {};
    document.querySelectorAll(".os-tg-timed-event").forEach((e) => { cards[e.dataset.title] = rect(e); });
    return { day, cards };
  });
  await h.tap(".os-page-calendar"); await h.sleep(1200);
  await h.tap(".os-nav-view");
  await page.waitForSelector(".os-cal-time-view:not([hidden]) .os-tg-day");
  await h.sleep(200);
  ok("Day has every hour from 5 AM to midnight", await page.locator(".os-tg-hour").evaluateAll((es) =>
    es.length === 20 && es.every((e, i) => Number(e.dataset.hour) === i + 5) && /5/.test(es[0].textContent) && /12/.test(es.at(-1).textContent)));
  ok("empty hours have grid lines at a fixed spacing", await page.evaluate(() => {
    const labels = [...document.querySelectorAll(".os-tg-hour")], day = document.querySelector(".os-tg-day");
    return labels.every((e, i) => i === 0 || Math.abs(e.getBoundingClientRect().y - labels[i - 1].getBoundingClientRect().y - 72) < 1) &&
      getComputedStyle(day).backgroundImage.includes("repeating-linear-gradient") && Math.abs(day.getBoundingClientRect().height - 19 * 72) < 2;
  }));
  ok("all-day events have a separate row", await page.locator(".os-tg-all-day-event").count() === 2 && await page.locator(".os-tg-timed-event").count() === 5);
  let g = await geometry(), practice = g.cards["🏒 Practice <club>"], lesson = g.cards["Music lesson"], coffee = g.cards.Coffee;
  ok("start times and duration determine position and height", Math.abs(practice.y - g.day.y - 4 * 72) < 2 && Math.abs(practice.height - 72) < 2 && Math.abs(coffee.y - g.day.y - 5.5 * 72) < 2 && Math.abs(coffee.height - 36) < 2, g);
  ok("overlaps sit side by side; adjacent events regain full width", practice.right <= lesson.x && coffee.width > practice.width * 1.9);
  ok("events crossing the visible bounds have continuation markers", await page.locator(eventSelector("Sunrise walk") + ".continues-before").count() === 1 && await page.locator(eventSelector("Overnight trip") + ".continues-after").count() === 1);
  ok("event colors and literal emoji titles survive the new renderer", await page.locator(eventSelector("🏒 Practice <club>")).evaluate((e) =>
    e.textContent.includes("🏒 Practice <club>") && !e.querySelector("club") && getComputedStyle(e).borderLeftColor === "rgb(46, 139, 214)"));
  await h.shot("calendar-hour-grid-day");
  await h.tap(eventSelector("🏒 Practice <club>")); await h.sleep(150);
  ok("timed event tap opens the original title", await page.locator(".event-view-title").textContent() === "🏒 Practice <club>");
  await close();
  await h.tap(".os-tg-outside"); await h.sleep(150);
  ok("outside-hours shortcut opens all events including the early train", await page.locator(".day-event-title").count() === 8 && (await page.locator(".day-event-title").allTextContents()).includes("Early train"));
  await close();
  const before = await h.box(".os-tg-sticky");
  await scrollTo(10000);
  const after = await h.box(".os-tg-sticky"), midnight = await h.box('.os-tg-hour[data-hour="24"]'), scroll = await h.box(".os-tg-scroll");
  ok("date and all-day row remain pinned while scrolling to midnight", Math.abs(after.y - before.y) < 1 && midnight.y >= after.y + after.height && midnight.y + midnight.height < scroll.y + scroll.height);
  await h.shot("calendar-hour-grid-midnight");
  await h.tap(eventSelector("Overnight trip")); await h.sleep(150);
  ok("late events remain tappable after scrolling", await page.locator(".event-view-title").textContent() === "Overnight trip");
  await close();
  await scrollTo(400);
  await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Timer")[0].sendNotification("CX3_DOM_UPDATED", {}));
  await h.sleep(250);
  ok("refresh keeps the scroll position", await page.locator(".os-tg-scroll").evaluate((e) => e.scrollTop === 400));
  await h.tap(".os-nav-next"); await h.sleep(300); await scrollTo(0);
  ok("overnight event continues on the next day at 5 AM", await page.locator(eventSelector("Overnight trip")).evaluate((e) =>
    e.classList.contains("continues-before") && Math.abs(e.getBoundingClientRect().y - e.parentElement.getBoundingClientRect().y) < 2 && Math.abs(e.getBoundingClientRect().height - 72) < 2));
  await h.tap(".os-nav-next"); await h.sleep(300);
  ok("a day with no events still shows the entire hourly grid", await page.locator(".os-tg-event").count() === 0 && await page.locator(".os-tg-hour").count() === 20);
  await h.shot("calendar-hour-grid-empty");
  await h.tap(".os-nav-today"); await h.tap(".os-nav-view"); await h.sleep(350);
  ok("Week shows seven aligned day columns and all empty hours", await page.locator(".os-tg-day").count() === 7 && await page.locator(".os-tg-hour").count() === 20 && await page.locator(".os-tg-day").evaluateAll((es) => {
    const boxes = es.map((e) => e.getBoundingClientRect());
    return boxes.every((r) => r.y === boxes[0].y && r.height === boxes[0].height);
  }));
  await scrollTo(3 * 72); await h.shot("calendar-hour-grid-week");
  ok("Week event tap works after scrolling", await page.locator(eventSelector("🏒 Practice <club>")).evaluate((e) => {
    const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }));
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 1280, height: 720 }); await h.sleep(250);
  ok("hourly view scales to a 720p screen with a usable toolbar", await page.evaluate(() => {
    const host = document.querySelector(".os-cal-time-view").getBoundingClientRect();
    return host.left >= 0 && host.right <= innerWidth && host.bottom <= innerHeight &&
      [...document.querySelectorAll(".os-cal-nav button")].every((e) => {
        const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
  }));
  await h.shot("calendar-hour-grid-week-720p");
  if (viewport) { await page.setViewportSize(viewport); await h.sleep(250); }
  await page.evaluate(() => {
    const c = MM.getModules().withClass("MMM-OpenSky-Calendar")[0];
    c.config.timeGrid = { startHour: 6, endHour: 22 }; config.timeFormat = 24; c.renderTimeGrid();
  });
  ok("custom hours and 24-hour labels are honoured", await page.locator(".os-tg-hour").evaluateAll((es) => es.length === 17 && es[0].textContent === "06:00" && es.at(-1).textContent === "22:00"));
  await h.tap(".os-nav-view"); await h.sleep(400);
  ok("2 Weeks uses the summary grid without an hourly overlay", await page.evaluate(() => {
    const host = document.querySelector(".os-cal-time-view");
    return getComputedStyle(host).display === "none" && !document.body.classList.contains("os-calendar-time-active") && getComputedStyle(document.querySelector(".MMM-CalendarExt3")).display !== "none";
  }));
  await h.tap(".os-nav-view"); await h.sleep(400);
  ok("Month retains its summary grid", await page.locator(".CX3.bodice").getAttribute("data-mode") === "month" && await page.locator(".os-cal-time-view").isHidden());
  const failed = Object.entries(R).filter(([, value]) => !value).map(([name]) => name);
  h.log(`SUMMARY: ${failed.length ? "FAILED: " + failed.join("; ") : "ALL CHECKS PASSED"} (${Object.keys(R).length} checks)`);
};
module.exports.patchSettings = require("./calendar-views.js").patchSettings;
