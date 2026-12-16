const $ = (selector) => document.querySelector(selector);
const root = document.documentElement;
const icons = ["✳", "◌", "⌘", "⟁", "◈", "✺", "◒", "⌁", "◉", "⊹", "⟡"];
const accentClasses = ["tone-lime", "tone-lavender", "tone-peach", "tone-blue", "tone-yellow"];
const pageSize = 9;
const state = { meta: {}, items: [], invites: {}, reviews: [], filter: "全部", query: "", sort: "recommended", count: pageSize, selected: null, staticMode: false };
const categoryColor = { 视频教程: "tone-lime", "GitHub 精选": "tone-yellow", "X 热门": "tone-blue", 每日福利: "tone-lavender", 注册额度: "tone-peach", 免费资源: "tone-blue" };
let toastTimeout;

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character]);
}

function summary(item) {
  return String(item.subtitle || item.credits?.dailyNote || item.highlights?.[0] || "查看资源页面，了解免费内容和使用条件。").trim();
}

function formatStarCount(stars) {
  const count = Number(stars || 0);
  return count >= 1000 ? (count / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(count);
}

function reviewsFor(id) {
  return state.reviews.filter((review) => review.itemId === id);
}

function apiUrl(endpoint) {
  return new URL("api/" + endpoint, document.baseURI);
}

async function staticData(file) {
  const response = await fetch(new URL("data/" + file, document.baseURI));
  if (!response.ok) throw new Error("无法读取静态资源数据");
  return response.json();
}

function reviewStats(id) {
  const reviews = reviewsFor(id);
  const average = reviews.length ? reviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / reviews.length : 0;
  return { reviews, average };
}

function stars(value, className = "stars") {
  return '<span class="' + className + '" aria-label="' + (value ? value.toFixed(1) + " / 5" : "尚无评分") + '">' +
    [1, 2, 3, 4, 5].map((number) => '<span class="' + (number <= Math.round(value) ? "star-filled" : "star-empty") + '">★</span>').join("") + "</span>";
}

function visibleItems() {
  const query = state.query.toLocaleLowerCase();
  const result = state.items.filter((item) => {
    const categoryMatches = state.filter === "全部" || (item.category || "免费资源") === state.filter;
    const haystack = [item.name, item.subtitle, item.category, ...(item.tags || []), ...(item.highlights || [])].join(" ").toLocaleLowerCase();
    return categoryMatches && (!query || haystack.includes(query));
  });
  if (state.sort === "rating") result.sort((a, b) => reviewStats(b.id).average - reviewStats(a.id).average || reviewStats(b.id).reviews.length - reviewStats(a.id).reviews.length || a.name.localeCompare(b.name, "zh-CN"));
  else result.sort((a, b) => Number(Boolean(b.recommended)) - Number(Boolean(a.recommended)) || a.name.localeCompare(b.name, "zh-CN"));
  return result;
}

function renderFilters() {
  const categories = ["全部", ...new Set(state.items.map((item) => item.category || "免费资源"))];
  $("#filters").innerHTML = categories.map((category) => '<button class="filter-chip ' + (state.filter === category ? "is-active" : "") + '" type="button" data-filter="' + escapeHtml(category) + '">' + escapeHtml(category) + '<span>' + (category === "全部" ? state.items.length : state.items.filter((item) => (item.category || "免费资源") === category).length) + "</span></button>").join("");
}

function renderCards() {
  const all = visibleItems();
  const shown = all.slice(0, state.count);
  $("#item-count").textContent = String(state.items.length).padStart(2, "0");
  const eyebrowIndex = $("#eyebrow-index");
  if (eyebrowIndex) eyebrowIndex.textContent = "NO. 001—" + String(state.items.length).padStart(3, "0");
  const dataUpdated = $("#data-updated");
  if (dataUpdated && state.meta?.lastImported) dataUpdated.textContent = "更新于 " + state.meta.lastImported + " · 数据以官网当前规则为准";
  $("#result-count").textContent = all.length + " 件在这里" + (state.filter !== "全部" ? " · " + state.filter : " · 现在从第 1 件开始找") + (state.staticMode ? " · 静态只读模式" : "");
  $("#empty-state").hidden = all.length > 0;
  $("#resource-grid").innerHTML = shown.map((item, index) => {
    const stats = reviewStats(item.id);
    const invite = state.invites[item.id] || {};
    const link = invite.url || item.signupUrl || item.homeUrl;
    const subtitle = summary(item);
    const tags = (item.tags || []).slice(0, 2).map((tag) => '<span>' + escapeHtml(tag) + "</span>").join("");
    const hasStars = item.credits?.signup == null && item.githubStats?.stars != null;
    const amount = hasStars
      ? formatStarCount(item.githubStats.stars)
      : item.credits?.signup == null ? "值得看看" : Number(item.credits.signup).toLocaleString("zh-CN") + "";
    const unit = hasStars
      ? "GitHub Stars"
      : item.credits?.unit === "site-usd" ? "站内额度" : item.credits?.unit === "usd" ? "USD" : item.credits?.unit === "cny" ? "元" : item.credits?.unit === "point" ? "积分" : item.credits?.unit === "free" ? "免费层" : item.credits?.unit || "初始额度";
    const categoryClass = categoryColor[item.category] || accentClasses[index % accentClasses.length];
    return '<article class="resource-card ' + categoryClass + '" style="--card-delay:' + Math.min(index * 40, 360) + 'ms"><button class="card-main" type="button" data-open="' + escapeHtml(item.id) + '" aria-label="查看 ' + escapeHtml(item.name) + ' 详情">' +
      '<span class="card-top"><span class="card-category"><i></i>' + escapeHtml(item.category || "免费资源") + '</span>' + (item.recommended ? '<span class="recommended">本周精选 <span>✳</span></span>' : '<span class="card-number">N° ' + String(index + 1).padStart(3, "0") + "</span>") + '</span>' +
      '<span class="card-icon" aria-hidden="true">' + icons[index % icons.length] + '</span>' +
      '<span class="card-title">' + escapeHtml(item.name) + '</span>' +
      '<span class="card-description">' + escapeHtml(subtitle) + '</span>' +
      '<span class="card-tags">' + tags + '</span></button>' +
      '<div class="card-bottom"><span class="card-credit"><strong>' + escapeHtml(amount) + '</strong><span>' + escapeHtml(unit) + '</span></span><button class="card-review" type="button" data-open="' + escapeHtml(item.id) + '" aria-label="查看 ' + escapeHtml(item.name) + ' 的评分和评论">' + stars(stats.average, "stars compact-stars") + '<span>' + (stats.reviews.length ? stats.average.toFixed(1) + " · " + stats.reviews.length + " 条" : "写第一条") + '</span></button><a class="card-visit" href="' + escapeHtml(link || "#") + '" target="_blank" rel="noopener noreferrer" aria-label="打开 ' + escapeHtml(item.name) + ' 资源入口">↗</a></div></article>';
  }).join("");
  $("#load-more").hidden = state.count >= all.length;
}

function renderReviewList(item) {
  const reviews = reviewStats(item.id).reviews;
  if (!reviews.length) return '<div class="review-empty"><span>✳</span><p>还没有人分享体验。</p><p>用过之后，来写下第一条吧。</p></div>';
  return '<div class="review-list">' + reviews.slice(0, 12).map((review) => {
    const date = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "short", day: "numeric" }).format(new Date(review.createdAt));
    return '<article class="review-entry"><div class="review-entry-top"><div><strong>' + escapeHtml(review.name || "匿名访客") + '</strong><span class="review-date">' + escapeHtml(date) + '</span></div>' + stars(Number(review.rating), "stars compact-stars") + '</div><p>' + escapeHtml(review.message) + '</p></article>';
  }).join("") + "</div>";
}

