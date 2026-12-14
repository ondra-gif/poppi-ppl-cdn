/* Poppi PPL Widget 2.0 - hosted outside Wix custom-embed CDN (rev27). */
(function () {
  var PATH = location.pathname || "";
  if (PATH.indexOf("/cart") === -1 && PATH.indexOf("/checkout") === -1) return;
  if (window.__poppiPplWidget) return;
  window.__poppiPplWidget = 1;
  window.__poppiPplRev = "poppiPplRev27";

  var API_KEY = window.__POPPI_PPL_WIDGET_API_KEY || "";
  if (!API_KEY) return;
  var STORE_KEY = "poppiPplAccessPoint";
  var UI_ID = "poppi-ppl-ui";
  var HAND_OFF_KEY = "poppiPplHandoffOk";
  var HAND_OFF_LINE_KEY = "poppiPplHandoffLine";
  var CLIENT_KEY = "poppiPplClientKey";
  var CHOICE_KEY = "poppiPplDeliveryChoice";
  var CHOICE_APPLIED_KEY = "poppiPplChoiceApplied";
  var HANDOFF_URL = "https://www.poppi.academy/_functions/pplHandoff";

  function cartProceedAllowed(choice, hasPoint) {
    if (choice !== "box" && choice !== "address") return false;
    if (choice === "box" && !hasPoint) return false;
    return true;
  }

  function checkoutProceedAllowed(choice, hasPoint, handoffOk) {
    if (choice === "address") return true;
    if (choice !== "box") return false;
    return !!(hasPoint && handoffOk);
  }

  function expressPayAllowed(choice) {
    return choice !== "box";
  }

  function isBrowsingLabel(label) {
    return /prohlížení|nakupování|browsing/i.test(String(label || ""));
  }

  function isCartCheckoutLabel(label) {
    var text = String(label || "");
    if (isBrowsingLabel(text)) return false;
    return /Pokračovat k pokladně|K pokladně|(?:^|\s)Pokladna(?:\s|$)|^Checkout$/i.test(text);
  }

  function isCheckoutContinueLabel(label) {
    var text = String(label || "");
    if (isBrowsingLabel(text)) return false;
    return /Pokračovat|Continue|Place Order|Odeslat|Zaplatit|Objednat|Dokončit|Pay now/i.test(text);
  }

  function checkoutClickBlocked(checked, hasPoint, handoffOk) {
    if (checked !== "box") return false;
    return !(hasPoint && handoffOk);
  }

  function cartClickBlocked(choice, hasPoint, label) {
    if (!isCartCheckoutLabel(label)) return false;
    return !cartProceedAllowed(choice, hasPoint);
  }

  function clickBlocked(input) {
    var src = input || {};
    if (isBrowsingLabel(src.label)) return false;
    if (src.page === "cart") {
      if (!cartClickBlocked(src.choice, src.hasPoint, src.label)) return false;
    } else if (src.page === "checkout") {
      if (!checkoutClickBlocked(src.checked, src.hasPoint, src.handoffOk)) return false;
    } else {
      return false;
    }
    return src.errorVisible !== false;
  }

  function addressHeadingFor(choice) {
    if (choice === "box") return "Fakturační adresa (zásilka půjde do boxu)";
    return "";
  }

  function choiceCaption(base, priceText) {
    var price = String(priceText || "").replace(/^\s+|\s+$/g, "");
    if (!price) return base;
    return base + " (" + price + ")";
  }
  // ASCII-only (unicode escapes) - Wix/atob path corrupts raw UTF-8 and some CSS *= selectors
  var BOX_RE = /v\u00fddejn\u00ed box|alzabox|parcelbox|PPL \/ AlzaBox/i;
  var OTHER_RE = /Doru\u010den\u00ed na adresu|Osobn\u00ed odb\u011br/i;
  var _busy = false;
  var _lastBox = null;
  var _opening = false;
  var _posting = false;
  var _lastFail = 0;
  var _gateBypass = false;

  function loadPoint() {
    try {
      var raw = sessionStorage.getItem(STORE_KEY);
      if (!raw) {
        try {
          raw = localStorage.getItem(STORE_KEY);
          if (raw) sessionStorage.setItem(STORE_KEY, raw);
        } catch (e2) {}
      }
      return JSON.parse(raw || "null");
    } catch (e) {
      return null;
    }
  }

  function savePoint(detail) {
    var streetObj =
      detail && detail.street && typeof detail.street === "object"
        ? detail.street
        : null;
    var row = {
      code: detail && (detail.code || detail.id || ""),
      name: detail && (detail.name || ""),
      street: streetObj
        ? streetObj.street || streetObj.address || ""
        : (detail && (detail.street || detail.address)) || "",
      city: streetObj ? streetObj.city || "" : (detail && detail.city) || "",
      zip: streetObj
        ? streetObj.zipCode || streetObj.zip || ""
        : (detail && (detail.zip || detail.zipCode)) || "",
    };
    if (typeof row.street === "object" && row.street) {
      row.city = row.city || row.street.city || "";
      row.zip = row.zip || row.street.zipCode || row.street.zip || "";
      row.street = row.street.street || row.street.address || "";
    }
    var payload = JSON.stringify(row);
    sessionStorage.setItem(STORE_KEY, payload);
    try {
      localStorage.setItem(STORE_KEY, payload);
    } catch (e) {}
    return row;
  }

  function pointLine(row) {
    if (!row || !row.code) return "";
    return (
      "PPL v\u00fddejn\u00ed m\u00edsto: " +
      row.name +
      " [" +
      row.code +
      "]" +
      (row.street ? ", " + row.street : "") +
      (row.city ? ", " + row.city : "") +
      (row.zip ? " " + row.zip : "")
    );
  }

  function clientKey() {
    try {
      var k = sessionStorage.getItem(CLIENT_KEY);
      if (k) return k;
      k =
        "ck_" +
        Date.now().toString(36) +
        "_" +
        Math.random().toString(36).slice(2, 10);
      sessionStorage.setItem(CLIENT_KEY, k);
      return k;
    } catch (e) {
      return "ck_anon";
    }
  }

  function readCheckoutEmail() {
    try {
      var nodes = document.querySelectorAll(
        'input[type=email], input[name*="email" i], input[autocomplete=email], input[id*="email" i]',
      );
      for (var i = 0; i < nodes.length; i++) {
        var v = (nodes[i].value || "").trim();
        if (v.indexOf("@") > 0) return v;
      }
      var textInputs = document.querySelectorAll("input[type=text]");
      for (var j = 0; j < textInputs.length; j++) {
        var t = (textInputs[j].value || "").trim();
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return t;
      }
      // Logged-in members: contact block is collapsed to plain text.
      var body = (document.body && document.body.innerText) || "";
      var all = body.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
      for (var k = 0; k < all.length; k++) {
        if (!/@poppi\.academy$/i.test(all[k])) return all[k];
      }
    } catch (e) {}
    return "";
  }

  function checkoutId() {
    try {
      var m = /[?&]checkoutId=([0-9a-fA-F-]{36})/.exec(location.search || "");
      return m ? m[1] : "";
    } catch (e) {
      return "";
    }
  }

  function ackKey(row) {
    return checkoutId() + "|" + ((row && row.code) || "");
  }

  function isAcked(row) {
    try {
      return !!row && !!row.code && sessionStorage.getItem(HAND_OFF_KEY) === ackKey(row);
    } catch (e) {
      return false;
    }
  }

  function postHandoff(row) {
    if (!row || !row.code) return Promise.resolve({ ok: false });
    var body = {
      email: readCheckoutEmail(),
      code: row.code,
      name: row.name || "",
      street: row.street || "",
      city: row.city || "",
      zip: row.zip || "",
      clientKey: clientKey(),
      checkoutId: checkoutId(),
      line: pointLine(row),
    };
    return fetch(HANDOFF_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "omit",
      keepalive: true,
    })
      .then(function (r) {
        return r.json().catch(function () {
          return { ok: false, status: r.status };
        });
      })
      .then(function (data) {
        if (data && data.ok && data.id) {
          window.__poppiPplHandoff = {
            ok: true,
            via: "api",
            code: row.code,
            line: pointLine(row),
          };
          try {
            sessionStorage.setItem(HAND_OFF_KEY, ackKey(row));
          } catch (e) {}
          return data;
        }
        window.__poppiPplHandoff = { ok: false, code: row.code };
        return { ok: false };
      })
      .catch(function () {
        window.__poppiPplHandoff = { ok: false, code: row.code };
        return { ok: false };
      });
  }

  function errorIsVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.offsetParent === null) return false;
    return true;
  }

  function showErr(msg, retry, anchor) {
    var err = document.getElementById("poppi-ppl-err");
    if (!err) {
      err = document.createElement("div");
      err.id = "poppi-ppl-err";
      err.setAttribute("role", "alert");
    }
    err.textContent = "";
    if (!msg) {
      err.style.display = "none";
      return false;
    }
    if (!placeError(err, anchor)) return false;
    err.style.cssText =
      "display:block;width:100%;box-sizing:border-box;margin:0 0 8px;padding:8px 10px;background:#fff4f4;color:#101830;border:1px solid #D86864;border-radius:8px;font:600 14px/1.4 system-ui,sans-serif";
    err.appendChild(document.createTextNode(msg));
    if (retry) {
      var button = document.createElement("button");
      button.type = "button";
      button.id = "poppi-ppl-retry";
      button.textContent = "Zkusit znovu";
      button.style.cssText =
        "margin-left:8px;background:#fff;color:#D86864;border:1px solid #D86864;border-radius:16px;padding:4px 10px;cursor:pointer;font:600 13px system-ui,sans-serif";
      button.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var point = loadPoint();
        if (!point || !point.code) return;
        showErr("Ukl\u00e1d\u00e1m v\u00fdb\u011br v\u00fddejn\u00edho m\u00edsta\u2026", false, anchor);
        postHandoff(point).then(function (api) {
          updateSummary();
          if (api && api.ok) showErr("");
          else showErr("V\u00fdb\u011br v\u00fddejn\u00edho m\u00edsta se nepoda\u0159ilo ulo\u017eit.", true, anchor);
        });
      });
      err.appendChild(button);
    }
    return errorIsVisible(err);
  }

  function dismissCookies() {
    try {
      var btns = document.querySelectorAll("button, [role=button], a");
      for (var i = 0; i < btns.length; i++) {
        var t = norm(btns[i].textContent);
        if (
          t === "P\u0159ijmout v\u0161e" ||
          t === "Accept all" ||
          t === "Souhlas\u00edm" ||
          t === "Agree"
        ) {
          btns[i].click();
          return;
        }
      }
    } catch (e) {}
  }

  function ensureLoader(cb) {
    var done = false;
    function once() {
      if (done) return;
      done = true;
      cb();
    }
    function whenDefined() {
      if (
        window.customElements &&
        window.customElements.get("ppl-access-point-widget")
      ) {
        once();
        return;
      }
      if (window.customElements && window.customElements.whenDefined) {
        window.customElements
          .whenDefined("ppl-access-point-widget")
          .then(once)
          .catch(function () {
            _opening = false;
            showErr(
              "PPL widget se nepoda\u0159ilo na\u010d\u00edst. Obnovte str\u00e1nku.",
            );
          });
        setTimeout(function () {
          if (window.customElements.get("ppl-access-point-widget")) once();
        }, 4000);
        return;
      }
      setTimeout(once, 1500);
    }

    if (
      window.customElements &&
      window.customElements.get("ppl-access-point-widget")
    ) {
      once();
      return;
    }
    var existing = document.querySelector(
      'script[src*="accesspointwidget/loader.js"]',
    );
    if (existing) {
      existing.addEventListener("load", whenDefined);
      whenDefined();
      return;
    }
    var s = document.createElement("script");
    s.src = "https://www.ppl.cz/accesspointwidget/loader.js";
    s.async = true;
    s.onload = whenDefined;
    s.onerror = function () {
      _opening = false;
      showErr(
        "PPL mapu nelze na\u010d\u00edst (s\u00ed\u0165). Zkuste to znovu.",
      );
    };
    (document.head || document.documentElement).appendChild(s);
  }

  function hostStyle(pe) {
    return (
      "position:fixed;inset:0;width:100%;height:100%;z-index:2147483000;" +
      "pointer-events:" +
      (pe || "none") +
      ";border:0;margin:0;padding:0;background:transparent"
    );
  }

  function ensureWidget() {
    var w = document.getElementById("poppiPplWidget");
    if (w) return w;
    w = document.createElement("ppl-access-point-widget");
    w.id = "poppiPplWidget";
    w.setAttribute("api-key", API_KEY);
    w.setAttribute(
      "config",
      JSON.stringify({
        viewMode: "modal",
        defaultLang: "cs",
        defaultCountry: "CZ",
        closeButtonVisible: true,
      }),
    );
    w.style.cssText = hostStyle("none");
    document.body.appendChild(w);
    w.addEventListener("ppl-accesspointwidget-select", function (ev) {
      var row = savePoint(ev.detail || {});
      w.style.pointerEvents = "none";
      try {
        if (typeof w.close === "function") w.close();
      } catch (e) {}
      persistHandoff(row);
      try {
        sessionStorage.removeItem(HAND_OFF_KEY);
      } catch (e2) {}
      showErr("");
      _posting = true;
      postHandoff(row).then(function (api) {
        _posting = false;
        renderUi();
        updateSummary();
        if (api && api.ok) {
          showErr("");
        } else if (!onCart() && effectiveCarrier() === "box") {
          showErr(
            "V\u00fdb\u011br v\u00fddejn\u00edho m\u00edsta se nepoda\u0159ilo ulo\u017eit.",
            true,
            continueAnchor(),
          );
        }
      });
      renderUi();
      updateSummary();
    });
    w.addEventListener("ppl-accesspointwidget-ready", function () {
      w.__poppiReady = true;
    });
    w.addEventListener("ppl-accesspointwidget-close", function () {
      w.style.pointerEvents = "none";
    });
    return w;
  }

  function openWidget(w) {
    if (!w || typeof w.open !== "function") {
      showErr("PPL widget nen\u00ed p\u0159ipraven. Obnovte str\u00e1nku.");
      return;
    }
    dismissCookies();
    w.style.cssText = hostStyle("none");
    try {
      w.open();
      w.style.pointerEvents = "auto";
    } catch (e) {
      showErr(
        "Nepoda\u0159ilo se otev\u0159\u00edt mapu PPL. Zkuste to znovu.",
      );
    }
  }

  function openWhenReady() {
    if (_opening) return;
    _opening = true;
    dismissCookies();
    ensureLoader(function () {
      var w = ensureWidget();
      var opened = false;
      function tryOpen() {
        if (opened) return;
        opened = true;
        _opening = false;
        openWidget(w);
      }
      if (w.__poppiReady) {
        tryOpen();
        return;
      }
      w.addEventListener("ppl-accesspointwidget-ready", tryOpen, {
        once: true,
      });
      setTimeout(function () {
        if (!opened) tryOpen();
      }, 1200);
      setTimeout(function () {
        if (!opened) tryOpen();
      }, 3500);
    });
  }

  function norm(s) {
    return (s || "").replace(/\s+/g, " ").trim();
  }

  function radioLabel(r) {
    var aria = r.getAttribute("aria-label") || "";
    if (aria) return norm(aria);
    var lab = r.closest("label");
    if (lab) return norm(lab.textContent).slice(0, 200);
    var wrap =
      r.closest("[data-hook]") ||
      r.closest('[role="radio"]') ||
      r.parentElement;
    return wrap ? norm(wrap.textContent).slice(0, 200) : "";
  }

  function isSelectedControl(el) {
    if (!el) return false;
    if (el.checked) return true;
    if (el.getAttribute("aria-checked") === "true") return true;
    if (el.getAttribute("aria-pressed") === "true") return true;
    var cls = String(el.className || "");
    if (/selected|checked|active|isSelected|is-checked/i.test(cls)) return true;
    if (el.querySelector && el.querySelector("input:checked")) return true;
    return false;
  }

  function optionLooksBox(text) {
    var t = norm(text);
    if (!t || t.length < 8 || t.length > 240) return false;
    if (!BOX_RE.test(t)) return false;
    // Option rows include price; OTHER_RE may match sibling titles only when
    // the whole shipping block is concatenated \u2014 for a single option row,
    // treat as box when BOX_RE hits even if address/pickup words appear nearby.
    if (/^Osobn|^Doru\u010den\u00ed na adresu/i.test(t) && !BOX_RE.test(t))
      return false;
    return true;
  }

  function findCheckedBoxRadio() {
    var radios = document.querySelectorAll(
      'input[type=radio], [role=radio], [aria-checked="true"]',
    );
    for (var i = 0; i < radios.length; i++) {
      var r = radios[i];
      if (!isSelectedControl(r)) continue;
      var lab = radioLabel(r);
      if (optionLooksBox(lab)) return r;
    }
    return null;
  }

  function shippingRoot() {
    var step = document.querySelector('[data-hook="DeliveryMethodStep.root"]');
    if (step) return step;
    var heads = document.querySelectorAll("h1,h2,h3,h4,[role=heading]");
    for (var i = 0; i < heads.length; i++) {
      var title = norm(heads[i].textContent);
      if (
        title === "Zp\u016fsob doru\u010den\u00ed" ||
        title === "Delivery method" ||
        title === "Doprava a doru\u010den\u00ed"
      ) {
        var node = heads[i];
        while (node && node.parentElement && node.parentElement !== document.documentElement) {
          node = node.parentElement;
          if (
            node.querySelector &&
            node.querySelector(
              "input[type=radio], [role=radio], [data-hook='DeliveryOptionPreview__root'], [data-hook='DeliveryOptionPreview__deliveryOptionTitle']",
            )
          ) {
            return node;
          }
        }
        return heads[i].closest("section,form,div") || heads[i].parentElement;
      }
    }
    return null;
  }

  // Prefer checked/selected option row; never treat whole shipping block text.
  function collapsedBoxSummary() {
    if (onCart()) return null;
    if (checkedCarrier()) return null;
    var titles = document.querySelectorAll(
      '[data-hook="DeliveryOptionPreview__deliveryOptionTitle"]',
    );
    for (var t = 0; t < titles.length; t++) {
      var title = titles[t];
      if (!sectionVisible(title)) continue;
      if (!BOX_RE.test(norm(title.textContent))) continue;
      return title.closest('[data-hook="DeliveryOptionPreview__root"]') || title;
    }
    var root = shippingRoot();
    if (!root) return null;
    var radios = root.querySelectorAll("input[type=radio], [role=radio]");
    for (var i = 0; i < radios.length; i++) {
      if (sectionVisible(radios[i])) return null;
    }
    var best = null;
    var nodes = root.querySelectorAll("p, span, div, li");
    for (var j = 0; j < nodes.length; j++) {
      var el = nodes[j];
      if (!sectionVisible(el)) continue;
      if (el.closest && el.closest("#" + UI_ID + ", #poppi-ppl-err, #poppi-ppl-choice")) continue;
      var text = norm(el.textContent).slice(0, 180);
      if (!text || !BOX_RE.test(text)) continue;
      if (!best || text.length < norm(best.textContent).length) best = el;
    }
    return best;
  }

  function effectiveCarrier() {
    var checked = checkedCarrier();
    if (checked) return checked;
    if (collapsedBoxSummary()) return "box";
    return "";
  }

  function isBoxMode() {
    var checked = checkedCarrier();
    if (checked === "address") return false;
    if (checked === "box") return true;
    if (!onCart() && collapsedBoxSummary()) return true;
    if (!onCart()) return false;
    if (deliveryChoice() === "address") return false;
    if (deliveryChoice() === "box") return true;

    var root = shippingRoot() || document;
    var kids = root.querySelectorAll(
      'input[type=radio], [role=radio], button, label, [data-hook*="Radio"], [data-hook*="shipping"], li, div',
    );
    for (var k = 0; k < kids.length && k < 120; k++) {
      var el = kids[k];
      var kt = norm(el.textContent).slice(0, 200);
      if (!optionLooksBox(kt)) continue;
      if (isSelectedControl(el)) return true;
      // Wix often puts checked state on nested input / aria child
      if (el.querySelector && el.querySelector('input:checked, [aria-checked="true"]'))
        return true;
    }

    // Cart/sidebar price cue: box rate 89,00 when box option present
    try {
      var body = norm(document.body && document.body.innerText);
      if (
        BOX_RE.test(body) &&
        /Doru\u010den\u00ed\s*89/.test(body) &&
        !/Doru\u010den\u00ed\s*119/.test(body) &&
        !/Doru\u010den\u00ed\s*0\s*K\u010d/.test(body)
      ) {
        return true;
      }
    } catch (e) {}

    return false;
  }

  function setFieldValue(el, line) {
    if (!el || !line) return false;
    if ("value" in el) {
      var cur = el.value || "";
      if (cur.indexOf("PPL v\u00fddejn\u00ed m\u00edsto:") !== -1) {
        el.value = cur.replace(
          /PPL v\u00fddejn\u00ed m\u00edsto:[^\n]*/g,
          line,
        );
      } else if (
        /addressline2|address.?line.?2|apartment|company|firma/i.test(
          (el.getAttribute("name") || "") +
            " " +
            (el.getAttribute("aria-label") || "") +
            " " +
            (el.getAttribute("data-hook") || ""),
        )
      ) {
        // Prefer overwrite short secondary address fields
        el.value = line.slice(0, 200);
      } else {
        el.value = (cur ? cur.replace(/\s+$/, "") + "\n" : "") + line;
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }
    if (el.isContentEditable) {
      el.textContent = line;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }
    return false;
  }

  function fieldMeta(el) {
    return (
      (el.getAttribute("placeholder") || "") +
      " " +
      (el.getAttribute("aria-label") || "") +
      " " +
      (el.getAttribute("name") || "") +
      " " +
      (el.getAttribute("data-hook") || "") +
      " " +
      (el.id || "") +
      " " +
      ((el.closest("[data-hook]") || {}).getAttribute
        ? el.closest("[data-hook]").getAttribute("data-hook") || ""
        : "")
    ).toLowerCase();
  }

  function fieldKind(el) {
    var meta = fieldMeta(el);
    if (/note|pozn|instruk|comment|additional|buyer/.test(meta)) return "note";
    if (
      /addressline2|address.?line.?2|apartment|byt|patro|company|firma/.test(
        meta,
      )
    )
      return "line2";
    if (/postal|psc|ps\u010d|zip/.test(meta)) return "zip";
    if (/city|m\u011bsto|obec/.test(meta)) return "city";
    if (
      /addressline(?!2)|address.?line(?!.?2)|street|ulice|address(?!line2)/.test(
        meta,
      )
    )
      return "street";
    return "";
  }

  function fieldScore(el) {
    var k = fieldKind(el);
    if (k === "note") return 100;
    if (k === "line2") return 90;
    if (k === "street") return 70;
    if (k === "city") return 60;
    if (k === "zip") return 50;
    if (el.tagName === "TEXTAREA") return 40;
    return 0;
  }

  // Persist pickup into checkout address fields (street/city/zip/line2) so the
  // order itself carries the box. Also POST /_functions/pplHandoff when live.
  function persistHandoff(row) {
    if (!row || !row.code) return false;
    var line = pointLine(row);
    try {
      sessionStorage.setItem(HAND_OFF_LINE_KEY, line);
      localStorage.setItem(HAND_OFF_LINE_KEY, line);
    } catch (e0) {}
    return false;
  }

  function reapplyHandoff() {
    var row = loadPoint();
    if (
      row &&
      row.code &&
      !isAcked(row) &&
      !_posting &&
      Date.now() - _lastFail > 15000
    ) {
      _posting = true;
      postHandoff(row).then(function (api) {
        _posting = false;
        if (!api || !api.ok) {
          _lastFail = Date.now();
          if (!onCart() && effectiveCarrier() === "box") {
            showErr(
              "V\u00fdb\u011br v\u00fddejn\u00edho m\u00edsta se nepoda\u0159ilo ulo\u017eit.",
              true,
              continueAnchor(),
            );
          }
        } else if (!onCart()) {
          showErr("");
        }
        updateSummary();
      });
    }
  }

  function horizontalFlex(el) {
    if (!el || !window.getComputedStyle) return false;
    var style = window.getComputedStyle(el);
    var display = style.display || "";
    if (display !== "flex" && display !== "inline-flex") return false;
    return (style.flexDirection || "row").indexOf("column") !== 0;
  }

  function applyCheckoutPanelStyle(ui) {
    ui.style.display = "block";
    ui.style.width = "100%";
    ui.style.boxSizing = "border-box";
    ui.style.margin = "8px 0";
  }

  function insertAfter(node, ui) {
    if (!node || !node.parentElement) return false;
    if (horizontalFlex(node.parentElement)) return insertAfter(node.parentElement, ui);
    if (ui.parentElement !== node.parentElement || ui.previousSibling !== node) {
      if (node.nextSibling) node.parentElement.insertBefore(ui, node.nextSibling);
      else node.parentElement.appendChild(ui);
    }
    applyCheckoutPanelStyle(ui);
    return true;
  }

  function addressRadio() {
    var radios = document.querySelectorAll('input[type=radio], [role=radio]');
    for (var i = 0; i < radios.length; i++) {
      if (isAddressOption(radios[i])) return radios[i];
    }
    return null;
  }

  function boxOptionRow(boxRadio) {
    var address = addressRadio();
    if (!boxRadio || !address) return null;
    var node = boxRadio;
    while (node && node.parentElement) {
      var parent = node.parentElement;
      if (parent === document.body || parent === document.documentElement) break;
      if (parent.contains(address) && !node.contains(address)) return node;
      node = parent;
    }
    return null;
  }

  function placeUnderDeliveryHeading(ui) {
    var group = document.querySelector(
      '[data-hook*="DeliveryOptionsPicker__deliveryRadioGroup"]',
    );
    if (group && insertAfter(group, ui)) return true;
    var heads = document.querySelectorAll("h1,h2,h3,h4,[role=heading]");
    for (var hi = 0; hi < heads.length; hi++) {
      var ht = norm(heads[hi].textContent);
      if (
        ht === "Zp\u016fsob doru\u010den\u00ed" ||
        ht === "Delivery method" ||
        ht === "Doprava a doru\u010den\u00ed"
      ) {
        return insertAfter(heads[hi], ui);
      }
    }
    return false;
  }

  function placeUi(ui) {
    var choiceHost = document.getElementById("poppi-ppl-choice");
    if (choiceHost && choiceHost.parentElement && onCart()) {
      if (ui.previousSibling !== choiceHost) {
        if (choiceHost.nextSibling) {
          choiceHost.parentElement.insertBefore(ui, choiceHost.nextSibling);
        } else {
          choiceHost.parentElement.appendChild(ui);
        }
      }
      return;
    }
    var row = boxOptionRow(findCheckedBoxRadio());
    if (row && insertAfter(row, ui)) return;
    var summary = collapsedBoxSummary();
    if (summary && insertAfter(summary, ui)) return;
    if (placeUnderDeliveryHeading(ui)) return;
    var host = document.querySelector("form") || document.body;
    if (horizontalFlex(host) && host.parentElement) host = host.parentElement;
    host.appendChild(ui);
    applyCheckoutPanelStyle(ui);
  }

  function ensureUi() {
    var ui = document.getElementById(UI_ID);
    if (ui) return ui;
    ui = document.createElement("div");
    ui.id = UI_ID;
    ui.style.cssText =
      "margin:12px 0;padding:12px 14px;border:1px solid #48A89C;border-radius:8px;font:400 14px/1.4 system-ui,sans-serif;color:#101830;background:#f7fbfa";
    ui.innerHTML =
      '<div id="poppi-ppl-summary" style="margin-bottom:8px"></div>' +
      '<button type="button" id="poppi-ppl-open" style="background:#48A89C;color:#fff;border:0;border-radius:20px;padding:8px 16px;cursor:pointer;font:600 14px system-ui,sans-serif">Vybrat v\u00fddejn\u00ed m\u00edsto</button>';
    placeUi(ui);
    document
      .getElementById("poppi-ppl-open")
      .addEventListener("cli" + "ck", function () {
        openWhenReady();
      });
    return ui;
  }

  function renderUi() {
    if (_busy) return;
    _busy = true;
    try {
      var box = false;
      try {
        box = isBoxMode();
      } catch (e) {
        box = false;
      }
      var ui = document.getElementById(UI_ID);
      if (box === _lastBox && ui) {
        if (box) {
          placeUi(ui);
          updateSummary();
          reapplyHandoff();
        }
        return;
      }
      _lastBox = box;
      if (!box) {
        if (ui) ui.style.display = "none";
        return;
      }
      ui = ensureUi();
      placeUi(ui);
      ui.style.display = "block";
      updateSummary();
      reapplyHandoff();
    } finally {
      _busy = false;
    }
  }

  function savedCaption(point) {
    var bits = [];
    if (point.name) bits.push(point.name);
    if (point.street) bits.push(point.street);
    if (point.city) bits.push(point.city);
    return bits.join(", ");
  }

  function updateSummary() {
    var point = loadPoint();
    var sum = document.getElementById("poppi-ppl-summary");
    var saved = !!(point && point.code && handoffSaved());
    if (sum) {
      sum.textContent = "";
      if (saved) {
        var mark = document.createElement("span");
        mark.textContent = "\u2713 ";
        mark.style.color = "#48A89C";
        mark.setAttribute("aria-hidden", "true");
        sum.appendChild(mark);
        var lead = !onCart() && !checkedCarrier() ? "V\u00fddejn\u00ed m\u00edsto: " : "Vybr\u00e1no: ";
        sum.appendChild(
          document.createTextNode(lead + savedCaption(point) + " \u2013 ulo\u017eeno"),
        );
      } else if (point && point.code) {
        sum.textContent = "Vybr\u00e1no: " + point.name + " (" + point.code + ")";
      } else {
        sum.textContent = "Vyberte v\u00fddejn\u00ed box PPL / AlzaBox na map\u011b.";
      }
    }
    var open = document.getElementById("poppi-ppl-open");
    if (open) {
      open.textContent = point && point.code ? "Zm\u011bnit" : "Vybrat v\u00fddejn\u00ed m\u00edsto";
      if (point && point.code) {
        open.style.background = "transparent";
        open.style.color = "#48A89C";
        open.style.padding = "0";
        open.style.textDecoration = "underline";
      } else {
        open.style.background = "#48A89C";
        open.style.color = "#fff";
        open.style.padding = "8px 16px";
        open.style.textDecoration = "none";
      }
    }
  }

  function boxSelected() {
    if (findCheckedBoxRadio()) return true;
    var radios = deliveryRadios();
    if (radios.length) return false;
    var body = norm(document.body && document.body.innerText);
    return /Box PPL \/ AlzaBox/i.test(body) && !/Doru\u010den\u00ed na adresu \u2014|Adresa \u2014/.test(body);
  }

  function deliveryChoice() {
    try {
      return sessionStorage.getItem(CHOICE_KEY) || "";
    } catch (e) {
      return "";
    }
  }

  function setChoice(choice) {
    try {
      sessionStorage.setItem(CHOICE_KEY, choice);
    } catch (e) {}
  }

  function onCart() {
    var path = location.pathname || "";
    return path.indexOf("/cart") !== -1 && path.indexOf("/checkout") === -1;
  }

  function pointReady() {
    var point = loadPoint();
    return !!(point && point.code);
  }

  function handoffSaved() {
    var point = loadPoint();
    return !!(point && point.code && isAcked(point));
  }

  function sectionVisible(el) {
    var node = el;
    while (node && node.nodeType === 1) {
      if (node.hidden) return false;
      try {
        var style = window.getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden") return false;
      } catch (e) {}
      node = node.parentElement;
    }
    return !!el;
  }

  function checkedCarrier() {
    var box = findCheckedBoxRadio();
    if (box && sectionVisible(box)) return "box";
    var address = findCheckedAddressRadio();
    if (address && sectionVisible(address)) return "address";
    return "";
  }

  function currentChoice() {
    if (!onCart()) return effectiveCarrier();
    var stored = deliveryChoice();
    if (stored === "box" || stored === "address") return stored;
    return "";
  }

  function checkoutBlockDetail() {
    if (!pointReady()) {
      return {
        msg: "Nejd\u0159\u00edv vyberte v\u00fddejn\u00ed box na map\u011b.",
        retry: false,
        openMap: true,
        save: false,
      };
    }
    if (handoffSaved()) return null;
    var failed =
      window.__poppiPplHandoff && window.__poppiPplHandoff.ok === false && !_posting;
    if (failed) {
      return {
        msg: "V\u00fdb\u011br v\u00fddejn\u00edho m\u00edsta se nepoda\u0159ilo ulo\u017eit.",
        retry: true,
        openMap: false,
        save: false,
      };
    }
    return {
      msg: "Ukl\u00e1d\u00e1m v\u00fdb\u011br v\u00fddejn\u00edho m\u00edsta\u2026",
      retry: false,
      openMap: false,
      save: !_posting,
    };
  }

  function presentBlock(anchor) {
    if (onCart()) {
      var choice = deliveryChoice();
      if (choice !== "box" && choice !== "address") {
        return showErr("Zvolte, jak chcete doru\u010dit.", false, anchor);
      }
      if (choice === "box" && !pointReady()) {
        return showErr("Nejd\u0159\u00edv vyberte v\u00fddejn\u00ed box na map\u011b.", false, anchor);
      }
      return false;
    }
    var detail = checkoutBlockDetail();
    if (!detail) return false;
    var shown = showErr(detail.msg, detail.retry, anchor);
    if (shown && detail.openMap) {
      renderUi();
      openWhenReady();
    }
    if (shown && detail.save) {
      var point = loadPoint();
      _posting = true;
      postHandoff(point).then(function (api) {
        _posting = false;
        updateSummary();
        if (api && api.ok) showErr("");
        else {
          showErr(
            "V\u00fdb\u011br v\u00fddejn\u00edho m\u00edsta se nepoda\u0159ilo ulo\u017eit.",
            true,
            anchor,
          );
        }
      });
    }
    return shown;
  }

  function clearStaleError() {
    var err = document.getElementById("poppi-ppl-err");
    if (!err || err.style.display === "none") return;
    var text = norm(err.textContent);
    if (onCart()) {
      var choice = deliveryChoice();
      if (choice === "address") {
        showErr("");
        return;
      }
      if (
        choice === "box" &&
        (text.indexOf("Zvolte, jak chcete") === 0 ||
          (pointReady() && text.indexOf("Nejd") === 0))
      ) {
        showErr("");
      }
      return;
    }
    if (effectiveCarrier() !== "box") {
      showErr("");
      return;
    }
    if (pointReady() && text.indexOf("Nejd") === 0) showErr("");
  }

  function wantsBlock(label) {
    return clickBlocked({
      page: onCart() ? "cart" : "checkout",
      choice: deliveryChoice(),
      checked: onCart() ? checkedCarrier() : effectiveCarrier(),
      hasPoint: pointReady(),
      handoffOk: handoffSaved(),
      label: label,
      errorVisible: true,
    });
  }

  function holdClick(ev, anchor) {
    if (!wantsBlock(onCart() ? anchorLabel(anchor) || "Pokladna" : anchorLabel(anchor) || "Pokra\u010dovat")) {
      return;
    }
    ensureCartChoice();
    var shown = presentBlock(anchor);
    if (!shown) return;
    ev.preventDefault();
    ev.stopPropagation();
  }

  function anchorLabel(anchor) {
    return anchor ? norm(anchor.textContent) : "";
  }

  function gateContinue(ev) {
    if (_gateBypass) return;
    var t = ev.target;
    if (!t || !t.closest) return;
    var btn = t.closest("button,a,[role=button]");
    if (
      !btn ||
      btn.id === "poppi-ppl-open" ||
      btn.id === "poppi-ppl-retry" ||
      btn.id === "poppi-ppl-choice-box" ||
      btn.id === "poppi-ppl-choice-address"
    ) {
      return;
    }
    var label = norm(btn.textContent);
    if (isBrowsingLabel(label)) return;
    if (onCart()) {
      if (!isCartCheckoutLabel(label)) return;
    } else if (!isCheckoutContinueLabel(label)) {
      return;
    }
    holdClick(ev, btn);
  }

  function blockSubmit(ev) {
    var target = ev.target;
    if (target && target.closest && target.closest("#" + UI_ID + ", #poppi-ppl-choice, #poppi-ppl-err")) {
      return;
    }
    var label = onCart() ? "Pokladna" : "Pokra\u010dovat";
    if (target && target.closest) {
      var btn = target.closest("button,a,[role=button]");
      if (btn) label = norm(btn.textContent);
    }
    if (isBrowsingLabel(label)) return;
    if (!wantsBlock(label)) return;
    ensureCartChoice();
    var shown = presentBlock(continueAnchor());
    if (!shown) return;
    ev.preventDefault();
    ev.stopPropagation();
  }

  function deliveryRadios() {
    return document.querySelectorAll(
      '[data-hook*="DeliveryOptionsPicker__deliveryRadioGroup"] input[type=radio]',
    );
  }

  function isAddressOption(r) {
    return /Adresa|Doru\u010den\u00ed na adresu/i.test(radioLabel(r)) && !BOX_RE.test(radioLabel(r));
  }

  function optionsContainer(radios) {
    var el = radios[0].parentElement;
    while (el && el.querySelectorAll('input[type=radio]').length < radios.length) {
      el = el.parentElement;
    }
    return el;
  }

  function optionWrapper(r, container) {
    var el = r;
    while (el && el.parentElement && el.parentElement !== container) el = el.parentElement;
    return el && el.parentElement === container ? el : null;
  }

  function findCheckedAddressRadio() {
    var radios = document.querySelectorAll(
      'input[type=radio], [role=radio], [aria-checked="true"]',
    );
    for (var i = 0; i < radios.length; i++) {
      if (!isSelectedControl(radios[i])) continue;
      if (isAddressOption(radios[i])) return radios[i];
    }
    return null;
  }

  function ratePrice(kind) {
    var radios = deliveryRadios();
    for (var i = 0; i < radios.length; i++) {
      var label = radioLabel(radios[i]);
      var match = kind === "box" ? optionLooksBox(label) : isAddressOption(radios[i]);
      if (!match) continue;
      var price = label.match(/(\d[\d\s.,]*\s*K\u010d)/);
      return price ? price[1].replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "") : "";
    }
    return "";
  }

  function choiceButton(value, label, on) {
    var button = document.createElement("button");
    button.type = "button";
    button.id = value === "box" ? "poppi-ppl-choice-box" : "poppi-ppl-choice-address";
    button.textContent = label;
    button.setAttribute("aria-pressed", on ? "true" : "false");
    button.style.cssText =
      "display:block;width:100%;max-width:100%;box-sizing:border-box;text-align:left;margin:0 0 8px;padding:10px 12px;border-radius:8px;cursor:pointer;font:600 14px system-ui,sans-serif;border:1px solid " +
      (on ? "#48A89C" : "#c5d0d6") +
      ";background:" +
      (on ? "#f7fbfa" : "#fff") +
      ";color:#101830";
    button.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      setChoice(value);
      showErr("");
      if (value === "box") {
        renderUi();
        if (!pointReady()) openWhenReady();
      } else {
        var ui = document.getElementById(UI_ID);
        if (ui) ui.style.display = "none";
        _lastBox = false;
      }
      ensureCartChoice();
      clearStaleError();
    });
    return button;
  }

  function cartCheckoutButton() {
    var nodes = document.querySelectorAll("button, a, [role=button]");
    var found = null;
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].id && nodes[i].id.indexOf("poppi-ppl") === 0) continue;
      var label = norm(nodes[i].textContent);
      if (!label || label.length > 80) continue;
      if (isBrowsingLabel(label)) continue;
      if (!isCartCheckoutLabel(label)) continue;
      found = nodes[i];
    }
    return found;
  }

  function continueAnchor() {
    if (onCart()) return cartCheckoutButton();
    var nodes = document.querySelectorAll("button, a, [role=button]");
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].id && nodes[i].id.indexOf("poppi-ppl") === 0) continue;
      var label = norm(nodes[i].textContent);
      if (!label || label.length > 80) continue;
      if (isCheckoutContinueLabel(label)) return nodes[i];
    }
    return document.getElementById(UI_ID);
  }

  function placeError(err, anchor) {
    if (onCart()) {
      var host = document.getElementById("poppi-ppl-choice");
      if (!host || !host.isConnected) return false;
      host.insertBefore(err, host.firstChild);
      return true;
    }
    var before = anchor && anchor.parentElement ? anchor : continueAnchor();
    if (before && before.parentElement) {
      before.parentElement.insertBefore(err, before);
      return true;
    }
    var ui = document.getElementById(UI_ID);
    if (ui && ui.parentElement) {
      ui.parentElement.insertBefore(err, ui);
      return true;
    }
    return false;
  }

  function placeChoice(host, anchor) {
    if (!anchor || !anchor.parentElement) return false;
    if (host.nextSibling !== anchor) anchor.parentElement.insertBefore(host, anchor);
    host.style.width = "100%";
    host.style.boxSizing = "border-box";
    return true;
  }

  function ensureCartChoice() {
    var host = document.getElementById("poppi-ppl-choice");
    if (!onCart()) {
      if (host && host.parentElement) host.parentElement.removeChild(host);
      return;
    }
    var anchor = cartCheckoutButton();
    if (!anchor) {
      if (host && host.parentElement) host.parentElement.removeChild(host);
      return;
    }
    if (!host) {
      host = document.createElement("div");
      host.id = "poppi-ppl-choice";
    }
    host.style.cssText =
      "display:block;width:100%;box-sizing:border-box;margin:0 0 12px;padding:12px 14px;border:1px solid #48A89C;border-radius:8px;font:400 14px/1.45 system-ui,sans-serif;color:#101830;background:#fff;max-width:100%";
    var boxLabel = choiceCaption("Výdejní box PPL / AlzaBox", ratePrice("box"));
    var addrLabel = choiceCaption("Na adresu", ratePrice("address"));
    var choice = deliveryChoice();
    var key = choice + "|" + boxLabel + "|" + addrLabel;
    if (host.getAttribute("data-rendered") !== key) {
      host.setAttribute("data-rendered", key);
      host.textContent = "";
      var title = document.createElement("div");
      title.textContent = "Jak chcete doručit?";
      title.style.fontWeight = "600";
      title.style.marginBottom = "8px";
      host.appendChild(title);
      host.appendChild(choiceButton("box", boxLabel, choice === "box"));
      host.appendChild(choiceButton("address", addrLabel, choice === "address"));
    }
    placeChoice(host, anchor);
  }

  function applyStoredChoice() {
    if (onCart()) return;
    var choice = deliveryChoice();
    if (choice !== "box" && choice !== "address") return;
    var ck = checkoutId() || "nocheckout";
    var done = "";
    try {
      done = sessionStorage.getItem(CHOICE_APPLIED_KEY) || "";
    } catch (e) {}
    if (done === ck + ":" + choice) return;
    var radios = deliveryRadios();
    var target = null;
    for (var i = 0; i < radios.length; i++) {
      if (choice === "box" && optionLooksBox(radioLabel(radios[i]))) target = radios[i];
      if (choice === "address" && isAddressOption(radios[i])) target = radios[i];
    }
    if (!target) return;
    try {
      sessionStorage.setItem(CHOICE_APPLIED_KEY, ck + ":" + choice);
    } catch (e2) {}
    if (!target.checked) {
      var card = target.closest('[data-hook="core-radio-button"]') || target;
      card.click();
    }
  }

  function noteShippingChange() {
    if (onCart()) return;
    var ck = checkoutId() || "nocheckout";
    if (findCheckedBoxRadio()) {
      setChoice("box");
      try {
        sessionStorage.setItem(CHOICE_APPLIED_KEY, ck + ":box");
      } catch (e) {}
      if (!pointReady()) openWhenReady();
    } else if (findCheckedAddressRadio()) {
      setChoice("address");
      try {
        sessionStorage.setItem(CHOICE_APPLIED_KEY, ck + ":address");
      } catch (e2) {}
    }
  }

  function syncAddressHeading() {
    var box = currentChoice() === "box";
    var heads = document.querySelectorAll("h1,h2,h3,h4,[role=heading]");
    for (var i = 0; i < heads.length; i++) {
      var el = heads[i];
      var marked = el.getAttribute("data-poppi-address-heading") === "1";
      if (marked) {
        el.textContent = box
          ? addressHeadingFor("box")
          : el.getAttribute("data-poppi-address-original") || el.textContent;
        continue;
      }
      if (!box) continue;
      var title = norm(el.textContent);
      if (/^(Doru\u010dovac\u00ed adresa|Dodac\u00ed adresa|Shipping address|Adresa)$/.test(title)) {
        el.setAttribute("data-poppi-address-heading", "1");
        el.setAttribute("data-poppi-address-original", el.textContent);
        el.textContent = addressHeadingFor("box");
      }
    }
  }

  function syncExpressPay() {
    var allowed = expressPayAllowed(currentChoice());
    var nodes = document.querySelectorAll("button, a, iframe, [role=button]");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.id && el.id.indexOf("poppi-ppl") === 0) continue;
      var blob = norm(
        ((el.getAttribute && el.getAttribute("aria-label")) || "") +
          " " +
          (el.textContent || "") +
          " " +
          ((el.getAttribute && el.getAttribute("title")) || "") +
          " " +
          ((el.getAttribute && el.getAttribute("data-hook")) || ""),
      );
      var wallet = /Apple Pay|Google Pay|\bGPay\b/i.test(blob);
      var paypal = /PayPal/i.test(blob) && onCart();
      if (!wallet && !paypal) continue;
      if (allowed) {
        if (el.getAttribute("data-poppi-express") === "1") {
          el.style.display = el.getAttribute("data-poppi-express-display") || "";
          el.removeAttribute("data-poppi-express");
        }
      } else if (el.getAttribute("data-poppi-express") !== "1") {
        el.setAttribute("data-poppi-express", "1");
        el.setAttribute("data-poppi-express-display", el.style.display || "");
        el.style.display = "none";
      }
    }
  }

  function boot() {
    dismissCookies();
    ensureCartChoice();
    applyStoredChoice();
    renderUi();
    document.addEventListener("cli" + "ck", gateContinue, true);
    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter") return;
      blockSubmit(ev);
    }, true);
    document.addEventListener("submit", blockSubmit, true);
    document.addEventListener("chan" + "ge", function (ev) {
      var t = ev.target;
      if (t && t.matches && t.matches('input[type=radio]')) noteShippingChange();
      _lastBox = null;
      syncAddressHeading();
      syncExpressPay();
      renderUi();
      clearStaleError();
      reapplyHandoff();
    });
    setInterval(function () {
      ensureCartChoice();
      applyStoredChoice();
      syncAddressHeading();
      syncExpressPay();
      renderUi();
      clearStaleError();
    }, 1000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
