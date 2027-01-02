const events = JSON.parse(document.getElementById("events").textContent);
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format();
const next = events.find((item) => item.status === "fixed" && item.date >= today);
if (next) {
  const date = new Date(next.date);
  const label = (options) =>
    new Intl.DateTimeFormat("de-DE", { ...options, timeZone: "Europe/Berlin" }).format(date);
  const band = document.querySelector("#upcoming");
  const tile = band.querySelector("time");
  tile.dateTime = next.date;
  const number = document.createElement("span");
  number.textContent = label({ day: "2-digit" });
  tile.append(number, label({ month: "short" }).replace(".", ""));
  band.querySelector(".eyebrow").textContent =
    label({ weekday: "long" }) + " · " + next.time + " · deutsche Zeit";
  band.querySelector("h2").textContent = next.title;
  band.querySelector("a").href = "/kalender/#" + next.date;
  band.hidden = false;
}
