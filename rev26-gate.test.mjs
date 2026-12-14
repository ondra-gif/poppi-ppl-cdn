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
const shots = path.join(root, "docs/rev26-screenshots");
const routes = {
  "/checkout/shipping": "fixtures/rev26/checkout-shipping.html",
  "/checkout/payment": "fixtures/rev26/checkout-payment.html",
  "/checkout/contact": "fixtures/rev26/checkout-contact.html",
  "/cart": "fixtures/rev26/cart.html",
  "/poppi-ppl-widget-rev26.js": "poppi-ppl-widget-rev26.js",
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

async function errorText(page) {
  return page.evaluate(() => {
    const err = document.getElementById("poppi-ppl-err");
    if (!err || err.style.display === "none") return "";
    return (err.textContent || "").replace(/\s+/g, " ").trim();
  });
}

async function continued(page) {
  return page.evaluate(() => document.body.getAttribute("data-continued"));
}

const POINT = {
  code: "KM123",
  name: "AlzaBox OC Letňany",
  street: "Veselská 663",
  city: "Praha",
  zip: "19000",
};

test("rev26 clears a stale gate message and waits for a saved box", async () => {
  fs.mkdirSync(shots, { recursive: true });
  const { server, port } = await listen();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const pages = [];
  try {
    async function open(pathname, handoff) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      pages.push(page);
      let release = () => {};
      const hung = new Promise((resolve) => {
        release = resolve;
      });
      page._releaseHandoff = release;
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
      await page.route("**/_functions/pplHandoff", async (route) => {
        if (handoff === "hang") {
          await hung;
          try {
            await route.fulfill({
              contentType: "application/json",
              body: JSON.stringify({ ok: true, id: "late" }),
            });
          } catch (e) {}
          return;
        }
        const ok = handoff === "ok";
        await route.fulfill({
          contentType: "application/json",
          body: JSON.stringify(ok ? { ok: true, id: "h1" } : { ok: false }),
        });
      });
      await page.goto("http://127.0.0.1:" + port + pathname);
      return page;
    }

    async function load(page) {
      await page.addScriptTag({ url: "/poppi-ppl-widget-rev26.js" });
      await page.waitForFunction(() => window.__poppiPplRev === "poppiPplRev26");
    }

    async function seedBox(page, ack) {
      await page.evaluate(
        ({ point, ack }) => {
          sessionStorage.setItem("poppiPplAccessPoint", JSON.stringify(point));
          if (ack) sessionStorage.setItem("poppiPplHandoffOk", "|" + point.code);
          const box = document.querySelector("#box-row input");
          const address = document.querySelector("#address-row input");
          if (box) box.checked = true;
          if (address) address.checked = false;
        },
        { point: POINT, ack },
      );
    }

    const saving = await open("/checkout/shipping", "hang");
    await seedBox(saving, false);
    await load(saving);
    await saving.locator("#next").click();
    assert.match(await errorText(saving), /Ukládám výběr výdejního místa/);
    assert.equal(await continued(saving), null);

    const saved = await open("/checkout/shipping", "ok");
    await seedBox(saved, false);
    await load(saved);
    await saved.waitForFunction(() => {
      const sum = document.getElementById("poppi-ppl-summary");
      return sum && /uloženo/.test(sum.textContent || "");
    });
    await saved.locator("#next").click();
    assert.equal(await continued(saved), "1");
    assert.equal(await errorText(saved), "");
    assert.match(await saved.locator("#poppi-ppl-summary").innerText(), /Vybráno: AlzaBox OC Letňany, Veselská 663, Praha – uloženo/);

    const failed = await open("/checkout/shipping", "fail");
    await seedBox(failed, false);
    await load(failed);
    await failed.waitForSelector("#poppi-ppl-retry");
    assert.match(await errorText(failed), /Výběr výdejního místa se nepodařilo uložit/);
    assert.match(await errorText(failed), /Zkusit znovu/);
    await failed.locator("#next").click();
    assert.equal(await continued(failed), null);

    const stale = await open("/checkout/shipping", "ok");
    await load(stale);
    const before = await stale.locator("#box-label").evaluate((el) => el.getBoundingClientRect().width);
    await stale.locator("#box-row input").click();
    await stale.waitForSelector("#poppi-ppl-ui");
    const after = await stale.locator("#box-label").evaluate((el) => el.getBoundingClientRect().width);
    assert.ok(Math.abs(after - before) <= 2, "panel squeezed the box label");
    const placed = await stale.evaluate(() => {
      const ui = document.getElementById("poppi-ppl-ui");
      const row = document.getElementById("box-row");
      return ui.previousElementSibling === row && !row.contains(ui);
    });
    assert.equal(placed, true);
    await stale.locator("#next").click();
    assert.match(await errorText(stale), /Nejdřív vyberte výdejní box na mapě/);
    assert.equal(await continued(stale), null);
    await stale.locator("#address-row input").click();
    await stale.waitForFunction(() => {
      const err = document.getElementById("poppi-ppl-err");
      return !err || err.style.display === "none";
    });
    await stale.locator("#next").click();
    assert.equal(await continued(stale), "1");
    await stale.evaluate(() => document.body.removeAttribute("data-continued"));
    await stale.locator("#box-row input").click();
    await stale.waitForSelector("#poppiPplWidget");
    await stale.evaluate((point) => {
      document.getElementById("poppiPplWidget").dispatchEvent(
        new CustomEvent("ppl-accesspointwidget-select", { detail: point }),
      );
    }, POINT);
    await stale.waitForFunction(() => {
      const sum = document.getElementById("poppi-ppl-summary");
      const err = document.getElementById("poppi-ppl-err");
      const gate = err && err.style.display !== "none" && /Nejdřív/.test(err.textContent || "");
      return sum && /uloženo/.test(sum.textContent || "") && !gate;
    });

    const emptyPay = await open("/checkout/payment", "fail");
    await load(emptyPay);
    await emptyPay.waitForSelector("#poppi-ppl-ui");
    const underSummary = await emptyPay.evaluate(() => {
      const ui = document.getElementById("poppi-ppl-ui");
      return ui && ui.previousElementSibling && ui.previousElementSibling.id === "ship-summary";
    });
    assert.equal(underSummary, true);
    assert.match(await emptyPay.locator("#poppi-ppl-open").innerText(), /Vybrat výdejní místo/);
    await emptyPay.locator("#pay").click();
    assert.match(await errorText(emptyPay), /Nejdřív vyberte výdejní box na mapě/);
    assert.equal(await continued(emptyPay), null);

    const paid = await open("/checkout/payment", "ok");
    await paid.evaluate((point) => {
      sessionStorage.setItem("poppiPplAccessPoint", JSON.stringify(point));
      sessionStorage.setItem("poppiPplHandoffOk", "|" + point.code);
    }, POINT);
    await load(paid);
    await paid.waitForSelector("#poppi-ppl-ui");
    const confirmation = await paid.locator("#poppi-ppl-summary").innerText();
    assert.match(confirmation, /Výdejní místo: AlzaBox OC Letňany, Veselská 663, Praha – uloženo/);
    assert.match(await paid.locator("#poppi-ppl-open").innerText(), /^Změnit$/);
    await paid.locator("#pay").click();
    assert.equal(await continued(paid), "1");

    const contact = await open("/checkout/contact", "fail");
    await load(contact);
    await contact.locator("#next").click();
    assert.equal(await continued(contact), "1");
    assert.equal(await errorText(contact), "");

    const cart = await open("/cart", "ok");
    await load(cart);
    await cart.waitForSelector("#poppi-ppl-choice-address");
    await cart.locator("#pokladna").click();
    assert.match(await errorText(cart), /Zvolte, jak chcete doručit/);
    assert.equal(await continued(cart), null);
    await cart.locator("#poppi-ppl-choice-address").click();
    await cart.waitForFunction(() => {
      const err = document.getElementById("poppi-ppl-err");
      return !err || err.style.display === "none";
    });

    for (const width of [1280, 375]) {
      const ship = await open("/checkout/shipping", "ok");
      await ship.setViewportSize({ width, height: 800 });
      await load(ship);
      const labelBefore = await ship.locator("#box-label").evaluate((el) => el.getBoundingClientRect().width);
      await ship.locator("#box-row input").click();
      await ship.waitForSelector("#poppi-ppl-ui");
      const labelAfter = await ship.locator("#box-label").evaluate((el) => el.getBoundingClientRect().width);
      assert.ok(Math.abs(labelAfter - labelBefore) <= 2);
      const overflow = await ship.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
      assert.equal(overflow, false);
      await ship.screenshot({ path: path.join(shots, "checkout-shipping-" + width + ".png") });

      const pay = await open("/checkout/payment", "ok");
      await pay.setViewportSize({ width, height: 800 });
      await pay.evaluate((point) => {
        sessionStorage.setItem("poppiPplAccessPoint", JSON.stringify(point));
        sessionStorage.setItem("poppiPplHandoffOk", "|" + point.code);
      }, POINT);
      await load(pay);
      await pay.waitForFunction(() => /uloženo/.test((document.getElementById("poppi-ppl-summary") || {}).textContent || ""));
      const payOverflow = await pay.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
      assert.equal(payOverflow, false);
      await pay.screenshot({ path: path.join(shots, "checkout-payment-" + width + ".png") });
    }

    const widget = fs.readFileSync(path.join(root, "poppi-ppl-widget-rev26.js"), "utf8");
    assert.equal(widget.includes("zdarma"), false);
    assert.equal(widget.includes("kód uložen na server"), false);
  } finally {
    for (const page of pages) {
      if (page._releaseHandoff) page._releaseHandoff();
      await page.close().catch(() => {});
    }
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
