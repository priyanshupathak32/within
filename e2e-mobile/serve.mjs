// Serves the browser build made by `npm run build:test`.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";

const root = new URL("../mobile/dist-test/", import.meta.url);
const types = { ".js": "text/javascript", ".html": "text/html", ".png": "image/png", ".ico": "image/x-icon" };
createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname.slice(1) || "index.html";
  const body = await readFile(new URL(path, root)).catch(() => null);
  res.writeHead(body ? 200 : 404, { "content-type": types[extname(path)] ?? "application/octet-stream" }).end(body);
}).listen(3300);
