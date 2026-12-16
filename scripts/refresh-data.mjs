import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import path from "node:path";
import { importResources } from "./import-resources.mjs";

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const defaultUpstreamUrl = "https://raw.githubusercontent.com/panxunying/ai-coding-welfare/main/data/sites.json";

function parseArgs(argv) {
  const options = {
    upstreamUrl: defaultUpstreamUrl,
    input: "",
    githubApi: true,
    build: true
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--upstream-url") {
      if (!argv[i + 1]) throw new Error("--upstream-url 需要提供 URL");
      options.upstreamUrl = argv[++i];
    } else if (arg === "--input") {
      if (!argv[i + 1]) throw new Error("--input 需要提供文件路径");
      options.input = argv[++i];
    } else if (arg === "--no-github-api") {
      options.githubApi = false;
    } else if (arg === "--no-build") {
      options.build = false;
    } else {
      throw new Error("未知参数: " + arg);
    }
  }
  return options;
}

async function fetchJson(url, headers = {}) {
  const response = await fetch(url, {
    headers: { "User-Agent": "free-thing-refresh/1.0", ...headers },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status} (${response.statusText}) for ${url}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function loadUpstreamData(options) {
  if (options.input) {
    const inputPath = path.resolve(root, options.input);
    const data = JSON.parse(await readFile(inputPath, "utf8"));
    if (!data || !Array.isArray(data.sites)) {
      throw new Error("本地上游数据必须包含 sites 数组: " + inputPath);
    }
    console.log(`已从本地文件读取上游数据: ${inputPath} (${data.sites.length} 条)`);
    return data;
  }

  const data = await fetchJson(options.upstreamUrl);
  if (!data || !Array.isArray(data.sites)) {
    throw new Error("上游响应不包含有效的 sites 数组: " + options.upstreamUrl);
  }
  console.log(`已拉取上游 GitHub 数据: ${options.upstreamUrl} (${data.sites.length} 条)`);
  return data;
}

async function refreshGithubCuratedStats(curatedFile) {
  const curated = JSON.parse(await readFile(curatedFile, "utf8"));
  const today = new Date().toISOString().slice(0, 10);
  const headers = { Accept: "application/vnd.github+json" };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const groups = [curated.featured || [], curated.github || [], curated.x || []];
  let updated = 0;

  for (const list of groups) {
    for (const item of list) {
      if (!item || !item.githubRepo) continue;
      const apiUrl = `https://api.github.com/repos/${item.githubRepo}`;
      try {
        const repo = await fetchJson(apiUrl, headers);
        item.githubStats = {
          stars: Number(repo.stargazers_count || 0),
          forks: Number(repo.forks_count || 0),
          pushedAt: repo.pushed_at ? String(repo.pushed_at).slice(0, 10) : "",
          fetchedAt: today
        };
        updated += 1;
        console.log(`  GitHub 仓库 ${item.githubRepo}: ★ ${item.githubStats.stars} (pushed ${item.githubStats.pushedAt})`);
      } catch (error) {
        if (error.status === 403 || error.status === 429) {
          console.warn(`  [警告] GitHub API 触发限流 (${error.status})，跳过 ${item.githubRepo} 并保留已有数据。`);
        } else {
          console.warn(`  [警告] 无法刷新 ${item.githubRepo}: ${error.message}，保留已有数据。`);
        }
      }
    }
  }

  if (updated > 0) {
    await writeFile(curatedFile, JSON.stringify(curated, null, 2) + "\n", "utf8");
  }
  return curated;
}

async function refreshXDataInfo(curated) {
  const xItems = Array.isArray(curated.x) ? curated.x : [];
  if (process.env.X_BEARER_TOKEN) {
    try {
      const query = encodeURIComponent('("free API" OR "免费额度" OR "free tier") (Gemini OR OpenRouter OR Groq OR Cerebras) -is:retweet');
      const result = await fetchJson(
        `https://api.twitter.com/2/tweets/search/recent?query=${query}&max_results=10`,
        { Authorization: `Bearer ${process.env.X_BEARER_TOKEN}` }
      );
      const count = Array.isArray(result.data) ? result.data.length : 0;
      console.log(`X API v2 最近检索返回 ${count} 条推文线索；当前已合并 ${xItems.length} 条 X 热门精选资源。`);
      return;
    } catch (error) {
      console.warn(`[警告] X API v2 请求失败 (${error.message})，继续使用 curated-sources.json 中的 ${xItems.length} 条 X 精选数据。`);
      return;
    }
  }
  console.log(`X 数据：使用 data/curated-sources.json 中的 ${xItems.length} 条 X 热门精选资源（未配置 X_BEARER_TOKEN，跳过实时推文 API）。`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const curatedFile = path.join(root, "data/curated-sources.json");

  const upstreamData = await loadUpstreamData(options);

  let curated;
  if (options.githubApi) {
    console.log("正在刷新 GitHub 精选仓库实时指标...");
    curated = await refreshGithubCuratedStats(curatedFile);
  } else {
    console.log("已跳过 GitHub REST API 元数据刷新 (--no-github-api)。");
    curated = JSON.parse(await readFile(curatedFile, "utf8"));
  }

  await refreshXDataInfo(curated);

  const summary = await importResources({ root, data: upstreamData, curatedFile });
  console.log(
    `数据合并完成：共 ${summary.total} 条` +
    `（上游 GitHub: ${summary.upstreamCount}，GitHub 精选: ${summary.githubCount}，X 热门: ${summary.xCount}，视频精选: ${summary.featuredCount}），` +
    `清除旧推广码 ${summary.removedCodes} 个。`
  );
  console.log(`相比刷新前新增 (${summary.addedIds.length}): ${summary.addedIds.length ? summary.addedIds.join(", ") : "无"}`);
  console.log(`相比刷新前移除 (${summary.removedIds.length}): ${summary.removedIds.length ? summary.removedIds.join(", ") : "无"}`);

  if (options.build) {
    await execFileAsync(process.execPath, [path.join(root, "scripts/build-static.mjs")], { cwd: root });
    console.log("已重新生成静态构建目录 dist/。");
  } else {
    console.log("已跳过静态构建 (--no-build)。");
  }
}

main().catch((error) => {
  console.error("[刷新失败]", error.message);
  process.exit(1);
});
