const $ = (s, base = document) => base.querySelector(s);
const menu = $("#menu"),
  hamb = $("#hamb");
const toggleMenu = (value) => {
  menu.classList.toggle("open", value);
  hamb.setAttribute("aria-expanded", String(value));
  hamb.setAttribute("aria-label", value ? "Menü schließen" : "Menü öffnen");
  if (value) $("a", menu).focus();
};
hamb.onclick = () => toggleMenu(!menu.classList.contains("open"));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menu.classList.contains("open")) {
    toggleMenu(false);
    hamb.focus();
  }
});
document.addEventListener("click", (e) => {
  if (!menu.contains(e.target) && !hamb.contains(e.target)) toggleMenu(false);
});
document.addEventListener("focusin", (e) => {
  if (!menu.contains(e.target) && !hamb.contains(e.target)) toggleMenu(false);
});
matchMedia("(min-width:1160px)").addEventListener("change", () => toggleMenu(false));

document.documentElement.classList.add("js");
