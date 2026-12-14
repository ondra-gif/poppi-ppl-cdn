import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const chromium = require("/Users/ondra/Projects/poppi-academy/scripts/node_modules/playwright").chromium;

const root = path.dirname(fileURLToPath(import.meta.url));
const shots = path.join(root, "docs/rev25-screenshots");
const routes = {
  "/checkout/shipping": "fixtures/rev25/checkout-shipping.html",
  "/poppi-ppl-widget-rev25.js": "poppi-ppl-widget-rev25.js",
};

function listen() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const rel = routes[url.pathname];
    if (!rel) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    const type = rel.endsWith(".js")
      ? "text/javascript; charset=utf-8"
      : "text/html; charset=utf-8";
    res.writeHead(200, { "Content-Type": type });
    res.end(fs.readFileSync(path.join(root, rel)));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({ server, port: address.port });
    });
  });
}

async function measure(page) {
  return page.evaluate(() => {
    const label = document.getElementById("box-label");
    const price = document.getElementById("box-price");
    const row = document.getElementById("box-row");
    const ui = document.getElementById("poppi-ppl-ui");
    const labelBox = label.getBoundingClientRect();
    const priceBox = price.getBoundingClientRect();
    return {
      labelWidth: labelBox.width,
      sameRow: Math.abs(labelBox.top - priceBox.top) <= 2,
      oneLine: label.getClientRects().length === 1,
      panelAfterRow: !!(ui && ui.previousElementSibling === row),
      notInsideRow: !ui || !row.contains(ui),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    };
  });
}

test("box option text keeps its width when the pickup panel is inserted", async () => {
  fs.mkdirSync(shots, { recursive: true });
  const { server, port } = await listen();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    for (const width of [1280, 375]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      await page.goto("http://127.0.0.1:" + port + "/checkout/shipping");
      const before = await measure(page);
      await page.addScriptTag({ url: "/poppi-ppl-widget-rev25.js" });
      await page.waitForFunction(() => window.__poppiPplRev === "poppiPplRev25");
      const loaded = await measure(page);
      assert.ok(Math.abs(loaded.labelWidth - before.labelWidth) <= 2, "widget load changed the label at " + width);
      await page.locator("#box-row input").click();
      await page.waitForSelector("#poppi-ppl-ui");
      const after = await measure(page);
      assert.ok(Math.abs(after.labelWidth - before.labelWidth) <= 2, "panel squeezed the label at " + width + " " + before.labelWidth + " -> " + after.labelWidth);
      assert.equal(after.sameRow, before.sameRow, "price left the label row at " + width);
      assert.equal(after.oneLine, before.oneLine, "label wrapped at " + width);
      assert.equal(before.sameRow, true, "fixture does not fit on one line at " + width);
      assert.equal(after.panelAfterRow, true, "panel is not under the box option at " + width);
      assert.equal(after.notInsideRow, true, "panel is inside the flex row at " + width);
      assert.equal(after.overflow, false, "page overflows at " + width);
      await page.screenshot({
        path: path.join(shots, "checkout-shipping-" + width + ".png"),
        fullPage: false,
      });
      await page.close();
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
