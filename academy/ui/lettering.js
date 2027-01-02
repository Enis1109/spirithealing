const $ = (s, base = document) => base.querySelector(s);
const $$ = (s, base = document) => Array.from(base.querySelectorAll(s));
const motion = matchMedia("(prefers-reduced-motion: reduce)");

const traces = $$(".trace");
const pen = $("#pen"),
  dust = $("#dust"),
  spirit = $(".spirit");
let raf = 0,
  strokes,
  writer = false;
function resetMark() {
  cancelAnimationFrame(raf);
  writer = false;

  traces.forEach((p) => {
    p.removeAttribute("stroke-dasharray");
    p.removeAttribute("stroke-dashoffset");
  });
  pen.setAttribute("visibility", "hidden");
  dust.replaceChildren();
  spirit.removeAttribute("style");
}
function drawMark() {
  resetMark();
  if (motion.matches || document.body.dataset.page !== "start") return;
  let time = 340;
  strokes = traces.map((path, i) => {
    const length = path.getTotalLength();
    let duration = length ** 0.85 * 2.25 + 19;
    if ([2, 14].includes(i)) time += 63;
    if (i === 14) duration *= 0.72;
    const start = time;
    time += duration;
    path.setAttribute("stroke-dasharray", length + 0.5 + " " + (length + 22));
    path.setAttribute("stroke-dashoffset", length + 7);
    return { path, start, duration, length };
  });
  writer = true;
  const stars = [];
  for (let n = 0; n < 66; n++) {
    const star = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    star.setAttribute("r", 0.8 + ((n * 29) % 13) / 11);
    star.setAttribute("opacity", 0);
    dust.append(star);
    const s = strokes[(5 * n + Math.floor(n / 15)) % strokes.length],
      r = ((n * 71) % 65) / 65;
    const point = s.path.getPointAtLength(r * s.length);
    stars.push({
      star,
      x: point.x,
      y: point.y,
      start: s.start + s.duration * r,
      dir: Math.sin(78.4 * n),
    });
  }
  const duration = time + 480;
  const t0 = performance.now();
  function step(ts) {
    const t = Math.max(0, ts - t0);
    if (t >= duration || motion.matches) {
      resetMark();
      return;
    }
    const f = Math.min(1, t / 385);
    spirit.style.opacity = 0.12 + 0.88 * f;
    spirit.style.transform = "translateY(" + (1 - f) * 5 + "px)";
    let hasPen = false;
    for (let s of strokes) {
      const v = (t - s.start) / s.duration;
      if (v < 0) continue;
      if (v >= 1) {
        s.path.setAttribute("stroke-dashoffset", "0");
        continue;
      }
      const k = v - 0.022 * Math.sin(Math.PI * 2 * v);
      s.path.setAttribute("stroke-dashoffset", (s.length + 7) * (1 - k));
      const q = s.path.getPointAtLength(k * s.length);
      pen.setAttribute("transform", "translate(" + q.x + " " + q.y + ")");
      hasPen = true;
    }
    pen.setAttribute("visibility", hasPen ? "visible" : "hidden");
    for (const a of stars) {
      const v = (t - a.start) / 470;
      if (v < 0 || v > 1) {
        a.star.setAttribute("opacity", "0");
        continue;
      }
      a.star.setAttribute("cx", a.x + v * a.dir * 18);
      a.star.setAttribute("cy", a.y - 24 * v * v);
      a.star.setAttribute("opacity", 0.88 * Math.sin(Math.PI * v));
    }
    raf = requestAnimationFrame(step);
  }
  step(t0);
}
$("#replay").addEventListener("click", drawMark);
motion.addEventListener("change", resetMark);
document.addEventListener("visibilitychange", () => {
  if (document.hidden && writer) resetMark();
});

drawMark();
