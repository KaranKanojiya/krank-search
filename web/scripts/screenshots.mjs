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

const shot = async (name, fullPage = false) => {
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: `${OUT}${name}.png`, fullPage });
  console.log(`docs/images/${name}.png`);
};

try {
  await page.goto(`${BASE}/`, { waitUntil: "networkidle0" });
  await shot("search-start");

  await page.goto(`${BASE}/?tab=search&q=${encodeURIComponent("phone 11pro max")}&method=hybrid-minmax-rerank-esci`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".hits", { timeout: WAIT });
  await shot("search-results");

  // "Compare the top 3": needs Ollama with the LLM pulled.
  await page.click(".card-head button");
  await page.waitForSelector(".answer .answer-text, .answer .banner", { timeout: 120_000 });
  await shot("search-answer");

  await page.goto(`${BASE}/?tab=search&q=${encodeURIComponent("running shoes")}&method=hybrid-minmax-rerank-esci`, { waitUntil: "networkidle0" });
  await page.waitForSelector(".facet-row", { timeout: WAIT });
  await page.evaluate(() => [...document.querySelectorAll(".facet-row button")].find((b) => b.textContent === "Nike")?.click());
  await page.waitForSelector(".facet-row button.active", { timeout: WAIT });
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
