// Only public, static output. No dependency on the web server, its secrets or its database.
import { readFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { extname, join, resolve } from "node:path";
import {
  constellationTime,
  constellationPlace,
  upcomingConstellationDays,
} from "../src/content/constellationDays.js";

const root = fileURLToPath(new URL(".", import.meta.url));
const read = (name) => readFileSync(join(root, name), "utf8").trim();
const data = (name) => JSON.parse(read("content/" + name + ".json"));
const escape = (text) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const icons = data("icons");
const nav = data("navigation");
const talks = data("vortraege");
const pictures = data("bilder");
const layout = read("layout.html");
const signature = read("ui/academy.svg");
const group = "/erfahrungsgruppe/";
const seminar = "/seminare/";
const events = [
  ...data("termine"),
  // Map public fields only. Booking links and payment data stay with Spirit Healing.
  ...upcomingConstellationDays.map(({ date, language }) => ({
    date,
    status: "fixed",
    title: "Aufstellungsarbeit",
    time: constellationTime + " Uhr · " + constellationPlace,
    text:
      "Ein Aufstellungstag mit uns beiden, hauptsächlich auf " +
      (language === "tr" ? "Türkisch" : "Deutsch") +
      ". Wir übersetzen zwischen Türkisch und Deutsch.",
    url: seminar,
    action: "Zum Seminar",
  })),
].sort((a, b) => a.date.localeCompare(b.date));

const pageKeys = readdirSync(join(root, "pages"))
  .filter((name) => name.endsWith(".html"))
  .map((name) => name.slice(0, -5));
const route = (key) => (key === "start" ? "/" : "/" + key + "/");
const slug = /^[a-z0-9-]+$/;
for (const key of pageKeys) if (!slug.test(key)) throw new Error("Ungültiger Seitenname: " + key);
for (const item of events) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(item.date) ||
    new Date(item.date).toISOString().slice(0, 10) !== item.date ||
    !["idea", "fixed"].includes(item.status) ||
    !pageKeys.some((key) => route(key) === item.url)
  ) {
    throw new Error("Termin prüfen: " + item.date);
  }
}
if (new Set(talks.map((t) => t.id)).size !== talks.length) throw new Error("Doppelte Vortrags-ID");
for (const { id, topic, art } of talks) {
  if (
    !slug.test(id) ||
    !["anteile", "bindung", "familie"].includes(topic) ||
    !Object.hasOwn(pictures, art)
  )
    throw new Error("Vortrag prüfen: " + id);
}

function dates(list) {
  const format = new Intl.DateTimeFormat("de-DE", { dateStyle: "full", timeZone: "Europe/Berlin" });
  const rows = list
    .map(
      ({ date, time, status, title, text, url }) =>
        `<div><div class="eyebrow ${status}-text">${status === "fixed" ? "Fester Termin" : "Vorschlag · noch offen"}</div>
  <time datetime="${date}">${format.format(new Date(date))}</time>
  <p><strong>${escape(title)}</strong><br>${escape(time)}</p>
  <p>${escape(text)}</p><a class="link" href="/kalender/#${date}">Kalendereintrag ${icons.cal}</a></div>`,
    )
    .join("");
  return '<div class="dates">' + (rows || "<p>Weitere Termine geben wir hier bekannt.</p>") + "</div>";
}

function lecture(t) {
  return `<article class="lecture"><div class="art ${t.art}" aria-hidden="true"></div>
 <div class="padded"><div class="eyebrow">${escape(t.date)} · ${escape(t.duration)}</div>
 <h2>${escape(t.title)}</h2><p>${escape(t.text)}</p>${t.extra ? "<p>" + escape(t.extra) + "</p>" : ""}
 <a class="link" href="https://spirit-healing.tr/mitglieder">Zum Mitgliederbereich ${icons.out}</a></div></article>`;
}
function archive(selected) {
  return talks
    .map(
      (
        t,
      ) => `<a href="/vortraege/${t.id}/" data-topic="${t.topic}" ${selected === t ? 'aria-current="page"' : ""}>
   <span><small>${escape(t.date)} · ${escape(t.duration)}</small>${escape(t.title)}</span>
   <span class="note">${selected === t ? "Ausgewählt" : "Zum Inhalt"} ${icons.next}</span></a>`,
    )
    .join("");
}