function formatDetails(item) {
  const invite = state.invites[item.id] || {};
  const link = invite.url || item.signupUrl || item.homeUrl;
  const facts = [];
  const credit = item.credits || {};
  if (credit.signup != null) facts.push('<div><span>注册可得</span><strong>' + escapeHtml(credit.signup) + " " + escapeHtml(credit.unit === "site-usd" ? "站内额度" : credit.unit === "usd" ? "美元" : credit.unit || "额度") + "</strong></div>");
  if (credit.dailyCheckin != null) facts.push('<div><span>每日签到</span><strong>' + escapeHtml(credit.dailyCheckin) + " " + escapeHtml(credit.unit || "额度") + "</strong></div>");
  if (credit.dailyNote) facts.push('<div><span>每日福利</span><strong>' + escapeHtml(credit.dailyNote) + "</strong></div>");
  if (item.githubStats?.stars != null) {
    facts.push('<div><span>GitHub Stars</span><strong>★ ' + escapeHtml(Number(item.githubStats.stars).toLocaleString("zh-CN")) + "</strong></div>");
    if (item.githubStats.pushedAt) facts.push('<div><span>最近更新</span><strong>' + escapeHtml(item.githubStats.pushedAt) + "</strong></div>");
  }
  const highlights = (item.highlights || []).slice(0, 5).map((text) => "<li>" + escapeHtml(text) + "</li>").join("");
  const guide = (item.guide || []).map((text) => "<li>" + escapeHtml(text) + "</li>").join("");
  const requirements = (item.register?.requirements || []).slice(0, 5).map((text) => "<li>" + escapeHtml(text) + "</li>").join("");
  const caveats = (item.caveats || []).slice(0, 4).map((text) => "<li>" + escapeHtml(text) + "</li>").join("");
  const stats = reviewStats(item.id);
  const video = item.video ? '<a class="video-preview" href="' + escapeHtml(item.video.url) + '" target="_blank" rel="noopener noreferrer" aria-label="在 YouTube 打开视频：' + escapeHtml(item.video.title) + '"><img src="https://i.ytimg.com/vi/' + encodeURIComponent(item.video.id) + '/hqdefault.jpg" alt="' + escapeHtml(item.video.title) + '" loading="lazy" /><span class="video-preview-play" aria-hidden="true"><i></i></span><span class="video-preview-label">打开视频教程 · YouTube ↗</span></a>' : "";
  return '<div class="detail-cover ' + (categoryColor[item.category] || "tone-lime") + '"><span>' + icons[Math.abs(item.name.length) % icons.length] + '</span><span class="detail-index">FREE THING · ' + escapeHtml(String(item.id).toUpperCase()) + '</span></div>' +
    '<div class="detail-body"><span class="card-category"><i></i>' + escapeHtml(item.category || "免费资源") + " · " + (item.tags || []).slice(0, 2).map(escapeHtml).join(" / ") + '</span>' +
    '<h2 id="detail-title">' + escapeHtml(item.name) + '</h2><p class="detail-subtitle">' + escapeHtml(summary(item)) + '</p>' +
    '<div class="detail-rating">' + stars(stats.average, "stars") + '<strong>' + (stats.reviews.length ? stats.average.toFixed(1) : "新收录") + '</strong><span>' + stats.reviews.length + " 条体验" + '</span></div>' + video +
    (facts.length ? '<div class="credit-facts">' + facts.join("") + '</div>' : "") +
    (highlights ? '<section class="detail-section"><h3>这件免费事</h3><ul class="detail-points">' + highlights + '</ul></section>' : "") +
    (guide ? '<section class="detail-section"><h3>开始使用</h3><ol class="detail-steps">' + guide + '</ol></section>' : "") +
    (requirements ? '<section class="detail-section"><h3>领取条件</h3><ul class="detail-points">' + requirements + '</ul></section>' : "") +
    (caveats ? '<section class="detail-section detail-caveats"><h3>开始之前</h3><ul class="detail-points">' + caveats + '</ul></section>' : "") +
    (invite.code ? '<div class="invite-panel"><div><span>本项目的邀请码</span><code id="invite-code">' + escapeHtml(invite.code) + '</code></div><button type="button" id="copy-invite" class="copy-invite">复制</button></div>' : "") +
    '<div class="detail-actions"><a class="primary-link" href="' + escapeHtml(link || "#") + '" target="_blank" rel="noopener noreferrer">' + (invite.url ? "打开邀请入口 ↗" : "访问官网 ↗") + '</a>' + (item.docsUrl ? '<a class="source-link" href="' + escapeHtml(item.docsUrl) + '" target="_blank" rel="noopener noreferrer">官方说明 ↗</a>' : "") + '</div>' +
    '<section class="review-section" aria-labelledby="reviews-title"><div class="review-heading"><div><p class="eyebrow dark-eyebrow">REAL EXPERIENCES</p><h3 id="reviews-title">用过的人怎么说？</h3></div><span>' + stats.reviews.length + " 条" + '</span></div>' + renderReviewList(item) +
    '<form class="review-form" id="review-form"><p class="eyebrow dark-eyebrow">留下你的评分</p><div class="rating-picker"><span>点一颗星</span><div class="rating-input" role="radiogroup" aria-label="选择星级评分">' + [1, 2, 3, 4, 5].map((number) => '<button type="button" class="rating-star" data-rating="' + number + '" aria-label="' + number + ' 星" aria-checked="false" role="radio">★</button>').join("") + '</div><strong id="rating-label">未评分</strong></div><input class="review-name" name="name" maxlength="24" placeholder="怎么称呼你（选填）" aria-label="昵称" /><textarea name="message" maxlength="800" minlength="2" required placeholder="分享一下你的体验、领取条件或值得留意的地方…" aria-label="你的评论"></textarea><div class="form-submit-row"><span>评论保存在这个项目的数据目录里。</span><button class="submit-review" type="submit">发布评论 <span>↗</span></button></div></form></section></div>';
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove("is-visible"), 2400);
}

