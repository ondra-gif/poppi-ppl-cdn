import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  cartClickBlocked,
  checkoutClickBlocked,
  clickBlocked,
  expressPayAllowed,
  isBrowsingLabel,
  isCartCheckoutLabel,
} from "./rev24-gate.mjs";

const SHARED = [
  "cartProceedAllowed",
  "isBrowsingLabel",
  "isCartCheckoutLabel",
  "isCheckoutContinueLabel",
  "checkoutClickBlocked",
  "cartClickBlocked",
  "clickBlocked",
  "expressPayAllowed",
];

function unwrap(source) {
  const lines = source.split("\n");
  const rest = lines.slice(1);
  const indents = rest
    .filter((line) => line.trim())
    .map((line) => line.match(/^ */)[0].length);
  const min = indents.length ? Math.min(...indents) : 0;
  return [lines[0]]
    .concat(rest.map((line) => (line.trim() ? line.slice(min) : line)))
    .join("\n");
}

function functionBody(source, name) {
  const marker = "function " + name + "(";
  const start = source.indexOf(marker);
  if (start < 0) return "";
  let i = source.indexOf("{", start);
  let depth = 0;
  for (; i < source.length; i += 1) {
    const char = source[i];
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  return "";
}

test("widget keeps the rev24 gate functions", () => {
  const plan = fs.readFileSync(new URL("./rev24-gate.mjs", import.meta.url), "utf8");
  const widget = fs.readFileSync(
    new URL("./poppi-ppl-widget-rev24.js", import.meta.url),
    "utf8",
  );
  for (const name of SHARED) {
    const left = functionBody(plan, name);
    const right = functionBody(widget, name);
    assert.ok(left, "missing plan function " + name);
    assert.equal(unwrap(right), unwrap(left), name + " drifted from rev24-gate.mjs");
  }
  assert.equal(widget.includes("poppiPplRev24"), true);
  assert.equal(widget.includes("Jak chcete doručit?"), true);
  assert.equal(widget.includes("box-sizing:border-box"), true);
  assert.equal(widget.includes("offsetParent"), true);
  assert.equal(widget.includes("zdarma"), false);
  assert.equal(widget.includes("document.body.appendChild(host)"), false);
});

test("checkout without a choice and without radios does not block", () => {
  assert.equal(
    clickBlocked({
      page: "checkout",
      checked: "",
      choice: "",
      hasPoint: false,
      label: "Pokračovat",
      errorVisible: true,
    }),
    false,
  );
  assert.equal(checkoutClickBlocked("", false), false);
});

test("checkout blocks a checked box that has no pickup point", () => {
  assert.equal(
    clickBlocked({
      page: "checkout",
      checked: "box",
      choice: "",
      hasPoint: false,
      label: "Pokračovat",
      errorVisible: true,
    }),
    true,
  );
  assert.equal(
    clickBlocked({
      page: "checkout",
      checked: "box",
      hasPoint: false,
      label: "Pokračovat",
      errorVisible: false,
    }),
    false,
  );
});

test("a checked address wins over a stored box", () => {
  assert.equal(
    clickBlocked({
      page: "checkout",
      checked: "address",
      choice: "box",
      hasPoint: false,
      label: "Pokračovat",
      errorVisible: true,
    }),
    false,
  );
  assert.equal(checkoutClickBlocked("address", false), false);
});

test("cart Pokladna without a choice blocks when the message can show", () => {
  assert.equal(
    clickBlocked({
      page: "cart",
      choice: "",
      hasPoint: false,
      label: "Pokladna",
      errorVisible: true,
    }),
    true,
  );
  assert.equal(cartClickBlocked("", false, "Pokračovat k pokladně"), true);
  assert.equal(cartClickBlocked("", false, "K pokladně"), true);
  assert.equal(cartClickBlocked("", false, "Checkout"), true);
  assert.equal(isCartCheckoutLabel("Pokračovat"), false);
});

test("continue-shopping links are never blocked", () => {
  for (const label of [
    "Pokračovat v prohlížení",
    "Pokračovat v nakupování",
    "Continue browsing",
  ]) {
    assert.equal(isBrowsingLabel(label), true);
    assert.equal(
      clickBlocked({
        page: "cart",
        choice: "",
        hasPoint: false,
        label: label,
        errorVisible: true,
      }),
      false,
    );
    assert.equal(
      clickBlocked({
        page: "checkout",
        checked: "box",
        hasPoint: false,
        label: label,
        errorVisible: true,
      }),
      false,
    );
  }
});

test("express pay stays hidden only while box is the choice", () => {
  assert.equal(expressPayAllowed("box"), false);
  assert.equal(expressPayAllowed("address"), true);
  assert.equal(expressPayAllowed(""), true);
});
