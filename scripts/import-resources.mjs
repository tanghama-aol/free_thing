import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const referralKey = /^(?:aff|ref|invite|invitecode|i|start|referral|referralcode)$/i;
const referralQuery = /[?&#](?:aff|ref|invite|invitecode|i|start|referral|referralcode)=([^&#\s)<>"，。]+)/gi;
const referralPath = /\/(?:r|referral|invite|invitation)\/([^/?#]+)/i;

const descriptions = {
  docode: "注册提供站内体验额度，支持 Claude 与 GPT，另有免费抽奖活动。",
  redapi: "注册后进群绑定账号领取订阅额度，支持 Anthropic 与 OpenAI 协议。",
  chatflowsai: "提供每日签到额度的公益站。注册条件与领取流程请先查看站方说明。",
  xingchi: "通过 Telegram 管家使用模型服务，具体开放条件和可领额度以站内为准。",
  jarvis: "提供签到奖励的 AI 资源，实际领取金额与使用条件以登录后台为准。",
  muse: "面向 AI 编程的服务，免费活动可能需要兑换码，使用前请核对活动条件。",
  keyruo: "通过站内兑换与每日签到获得积分，领取条件以官网说明为准。",
  openminds: "支持 Claude Code 与 Codex 的编程资源，免费额度条件以官网为准。",
  anyrouter: "提供免费体验和签到额度的模型中转站，查看当前注册与模型规则。",
  omniai: "AI 编程资源，部分活动需要站方邀请码。实际开放状态以官网为准。",
  gorouter: "AI 模型中转服务，查看站内可领取的体验额度与使用规则。",
  tabitoken: "支持 AI 编程工具的模型服务，具体免费额度与领取方式以站内为准。",
  kktoken: "注册赠送基础额度并支持每日签到，适合了解 AI 编程资源的使用方式。",
  cheapcodex: "AI 编程中转资源，可通过每日签到领取额度。先确认当前开放条件。",
  omnirush: "每周提供免费 tokens 的 AI 编程资源，周期和实际额度以后台规则为准。",
  flushapi: "提供注册体验额度的 New API 网关，支持 GitHub 登录。"
};

function decode(value) {
  let result = value;
  for (let i = 0; i < 4; i += 1) {
    try {
      const next = decodeURIComponent(result);
      if (next === result) break;
      result = next;
    } catch { break; }
  }
  return result;
}

function createCleaner(rawSites) {
  const oldCodes = new Set();

  function collect(value) {
    if (typeof value === "string") {
      const decoded = decode(value);
      for (const match of decoded.matchAll(referralQuery)) {
        const code = match[1];
        if (code.length >= 3) oldCodes.add(code);
        if (/^(?:inv|ref)_/.test(code)) oldCodes.add(code.slice(4));
      }
      const pathCode = /^https?:\/\//.test(value) && decoded.match(referralPath)?.[1];
      if (pathCode) oldCodes.add(pathCode);
      return;
    }
    if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object") {
      if (typeof value.inviteCode === "string" && value.inviteCode) oldCodes.add(value.inviteCode);
      Object.values(value).forEach(collect);
    }
  }
  collect(rawSites);

  const hasOldCode = (text) => [...oldCodes].some((code) => decode(text).includes(code));

  function cleanUrl(text, fallback = "") {
    if (!text) return "";
    try {
      const url = new URL(text);
      if (url.protocol !== "https:" && url.protocol !== "http:") return fallback;
      if (referralPath.test(url.pathname)) return fallback || url.origin + "/";
      for (const [key, value] of url.searchParams) {
        if (referralKey.test(key) || hasOldCode(value)) url.searchParams.delete(key);
      }
      if (hasOldCode(url.hash)) url.hash = url.hash.split("?")[0];
      if (hasOldCode(url.toString())) return fallback || url.origin + "/";
      return url.toString();
    } catch { return fallback; }
  }

  function cleanText(text) {
    if (typeof text !== "string") return "";
    return text.split(/[。；;\n]/u)
      .filter((part) => !hasOldCode(part) && !/本(?:页面?|仓库|站)(?:的)?(?:邀请|专属链接|推荐链接)|邀请码\s*[=＝]|填(?:写|入)?.{0,12}邀请码|通过.*邀请链接.*(?:额外|额|送|奖励)|邀请注册\s*[$¥￥]?\d/iu.test(part))
      .join("。").replace(/(?:^|。)\s*。+/g, "。").trim();
  }

  function clean(value, key = "", fallback = "") {
    if (Array.isArray(value)) return value.map((child) => clean(child, key, fallback)).filter((child) => child !== "");
    if (value && typeof value === "object") {
      const result = {};
      const safeFallback = value.homeUrl ? cleanUrl(value.homeUrl, fallback) : fallback;
      for (const [name, child] of Object.entries(value)) {
        if (/^inviteCode$/i.test(name)) continue;
        result[name] = clean(child, name, safeFallback);
      }
      return result;
    }
    if (typeof value !== "string") return value;
    if (/^https?:\/\//i.test(value) && !/\s/.test(value)) return cleanUrl(value, fallback);
    if (/Url$/i.test(key)) return cleanUrl(value, fallback);
    return cleanText(value);
  }

  return { clean, removedCodes: oldCodes.size };
}

async function readJsonOptional(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

export async function importResources(options = {}) {
  const root = options.root ? path.resolve(options.root) : defaultRoot;
  const outputSitesFile = path.join(root, "data/sites.json");
  const curatedFile = path.resolve(root, options.curatedFile || "data/curated-sources.json");

  let original = options.data;
  if (!original) {
    const input = path.resolve(root, options.input || "data/sites.json");
    original = JSON.parse(await readFile(input, "utf8"));
  }
  if (!original || !Array.isArray(original.sites)) {
    throw new Error("资源数据必须包含 sites 数组");
  }

  const previousData = await readJsonOptional(outputSitesFile, { sites: [] });
  const previousIds = new Set((previousData.sites || []).map((site) => site.id).filter(Boolean));

  const curated = await readJsonOptional(curatedFile, { featured: [], github: [], x: [] });
  const featured = Array.isArray(curated.featured) ? curated.featured : [];
  const githubCurated = Array.isArray(curated.github) ? curated.github : [];
  const xCurated = Array.isArray(curated.x) ? curated.x : [];
  const curatedIds = new Set([...featured, ...githubCurated, ...xCurated].map((site) => site.id));

  const rawUpstream = original.sites.filter(
    (site) => site && site.id && !curatedIds.has(site.id) && site.sourceType !== "github-curated" && site.sourceType !== "x-curated"
  );
  const { clean, removedCodes } = createCleaner(rawUpstream);

  const upstreamSites = rawUpstream.map((raw) => {
    const site = clean(raw, "", raw.homeUrl || "");
    site.credits ||= {};
    site.credits.invite = null;
    site.category = site.credits.dailyCheckin || site.credits.dailyQuota || site.credits.dailyNote
      ? "每日福利" : site.credits.signup != null ? "注册额度" : "免费资源";
    site.subtitle = descriptions[site.id] || site.subtitle || site.credits.note || site.highlights?.[0] || "查看资源入口和免费条件，再决定是否使用。";
    site.tags = (site.tags || []).filter((tag) => !/邀请|首日.*\d|^新人.*\d/.test(tag));
    site.sourceType = "upstream-github";
    if (/注册邀请码|邀请码注册|填写.{0,6}邀请码/.test(JSON.stringify(raw.register || {}))) {
      site.register ||= {};
      site.register.requirements ||= [];
      site.register.requirements.unshift("注册可能需要站方发放的邀请码，请到官方入口查看申请方式。当前未配置本项目的邀请码。");
    }
    return site;
  });

  const sites = [...featured, ...githubCurated, ...xCurated, ...upstreamSites];

  const ids = new Set();
  for (const site of sites) {
    if (!site.id || ids.has(site.id)) throw new Error("资源 ID 重复或为空: " + (site.id || "(empty)"));
    ids.add(site.id);
  }

  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const data = {
    meta: {
      title: "免费事 · 免费资源收藏集",
      tagline: "每次发现，收集一件值得试试的免费东西。",
      source: "https://panxunying.github.io/ai-coding-welfare/",
      sources: {
        upstreamGithub: {
          repo: "panxunying/ai-coding-welfare",
          url: "https://panxunying.github.io/ai-coding-welfare/",
          count: upstreamSites.length
        },
        githubCurated: {
          file: "data/curated-sources.json#github",
          count: githubCurated.length
        },
        xCurated: {
          file: "data/curated-sources.json#x",
          count: xCurated.length
        },
        featured: {
          file: "data/curated-sources.json#featured",
          count: featured.length
        }
      },
      lastImported: today,
      lastRefreshedAt: now.toISOString(),
      sourceLicense: "MIT"
    },
    sites
  };

  const inviteFile = path.join(root, "data/invites.json");
  const existingInvites = await readJsonOptional(inviteFile, {});
  const invites = Object.fromEntries(sites.map((site) => [site.id, existingInvites[site.id] || { code: "", url: "" }]));
  for (const [id, entry] of Object.entries(existingInvites)) {
    if (!(id in invites) && entry && (entry.code || entry.url)) {
      invites[id] = entry;
    }
  }

  await writeFile(outputSitesFile, JSON.stringify(data, null, 2) + "\n", "utf8");
  await writeFile(inviteFile, JSON.stringify(invites, null, 2) + "\n", "utf8");

  const addedIds = [...ids].filter((id) => !previousIds.has(id));
  const removedIds = [...previousIds].filter((id) => !ids.has(id));

  return {
    total: sites.length,
    upstreamCount: upstreamSites.length,
    githubCount: githubCurated.length,
    xCount: xCurated.length,
    featuredCount: featured.length,
    removedCodes,
    addedIds,
    removedIds
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = await importResources({ input: process.argv[2] });
  console.log(
    `Imported ${result.total} resources (upstream: ${result.upstreamCount}, GitHub curated: ${result.githubCount}, X curated: ${result.xCount}, featured: ${result.featuredCount}). ` +
    `Removed ${result.removedCodes} old referral codes. Existing invite configuration preserved.`
  );
}
