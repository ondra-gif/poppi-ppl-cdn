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
const shots = path.join(root, "docs/rev27-screenshots");
const routes = {
  "/checkout/payment": "fixtures/rev27/checkout-payment.html",
  "/poppi-ppl-widget-rev27.js": "poppi-ppl-widget-rev27.js",
};

const POINT = {
  code: "KM123",
  name: "AlzaBox OC Letňany",
  street: "Veselská 663",
  city: "Praha",
  zip: "19000",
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
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

test("collapsed Wix shipping summary shows the pickup panel under the preview", async () => {
  fs.mkdirSync(shots, { recursive: true });
  const { server, port } = await listen();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const pages = [];
  try {
    async function open(search, width) {
      const page = await browser.newPage({ viewport: { width: width || 1280, height: 800 } });
      pages.push(page);
      await page.addInitScript(() => {
        class PoppiPplStub extends HTMLElement {
          open() {
            this.__poppiReady = true;
          }
          close() {}
        }
        if (!customElements.get("ppl-access-point-widget")) {
          customElements.define("ppl-access-point-widget", PoppiPplStub);
        }
      });
      await page.route("**/_functions/pplHandoff", (route) =>
        route.fulfill({
          contentType: "application/json",
          body: JSON.stringify({ ok: true, id: "h1" }),
        }),
      );
      await page.goto("http://127.0.0.1:" + port + "/checkout/payment" + (search || ""));
      return page;
    }

    async function load(page) {
      await page.addScriptTag({ url: "/poppi-ppl-widget-rev27.js" });
      await page.waitForFunction(() => window.__poppiPplRev === "poppiPplRev27");
    }

    function placement(page) {
      return page.evaluate(() => {
        const ui = document.getElementById("poppi-ppl-ui");
        const preview = document.querySelector('[data-hook="DeliveryOptionPreview__root"]');
        const row = document.querySelector('[data-hook="DeliveryOptionPreview__container"]');
        const step = document.querySelector('[data-hook="DeliveryMethodStep.root"]');
        return {
          underPreview: !!(ui && preview && ui.previousElementSibling === preview),
          outsideRow: !!(ui && row && !row.contains(ui)),
          insideStep: !!(ui && step && step.contains(ui)),
        };
      });
    }

    const empty = await open("");
    await load(empty);
    await empty.waitForSelector("#poppi-ppl-ui");
    const where = await placement(empty);
    assert.equal(where.underPreview, true);
    assert.equal(where.outsideRow, true);
    assert.equal(where.insideStep, true);
    assert.match(await empty.locator("#poppi-ppl-open").innerText(), /Vybrat výdejní místo/);
    await empty.locator("#pay").click();
    const blocked = await empty.evaluate(() => {
      const err = document.getElementById("poppi-ppl-err");
      return {
        text: err && err.style.display !== "none" ? err.textContent : "",
        continued: document.body.getAttribute("data-continued"),
      };
    });
    assert.match(blocked.text, /Nejdřív vyberte výdejní box na mapě/);
    assert.equal(blocked.continued, null);

    const paid = await open("");
    await paid.evaluate((point) => {
      sessionStorage.setItem("poppiPplAccessPoint", JSON.stringify(point));
      sessionStorage.setItem("poppiPplHandoffOk", "|" + point.code);
    }, POINT);
    await load(paid);
    await paid.waitForFunction(() => /uloženo/.test((document.getElementById("poppi-ppl-summary") || {}).textContent || ""));
    const savedWhere = await placement(paid);
    assert.equal(savedWhere.underPreview, true);
    assert.match(
      await paid.locator("#poppi-ppl-summary").innerText(),
      /Výdejní místo: AlzaBox OC Letňany, Veselská 663, Praha – uloženo/,
    );
    assert.match(await paid.locator("#poppi-ppl-open").innerText(), /^Změnit$/);
    await paid.locator("#pay").click();
    assert.equal(await paid.evaluate(() => document.body.getAttribute("data-continued")), "1");

    const address = await open("?carrier=address");
    await load(address);
    assert.equal(await address.locator("#poppi-ppl-ui").count(), 0);
    await address.locator("#pay").click();
    const addressResult = await address.evaluate(() => ({
      continued: document.body.getAttribute("data-continued"),
      error: (document.getElementById("poppi-ppl-err") || {}).textContent || "",
    }));
    assert.equal(addressResult.continued, "1");
    assert.equal(addressResult.error, "");

    for (const width of [1280, 375]) {
      const shot = await open("", width);
      await load(shot);
      await shot.waitForSelector("#poppi-ppl-ui");
      const overflow = await shot.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      );
      assert.equal(overflow, false, "overflow at " + width);
      await shot.screenshot({ path: path.join(shots, "checkout-payment-" + width + ".png") });

      const savedShot = await open("", width);
      await savedShot.evaluate((point) => {
        sessionStorage.setItem("poppiPplAccessPoint", JSON.stringify(point));
        sessionStorage.setItem("poppiPplHandoffOk", "|" + point.code);
      }, POINT);
      await load(savedShot);
      await savedShot.waitForFunction(() => /uloženo/.test((document.getElementById("poppi-ppl-summary") || {}).textContent || ""));
      await savedShot.screenshot({ path: path.join(shots, "checkout-payment-saved-" + width + ".png") });
    }

    const widget = fs.readFileSync(path.join(root, "poppi-ppl-widget-rev27.js"), "utf8");
    assert.equal(widget.includes("zdarma"), false);
    assert.equal(widget.includes('data-hook="DeliveryMethodStep.root"'), true);
    assert.equal(widget.includes("DeliveryOptionPreview__deliveryOptionTitle"), true);
  } finally {
    for (const page of pages) await page.close().catch(() => {});
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
