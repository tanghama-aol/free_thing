# 免费事

一个用于收集免费资源、查看使用条件并留下评论和星级评分的小型网站。

## 运行

需要 Node.js 20 或更新版本。

运行 npm run dev 后打开 http://localhost:5173。

资源列表从 data/sites.json 读取。邀请码或邀请链接在 data/invites.json 中按资源 ID 配置，两项留空时，页面使用资源数据里的无推广入口。评论和星级评分保存在 data/reviews.json。

手动修改邀请数据后，重启 Node 服务即可生效。原始资源需要重新整理时，可以把 JSON 文件路径传给 npm run prepare:data -- 原始文件路径。整理过程会清除旧推广参数，并保留当前 data/invites.json 配置。

## 更新内容

AI Coding 资源清单整理自 https://panxunying.github.io/ai-coding-welfare/，MIT 许可保存在 NOTICE.txt。原清单里的推广码和带码注册链接已清除。新增 Gemini 与 Google Colab 条目，并链接到用户提供的视频。Colab 免费资源和限制以 Google Colab 官方说明为准。

这是带本地 JSON 存储的 Node 服务。若部署到静态托管平台，评论 API 需要迁移到能持久化写入数据的服务。
