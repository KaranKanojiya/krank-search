// Regenerates docs/images/ from a live run of the UI (`make screenshots`).
// Needs OpenSearch, the model server and the search API with the built UI running, and a local Chrome
// (CHROME=/path/to/chrome to override).
import puppeteer from "puppeteer-core";

const BASE = process.env.KR_UI ?? "http://localhost:8080";
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const OUT = new URL("../../docs/images/", import.meta.url).pathname;
const WAIT = 60_000;

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 1280, height: 860, deviceScaleFactor: 1.5 } });
const page = await browser.newPage();
// Light theme for the docs regardless of the machine's setting; search-dark shows the dark one.
await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);

const shot = async (name, fullPage = false) => {
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: `${OUT}${name}.png`, fullPage });
  console.log(`docs/images/${name}.png`);
};

// README hero shots: numbered boxes and labels drawn over the live page.
const annotate = (notes) => page.evaluate((notes) => {
  for (const [i, { sel, label, side = "top", align = "left", pad = 6, fit = false }] of notes.entries()) {
    const el = document.querySelector(sel);
    if (!el) continue;
    // fit: box only the children (for wide flex rows with centred content)
    const rects = fit ? [...el.children].map((c) => c.getBoundingClientRect()) : [el.getBoundingClientRect()];
    const left = Math.min(...rects.map((x) => x.left)), top = Math.min(...rects.map((x) => x.top));
    const r = { left, top, width: Math.max(...rects.map((x) => x.right)) - left, height: Math.max(...rects.map((x) => x.bottom)) - top };
    const box = Object.assign(document.createElement("div"), { className: "annot" });
    Object.assign(box.style, { position: "fixed", left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`,
      height: `${r.height + 2 * pad}px`, border: "2px solid #ffcf4a", borderRadius: "12px", zIndex: 9999, pointerEvents: "none",
      boxShadow: "0 0 0 4px rgba(255, 207, 74, 0.18)" });
    const tag = document.createElement("div");
    tag.innerHTML = `<b style="display:inline-grid;place-items:center;width:18px;height:18px;border-radius:50%;background:#111;color:#ffcf4a;margin-right:6px;font-size:11px">${i + 1}</b>${label}`;
    const at = side === "inside" ? { top: "8px", right: "10px" }
      : { [side === "top" ? "bottom" : "top"]: "calc(100% + 6px)", [align]: "-2px" };
    Object.assign(tag.style, { position: "absolute", ...at, whiteSpace: "nowrap",
      background: "#ffcf4a", color: "#111", font: "600 12px -apple-system, BlinkMacSystemFont, sans-serif", padding: "4px 9px 4px 5px",
      borderRadius: "8px", boxShadow: "0 4px 14px rgba(0,0,0,.35)" });
    box.appendChild(tag);
    document.body.appendChild(box);
  }
}, notes);

try {
  await page.goto(`${BASE}/`, { waitUntil: "networkidle0" });
  await page.mouse.move(200, 600); // lights up the nearest dots in the background
  await new Promise((r) => setTimeout(r, 1200));
  await shot("search-start");
  await page.goto(`${BASE}/?theme=dark`, { waitUntil: "networkidle0" });
  await page.mouse.move(200, 600);
  await new Promise((r) => setTimeout(r, 1200));
  await shot("home-dark");

  await page.goto(`${BASE}/?tab=search&q=${encodeURIComponent("phone 11pro max")}&method=hybrid-minmax-rerank-esci`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".hits", { timeout: WAIT });
  await shot("search-results");

  // "Why #1?": per-step scores for the first result.
  await page.click(".hits .hit");
  await page.waitForSelector(".why");
  await shot("search-why");
  await page.click(".hits .hit");

  // "Compare the top 3", streamed: needs Ollama with the LLM pulled.
  await page.click(".answer-head button");
  await page.waitForSelector(".answer p.muted, .answer .banner", { timeout: 120_000 });
  await shot("search-answer");

  await page.goto(`${BASE}/?tab=search&theme=dark&q=${encodeURIComponent("girly girl shirts")}&method=hybrid-minmax-rerank-esci`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".hits", { timeout: WAIT });
  await shot("search-dark");

  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1.5 });
  await page.goto(`${BASE}/?theme=dark`, { waitUntil: "networkidle0" });
  await page.mouse.move(160, 640);
  await new Promise((r) => setTimeout(r, 1200));
  await annotate([
    { sel: ".stats", label: "Measured on 1,000 labelled test queries (NDCG@10)", fit: true, pad: 12 },
    { sel: ".segmented", label: "6 search methods: BM25 · Vector · Hybrid · + Rerank · + Fine-tuned rerank · LLM (experiment)", side: "bottom" },
    { sel: ".pipe", label: "How a query is ranked: BM25 + vector → min-max blend → cross-encoder rerank → top 10", side: "bottom" },
  ]);
  await shot("readme-home");

  await page.goto(`${BASE}/?tab=search&theme=dark&q=${encodeURIComponent("phone 11pro max")}&method=hybrid-minmax-rerank-esci`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".hits", { timeout: WAIT });
  await page.click(".hits .hit");
  await page.waitForSelector(".why");
  await page.mouse.move(5, 5);
  await new Promise((r) => setTimeout(r, 800));
  await annotate([
    { sel: ".side .score", label: "NDCG@10 vs human labels, and vs plain Hybrid" },
    { sel: ".side .label-strip", label: "Human label of results 1-10", side: "bottom", pad: 4 },
    { sel: ".answer", label: "Local LLM compares the top 3 (streamed)", align: "right" },
    { sel: ".hits .hit .move", label: "Rank change vs Hybrid", side: "bottom", pad: 3 },
    { sel: ".why", label: "Why #1? Score at each step: BM25 → vector → blend → rerank", side: "inside" },
  ]);
  await shot("readme-results");
  await page.setViewport({ width: 1280, height: 860, deviceScaleFactor: 1.5 });

  await page.goto(`${BASE}/?tab=search&q=${encodeURIComponent("running shoes")}&method=hybrid-minmax-rerank-esci`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".side .chips", { timeout: WAIT });
  await page.evaluate(() => [...document.querySelectorAll(".side .chips button")].find((b) => b.textContent === "Nike")?.click());
  await page.waitForSelector(".side button.active", { timeout: WAIT });
  await page.waitForNetworkIdle();
  await shot("search-filter");

  await page.goto(`${BASE}/?tab=search&q=${encodeURIComponent("multitool without knife")}&method=hybrid-minmax-understand`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".hits", { timeout: 120_000 });
  await shot("search-understand");

  await page.goto(`${BASE}/?tab=search&q=${encodeURIComponent("insulated water bottle for hiking")}&method=hybrid-minmax`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".hits", { timeout: WAIT });
  await shot("search-unlabelled");

  await page.goto(`${BASE}/?tab=compare&q=${encodeURIComponent("girly girl shirts")}`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.querySelectorAll(".column .hits").length === 3, { timeout: WAIT });
  await shot("compare");

  await page.goto(`${BASE}/?tab=compare&q=${encodeURIComponent("baldi's")}`, { waitUntil: "networkidle0" });
  await page.waitForFunction(() => document.querySelectorAll(".column .hits, .column p.muted + .summary").length >= 3, { timeout: WAIT });
  await shot("compare-keyword-wins");

  await page.goto(`${BASE}/?tab=evals`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".card table");
  await shot("evals", true);

  await page.goto(`${BASE}/?about=1`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".about");
  await shot("about");
} finally {
  await browser.close();
}
