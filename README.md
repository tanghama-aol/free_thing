# 免费事

一个用于收集免费资源、查看使用条件并留下评论和星级评分的小型网站。

## 运行

需要 Node.js 20 或更新版本。

运行 npm run dev 后打开 http://localhost:5173。

资源列表从 data/sites.json 读取。邀请码或邀请链接在 data/invites.json 中按资源 ID 配置，两项留空时，页面使用资源数据里的无推广入口。评论和星级评分保存在 data/reviews.json。

手动修改邀请数据后，重启 Node 服务即可生效。原始资源需要重新整理时，可以把 JSON 文件路径传给 `npm run prepare:data -- 原始文件路径`。整理过程会清除旧推广参数，并保留当前 `data/invites.json` 配置。

需要一键同步上游 GitHub 仓库（`panxunying/ai-coding-welfare`）、刷新 `data/curated-sources.json` 中 GitHub 精选仓库的实时 Stars/更新时间、合并 X 热门精选条目并重建 `dist/` 时，运行：

```bash
npm run refresh:data
```

如果只需要按当前 `data/` 重新生成静态站点，可运行 `npm run build`（即 `node scripts/build-static.mjs`）。

## 本机配置命令

仓库提供 `scripts/sysinfo.py`，用于打印当前运行环境的系统、CPU、GPU/显示、内存、磁盘、网络和运行时版本：

- `npm run sysinfo`（输出纯 JSON 时可用 `npm run -s sysinfo -- --json`）
- `./scripts/sysinfo.py`（支持 `--json`、`--no-color`、`-h`）
- 如需在任意目录直接运行 `sysinfo`，可执行 `ln -sf "$PWD/scripts/sysinfo.py" ~/.local/bin/sysinfo` 或 `npm link`。

## 部署

GitHub Actions 会在推送到 `main` 后部署到 GitHub Pages 和 Cloudflare Pages；Pull Request 只检查构建。首次使用前：

1. 在仓库 Settings → Pages 中将 Build and deployment 的 Source 设为 GitHub Actions。
2. 在 Cloudflare 创建一个 Pages 项目，并在仓库 Actions secrets 中添加 `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID` 和 `CLOUDFLARE_PAGES_PROJECT`。API Token 需要 Cloudflare Pages 编辑权限。

也可以运行 `node scripts/build-static.mjs`，静态部署文件会生成到 `dist/`。静态托管支持浏览资源和已有评论，但不支持提交新评论；评论写入仍需要运行 Node 服务或接入持久化 API。

## 更新内容

AI Coding 资源清单整理自 https://panxunying.github.io/ai-coding-welfare/，MIT 许可保存在 NOTICE.txt。原清单里的推广码和带码注册链接已清除。新增 Gemini 与 Google Colab 条目，并链接到用户提供的视频。Colab 免费资源和限制以 Google Colab 官方说明为准。

这是带本地 JSON 存储的 Node 服务。若部署到静态托管平台，评论 API 需要迁移到能持久化写入数据的服务。
