import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const input = path.resolve(root, process.argv[2] || "data/sites.json");
const original = JSON.parse(await readFile(input, "utf8"));
if (!Array.isArray(original.sites)) throw new Error("资源数据必须包含 sites 数组");

const referralKey = /^(?:aff|ref|invite|invitecode|i|start|referral|referralcode)$/i;
const referralQuery = /[?&#](?:aff|ref|invite|invitecode|i|start|referral|referralcode)=([^&#\s)<>"，。]+)/gi;
const referralPath = /\/(?:r|referral|invite|invitation)\/([^/?#]+)/i;
const oldCodes = new Set();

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
collect(original);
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

const sites = original.sites.filter((site) => site.id !== "gemini-colab").map((raw) => {
  const site = clean(raw, "", raw.homeUrl || "");
  site.credits ||= {};
  site.credits.invite = null;
  site.category = site.credits.dailyCheckin || site.credits.dailyQuota || site.credits.dailyNote
    ? "每日福利" : site.credits.signup != null ? "注册额度" : "免费资源";
  site.subtitle = descriptions[site.id] || site.subtitle || site.credits.note || site.highlights?.[0] || "查看资源入口和免费条件，再决定是否使用。";
  site.tags = (site.tags || []).filter((tag) => !/邀请|首日.*\d|^新人.*\d/.test(tag));
  if (/注册邀请码|邀请码注册|填写.{0,6}邀请码/.test(JSON.stringify(raw.register || {}))) {
    site.register ||= {};
    site.register.requirements ||= [];
    site.register.requirements.unshift("注册可能需要站方发放的邀请码，请到官方入口查看申请方式。当前未配置本项目的邀请码。");
  }
  return site;
});

sites.unshift({
  id: "gemini-colab", name: "Gemini × Colab 助手",
  subtitle: "在符合资格的账号中直接从 Colab 调出 Gemini，生成 Python 代码、解释内容并排查报错。附相关教程视频。",
  homeUrl: "https://colab.research.google.com/", signupUrl: "https://colab.research.google.com/",
  docsUrl: "https://research.google.com/colaboratory/faq.html", category: "视频教程",
  tags: ["Gemini", "Google Colab", "笔记本 AI", "免费使用"], recommended: true,
  credits: { signup: null, invite: null, dailyCheckin: null, dailyNote: "Colab 提供免费层。计算资源、GPU 可用性和时长会动态调整。", unit: "free" },
  highlights: ["Colab 提供浏览器中的 Python 笔记本，无需本地安装。", "点击笔记本底部的 Gemini 星光图标，打开 AI 助手，可以用自然语言生成代码、解释库或协助调试。", "免费层提供计算资源，GPU 与 TPU 的可用性取决于资源供应。"],
  guide: ["打开 Colab 官网，使用 Google 账号登录并新建笔记本。", "点击笔记本底部的 Gemini 星光图标，打开对话面板。", "描述你的任务，例如“使用 pandas 读取 CSV，并画出各列的缺失值”。", "运行前检查生成的代码，确认行为和所用数据符合预期。", "如果没有 Gemini 图标，检查账号是否满足 18 岁及以上的年龄要求，并确认所在地区受支持。"],
  caveats: ["随附视频讨论 Gemini 订阅与 L4 跑 ComfyUI，涉及付费权益。视频标题中的 GPU 与时长不属于 Colab 免费层的承诺。", "Colab 免费资源和使用限制会变化，Gemini AI 功能也有账号年龄和地区要求，以 Google 官方说明为准。"],
  video: { id: "Jiqw82JgJ0c", title: "【超级个体 18】订了Gemini别只拿来聊天！每月429小时L4云端显卡跑ComfyUI，附Antigravity自动部署Skill", url: "https://www.youtube.com/watch?v=Jiqw82JgJ0c" },
  mirrors: [], community: []
});

const ids = new Set();
for (const site of sites) {
  if (!site.id || ids.has(site.id)) throw new Error("资源 ID 重复或为空");
  ids.add(site.id);
}
const data = {
  meta: { title: "免费事 · 免费资源收藏集", tagline: "每次发现，收集一件值得试试的免费东西。", source: "https://panxunying.github.io/ai-coding-welfare/", lastImported: "2026-12-16", sourceLicense: "MIT" },
  sites
};
const inviteFile = path.join(root, "data/invites.json");
let existing = {};
try { existing = JSON.parse(await readFile(inviteFile, "utf8")); }
catch (error) { if (error.code !== "ENOENT") throw error; }
const invites = Object.fromEntries(sites.map((site) => [site.id, existing[site.id] || { code: "", url: "" }]));
await writeFile(path.join(root, "data/sites.json"), JSON.stringify(data, null, 2) + "\n", "utf8");
await writeFile(inviteFile, JSON.stringify(invites, null, 2) + "\n", "utf8");
console.log("Imported " + sites.length + " resources. Removed " + oldCodes.size + " old referral codes. Existing invite configuration preserved.");
