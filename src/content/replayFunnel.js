// Hosts-only replacement and new thumbnail confirmed in the video task on 6 October.
import { upcomingConstellationDays, constellationTime, constellationPlace, constellationDayPath } from "./constellationDays.js";
import { familyLecture } from "../../shared/familyLecture.js";
export const replayFunnel = Object.freeze({
    path: "/live-vortrag/aufzeichnung", title: "Wer schreibt dein inneres Drehbuch?",
    image: "/images/live-drehbuch-2026-10-06.jpg",
    workbook: "/downloads/Spirit-Healing-Workbook-Eine-neue-Perspektive.pdf",
    videoUrl: "https://player.vimeo.com/video/1233482544?h=c4a2a93ada&dnt=1", nextLivePath: "/live-vortrag/20-oktober", nextLiveStartsAt: "2026-10-20T18:00:00Z",
});
export const berlinDate = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
// Open conversation phase since 21 October. Publish cohort dates only after confirmation.
export const programLiveEvents = [];
export const publicEvents = [
    { id: "july-recording", date: "2026-07-26", title: "Wer entscheidet eigentlich dein Leben?", detail: "Vortrag mit Workbook im kostenlosen Mitgliederbereich", href: "/mitglieder?tab=library&media=vortrag-wer-entscheidet-dein-leben", replay: true },
    { id: "october-recording", date: "2026-10-06", time: "19:30", title: replayFunnel.title, detail: "Vortrag 1 und Workbook im kostenlosen Mitgliederbereich", href: "/mitglieder?tab=library&media=vortrag-inneres-drehbuch-2026-10-06", replay: true },
    ...upcomingConstellationDays.map((day) => ({
        id: `constellation-${day.id}`, date: day.date, ...(constellationTime ? { time: constellationTime } : {}),
        constellationDayId: day.id,
        title: `Aufstellungsarbeit mit Sabine & Selcan · hauptsächlich ${day.language === "tr" ? "Türkisch" : "Deutsch"}`,
        detail: [`Hauptsächlich ${day.language === "tr" ? "Türkisch" : "Deutsch"}; wir übersetzen`, constellationPlace].filter(Boolean).join(" · "),
        href: constellationDayPath(day),
        action: "Termin und Teilnahme ansehen",
    })),
    { id: "second-live", date: "2026-10-20", time: "20:00", title: "Eine Stufe tiefer: Deine inneren Anteile", detail: "Vortrag 2 und Meditation im kostenlosen Mitgliederbereich", href: "/mitglieder?tab=library&media=vortrag-innere-anteile-2026-10-20", replay: true },
    { id: familyLecture.key, date: familyLecture.date, time: "20:00", title: familyLecture.title,
        detail: "Aufzeichnung im kostenlosen Mitgliederbereich", href: "/mitglieder?tab=library&media=familienaufstellung-2026-10-27", replay: true },
    { id: "third-live", date: "2026-11-03", time: "20:00", title: "Bindungsmuster verstehen", detail: "Aufzeichnung im kostenlosen Mitgliederbereich", href: "/mitglieder?tab=library&media=bindungsmuster-2026-11-03", replay: true },
    { id: "november-17-recording", date: "2026-11-17", time: "20:00", title: "Wie bleibe ich bei mir, wenn mir jemand wichtig ist?", detail: "Aufzeichnung im kostenlosen Mitgliederbereich", href: "/mitglieder?tab=library&media=bei-mir-bleiben-vortrag-2026-11-17", replay: true },
    { id: "onboarding", date: "2026-10-21", title: "Gesprächsphase zum 13-Wochen-Programm", detail: "Seit dem 21. Oktober führen wir persönliche Kennenlerngespräche. Jetzt kostenfrei und unverbindlich kennenlernen; der Programmstart wird bekannt gegeben.", href: "/13-wochen-programm#teilnahme", action: "Kostenfreies Kennenlernen ansehen" },
    ...programLiveEvents,
    ...[
        { id: "rauhnaechte-auftakt", date: "2026-12-23", title: "Raunächte · Auftakt", text: "Gemeinsamer Auftakt mit Selcan & Sabine und Vorbereitung der 13 Wünsche." },
        { id: "rauhnaechte-zwischenreflexion", date: "2026-12-30", title: "Raunächte · Zwischenreflexion", text: "Selcan & Sabine begleiten dich in einer gemeinsamen Reflexion der ersten Nächte." },
        { id: "rauhnaechte-abschluss", date: "2027-01-06", title: "Raunächte · Abschluss", text: "Mit Selcan & Sabine öffnest du den 13. Wunsch und findest deine Jahresessenz." },
    ].map(({ text, ...event }) => ({
        ...event,
        time: "19:00",
        detail: text + " Online über Zoom. Den Link erhältst du nach der kostenlosen Anmeldung per E-Mail.",
        href: "/rauhnaechte#rauhnaechte-buchen",
        action: "Kostenlos anmelden",
    })),
];
const weeklyGroupOnDay = day => new Date(`${day}T12:00:00Z`).getUTCDay() === 0 ? [{
    id: `experience-${day}`, date: day, time: "19:00–21:30", title: "Erfahrungsgruppe",
    detail: "Jeden Sonntag · Online über Zoom", href: "/mitglieder?tab=experience", action: "Zur Erfahrungsgruppe",
}] : [];
export const eventsOnDay = day => [...publicEvents.filter(event => event.date <= day && (event.lastDate || event.date) >= day), ...weeklyGroupOnDay(day)];
export const eventsInMonth = month => {
    const [year, monthNumber] = month.split("-").map(Number);
    const days = monthCells(year, monthNumber - 1).filter(Boolean);
    return [...publicEvents.filter(event => event.date <= days.at(-1) && (event.lastDate || event.date) >= days[0]), ...days.flatMap(weeklyGroupOnDay)]
        .sort((a, b) => a.date.localeCompare(b.date));
};
export const eventIsPast = (event, now = new Date()) => (event.lastDate || event.date) < berlinDate(now);
export const monthCells = (year, month) => {
    const offset = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
    const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const cells = Array(offset).fill(null);
    for (let day = 1; day <= count; day++) cells.push(`${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
    while (cells.length % 7) cells.push(null);
    return cells;
};
