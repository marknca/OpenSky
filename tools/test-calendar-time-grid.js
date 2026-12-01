// Clock-based layout: dates, visible hours, overlap lanes and overnight/DST boundaries.
const assert = require("node:assert/strict");
const grid = require("../lib/client/calendar-time-grid.js");
process.env.TZ = "America/Toronto";
let passed = 0, failed = 0;
const test = (name, run) => {
  try { run(); passed++; console.log(`PASS  ${name}`); }
  catch (e) { failed++; console.log(`FAIL  ${name}: ${e.message}`); }
};
const day = new Date(2026, 10, 30);
const at = (hour, minute = 0, offset = 0) => new Date(2026, 10, 30 + offset, hour, minute).getTime();
const event = (title, startDate, endDate, allDay = false) => ({ title, startDate, endDate, allDay });
const appointment = (title, startHour, endHour) => event(title, at(startHour), at(endHour));

test("default range includes 5 AM through midnight, including empty days", () => {
  assert.deepEqual(grid.hours(), { startHour: 5, endHour: 24 });
  assert.deepEqual(grid.layout([], day), { allDay: [], outside: [], timed: [] });
});
test("custom range and malformed settings", () => {
  assert.deepEqual(grid.hours({ startHour: 0, endHour: 24 }), { startHour: 0, endHour: 24 });
  assert.deepEqual(grid.hours({ startHour: 6, endHour: 22 }), { startHour: 6, endHour: 22 });
  for (const value of [null, "bad", { startHour: -1 }, { endHour: 25 }, { startHour: 22, endHour: 6 }, { startHour: 5, endHour: 5 }]) {
    assert.deepEqual(grid.hours(value), { startHour: 5, endHour: 24 });
  }
});
test("day and week dates follow the configured first day across month boundaries", () => {
  assert.deepEqual(grid.days(day, 1), [day]);
  const monday = grid.days(day, 7, 1), sunday = grid.days(day, 7, 0);
  assert.equal(monday[0].getTime(), at(0));
  assert.equal(monday[6].getTime(), at(0, 0, 6));
  assert.equal(sunday[0].getTime(), at(0, 0, -1));
  assert.equal(sunday[6].getTime(), at(0, 0, 5));
});
test("appointments use actual clock minutes and duration", () => {
  const [item] = grid.layout([event("Class", at(10, 30), at(11, 15))], day).timed;
  assert.equal(item.top, 630); assert.equal(item.bottom, 675);
  assert.equal(item.column, 0); assert.equal(item.columns, 1);
});
test("overlaps share lanes; adjacent appointments reuse a lane", () => {
  const items = grid.layout([appointment("A", 9, 10), event("B", at(9, 30), at(10, 30)), appointment("C", 10, 11), appointment("D", 11, 12)], day).timed;
  assert.deepEqual(items.map((i) => [i.event.title, i.column, i.columns]), [["A", 0, 2], ["B", 1, 2], ["C", 0, 2], ["D", 0, 1]]);
});
test("nested overlaps do not cover each other", () => {
  const items = grid.layout([appointment("A", 9, 12), appointment("B", 9, 11), appointment("C", 10, 11)], day).timed;
  assert.deepEqual(items.map((i) => [i.column, i.columns]), [[0, 3], [1, 3], [2, 3]]);
});
test("short events reserve readable height and separate visually overlapping cards", () => {
  const items = grid.layout([event("A", at(9), at(9, 5)), event("B", at(9, 10), at(9, 15)), event("C", at(9, 30), at(9, 35))], day).timed;
  assert.deepEqual(items.map((i) => [i.bottom - i.top, i.column, i.columns]), [[20, 0, 2], [20, 1, 2], [20, 0, 1]]);
});
test("all-day and out-of-hours appointments stay accessible separately", () => {
  const result = grid.layout([event("Birthday 🎂", at(0), at(24), true), appointment("Early", 3, 4), appointment("Visible", 9, 10)], day);
  assert.equal(result.allDay[0].title, "Birthday 🎂");
  assert.equal(result.outside[0].title, "Early");
  assert.equal(result.timed[0].event.title, "Visible");
});
test("events crossing visible bounds are clipped, with continuation markers", () => {
  const items = grid.layout([event("Early", at(4, 30), at(5, 30)), event("Late", at(23, 30), at(1, 0, 1))], day).timed;
  assert.deepEqual(items.map((i) => [i.top, i.bottom, i.continuesBefore, i.continuesAfter]), [[300, 330, true, false], [1410, 1440, false, true]]);
  const last = grid.layout([event("Last minute", at(23, 59), at(24))], day).timed[0];
  assert.equal(last.bottom, 1440); assert.equal(last.top, 1420);
});
test("an overnight event is split at local midnight, without adding an extra day", () => {
  const night = event("Overnight", at(23), at(6, 0, 1));
  assert.deepEqual(grid.layout([night], day).timed.map((i) => [i.top, i.bottom]), [[1380, 1440]]);
  assert.deepEqual(grid.layout([night], new Date(at(0, 0, 1))).timed.map((i) => [i.top, i.bottom]), [[300, 360]]);
  assert.equal(grid.layout([appointment("Ends at midnight", 23, 24)], new Date(at(24))).timed.length, 0);
  assert.equal(grid.layout([event("Tomorrow", at(0, 0, 1), at(1, 0, 1))], day).timed.length, 0);
});
test("custom hours exclude events exactly at either boundary", () => {
  const result = grid.layout([appointment("Before", 5, 6), appointment("After", 22, 23), appointment("Inside", 6, 22)], day, { startHour: 6, endHour: 22 });
  assert.deepEqual(result.outside.map((e) => e.title), ["Before", "After"]);
  assert.deepEqual(result.timed.map((i) => [i.top, i.bottom]), [[360, 1320]]);
});
test("invalid starts are skipped; missing or zero duration still has a visible card", () => {
  const result = grid.layout([event("Invalid", NaN, NaN), event("Missing end", at(9), undefined), event("Zero", at(10), at(10))], day);
  assert.equal(result.timed.length, 2);
  assert.ok(result.timed.every((i) => i.bottom - i.top === 20));
});
test("DST spring/fall days retain clock positions and local date boundaries", () => {
  for (const date of [new Date(2026, 2, 8), new Date(2026, 10, 1)]) {
    const start = new Date(date); start.setHours(9);
    const end = new Date(date); end.setHours(10);
    const next = new Date(date); next.setDate(next.getDate() + 1);
    const items = grid.layout([event("Class", start.getTime(), end.getTime()), event("All day", date.getTime(), next.getTime(), true)], date);
    assert.deepEqual(items.timed.map((i) => [i.top, i.bottom]), [[540, 600]]);
    assert.equal(items.allDay.length, 1);
    const days = grid.days(date, 7, 0);
    assert.equal(days[1].getTime(), next.getTime());
  }
});
console.log(`SUMMARY pass=${passed} fail=${failed}`);
process.exitCode = failed ? 1 : 0;
