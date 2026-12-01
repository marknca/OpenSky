/* Day/week hour grid. Layout uses local clock minutes, not elapsed hours, so DST does not shift appointments.
 * Export the pure layout helpers for tests and attach to window in Electron (where module also exists). */
(function () {
  const DEFAULT_HOURS = { startHour: 5, endHour: 24 };
  const HOUR_HEIGHT = 72;
  const MIN_MINUTES = 20; // Give short appointments a readable/tappable label; account for it in overlap layout.

  function hours(value = {}) {
    const startHour = Number.isInteger(value?.startHour) ? value.startHour : DEFAULT_HOURS.startHour;
    const endHour = Number.isInteger(value?.endHour) ? value.endHour : DEFAULT_HOURS.endHour;
    return startHour >= 0 && endHour <= 24 && startHour < endHour ? { startHour, endHour } : { ...DEFAULT_HOURS };
  }

  function days(focus, count, firstDayOfWeek = 0) {
    const start = new Date(focus.getFullYear(), focus.getMonth(), focus.getDate());
    if (count === 7) start.setDate(start.getDate() - (start.getDay() - firstDayOfWeek + 7) % 7);
    return Array.from({ length: count }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }

  function layout(events, day, options) {
    const { startHour, endHour } = hours(options), low = startHour * 60, high = endHour * 60;
    const midnight = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
    const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
    const minute = (time) => {
      if (time <= midnight) return 0;
      if (time >= next) return 1440;
      const d = new Date(time);
      return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
    };
    const allDay = [], outside = [], timed = [];
    for (const event of events) {
      const start = Number(event.startDate), rawEnd = Number(event.endDate);
      if (!Number.isFinite(start)) continue;
      const end = Number.isFinite(rawEnd) && rawEnd > start ? rawEnd : start + 60000;
      if (start >= next || end <= midnight) continue;
      if (event.allDay) { allDay.push(event); continue; }
      const from = minute(start), to = Math.max(from + 1, minute(end));
      if (to <= low || from >= high) { outside.push(event); continue; }
      const visibleStart = Math.max(low, from), visibleEnd = Math.min(high, to);
      const top = Math.min(visibleStart, high - MIN_MINUTES);
      const bottom = Math.min(high, Math.max(visibleEnd, top + MIN_MINUTES));
      timed.push({ event, start: visibleStart, end: visibleEnd, top, bottom,
        continuesBefore: start < new Date(day.getFullYear(), day.getMonth(), day.getDate(), startHour).getTime(),
        continuesAfter: end > new Date(day.getFullYear(), day.getMonth(), day.getDate(), endHour).getTime() });
    }
    timed.sort((a, b) => a.top - b.top || b.bottom - a.bottom || a.event.title.localeCompare(b.event.title));
    // Connected overlap groups share columns. Adjacent appointments can reuse a column.
    let group = [], ends = [], groupEnd = -Infinity;
    const finish = () => { group.forEach((item) => { item.columns = ends.length; }); group = []; ends = []; };
    for (const item of timed) {
      if (item.top >= groupEnd) { finish(); groupEnd = -Infinity; }
      let column = ends.findIndex((end) => end <= item.top);
      if (column === -1) column = ends.length;
      item.column = column;
      ends[column] = item.bottom;
      group.push(item);
      groupEnd = Math.max(groupEnd, item.bottom);
    }
    finish();
    return { allDay, outside, timed };
  }

  function render({ dates, eventsForDay, timeGrid, locale, hour12, onEvent, onDay }) {
    const range = hours(timeGrid), low = range.startHour * 60, high = range.endHour * 60;
    const el = (tag, cls, text) => {
      const node = document.createElement(tag); node.className = cls;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const button = (cls, text, action) => {
      const node = el("button", cls, text); node.type = "button"; node.onclick = action; return node;
    };
    const formatTime = (date, hourOnly = false) => date.toLocaleTimeString(locale, {
      hour: "numeric", ...(!hourOnly || !hour12 ? { minute: "2-digit" } : {}), hour12
    });
    const period = (event) => {
      const a = new Date(event.startDate), b = new Date(event.endDate);
      if (!Number.isFinite(b.getTime())) return formatTime(a);
      if (a.toDateString() === b.toDateString()) return `${formatTime(a)} – ${formatTime(b)}`;
      const part = (d) => `${d.toLocaleDateString(locale, { weekday: "short" })} ${formatTime(d)}`;
      return `${part(a)} – ${part(b)}`;
    };
    const eventButton = (event, allDay) => {
      const node = button(`os-tg-event${allDay ? " os-tg-all-day-event" : " os-tg-timed-event"}`, undefined, (e) => { e.stopPropagation(); onEvent(event); });
      node.dataset.title = event.title;
      if (window.OpenSkyEventColors) node.setAttribute("style", window.OpenSkyEventColors.vars(event));
      const when = allDay ? "All day" : period(event);
      node.title = `${event.title} · ${when}`;
      node.setAttribute("aria-label", `${event.title}, ${when}`);
      node.append(el("span", "os-tg-event-title", event.title));
      if (!allDay) node.append(el("span", "os-tg-event-time", when));
      return node;
    };

    const scroll = el("div", "os-tg-scroll");
    scroll.style.setProperty("--os-tg-days", dates.length);
    scroll.style.setProperty("--os-tg-hour-height", `${HOUR_HEIGHT}px`);
    scroll.setAttribute("aria-label", "Hourly calendar");
    const sticky = el("div", "os-tg-sticky");
    const heads = el("div", "os-tg-days"), allDayRow = el("div", "os-tg-all-day");
    heads.append(el("div", "os-tg-gutter"));
    allDayRow.append(el("div", "os-tg-all-day-label", "All day"));
    const body = el("div", "os-tg-body"), ruler = el("div", "os-tg-ruler");
    body.style.height = `${(range.endHour - range.startHour) * HOUR_HEIGHT}px`;
    for (let hour = range.startHour; hour <= range.endHour; hour++) {
      const date = new Date(dates[0]); date.setHours(hour, 0, 0, 0);
      const label = el("span", "os-tg-hour", formatTime(date, true));
      label.dataset.hour = hour;
      label.style.top = `${(hour - range.startHour) * HOUR_HEIGHT}px`;
      ruler.append(label);
    }
    body.append(ruler);
    dates.forEach((date) => {
      const events = eventsForDay(date.getTime()), placed = layout(events, date, range);
      const today = date.toDateString() === new Date().toDateString();
      const heading = button(`os-tg-date${today ? " is-today" : ""}`, undefined, () => onDay(date.getTime()));
      heading.setAttribute("aria-label", date.toLocaleDateString(locale, { dateStyle: "full" }));
      heading.append(el("span", "os-tg-weekday", date.toLocaleDateString(locale, { weekday: "short" })), el("span", "os-tg-date-number", date.getDate()));
      heads.append(heading);
      const allDayCell = el("div", "os-tg-all-day-cell");
      placed.allDay.forEach((event) => allDayCell.append(eventButton(event, true)));
      if (placed.outside.length) {
        allDayCell.append(button("os-tg-outside", `${placed.outside.length} outside hours`, () => onDay(date.getTime())));
      }
      allDayRow.append(allDayCell);
      const column = el("div", `os-tg-day${today ? " is-today" : ""}`);
      column.dataset.date = date.getTime();
      column.setAttribute("aria-label", date.toLocaleDateString(locale, { dateStyle: "full" }));
      column.onclick = () => onDay(date.getTime());
      placed.timed.forEach((item) => {
        const node = eventButton(item.event, false);
        node.style.top = `${(item.top - low) / (high - low) * 100}%`;
        node.style.height = `${(item.bottom - item.top) / (high - low) * 100}%`;
        node.style.left = `calc(${item.column / item.columns * 100}% + 2px)`;
        node.style.width = `calc(${100 / item.columns}% - 4px)`;
        if (item.bottom - item.top < 40) node.classList.add("is-short");
        if (item.continuesBefore) node.classList.add("continues-before");
        if (item.continuesAfter) node.classList.add("continues-after");
        column.append(node);
      });
      body.append(column);
    });
    sticky.append(heads, allDayRow);
    scroll.append(sticky, body);
    return scroll;
  }

  const api = { hours, days, layout, render };
  if (typeof window !== "undefined") window.OpenSkyTimeGrid = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
