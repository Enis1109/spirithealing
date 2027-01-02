const $ = (s, base = document) => base.querySelector(s);
const $$ = (s, base = document) => Array.from(base.querySelectorAll(s));
function pressed(container, key, value) {
  for (const el of $$(container + " button"))
    el.setAttribute("aria-pressed", String(el.dataset[key] === value));
}
const sampleNames = {
  yr: "Jahresübersicht mit Platz für die zwölf Begriffe",
  mo: "Monatsübersicht für Januar mit leeren Tagesfeldern",
  wk: "Wochenansicht mit Reflexionsfragen und leeren Notizfeldern",
};
function sample(key) {
  pressed("#samples", "sample", key);
  $("#paperpreview").setAttribute("aria-label", sampleNames[key] + " vergrößern");
  $$(".sheet").forEach((s) => (s.className = "sheet " + key));
  $("#lightbox .sheet").setAttribute("aria-label", sampleNames[key]);
}
$("#samples").onclick = (e) => {
  const b = e.target.closest("button");
  if (b) sample(b.dataset.sample);
};
const box = $("#lightbox");
$("#paperpreview").onclick = () => box.showModal();
$("#close").onclick = () => box.close();
box.addEventListener("click", (e) => {
  if (e.target === box) box.close();
});

sample("yr");