function renderDetail(item) {
  $("#detail-content").innerHTML = formatDetails(item);
  if (!state.staticMode) return;
  const form = $("#review-form");
  const notice = document.createElement("p");
  notice.className = "static-review-notice";
  notice.textContent = "静态托管仅支持浏览，评论无法保存；评论功能请使用本地服务。";
  form.prepend(notice);
  form.querySelectorAll("input, textarea, button").forEach((control) => {
    control.disabled = true;
  });
}

function openDetail(id) {
  const item = state.items.find((entry) => entry.id === id);
  if (!item) return;
  state.selected = item;
  renderDetail(item);
  $("#detail-dialog").showModal();
}

async function loadReviews() {
  const response = await fetch(apiUrl("reviews"));
  if (!response.ok) throw new Error("无法读取评论");
  state.reviews = await response.json();
}

async function load() {
  try {
    const [dataResponse, reviewResponse] = await Promise.all([fetch(apiUrl("items")), fetch(apiUrl("reviews"))]);
    let data;
    if (dataResponse.status === 404 && reviewResponse.status === 404) {
      const [sites, invites, reviews] = await Promise.all([
        staticData("sites.json"),
        staticData("invites.json"),
        staticData("reviews.json")
      ]);
      data = { meta: sites.meta, items: sites.sites, invites };
      state.reviews = reviews;
      state.staticMode = true;
    } else {
      if (!dataResponse.ok || !reviewResponse.ok) throw new Error("读取数据失败");
      data = await dataResponse.json();
      state.reviews = await reviewResponse.json();
    }
    state.meta = data.meta || {};
    state.items = data.items || [];
    state.invites = data.invites || {};
    $("#feature-image").src = "https://i.ytimg.com/vi/Jiqw82JgJ0c/hqdefault.jpg";
    renderFilters();
    renderCards();
  } catch (error) {
    $("#result-count").textContent = "资源库暂时没有连接，请重启本地服务。";
    $("#resource-grid").innerHTML = "";
    $("#empty-state").hidden = false;
  }
}

