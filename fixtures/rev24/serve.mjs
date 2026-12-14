import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const routes = {
  "/cart": "fixtures/rev24/cart.html",
  "/checkout/contact": "fixtures/rev24/checkout-contact.html",
  "/checkout/shipping": "fixtures/rev24/checkout-shipping.html",
  "/poppi-ppl-widget-rev24.js": "poppi-ppl-widget-rev24.js",
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const rel = routes[url.pathname];
  if (!rel) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  const type = rel.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8";
  res.writeHead(200, { "Content-Type": type });
  res.end(fs.readFileSync(path.join(root, rel)));
});

server.listen(8765, "127.0.0.1");
