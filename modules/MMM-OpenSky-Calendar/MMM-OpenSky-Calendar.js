/* MMM-OpenSky-Calendar — the Calendar page's own parts, next to MMM-CalendarExt3 ("CX3"):
 * - toolbar: [+ Add Event] (only with an event editor) [Month / Day / Week / 2 Weeks] [‹] [Today] [›]
 * - taps: an event → CALENDAR_EVENT_CLICKED, empty space in a day → CALENDAR_DAY_CLICKED {date, events}
 *   (the event editor shows them)
 * - two-line event names where a day has room (window.OpenSkyFit.cx3All after every redraw)
 * - Today / idle reset returns to the current date, keeping the selected view
 * Event colors come from window.OpenSkyEventColors through CX3's eventTransformer (set in config.js).
 */
Module.register("MMM-OpenSky-Calendar", {
  defaults: {
    instanceId: "OPENSKY",
    canAddEvents: false,
    eventColors: null
  },

  getStyles() { return ["MMM-OpenSky-Calendar.css"]; },
  getScripts() { return ["modules/opensky-lib/client/opensky-client.js"]; },

  calendarViews: [
    { label: "Month", period: "month", mode: "month", days: 0, weeks: 1, lines: 3 },
    { label: "Day", period: "day", mode: "day", days: 1, weeks: 1, lines: 22 },
    { label: "Week", period: "week", mode: "week", days: 7, weeks: 1, lines: 20 },
    { label: "2 Weeks", period: "two weeks", mode: "week", days: 14, weeks: 2, lines: 10 }
  ],

  start() {
    this.viewIndex = 0;
    this.viewDate = this.currentDate();
    this.followToday = true;
    // One delegated listener survives every CX3 redraw (month change, refresh)
    this.onTap = (e) => {
      if (!e.target.closest || !e.target.closest(".CX3") || e.target.closest(".module.hidden")) return;
      const eventEl = e.target.closest(".event");
      if (eventEl) {
        e.stopPropagation();
        const ev = this.eventFromElement(eventEl);
        if (ev) this.sendNotification("CALENDAR_EVENT_CLICKED", ev);
        return;
      }
      // Empty space in a day: CX3 draws events in a week-wide layer over the cells, so find the cell under the finger
      const cell = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.classList && el.classList.contains("cell") && el.dataset.date);
      if (!cell) return;
      e.stopPropagation();
      const day = Number(cell.dataset.date);
      this.sendNotification("CALENDAR_DAY_CLICKED", { date: day, events: this.eventsForDay(day) });
    };
    document.addEventListener("click", this.onTap, true);
    // Re-fit event names after every CX3 redraw
    const refit = () => { clearTimeout(this.fitTimer); this.fitTimer = setTimeout(() => window.OpenSkyFit && window.OpenSkyFit.cx3All(), 150); };
    new MutationObserver((muts) => {
      if (muts.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches(".CX3, .week, .event") || n.querySelector?.(".week"))))) refit();
    }).observe(document.body, { childList: true, subtree: true });
    this.refit = refit;
  },

  notificationReceived(n) {
    if (n === "DOM_OBJECTS_CREATED" && window.OpenSkyEventColors) window.OpenSkyEventColors.configure(this.config.eventColors);
    else if (n === "PAGE_CHANGED" && this.refit) this.refit();   // sizes are only measurable while visible
    else if (n === "OPENSKY_IDLE_RESET") this.today();
  },

  getDom() {
    const bar = document.createElement("div");
    bar.className = "os-cal-nav";
    const button = (cls, html, onTap, label) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `os-nav-btn ${cls}`;
      b.innerHTML = html;
      b.setAttribute("aria-label", label);
      b.onclick = onTap;
      bar.appendChild(b);
    };
    if (this.config.canAddEvents) button("os-nav-add", `${this.svg("M12 5v14M5 12h14")}<span class="os-nav-text">Add Event</span>`, () => this.sendNotification("CALENDAR_ADD_EVENT", { date: this.followToday ? this.currentDate() : new Date(this.viewDate) }), "Add event");
    button("os-nav-view", `<span class="os-nav-text"></span>`, () => this.cycleView(), "Change calendar view");
    button("os-nav-prev", this.svg("M15 5l-7 7 7 7"), () => this.move(-1), "Previous month");
    button("os-nav-today", `<span class="os-nav-text">Today</span>`, () => this.today(), "Today");
    button("os-nav-next", this.svg("M9 5l7 7-7 7"), () => this.move(1), "Next month");
    this.navBar = bar;
    this.updateToolbar();
    return bar;
  },

  currentDate() {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  },

  updateToolbar() {
    if (!this.navBar) return;
    const view = this.calendarViews[this.viewIndex], next = this.calendarViews[(this.viewIndex + 1) % this.calendarViews.length];
    const toggle = this.navBar.querySelector(".os-nav-view");
    toggle.querySelector(".os-nav-text").textContent = view.label;
    toggle.setAttribute("aria-label", `Calendar view: ${view.label}. Switch to ${next.label}`);
    toggle.title = `Switch to ${next.label}`;
    this.navBar.querySelector(".os-nav-prev").setAttribute("aria-label", `Previous ${view.period}`);
    this.navBar.querySelector(".os-nav-next").setAttribute("aria-label", `Next ${view.period}`);
  },

  applyView() {
    const view = this.calendarViews[this.viewIndex];
    if (this.followToday) this.viewDate = this.currentDate();
    this.updateToolbar();
    this.sendNotification("CX3_SET_CONFIG", {
      instanceId: this.config.instanceId,
      mode: view.mode, weeksInView: view.weeks, daysInView: view.mode === "day" ? 1 : null,
      // Browsing anchors the date; null follows today on upstream's periodic redraw after midnight.
      // Clear all upstream relative offsets when switching modes.
      referenceDate: this.followToday ? null : this.viewDate.getTime(), monthIndex: 0, weekIndex: 0, dayIndex: 0,
      maxEventLines: view.lines,
      headerTitleOptions: view.mode === "month" ? { month: "long", year: "numeric" }
        : view.mode === "day" ? { weekday: "long", month: "long", day: "numeric", year: "numeric" }
          : { month: "short", day: "numeric", year: "numeric" }
    });
  },

  cycleView() {
    this.viewIndex = (this.viewIndex + 1) % this.calendarViews.length;
    this.applyView();
  },

  move(dir) {
    const view = this.calendarViews[this.viewIndex];
    if (this.followToday) this.viewDate = this.currentDate();
    this.followToday = false;
    if (view.mode === "month") {
      // Clamp Jan 31 → Feb 28/29 instead of letting Date overflow into March.
      const day = this.viewDate.getDate();
      this.viewDate.setDate(1);
      this.viewDate.setMonth(this.viewDate.getMonth() + dir);
      const last = new Date(this.viewDate.getFullYear(), this.viewDate.getMonth() + 1, 0).getDate();
      this.viewDate.setDate(Math.min(day, last));
    } else {
      // Calendar arithmetic, not milliseconds: navigating across daylight saving still lands at midnight.
      this.viewDate.setDate(this.viewDate.getDate() + dir * view.days);
    }
    this.applyView();
  },

  today() {
    this.followToday = true;
    this.viewDate = this.currentDate();
    this.applyView();
  },

  // CX3 keeps the event on the element's data attributes (dates are epoch milliseconds as strings). Title, place and
  // notes were made safe for HTML by config.js (eventTransformer): turn them back into the real text.
  eventFromElement(el) {
    const d = el.dataset;
    const text = (v) => (typeof v === "string" ? v.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))) : v);
    const start = Number(d.startDate), end = Number(d.endDate);
    if (!d.title || !Number.isFinite(start)) return null;
    return this.normalize({ title: text(d.title), calendarName: d.calendarName, startDate: start, endDate: Number.isFinite(end) ? end : start,
      fullDayEvent: d.fullDayEvent === "true", location: text(d.location), description: text(d.description), color: d.color });
  },

  normalize(ev) {
    const clean = (v) => (v && v !== "undefined" && v !== "false" ? String(v) : "");
    return { title: String(ev.title || "").trim(), calendarName: ev.calendarName || "", startDate: Number(ev.startDate), endDate: Number(ev.endDate),
      allDay: ev.fullDayEvent === true || ev.fullDayEvent === "true", location: clean(ev.location), description: clean(ev.description), color: ev.color || "" };
  },

  // Every event (from CX3's pool, i.e. every calendar) that touches the given day
  eventsForDay(dayStart) {
    const dayEnd = new Date(dayStart); dayEnd.setDate(dayEnd.getDate() + 1);
    const cx3 = MM.getModules().withClass("MMM-CalendarExt3")[0];
    const pool = cx3 && cx3.eventPool ? [...cx3.eventPool.values()].flat() : [];
    const seen = new Set();
    return pool.map((ev) => this.normalize(ev))
      .filter((ev) => { const end = ev.endDate > ev.startDate ? ev.endDate : ev.startDate + 1; return ev.startDate < dayEnd.getTime() && end > dayStart; })
      .filter((ev) => { const k = `${ev.title}|${ev.startDate}|${ev.calendarName}`; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => (b.allDay - a.allDay) || (a.startDate - b.startDate));
  },

  svg(d) {
    return `<svg class="os-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  }
});