$("#search").addEventListener("input", (event) => {
  state.query = event.currentTarget.value.trim();
  state.count = pageSize;
  renderCards();
});

document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    $("#search").focus();
  }
  if (event.key === "Escape" && $("#detail-dialog").open) $("#detail-dialog").close();
});

$("#filters").addEventListener("click", (event) => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  state.filter = button.dataset.filter;
  state.count = pageSize;
  renderFilters();
  renderCards();
});

document.querySelectorAll("[data-sort]").forEach((button) => button.addEventListener("click", () => {
  state.sort = button.dataset.sort;
  document.querySelectorAll("[data-sort]").forEach((entry) => entry.classList.toggle("is-selected", entry === button));
  renderCards();
}));

$("#resource-grid").addEventListener("click", (event) => {
  const button = event.target.closest("[data-open]");
  if (button) openDetail(button.dataset.open);
});

$("#feature-open").addEventListener("click", () => openDetail("gemini-colab"));
$("#load-more").addEventListener("click", () => {
  state.count += pageSize;
  renderCards();
});
$("#dialog-close").addEventListener("click", () => $("#detail-dialog").close());
$("#detail-dialog").addEventListener("click", (event) => {
  if (event.target === $("#detail-dialog")) $("#detail-dialog").close();
});

$("#detail-content").addEventListener("click", async (event) => {
  const star = event.target.closest("[data-rating]");
  if (star) {
    const selected = Number(star.dataset.rating);
    $("#rating-label").textContent = ["", "不太推荐", "有待改进", "还不错", "很满意", "强烈推荐"][selected];
    document.querySelectorAll(".rating-star").forEach((button) => {
      const active = Number(button.dataset.rating) <= selected;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-checked", String(Number(button.dataset.rating) === selected));
    });
    $("#review-form").dataset.rating = String(selected);
  }
  if (event.target.closest("#copy-invite")) {
    const code = $("#invite-code")?.textContent || "";
    try {
      await navigator.clipboard.writeText(code);
      showToast("邀请码已复制");
    } catch {
      showToast("邀请码：" + code);
    }
  }
});

$("#detail-content").addEventListener("submit", async (event) => {
  if (event.target.id !== "review-form") return;
  event.preventDefault();
  const form = event.target;
  const rating = Number(form.dataset.rating || 0);
  if (!rating) return showToast("先选一个星级评分");
  const submit = form.querySelector(".submit-review");
  submit.disabled = true;
  try {
    const response = await fetch(apiUrl("reviews"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: state.selected.id, name: form.elements.name.value, message: form.elements.message.value, rating })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "评论没有成功保存");
    state.reviews.unshift(result);
    renderDetail(state.selected);
    renderCards();
    showToast("评论已保存，谢谢你分享体验");
  } catch (error) {
    showToast(error.message || "评论没有成功保存");
    submit.disabled = false;
  }
});

load();
