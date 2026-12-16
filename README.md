# DevCraft · 全栈与 AI 实战指南

面向工程一线的全栈开发、云原生运维与 AI 应用体系化知识库。基于 **VitePress** 纯静态构建，**零服务器、零数据库、GitHub Pages 免费域名开箱即用**，并内置：

- 在线访问地址：<https://333huanxi.github.io/fullstack-ai-hub/>
- GitHub 仓库地址：<https://github.com/333huanxi/fullstack-ai-hub>
- 作者写作与维护手册：[WRITING_GUIDE.md](./WRITING_GUIDE.md)（完整目录结构、新增文章 3 步模板、专栏/目录管理、图片/Mermaid/测验组件与运维排障）
- 全中文界面与本地全文搜索（`Ctrl + K` 秒搜，支持中文分词）
- 浅色 / 深色双主题自适应与 Mermaid 矢量架构图自动渲染
- 基于浏览器 `localStorage` 的零数据库学习进度看板、文章底部一键打卡与随堂小测验组件

---

## 1. 本地运行与构建预览

环境要求：Node.js 18 / 20 / 22+（推荐 Node 22 LTS）。

```bash
# 安装依赖
npm install

# 启动本地热更新预览（默认 http://localhost:5173）
npm run docs:dev

# 生产构建静态站点（输出到 docs/.vitepress/dist）
npm run docs:build

# 本地预览生产构建产物
npm run docs:preview
```

---

## 2. 新增一篇文章（只需 2 步）

1. **创建 Markdown 文件**：在对应专栏目录（如 `docs/backend/`、`docs/ai/`）新建 `.md` 文件，支持标准代码高亮、Mermaid 流程图以及随堂测验组件 `<QuizCard />`；每篇教程底部会自动挂载「标记本节已学完」打卡条，无需手动引入。
2. **登记到目录配置**：打开 `docs/.vitepress/curriculum.ts`，在对应专栏的 `chapters` 数组中追加一条章节元数据，侧边栏、首页专栏导航和学习进度看板会自动同步更新。

> 完整的新增文章模板、3 种目录管理方式、本地图片 / Mermaid / `<QuizCard />` 可复制示例及排障速查，详见根目录 **[WRITING_GUIDE.md](./WRITING_GUIDE.md)**。

---

## 3. 三步推送到 GitHub 免费上线（零服务器费用）

项目已内置动态 `VITEPRESS_BASE` 配置与 `.github/workflows/deploy.yml` 自动化部署流水线，无论仓库名是什么都不会出现样式或图片 404。

### 第 1 步：在 GitHub 新建公开仓库
登录 GitHub 创建一个新仓库（本项目为 [`333huanxi/fullstack-ai-hub`](https://github.com/333huanxi/fullstack-ai-hub)，也可使用个人主页仓库 `333huanxi.github.io`）。

### 第 2 步：初始化并推送到 `main` 分支

```bash
git init -b main
git add .
git commit -m "feat: init DevCraft fullstack & AI learning hub"
git remote add origin https://github.com/333huanxi/fullstack-ai-hub.git
git push -u origin main
```

### 第 3 步：在 GitHub 仓库开启 Pages（一次性配置）
进入仓库页面 → **Settings** → 左侧菜单 **Pages** → **Build and deployment** → 将 **Source** 下拉框切换为 **GitHub Actions**。

推送后等待约 1–2 分钟，在仓库 **Actions** 页面看到 `Deploy DevCraft to GitHub Pages` 变绿后，即可通过免费域名访问：
- 本项目地址：`https://333huanxi.github.io/fullstack-ai-hub/`
- 个人主页仓库：`https://333huanxi.github.io/`

---

## 4. 后续改名或绑定自定义 `.com` / `.cn` 域名（1 分钟切换）

### 场景 A：修改 GitHub 仓库名
直接到 GitHub **Settings → General → Repository name** 改名，再在 **Actions** 手动触发一次重新部署即可；流水线会自动根据新仓库名重新计算 `VITEPRESS_BASE`，无需改动代码。

### 场景 B：绑定自己的独立域名（如 `learn.example.com`）
1. 在域名服务商处添加一条 `CNAME` 解析记录，指向 `333huanxi.github.io`。
2. 在本仓库创建文件 `docs/public/CNAME`，内容仅写一行你的域名（例如 `learn.example.com`）并推送到 `main`；流水线检测到 `docs/public/CNAME` 后会**自动把 `VITEPRESS_BASE` 切换为 `/`**。
3. 在 GitHub 仓库 **Settings → Pages → Custom domain** 填入相同域名并勾选 **Enforce HTTPS**，等待证书签发即可生效。
