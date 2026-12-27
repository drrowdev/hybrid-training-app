import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { z } from "zod/v4";
import { consult, localModel, request } from "./src/head-coach";

const port = Number(process.env.COACH_PORT ?? 4317);
const host = `127.0.0.1:${port}`;
const assets = new URL("./dist/", import.meta.url);
const types: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css", svg: "image/svg+xml" };

createServer(async (req, res) => {
  const send = (status: number, message: string) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: message }));
  };
  res.setHeader("cache-control", "no-store");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("content-security-policy", "default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
  if (req.headers.host !== host) return send(403, "Open the local Coach address.");
  if (req.method === "POST" && req.url === "/consult") {
    if (req.headers.origin !== `http://${host}` || req.headers["content-type"] !== "application/json") return send(403, "Invalid origin.");
    try {
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2_000_000) return send(413, "The training record is too large.");
      }
      const input = request.parse(JSON.parse(body));
      const output = await consult(input, localModel);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(output));
    } catch (error) {
      if (error instanceof z.ZodError || error instanceof SyntaxError) return send(422, "The training record or model reply was incomplete. Nothing changed.");
      if (error instanceof TypeError || !(error instanceof Error)) return send(503, "Couldn’t reach the local coach. Check LM Studio and try again.");
      send(422, error.message);
    }
    return;
  }
  const file = req.url?.split("?")[0];
  if (req.method !== "GET" || !file || !/^\/(?:assets\/[\w-]+\.(?:js|css|svg))?$/.test(file)) return send(404, "Not found.");
  const name = file === "/" ? "index.html" : file.slice(1);
  try {
    const data = await readFile(new URL(name, assets));
    res.writeHead(200, { "content-type": types[name.split(".").at(-1)!]! });
    res.end(data);
  } catch {
    send(500, "Build the Coach application before starting it.");
  }
}).listen(port, "127.0.0.1", () => console.log(`Head Coach: http://${host}`));
