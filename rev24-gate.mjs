/**
 * Pure rev24 gates. poppi-ppl-widget-rev24.js copies these functions verbatim.
 * rev24-gate.test.mjs checks the copy.
 */

export function cartProceedAllowed(choice, hasPoint) {
  if (choice !== "box" && choice !== "address") return false;
  if (choice === "box" && !hasPoint) return false;
  return true;
}

export function isBrowsingLabel(label) {
  return /prohlížení|nakupování|browsing/i.test(String(label || ""));
}

export function isCartCheckoutLabel(label) {
  var text = String(label || "");
  if (isBrowsingLabel(text)) return false;
  return /Pokračovat k pokladně|K pokladně|(?:^|\s)Pokladna(?:\s|$)|^Checkout$/i.test(text);
}

export function isCheckoutContinueLabel(label) {
  var text = String(label || "");
  if (isBrowsingLabel(text)) return false;
  return /Pokračovat|Continue|Place Order|Odeslat|Zaplatit|Objednat|Dokončit|Pay now/i.test(text);
}

export function checkoutClickBlocked(checked, hasPoint) {
  return checked === "box" && !hasPoint;
}

export function cartClickBlocked(choice, hasPoint, label) {
  if (!isCartCheckoutLabel(label)) return false;
  return !cartProceedAllowed(choice, hasPoint);
}

export function clickBlocked(input) {
  var src = input || {};
  if (isBrowsingLabel(src.label)) return false;
  if (src.page === "cart") {
    if (!cartClickBlocked(src.choice, src.hasPoint, src.label)) return false;
  } else if (src.page === "checkout") {
    if (!checkoutClickBlocked(src.checked, src.hasPoint)) return false;
  } else {
    return false;
  }
  return src.errorVisible !== false;
}

export function expressPayAllowed(choice) {
  return choice !== "box";
}
