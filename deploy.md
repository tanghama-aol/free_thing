已添加双平台部署工作流：deploy.yml。推送到 main 时会部署到 GitHub Pages 和 Cloudflare Pages；Pull Request 只运行构建。

首次部署前：

在仓库 Settings → Pages 将 Source 设为 GitHub Actions。
在 Cloudflare 创建 Pages 项目，并在仓库 Actions secrets 添加 CLOUDFLARE_API_TOKEN、CLOUDFLARE_ACCOUNT_ID、CLOUDFLARE_PAGES_PROJECT。
静态托管支持浏览资源和已有评论，但不支持提交新评论；页面会标示只读模式。部署说明见 README.md，本地可用 node scripts/build-static.mjs 生成 dist/。

验证：构建、JS 语法、工作流 YAML 和静态子路径 HTTP 检查均通过。浏览器测试因环境未安装 Playwright 未运行。