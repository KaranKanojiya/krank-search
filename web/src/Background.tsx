import { useEffect, useRef } from "react";

const WORDS = ["nike", "iphone", "lego", "shirt", "bottle", "crocs", "airpods", "case", "boots", "camera", "dvd", "hoodie", "mug", "charger", "backpack", "disney"];

/** "Product space": drifting dots; the nearest ones link to the cursor, like a vector search finding neighbours. */
export default function Background({ active }: { active: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || !active) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = devicePixelRatio || 1;
    let w = 0, h = 0, frame = 0, raf = 0, rgb = "11,122,117";
    const mouse = { x: -1e4, y: -1e4 };
    const resize = () => {
      w = c.width = innerWidth * dpr; h = c.height = innerHeight * dpr;
      c.style.width = `${innerWidth}px`; c.style.height = `${innerHeight}px`;
    };
    const readColour = () => {
      const hex = getComputedStyle(document.documentElement).getPropertyValue("--brand").trim().replace("#", "");
      if (hex.length === 6) rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",");
    };
    resize(); readColour();
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const dots = Array.from({ length: Math.round(Math.min(130, (innerWidth * innerHeight) / 11000)) }, (_, i) => ({
      x: rnd(0, w), y: rnd(0, h), vx: rnd(-0.18, 0.18) * dpr, vy: rnd(-0.18, 0.18) * dpr,
      word: i < WORDS.length ? WORDS[i] : null,
    }));
    // No links over the search bar, cards or buttons: they would cross what you are reading.
    const onMove = (e: PointerEvent) => {
      const busy = e.target instanceof Element && e.target.closest(".hero, .card, button, a, input, .pipe, .home-intro h1, .stats");
      mouse.x = busy ? -1e4 : e.clientX * dpr;
      mouse.y = busy ? -1e4 : e.clientY * dpr;
    };
    const onLeave = () => { mouse.x = mouse.y = -1e4; };

    const draw = () => {
      if (++frame % 60 === 0) readColour();
      ctx.clearRect(0, 0, w, h);
      const reach = 170 * dpr;
      for (const d of dots) {
        if (!still) { d.x += d.vx; d.y += d.vy; }
        if (d.x < 0 || d.x > w) d.vx *= -1;
        if (d.y < 0 || d.y > h) d.vy *= -1;
      }
      const near = dots.map((d) => ({ d, dist: Math.hypot(d.x - mouse.x, d.y - mouse.y) }))
        .filter((n) => n.dist < reach).sort((a, b) => a.dist - b.dist).slice(0, 10);
      const lit = new Set(near.map((n) => n.d));
      ctx.lineWidth = 1.2 * dpr;
      for (const { d, dist } of near) {
        ctx.strokeStyle = `rgba(${rgb},${0.55 * (1 - dist / reach)})`;
        ctx.beginPath(); ctx.moveTo(mouse.x, mouse.y); ctx.lineTo(d.x, d.y); ctx.stroke();
      }
      ctx.font = `${11 * dpr}px -apple-system, BlinkMacSystemFont, sans-serif`;
      for (const d of dots) {
        const on = lit.has(d);
        ctx.fillStyle = `rgba(${rgb},${on ? 0.9 : 0.28})`;
        ctx.beginPath(); ctx.arc(d.x, d.y, (on ? 3 : 1.8) * dpr, 0, 7); ctx.fill();
        if (d.word) {
          ctx.fillStyle = `rgba(${rgb},${on ? 0.9 : 0.22})`;
          ctx.fillText(d.word, d.x + 6 * dpr, d.y + 4 * dpr);
        }
      }
      if (near.length) { ctx.fillStyle = `rgba(${rgb},1)`; ctx.beginPath(); ctx.arc(mouse.x, mouse.y, 4 * dpr, 0, 7); ctx.fill(); }
      if (!still) raf = requestAnimationFrame(draw);
    };
    const redraw = () => { if (still) draw(); };
    addEventListener("resize", resize);
    addEventListener("pointermove", onMove);
    addEventListener("pointermove", redraw);
    document.addEventListener("pointerleave", onLeave);
    draw();
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener("resize", resize);
      removeEventListener("pointermove", onMove);
      removeEventListener("pointermove", redraw);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, [active]);

  return <canvas ref={canvas} className={active ? "space" : "space off"} aria-hidden />;
}
