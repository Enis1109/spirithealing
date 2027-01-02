import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { replayFunnel, publicEvents, programLiveEvents, berlinDate, eventIsPast, monthCells, eventsOnDay, eventsInMonth } from "../src/content/replayFunnel.js";
import { metadataForPath } from "../src/seo/pageMeta.js";
import { liveTalk, liveTalk2, makeLiveToken, readLiveToken, liveMailSchedule, liveCalendar, liveEmail } from "../server/liveTalkConfig.js";
import { createLiveTalkService, initializeLiveTalk } from "../server/liveTalk.js";

test("calendar uses Berlin day boundaries and lists the two January constellation days", () => {
    assert.equal(berlinDate(new Date("2026-10-06T22:30:00Z")), "2026-10-07");
    const cells = monthCells(2026, 9); assert.equal(cells[3], "2026-10-01"); assert.equal(cells.filter(Boolean).length, 31); assert.equal(cells.length % 7, 0);
    assert.deepEqual(["2027-01-30", "2027-01-31"].map(day =>
        eventsOnDay(day).find(e => e.id === `constellation-${day}`)?.date),
    ["2027-01-30", "2027-01-31"]);
    for (const day of ["2026-12-12", "2026-12-13"]) assert.equal(eventsOnDay(day).some(e => e.id === `constellation-${day}`), false);
    assert.equal(eventsOnDay("2026-10-09").some(e => e.id === "berlin"), false);
    assert.equal(eventsOnDay("2026-10-06")[0].href, "/mitglieder?tab=library&media=vortrag-inneres-drehbuch-2026-10-06");
    assert.equal(eventIsPast(eventsOnDay("2026-10-06")[0], new Date("2026-10-07T10:00Z")), true);
});
test("weekly group appears every Sunday in grid and month list, including after DST changes", () => {
    const october = eventsInMonth("2026-10");
    const groups = october.filter(e => e.id.startsWith("experience-"));
    assert.deepEqual(groups.map(e => e.date), ["2026-10-04", "2026-10-11", "2026-10-18", "2026-10-25"]);
    for (const event of groups) {
        assert.equal(event.time, "19:00–21:30");
        assert.equal(event.href, "/mitglieder?tab=experience");
        assert.ok(eventsOnDay(event.date).some(e => e.id === event.id));
    }
    assert.equal(eventsOnDay("2026-10-12").length, 0);
    assert.equal(new Set(october.map(e => e.id)).size, october.length);
    assert.deepEqual(october.map(e => e.date), october.map(e => e.date).sort());
    assert.deepEqual(eventsInMonth("2026-11").filter(e => e.id.startsWith("experience-")).map(e => e.date), ["2026-11-01", "2026-11-08", "2026-11-15", "2026-11-22", "2026-11-29"]);
});
test("calendar targets and private access routes are known to production SEO router", () => {
    for (const event of publicEvents) assert.equal(metadataForPath(event.href).notFound, false, event.href);
    assert.equal(metadataForPath("/live-vortrag/20-oktober/zugang").noindex, true);
    assert.equal(metadataForPath("/admin/live-vortrag-2").noindex, true);
});
test("open programme conversation phase does not publish an unconfirmed live schedule", () => {
    assert.deepEqual(programLiveEvents, []);
    for (const month of ["2026-11", "2026-12", "2027-01", "2027-02"]) {
        assert.equal(eventsInMonth(month).some(event => event.id.startsWith("program-live-")), false);
    }
    assert.equal(eventsOnDay("2026-11-11").length, 0);
    const phase = publicEvents.find(event => event.id === "onboarding");
    assert.equal(phase.date, "2026-10-21");
    assert.match(phase.title, /Gesprächsphase/);
    assert.doesNotMatch(phase.detail, /Matrix-Gespräche/);
    assert.match(phase.detail, /kostenfrei/);
});
test("workbook and photo exist; approved Vimeo recording uses privacy mode", () => {
    assert.equal(readFileSync(new URL(`../public${replayFunnel.workbook}`, import.meta.url)).subarray(0, 5).toString(), "%PDF-");
    assert.ok(readFileSync(new URL(`../public${replayFunnel.image}`, import.meta.url)).length > 1000);
    assert.equal(replayFunnel.videoUrl, "https://player.vimeo.com/video/1233482544?h=c4a2a93ada&dnt=1");
    const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
    assert.match(app, /location.pathname === "\/"/);
    assert.match(app, /live-vortrag\/aufzeichnung\$\{location.search\}/);
});
test("second event has independent tokens, correct time and reminders", () => {
    const secret = "isolated-testing-secret-with-at-least-32-characters";
    const token = makeLiveToken(5, secret, liveTalk2);
    assert.equal(readLiveToken(token, secret, liveTalk2), 5);
    assert.equal(readLiveToken(token, secret, liveTalk), null);
    assert.equal(readLiveToken(makeLiveToken(5, secret), secret, liveTalk2), null);
    const schedule = liveMailSchedule(new Date("2026-10-07T10:00Z"), liveTalk2);
    assert.equal(schedule.find(job => job.kind === "day").dueAt.toISOString(), "2026-10-19T18:00:00.000Z");
    assert.equal(schedule.find(job => job.kind === "hour").dueAt.toISOString(), "2026-10-20T17:00:00.000Z");
    assert.equal(schedule.find(job => job.kind === "morning").dueAt.toISOString(), "2026-10-20T07:00:00.000Z");
    assert.deepEqual(liveMailSchedule(new Date(liveTalk2.startsAt), liveTalk2), []);
    const url = "https://us06web.zoom.us/j/12345678901?pwd=test";
    const calendar = liveCalendar(url, liveTalk2);
    assert.match(calendar, /DTSTART:20261020T180000Z/); assert.doesNotMatch(calendar, /DTEND|20261006T173000/);
    const mail = liveEmail({ name: "Test", kind: "confirmation", joinUrl: url, meetingId: "12345678901", passcode: "test", manageUrl: "https://example.test", event: liveTalk2 });
    assert.match(mail.subject, /20. Oktober/); assert.match(mail.text, /20 Uhr deutscher Zeit/); assert.doesNotMatch(mail.text, /6. Oktober|60 Minuten/);
});
test("new event initializes disabled and does not expose Zoom credentials", async () => {
    const queries = [];
    const db = { execute: async (sql, args = []) => { queries.push({ sql, args }); return [[{ enabled: 0, join_url: null, passcode: null }]]; } };
    await initializeLiveTalk(db, liveTalk2);
    assert.ok(queries.some(q => q.sql.startsWith("INSERT IGNORE") && q.args[0] === liveTalk2.key));
    const service = createLiveTalkService({ db, event: liveTalk2, secret: "test-secret-with-at-least-thirty-two-characters" });
    const info = await service.publicInfo(new Date("2026-10-07T10:00Z"));
    assert.equal(info.ready, false); assert.equal(info.joinUrl, undefined); assert.equal(info.passcode, undefined);
    await assert.rejects(() => service.register({}, new Date("2026-10-07T10:00Z")), { code: "closed" });
});


test("shows each Raunächte live only on its actual date", () => {
    const ids = ["rauhnaechte-auftakt", "rauhnaechte-zwischenreflexion", "rauhnaechte-abschluss"];
    const dates = ["2026-12-23", "2026-12-30", "2027-01-06"];
    const raunaechte = events => events.filter(event => event.id.startsWith("rauhnaechte"));
    assert.deepEqual(raunaechte(eventsInMonth("2026-12")).map(event => event.id), ids.slice(0, 2));
    assert.deepEqual(raunaechte(eventsInMonth("2027-01")).map(event => event.id), ids.slice(2));
    for (const [index, date] of dates.entries()) {
        const found = raunaechte(eventsOnDay(date));
        assert.deepEqual(found.map(event => event.id), [ids[index]]);
        assert.equal(found[0].time, "19:00");
        assert.equal(found[0].href, "/rauhnaechte#rauhnaechte-buchen");
        assert.match(found[0].detail, /Link erhältst du nach der kostenlosen Anmeldung per E-Mail/);
    }
    assert.equal(raunaechte(eventsOnDay("2026-12-24")).length, 0);
    assert.equal(raunaechte(eventsOnDay("2027-01-05")).length, 0);
});
