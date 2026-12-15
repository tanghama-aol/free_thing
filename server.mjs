import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.join(root, "public");
const dataRoot = path.join(root, "data");
const reviewsFile = path.join(dataRoot, "reviews.json");
const port = Number(process.env.PORT || 5173);
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8"
};
let writeQueue = Promise.resolve();

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

function json(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(data));
}

async function requestBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 12_000) throw Object.assign(new Error("内容太长"), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("提交内容格式无效"), { status: 400 });
  }
}

async function reviewsApi(request, response, url, ids) {
  if (request.method === "GET") {
    const itemId = url.searchParams.get("itemId");
    if (itemId && !ids.has(itemId)) return json(response, 404, { error: "没有找到这条资源" });
    const entries = await readJson(reviewsFile, []);
    const result = entries.filter((entry) => !itemId || entry.itemId === itemId);
    result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return json(response, 200, result);
  }
  if (request.method !== "POST") return json(response, 405, { error: "不支持此操作" });
  const body = await requestBody(request);
  const itemId = typeof body.itemId === "string" ? body.itemId : "";
  const name = typeof body.name === "string" ? body.name.trim().replace(/[<>\u0000-\u001f]/g, "").slice(0, 24) : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  const rating = Number(body.rating);
  if (!ids.has(itemId)) return json(response, 404, { error: "没有找到这条资源" });
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return json(response, 400, { error: "请选择 1 到 5 星" });
  if ([...message].length < 2 || [...message].length > 800) return json(response, 400, { error: "评论需要 2 到 800 个字符" });

  const review = { id: randomUUID(), itemId, name: name || "匿名访客", rating, message, createdAt: new Date().toISOString() };
  writeQueue = writeQueue.catch(() => {}).then(async () => {
    const entries = await readJson(reviewsFile, []);
    entries.push(review);
    const temporaryFile = path.join(dataRoot, "reviews." + process.pid + ".tmp");
    await writeFile(temporaryFile, JSON.stringify(entries, null, 2) + "\n", "utf8");
    await rename(temporaryFile, reviewsFile);
  });
  await writeQueue;
  return json(response, 201, review);
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      const data = await readJson(path.join(dataRoot, "sites.json"), { sites: [] });
      const ids = new Set(data.sites.map((item) => item.id));
      if (url.pathname === "/api/items" && request.method === "GET") {
        const invites = await readJson(path.join(dataRoot, "invites.json"), {});
        return json(response, 200, { meta: data.meta, items: data.sites, invites });
      }
      if (url.pathname === "/api/reviews") return await reviewsApi(request, response, url, ids);
      return json(response, 404, { error: "找不到 API" });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405).end();
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    } catch {
      response.writeHead(400).end();
      return;
    }
    const relativePath = pathname.replace(/^[/\\]+/, "");
    const file = path.resolve(publicRoot, relativePath);
    if (file !== publicRoot && !file.startsWith(publicRoot + path.sep)) {
      response.writeHead(404).end();
      return;
    }
    let content;
    try {
      content = await readFile(file);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EISDIR") {
        response.writeHead(404).end("Not found");
        return;
      }
      throw error;
    }
    response.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin"
    });
    response.end(request.method === "HEAD" ? undefined : content);
  } catch (error) {
    if (response.headersSent) return response.destroy();
    json(response, error.status || 500, { error: error.status ? error.message : "服务器暂时无法处理请求" });
  }
});

server.listen(port, "127.0.0.1", () => console.log("免费事已启动 http://localhost:" + port));
