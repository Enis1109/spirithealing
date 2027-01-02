// Dates are Berlin calendar days. Month math uses UTC to avoid a client time-zone offset.
const find = (selector) => document.querySelector(selector);
const events = JSON.parse(find("#events").textContent);
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format();
const label = (day, options) =>
  new Intl.DateTimeFormat("de-DE", { ...options, timeZone: "UTC" }).format(new Date(day));
const fullDate = (date) => label(date, { dateStyle: "full" });
const tag = (e) => (e.status === "fixed" ? "Fester Termin" : "Vorschlag");
const iso = (value) => value.toISOString().slice(0, 10);
const pad = (number) => String(number).padStart(2, "0");
let filter = "all",
  selected,
  month;
function node(tagName, className = "", text = "") {
  const el = document.createElement(tagName);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}
function matching() {
  return events.filter((e) => e.date.startsWith(month) && (filter === "all" || e.status === filter));
}
function chooseDate(date, focus = false) {
  selected = date;
  month = selected.slice(0, 7);
  render();
  if (focus) find("#days [aria-pressed=true]").focus({ preventScroll: true });
}
function changeMonth(delta) {
  const date = new Date(month + "-01");
  date.setUTCMonth(date.getUTCMonth() + delta);
  month = iso(date).slice(0, 7);
  chooseDate(matching()[0]?.date || month + "-01");
}
function init() {
  const hash = location.hash.slice(1);
  const first = events.find((e) => e.date >= today && e.status === "fixed");
  filter = "all";
  chooseDate(events.some((e) => e.date === hash) ? hash : first?.date || today);
}
function render() {
  const list = matching();
  const first = month + "-01";
  const offset = (new Date(first).getUTCDay() + 6) % 7;
  const end = new Date(first);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  find("#month").textContent = label(first, { month: "long", year: "numeric" });
  for (const b of document.querySelectorAll("#filters button"))
    b.setAttribute("aria-pressed", String(filter === b.dataset.filter));
  const grid = find("#days");
  grid.replaceChildren();
  for (let i = 0; i < offset; i++) grid.append(node("span"));
  for (let i = 1; i <= end.getUTCDate(); i++) {
    const date = month + "-" + pad(i);
    const dayEvents = list.filter((e) => e.date === date);
    const kind = dayEvents.some((e) => e.status === "fixed") ? "fixed" : dayEvents[0]?.status;
    const button = node("button", kind, String(i));
    button.setAttribute(
      "aria-label",
      [fullDate(date), ...dayEvents.map((e) => tag(e) + ", " + e.title)].join(", "),
    );
    button.setAttribute("aria-pressed", String(date === selected));
    button.dataset.date = date;
    if (date === today) button.setAttribute("aria-current", "date");
    if (kind) button.append(node("i", kind === "idea" ? "proposal" : ""));
    button.onclick = () => chooseDate(date, true);
    grid.append(button);
  }
  const dayEvents = list.filter((e) => e.date === selected);
  const details = find("#event");
  details.replaceChildren();
  if (!dayEvents.length) {
    const empty = node("div", "event");
    empty.append(
      node("h2", "subhead", fullDate(selected)),
      node("p", "", "Für diesen Tag ist in dieser Auswahl kein Termin eingetragen."),
    );
    details.append(empty);
  }
  for (const e of dayEvents) {
    const card = node("article", "event " + e.status);
    const link = node("a", "link", e.action + " →");
    link.href = e.url;
    card.append(
      node("div", "eyebrow", tag(e)),
      node("h2", "subhead", fullDate(selected)),
      node("h3", "", e.title),
      node("strong", "", e.time),
      node("p", "", e.text),
      link,
    );
    details.append(card);
  }
  find("#agendaTitle").textContent = "Im " + label(first, { month: "long", year: "numeric" });
  const agenda = find("#agenda");
  agenda.replaceChildren();
  if (!list.length)
    agenda.append(node("p", "", "Für diesen Monat gibt es in dieser Auswahl noch keine Termine."));
  for (const e of list) {
    const row = node("button");
    row.setAttribute("aria-pressed", String(e.date === selected));
    const time = node("time", "", label(e.date, { day: "numeric", month: "short" }));
    time.dateTime = e.date;
    const text = node("span", "description", e.title);
    text.append(node("span", "note", e.time));
    const arrow = node("span", "i", "→");
    arrow.setAttribute("aria-hidden", "true");
    row.append(time, text, node("small", e.status + "-text", tag(e)), arrow);
    row.onclick = () => {
      chooseDate(e.date);
      const target = find(innerWidth > 780 ? ".calbase" : ".calright");
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start" });
    };
    agenda.append(row);
  }
}
find("#prev").onclick = () => changeMonth(-1);
find("#next").onclick = () => changeMonth(1);
find("#today").onclick = () => {
  filter = "all";
  chooseDate(today);
};
for (const button of document.querySelectorAll("#filters button")) {
  button.onclick = () => {
    filter = button.dataset.filter;
    chooseDate(matching()[0]?.date || month + "-01");
  };
}
addEventListener("hashchange", init);
init();