export function build(output, { webp = false } = {}) {
  // Refuse to mix files into an existing website directory.
  mkdirSync(output);
  for (const dir of ["assets", "fonts"]) mkdirSync(join(output, dir));
  function asset(base, ext, bytes) {
    const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
    const dest = `/assets/${base}.${digest}.${ext}`;
    writeFileSync(join(output, dest), bytes);
    return dest;
  }
  const media = {};
  for (const [key, name] of Object.entries(pictures)) {
    if (!slug.test(key) || !/^([\w-]+\/)*[\w-]+\.(png|jpe?g)$/i.test(name))
      throw new Error("Bildpfad prüfen: " + name);
    const src = join(root, "../public", name);
    const optimize = webp && !["yr", "mo", "wk"].includes(key);
    const bytes = optimize
      ? execFileSync(
          "convert",
          [
            src,
            "-auto-orient",
            "-resize",
            key === "logo" ? "260x260>" : "1600x1600>",
            "-strip",
            "-quality",
            "87",
            "webp:-",
          ],
          { maxBuffer: 12_000_000 },
        )
      : readFileSync(src);
    media[key] = asset(key, optimize ? "webp" : extname(name).slice(1), bytes);
  }
  for (const name of [
    "fonts.css",
    "inter-latin.woff2",
    "inter-latin-ext.woff2",
    "playfair-display-latin.woff2",
    "playfair-display-latin-ext.woff2",
    "Inter-OFL.txt",
    "Playfair-Display-OFL.txt",
  ]) {
    writeFileSync(
      join(output, "fonts", name),
      readFileSync(join(root, "../public/rauhnachtskalender/assets/fonts", name)),
    );
  }
  const vars = Object.entries(media)
    .map(([key, url]) => "--" + key + ":url(" + url + ");")
    .join("\n");
  const css = asset("academy", "css", ":root{" + vars + "}\n" + read("ui/style.css"));
  const scripts = {};
  for (const key of ["menu", "lettering", "calendar", "samples", "topics", "schedule"]) {
    scripts[key] = asset(key, "js", read("ui/" + key + ".js"));
  }
  function render(key, talk) {
    const active =
      {
        bindung: "programme",
        anteilearbeit: "programme",
        rauhnaechte: "programme",
        "13-wochen-programm": "programme",
        meditationen: "programme",
        rauhnachtskalender: "kalender",
      }[key] || key;
    const navHtml = Object.entries(nav)
      .map(
        ([id, label]) =>
          `<a href="${route(id)}" ${id === active ? 'aria-current="' + (id === key ? "page" : "true") + '"' : ""}>${escape(label)}</a>`,
      )
      .join("");
    const page = read("pages/" + key + ".html");
    const title = talk ? escape(talk.title) : page.match(/<h1\b[^>]*>(.*?)<\/h1>/s)?.[1];
    const extra =
      {
        start: ["lettering", "schedule"],
        vortraege: ["topics"],
        kalender: ["calendar"],
        rauhnachtskalender: ["samples"],
      }[key] || [];
    const tags = ["menu", ...extra]
      .map((id) => `<script type="module" src="${scripts[id]}"></script>`)
      .join("\n");
    const entry =
      key === "start"
        ? "Spirit Healing Academy · Sabine &amp; Selcan"
        : title + " · Spirit Healing Academy";
    const parts = {
      page,
      title: entry,
      navigation: navHtml,
      signature,
      scripts: tags,
      "group-dates": dates(events.filter((e) => e.url === group)),
      "berlin-dates": dates(events.filter((e) => e.url === seminar)),
      "all-dates": dates(events),
      talk: lecture(talk || talks[0]),
      "talk-list": archive(talk || talks[0]),
      events:
        '<script type="application/json" id="events">' +
        JSON.stringify(events).replaceAll("<", "\\u003c") +
        "</script>",
    };
    const fill = (markup) =>
      markup.replace(/<!-- ([a-z-]+) -->/g, (_, id) => {
        if (id.startsWith("icon-") && Object.hasOwn(icons, id.slice(5))) return icons[id.slice(5)];
        if (!Object.hasOwn(parts, id)) throw new Error("Unbekannter Platzhalter: " + id);
        return id === "page" ? fill(page) : parts[id];
      });
    const html = fill(layout)
      .replaceAll("PAGE_KEY", key)
      .replace("LOGO_URL", media.logo)
      .replace("STYLE_URL", css);
    const dest = join(output, route(key), talk?.id || "");
    mkdirSync(dest, { recursive: true });
    writeFileSync(join(dest, "index.html"), html + "\n");
  }
  for (const key of pageKeys) render(key);
  for (const talk of talks) render("vortraege", talk);
  writeFileSync(join(output, "robots.txt"), "User-agent: *\nAllow: /\n");
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dest = resolve(process.argv.slice(2).find((arg) => arg !== "--webp") || join(root, "build"));
  build(dest, { webp: process.argv.includes("--webp") });
  console.log("Academy · " + (pageKeys.length + talks.length) + " Seiten · " + dest);
}
