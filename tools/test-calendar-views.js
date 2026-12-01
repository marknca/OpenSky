// Calendar navigation: keep the focused date across views and handle month ends / daylight saving.
const fs = require("fs"), path = require("path"), vm = require("vm");
process.env.TZ = "America/Toronto";
let definition;
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../modules/MMM-OpenSky-Calendar/MMM-OpenSky-Calendar.js"), "utf8"), {
  Module: { register: (_name, module) => { definition = module; } }, Date
});
let passed = 0, failed = 0;
const ok = (name, value) => { value ? passed++ : failed++; console.log(`${value ? "PASS" : "FAIL"}  ${name}`); };
const make = (year, month, day, viewIndex = 0) => Object.assign({}, definition, {
  config: { instanceId: "OPENSKY" }, viewIndex, viewDate: new Date(year, month - 1, day),
  sendNotification(name, payload) { this.sent = { name, payload }; }
});
const date = (c) => [c.viewDate.getFullYear(), c.viewDate.getMonth() + 1, c.viewDate.getDate()].join("-");

let c = make(2027, 1, 31);
c.move(1);
ok("January 31 advances to February 28, without skipping February", date(c) === "2027-2-28");
c = make(2028, 1, 31); c.move(1);
ok("leap-year month navigation keeps February 29", date(c) === "2028-2-29");
c = make(2026, 12, 31); c.move(1);
ok("month navigation crosses the year", date(c) === "2027-1-31");
c = make(2026, 11, 30);
const views = [];
for (let i = 0; i < 4; i++) { c.cycleView(); views.push([c.sent.payload.mode, c.sent.payload.weeksInView, c.sent.payload.daysInView]); }
ok("cycle visits day, week, two weeks, month and keeps the date", JSON.stringify(views) === '[["day",1,1],["week",1,null],["week",2,null],["month",1,null]]' && date(c) === "2026-11-30");
ok("switching views clears all relative offsets", c.sent.payload.monthIndex === 0 && c.sent.payload.weekIndex === 0 && c.sent.payload.dayIndex === 0);
for (const [view, days] of [[1, 1], [2, 7], [3, 14]]) {
  c = make(2026, 12, 31, view); c.move(1);
  ok(`${days}-day navigation crosses the year`, date(c) === `2027-1-${days}`);
  c.move(-1);
  ok(`${days}-day navigation returns to the original date`, date(c) === "2026-12-31");
}
c = make(2026, 3, 8, 1); c.move(1);
ok("spring daylight saving moves to local midnight", date(c) === "2026-3-9" && c.viewDate.getHours() === 0);
c = make(2026, 11, 1, 1); c.move(1);
ok("fall daylight saving moves to the next day, not 11 PM", date(c) === "2026-11-2" && c.viewDate.getHours() === 0);
c = make(2020, 1, 1, 3);
c.today();
ok("Today keeps the selected two-week view", c.viewIndex === 3 && c.viewDate.getTime() === c.currentDate().getTime() && c.sent.payload.weeksInView === 2);
c.move(1); c.notificationReceived("OPENSKY_IDLE_RESET");
ok("idle reset keeps the view and returns to today", c.viewIndex === 3 && c.viewDate.getTime() === c.currentDate().getTime());
ok("today stays relative so upstream refresh follows midnight", c.sent.payload.referenceDate === null);
let day = new Date(2026, 11, 31);
c.currentDate = () => new Date(day);
c.today(); day = new Date(2027, 0, 1); c.cycleView();
ok("view switching after midnight follows the new date", date(c) === "2027-1-1" && c.sent.payload.referenceDate === null);
c.move(1);
ok("browsing stops following today and pins the selected date", date(c) === "2027-2-1" && c.sent.payload.referenceDate === c.viewDate.getTime());
console.log(`SUMMARY pass=${passed} fail=${failed}`);
process.exitCode = failed ? 1 : 0;
