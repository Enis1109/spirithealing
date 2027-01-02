import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { build } from "./build.mjs";
import { upcomingConstellationDays } from "../src/content/constellationDays.js";

const temp = mkdtempSync(join(tmpdir(), "academy-"));
after(() => rmSync(temp, { recursive: true, force: true }));
const output = join(temp, "site");
build(output);
const files = readdirSync(output, { recursive: true });
const pages = files.filter((path) => path.endsWith("index.html"));
const read = (path) => readFileSync(join(output, path), "utf8");
const at = (path) => read(join(path, "index.html"));
const events = JSON.parse(
  at("kalender").match(/<script type="application\/json" id="events">(.*?)<\/script>/s)[1],
);
const talks = JSON.parse(readFileSync(new URL("content/vortraege.json", import.meta.url)));

test("Die Ausgabe wird nur in einem neuen Ordner angelegt", () => {
  assert.throws(() => build(output), { code: "EEXIST" });
  assert.throws(() => build(temp), { code: "EEXIST" });
});
test("Jede Seite hat einen eigenen Titel, eine Hauptüberschrift und einen Weg zurück", () => {
  const titles = new Set();
  for (const name of pages) {
    const html = read(name);
    const title = html.match(/<title>(.*?)<\/title>/s)?.[1];
    assert.ok(title && !title.includes("undefined"), name);
    assert.ok(!titles.has(title), name);
    titles.add(title);
    assert.equal(html.match(/<h1\b/g)?.length, 1, name);
    assert.match(html, /<a href="\/" class="brand"/);
    assert.doesNotMatch(
      html,
      /<!-- [a-z-]+ -->|PAGE_KEY|STYLE_URL|LOGO_URL|Offline-Demo|Offline-Vorschau/,
    );
    assert.match(html, /name="robots" content="noindex,nofollow"/);
  }
});
test("Alle internen Seiten, Skripte, Bilder und Schriften sind lokal vorhanden", () => {
  for (const file of pages) {
    const html = read(file);
    for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (url.startsWith("#")) {
        assert.ok(html.includes('id="' + url.slice(1) + '"'));
        continue;
      }
      if (url.startsWith("https:")) {
        assert.equal(new URL(url).origin, "https://spirit-healing.tr");
        continue;
      }
      assert.match(url, /^\/[^/]|^\/$/);
      const [path, hash] = url.split("#");
      assert.ok(existsSync(join(output, path, path.endsWith("/") ? "index.html" : "")), url);
      if (hash) assert.ok(path === "/kalender/" && events.some((e) => e.date === hash), url);
    }
  }
  for (const file of files.filter((f) => f.endsWith(".css"))) {
    for (const [, url] of read(file).matchAll(/url\(([^)]+)\)/g))
      assert.ok(existsSync(join(output, url.startsWith("/") ? "" : "fonts", url)), url);
  }
});
test("Keine zweite Anwendung, keine Buchung und keine geschützten Medien im Paket", () => {
  assert.ok(
    !files.some((path) =>
      /(^|\/)(api|admin|mitglieder|coaching|node_modules|\.git|server\.js|\.env|database|private_program_uploads)(\/|$)|\.(mp4|mp3|pdf|sql|php)$/.test(
        path,
      ),
    ),
  );
  for (const file of pages) {
    const html = read(file);
    assert.match(html, /href="https:\/\/spirit-healing\.tr\/mitglieder"/);
    assert.match(html, /href="https:\/\/spirit-healing\.tr\/coaching"/);
    assert.match(html, /connect-src 'none'/);
    assert.doesNotMatch(
      html,
      /<(?:iframe|form|video|audio|input)\b|stripe\.com|zoom\.us|vimeo\.com|\/api\//i,
    );
  }
  for (const file of files.filter((f) => f.endsWith(".js")))
    assert.doesNotMatch(
      read(file),
      /document\.cookie|fetch\(|localStorage|XMLHttpRequest|sendBeacon|\/api\//,
    );
});
test("Der bestehende Rauhnachtskalender bleibt das Ziel", () => {
  const html = at("rauhnachtskalender");
  assert.match(html, /29,90 €/);
  assert.match(html, /href="https:\/\/spirit-healing\.tr\/rauhnachtskalender"/);
  for (const key of ["yr", "mo", "wk"]) assert.ok(html.includes('data-sample="' + key + '"'));
});
test("Die Termine stimmen mit Startseite und Berliner Daten überein", () => {
  assert.ok(at("").includes(JSON.stringify(events)));
  for (const { date } of upcomingConstellationDays)
    assert.ok(events.some((e) => e.status === "fixed" && e.url === "/seminare/" && e.date === date));
  for (const event of events) {
    assert.ok(at(event.url).includes(event.date), event.title);
    if (event.status === "idea") assert.ok(at(event.url).includes("Vorschlag"));
  }
});
test("Alle Vorträge sind über das Archiv und direkt erreichbar", () => {
  for (const talk of talks) {
    const key = "/vortraege/" + talk.id + "/";
    assert.ok(at("vortraege").includes('href="' + key + '"'));
    assert.ok(at(key).includes(talk.title.replaceAll("&", "&amp;")));
  }
});
test("Der Schriftzug hat Animation, Wiederholung und reduzierte Bewegung", () => {
  const html = at("");
  assert.match(html, /id="replay"/);
  assert.match(html, /class="signature"/);
  assert.match(
    read(files.find((name) => name.startsWith("assets/lettering."))),
    /prefers-reduced-motion: reduce/,
  );
});
