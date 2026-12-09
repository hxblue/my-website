# Chenblue 个人作品集与技术博客开发指令

## 项目概述
- **站点名称**：Chenblue（域名：`https://www.chblue.cc`，对外品牌统一使用 `Chenblue`，不要混用 `Chblue`）
- **技术栈**：Hexo 8 + Butterfly 5.7 主题 + 自定义页面渲染脚本（[scripts/chblue-pages.js](scripts/chblue-pages.js)）+ 自定义编辑风样式（[source/css/chblue.css](source/css/chblue.css)）
- **部署平台**：Vercel（配置见 [vercel.json](vercel.json)，构建命令 `npm run build`，输出目录 `public/`）

## 分支管理与部署规范（重要）
- **主干与生产分支**：`main`（`origin/main`）是默认分支和 Vercel 生产部署分支。
- **历史分支说明**：`hexo-site` 是早期从 React 迁移到 Hexo 时的过渡分支，现已合并入 `main`。日常开发和发布应直接在 `main` 分支（或从 `main` 切出的特性分支合并回 `main`）进行，**不要只推送到 `hexo-site` 导致线上未触发部署**。
- **提交前检查**：
  1. 确认当前分支：`git branch --show-current`（生产发布务必在 `main`）。
  2. 运行 `npm run build` 确保 Hexo 静态构建零报错。
  3. Commit 遵循 Conventional Commits（`feat:` / `fix:` / `style:` / `chore:`），并写清楚改动摘要，便于版本回溯。
- **上线方式**：推送到 `origin/main` 后，Vercel 会自动构建并部署到 `https://www.chblue.cc`。

## 内容与数据驱动结构
- `source/_data/profile.yml`：首页 Hero、求职状态卡片（`status.json`）、能力简介与联系方式。
- `source/_data/projects.yml`：代表项目列表（首页与 `/projects/` 共用）。
- `source/_data/skills.yml`：首页技能卡片分组。
- `source/_data/resume.yml`：在线简历 `/resume/` 数据源（公开脱敏版）。
- `source/images/qrcode/`：深浅色站点二维码与分享名片（由 `node tools/generate-qr.mjs` 生成）。

## 设计与开发规范
- **编辑风视觉统一**：暖白浅色（`#fafaf7`）/ 深黑暗色（`#0e0e0d`）双主题自适应，亮橙强调色（`#ff6b35` / `#ff7a45`），衬线标题 + 等宽元信息。
- **性能与适配**：图片使用 `loading="lazy" decoding="async"`，确保移动端响应式与深浅色对比度正常，所有链接可点击。
- **隐私脱敏**：公开页面（尤其是 `/resume/`）严禁暴露个人手机号、微信号、精确住址等敏感信息；完整版简历通过邮箱按需索取。
- **保持简洁**：避免过度设计，优先复用 `source/css/chblue.css` 中现有的 `--cb-*` 设计变量与 `.cb-*` 组件样式。
