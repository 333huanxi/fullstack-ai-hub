# DevCraft 写作、目录管理与发布维护指南

> 本文档位于仓库根目录（`docs/` 之外），仅供站点作者维护与查用，**不会**被 VitePress 构建到线上读者页面中。
>
> - 在线站点：<https://333huanxi.github.io/fullstack-ai-hub/>
> - GitHub 仓库：<https://github.com/333huanxi/fullstack-ai-hub>
> - 部署流水线：<https://github.com/333huanxi/fullstack-ai-hub/actions>

## 快速导航

- [一、项目目录结构与分工](#一项目目录结构与分工)
- [二、新增一篇文章（标准 3 步走）](#二新增一篇文章标准-3-步走)
- [三、全站 3 种目录管理方式](#三全站-3-种目录管理方式)
- [四、富内容写作可复制模板](#四富内容写作可复制模板)
- [五、日常运维与进阶配置速查](#五日常运维与进阶配置速查)

---

## 一、项目目录结构与分工

整个仓库采用**内容、静态资源、配置互动、自动部署**四层分离架构，日常写文章只需关注 `docs/` 和 `docs/.vitepress/curriculum.ts`：

```text
fullstack-ai-hub/
├── README.md                              # 仓库简介与快速上手（不参与线上构建）
├── WRITING_GUIDE.md                       # 本指南：作者写作与维护手册（不参与线上构建）
├── package.json                           # 本地 dev / build / preview 脚本与依赖
│
├── .github/
│   └── workflows/
│       └── deploy.yml                     # 【第 4 层：自动部署流水线】推送 main 自动构建发布 Pages
│
└── docs/                                  # 【第 1 层：内容层】所有上线页面的源码根目录
    ├── index.md                           # 站点首页（Hero、核心特色卡片、进度看板、专栏导航）
    ├── roadmap/                           # 专栏 1：学习路线（index.md + 专题文章）
    ├── backend/                           # 专栏 2：后端与架构
    ├── frontend/                          # 专栏 3：前端开发
    ├── devops/                            # 专栏 4：云原生与运维
    ├── ai/                                # 专栏 5：AI 与工程实践
    ├── troubleshooting/                   # 专栏 6：实战踩坑录
    │
    ├── public/                            # 【第 2 层：静态资源层】原样复制到构建产物根目录
    │   ├── favicon.svg                    # 浏览器标签页图标
    │   ├── logo.svg                       # 导航栏与首页 Logo
    │   ├── images/                        # （按需新建）本地截图、架构配图存放目录
    │   └── CNAME                          # （绑定独立域名时新建）自定义域名声明文件
    │
    └── .vitepress/                        # 【第 3 层：配置与 Vue 互动层】
        ├── curriculum.ts                  # ★ 全站唯一专栏与章节数据源（改目录主要改这里）
        ├── config.mts                     # VitePress 站点配置（导航、动态 base、中文搜索、Mermaid）
        └── theme/
            ├── index.ts                   # 全局注册 MermaidDiagram / QuizCard 等 5 个组件
            ├── Layout.vue                 # 自动在每篇教程底部挂载 <ChapterComplete /> 打卡条
            ├── custom.css                 # 品牌色、浅/深色主题变量与排版样式
            ├── composables/
            │   └── useLearningProgress.ts # 基于浏览器 localStorage 的零数据库打卡状态管理
            └── components/
                ├── ChapterComplete.vue    # 文末「标记本节已学完」打卡条
                ├── ColumnShowcase.vue     # 首页「专栏快速导航」卡片矩阵
                ├── LearningDashboard.vue  # 「个人学习进度看板」组件
                ├── MermaidDiagram.vue     # Mermaid 矢量图客户端渲染与双主题适配
                └── QuizCard.vue           # 随堂单选小测验卡片组件
```

### 四层分工速览

| 层级 | 对应目录 / 文件 | 职责说明 | 日常修改频率 |
| --- | --- | --- | --- |
| **内容层** | `docs/<专栏>/*.md` | 编写教程正文、代码块、Mermaid 图表与随堂测验 | **高频（每篇必改）** |
| **静态资源层** | `docs/public/` | 存放不经打包变换的静态文件，构建时原样输出到站点根路径 | 按需（插本地图片 / 配域名） |
| **配置与互动层** | `docs/.vitepress/` | 章节目录登记（`curriculum.ts`）、站点导航与搜索（`config.mts`）、Vue 互动组件（`theme/`） | 新增文章改 `curriculum.ts`；其余低频 |
| **自动部署流水线** | `.github/workflows/deploy.yml` | 监听 `main` 分支 `push` 或手动触发，自动计算 `VITEPRESS_BASE` 并发布到 GitHub Pages | 基本免维护 |

> **为什么 `docs/public/` 平时只有 `favicon.svg` 和 `logo.svg`？**
> 因为现有教程中的流程图、决策树与架构图全部采用 **Mermaid 矢量代码**编写，由 `<MermaidDiagram />` 实时渲染并自动适配浅色/深色主题，无需切 PNG/JPG 图片。后续只要需要放本地截图，直接新建 `docs/public/images/` 放入即可。

---

## 二、新增一篇文章（标准 3 步走）

### 第 1 步：在对应专栏下新建 `.md` 文件

选择文章所属专栏目录，使用**小写英文 + 短横线（kebab-case）**命名文件（例如 `docs/backend/mysql-index-tuning.md`）：

| 专栏名称 | 目录路径 | 路由前缀 |
| --- | --- | --- |
| 学习路线 | `docs/roadmap/` | `/roadmap/` |
| 后端与架构 | `docs/backend/` | `/backend/` |
| 前端开发 | `docs/frontend/` | `/frontend/` |
| 云原生与运维 | `docs/devops/` | `/devops/` |
| AI 与工程实践 | `docs/ai/` | `/ai/` |
| 实战踩坑录 | `docs/troubleshooting/` | `/troubleshooting/` |

**可直接复制的文章起手模板：**

````markdown
---
# 以下 frontmatter 字段均为可选；不写任何 frontmatter 也能正常渲染
# title: 自定义浏览器标签页标题（默认取正文第一个 # 一级标题）
# description: 页面摘要描述（SEO / 搜索预览）
# outline: [2, 3]            # 可按需改为 deep 或 false
# hideChapterComplete: true  # 仅在不需要文末「标记本节已学完」打卡条时设为 true
---

# MySQL 索引设计与慢查询优化实战

开篇用 2–3 句话说明本文解决的核心工程问题，让读者快速判断价值。

## 一、核心原理与数据结构

正文说明……

### 1.1 B+ 树与回表成本

小节说明……

## 二、生产级排查清单

- 核查要点 1
- 核查要点 2
````

> **关于文末打卡条：** 无需在文章末尾手动引入任何组件。`docs/.vitepress/theme/Layout.vue` 已通过 `#doc-footer-before` 插槽为所有非首页文档自动挂载 `<ChapterComplete />`（「标记本节已学完」按钮）。

---

### 第 2 步：在 `docs/.vitepress/curriculum.ts` 追加 1 条章节记录

打开 `docs/.vitepress/curriculum.ts`，找到对应专栏的 `chapters` 数组，按希望展示的顺序追加一条记录。

**`ChapterItem` 完整字段定义（与代码 100% 一致）：**

```ts
export interface ChapterItem {
  /** 必填：规范化章节 ID，必须等于 docs/ 相对路径去掉 .md 后缀（用于打卡与进度匹配） */
  id: string
  /** 必填：侧边栏、专栏卡片与进度看板展示的文章标题 */
  title: string
  /** 可选：专栏内二级分组名称（如 'Java 基础'），配置后在左侧边栏自动生成独立可折叠分组；省略则归入该专栏主分组 */
  group?: string
  /** 必填：难度/定位徽章，仅允许 '核心' | '进阶' | '实战' 三个值 */
  level: '核心' | '进阶' | '实战'
  /** 必填：预计阅读时长（单位：分钟，整数） */
  minutes: number
  /** 必填：VitePress 路由路径，以 / 开头（普通文章不带 .md；index.md 以 / 结尾） */
  link: string
  /** 可选：包含 <QuizCard /> 测验时设为 true，首页进度看板会显示「含自测」徽章 */
  hasQuiz?: boolean
}
```

**可直接复制追加的示例（以新增 `docs/backend/mysql-index-tuning.md` 为例）：**

```ts
{
  id: 'backend/mysql-index-tuning',       // 对应 docs/backend/mysql-index-tuning.md
  title: 'MySQL 索引设计与慢查询优化实战', // 侧边栏与看板标题
  // group: 'Java 基础',                  // 可选：需要归入专栏内二级分组时填写，省略则归入主分组
  level: '实战',                          // 只能选：'核心' | '进阶' | '实战'
  minutes: 14,                            // 预计阅读分钟数
  link: '/backend/mysql-index-tuning',    // 必须以 / 开头，不写 .md 后缀
  hasQuiz: true                           // 文内有 <QuizCard /> 就写 true，否则可省略
}
```

> **两条关键规则（避坑必看）：**
> 1. `id` 必须严格等于 `docs/` 下的相对路径去掉 `.md`（例如 `docs/backend/index.md` → `id: 'backend/index'`，`link: '/backend/'`；`docs/backend/mysql-index-tuning.md` → `id: 'backend/mysql-index-tuning'`，`link: '/backend/mysql-index-tuning'`）。如果 `id` 写错，点击文末打卡按钮后首页进度总数不会同步增加。
> 2. 项目已开启 `cleanUrls: true`，所以 `link` **不要**加 `.md` 或 `.html` 后缀。

---

### 第 3 步：本地预览（可选）并 3 行命令发布上线

**可选：先在本地预览或校验构建**

```bash
# 本地热更新预览（默认 http://localhost:5173）
npm run docs:dev

# 或跑一次完整生产构建，提前发现死链、TypeScript 或 Vue 模板语法错误
npm run docs:build
```

**正式发布（推送到 `main` 即自动触发 GitHub Actions 部署，约 1 分钟生效）：**

```bash
git add docs/
git commit -m "docs(backend): add MySQL index tuning guide"
git push origin main
```

---

## 三、全站 3 种目录管理方式

DevCraft 将全站导航划分为三层，全部遵循“少写重复配置”的设计原则：

### 1. 文章右侧「本页目录」（自动生成）

- 由 `docs/.vitepress/config.mts` 中的 `themeConfig.outline` 控制：
  ```ts
  outline: {
    level: [2, 3],
    label: '本页目录'
  }
  ```
- **无需手工维护**：只要正文按规范使用 `##`（二级标题）和 `###`（三级标题），右侧就会自动生成可滚动高亮的「本页目录」。
- **写作建议**：每篇仅保留 1 个 `#` 一级标题作为文章大标题，正文章节从 `##` 起步；若单篇文章需要隐藏目录或展开到 `####`，可在该篇 frontmatter 写 `outline: false` 或 `outline: [2, 4]`。

### 2. 左侧边栏 + 首页专栏导航 + 进度看板 + 上下篇翻页 + 全文搜索（单一数据源联动）

只要编辑 `docs/.vitepress/curriculum.ts` 这一处文件，以下 **5 处功能全部自动联动**：

| 自动联动位置 | 实现机制 |
| --- | --- |
| **左侧边栏（本专栏章节 + 二级分组 + 快捷切换专栏）** | `config.mts` 中的 `buildSidebar()` 自动读取 `CURRICULUM` 生成；配置了 `group` 的章节会自动按 `group` 名聚合为默认展开的可折叠分组 |
| **首页「专栏快速导航」** | `<ColumnShowcase />` 读取 `CURRICULUM` 渲染卡片、篇数、标签与时长 |
| **首页 / 路线页「个人学习进度看板」** | `<LearningDashboard />` 与 `useLearningProgress.ts` 读取 `ALL_CHAPTERS` 统计完成度与「含自测」徽章 |
| **文末「上一篇 / 下一篇」翻页** | VitePress 自动按左侧边栏 `chapters` 数组顺序衔接上一篇和下一篇 |
| **全站中文秒搜（`Ctrl + K`）** | 构建时自动扫描 `docs/**/*.md` 并通过 `config.mts` 内置的 `tokenizeChineseAware` 生成中文分词索引 |

> 调整章节顺序、修改显示标题或移动文章归属，只需在 `curriculum.ts` 调整对应对象位置即可，无需多处同步。

### 3. 新增一个全新大专栏（例如第 7 专栏）

如果现有 6 个专栏不够用，想新增第 7 个专栏（以 `database` /「数据库与存储」为例），只需 **3 步**：

#### 步骤 ①：创建专栏目录与入口文件 `docs/database/index.md`

```markdown
# 数据库与存储核心知识地图

本专栏聚焦 MySQL、PostgreSQL 事务隔离、索引优化与分布式存储实践。

## 一、核心主题总览

……
```

#### 步骤 ②：在 `docs/.vitepress/curriculum.ts` 的 `CURRICULUM` 数组中追加一个 `TrackSection`

```ts
  {
    key: 'database',                                          // 专栏目录名（决定路由前缀 /database/）
    title: '数据库与存储',                                     // 侧边栏、看板与卡片完整标题
    shortTitle: '数据库',                                      // 简短名称
    description: 'MySQL/PostgreSQL 事务隔离、执行计划调优与高可用主从架构实践。', // 首页专栏卡片简介
    accent: '#059669',                                        // 进度条主题色（十六进制色值）
    icon: '🗄️',                                               // 专栏 Emoji 图标
    indexLink: '/database/',                                  // 专栏入口路由
    chapters: [
      {
        id: 'database/index',                                 // 对应 docs/database/index.md
        title: '数据库与存储核心知识地图',
        level: '核心',
        minutes: 12,
        link: '/database/'
      }
    ]
  }
```

#### 步骤 ③：在 `docs/.vitepress/config.mts` 的 `themeConfig.nav` 增加 1 项顶部导航

```ts
nav: [
  { text: '首页', link: '/' },
  { text: '学习路线', link: '/roadmap/', activeMatch: '^/roadmap/' },
  { text: '后端与架构', link: '/backend/', activeMatch: '^/backend/' },
  { text: '前端开发', link: '/frontend/', activeMatch: '^/frontend/' },
  { text: '云原生与运维', link: '/devops/', activeMatch: '^/devops/' },
  { text: 'AI 工程实战', link: '/ai/', activeMatch: '^/ai/' },
  { text: '实战踩坑录', link: '/troubleshooting/', activeMatch: '^/troubleshooting/' },
  // ↓ 新增的第 7 专栏入口
  { text: '数据库与存储', link: '/database/', activeMatch: '^/database/' }
],
```

> **可选同步美化**：完成上述 3 步后，新专栏已自动进入顶部导航、侧边栏、首页进度看板和「专栏快速导航」。如需首页首屏的 `features` 卡片也同步新增入口，可顺手在 `docs/index.md` 的 `features:` 下追加一项，并将 `docs/.vitepress/theme/components/ColumnShowcase.vue` 中的提示文案 `6 大核心专栏` 更新为 `7 大核心专栏`。

---

## 四、富内容写作可复制模板

### 1. 插入本地图片

1. 将图片放入 `docs/public/images/`（首次使用直接新建该目录；图片多时可按专栏分文件夹，如 `docs/public/images/backend/cache-arch.png`）。
2. 在 Markdown 中以 **`/` 开头**的根相对路径引用：

```markdown
![缓存读写防护架构图](/images/cache-arch.png)

<!-- 按专栏子目录归档示例 -->
![Redis 集群拓扑图](/images/backend/redis-cluster.png)
```

> **自动适配子路径说明**：VitePress 在构建时会自动为 Markdown 中的 `/images/...` 补齐 `base` 前缀（本地为 `/images/...`，GitHub Pages 为 `/fullstack-ai-hub/images/...`，绑定独立域名后自动切回 `/images/...`）。
> - **不要**手写 `/fullstack-ai-hub/images/...`（改仓库名或绑定自定义域名后会失效）；
> - **不要**手写裸 HTML `<img src="/images/..." />`（原生 HTML 标签不会自动拼接子路径 `base`，容易线上 404）。

---

### 2. Mermaid 架构流程图

站点在 `docs/.vitepress/config.mts` 中自动拦截 ` ```mermaid ` 代码块并交给 `<MermaidDiagram />` 渲染（基于 Mermaid v11，**自动适配浅色 / 深色主题**）。

**可直接复制的流程图模板：**

````markdown
```mermaid
flowchart TD
  Client["客户端请求<br/>HTTPS / REST"] --> Gateway{"API 网关校验<br/>鉴权与限流"}
  Gateway -- "通过" --> Cache{"查询 Redis 缓存"}
  Gateway -- "拦截" --> Reject["返回 401 / 429<br/>快速失败"]
  Cache -- "命中" --> Resp["返回响应结果"]
  Cache -- "未命中" --> DB["回源查询数据库<br/>并回填缓存 + 随机 TTL"]
  DB --> Resp
```
````

**排版小技巧（避免渲染错位或贴边）：**
- **节点内换行用 `<br/>`**：文本较长时主动用 `<br/>` 折行，既避免节点框拉得过宽，也能防止文字紧贴边框。
- **含特殊符号务必加双引号**：节点文字里出现括号 `()`、斜杠 `/`、冒号 `:`、大于小于号等字符时，用 `Node["标签文本 (含符号)"]` 包裹，防止 Mermaid 解析报错。
- 支持的常用图类型：`flowchart TD` / `flowchart LR`（流程图）、`sequenceDiagram`（时序图）、`stateDiagram-v2`（状态图）、`erDiagram`（实体关系图）。

---

### 3. 代码块高亮、行聚焦、代码组与提示块

全站已在 `config.mts` 中默认开启 `lineNumbers: true`（自动显示行号），支持以下全部 VitePress 原生增强语法：

#### (1) 指定行高亮、行聚焦与 Diff 对比

````markdown
```ts{2,4-6}
export async function fetchUser(id: string) {
  const cached = await redis.get(`user:${id}`) // 第 2 行高亮
  if (cached) return JSON.parse(cached)
  const user = await db.users.findById(id)     // [!code focus]
  await redis.set(`user:${id}`, JSON.stringify(user), 'EX', 300)
  return user
}
```

```ts
// 增删行高亮示例（适合写“错误写法 vs 正确写法”重构对比）
const timeout = 1000 // [!code --]
const timeout = 5000 // [!code ++]
```
````

#### (2) 多标签代码组（`::: code-group`）

````markdown
::: code-group

```bash [npm]
npm install
npm run docs:dev
```

```bash [pnpm]
pnpm install
pnpm run docs:dev
```

:::
````

#### (3) 提示块与折叠块

```markdown
::: tip 工程最佳实践
关键结论或推荐做法放在这里，视觉上最醒目。
:::

::: info 背景说明
补充前置概念或版本差异说明。
:::

::: warning 注意避坑
提醒容易踩坑的配置项或边界条件。
:::

::: danger 高危操作警告
生产环境不可逆操作或可能导致数据丢失的风险提示。
:::

::: details 点击展开完整配置文件
这里可以折叠较长的 YAML / JSON / 日志输出，保持正文清爽。
:::
```

---

### 4. 嵌入 `<QuizCard />` 随堂小测验

`QuizCard` 已在 `docs/.vitepress/theme/index.ts` 中全局注册，可在任意 `.md` 文件中直接使用，**无需 `import`**。

#### 真实 Props 签名（与 `docs/.vitepress/theme/components/QuizCard.vue` 完全一致）

| 属性名 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `title` | `string` | 否 | `'随堂小测验'` | 卡片左上角徽章标题 |
| `question` | `string` | **是** | — | 单选题题干 |
| `:options` | `string[]` | **是** | — | 选项字符串数组（最多支持 6 项 `A`–`F`；**务必带冒号 `:`**） |
| `:answer` | `number` | **是** | — | 正确答案的 **0-based 下标**（`0=A`、`1=B`、`2=C`、`3=D`；**务必带冒号 `:`**） |
| `explanation` | `string` | **是** | — | 读者选完后立即展开的原理解析 |

#### 可直接复制的完整示例

```markdown
## 随堂小测验

<QuizCard
  title="MySQL 索引自测"
  question="在联合索引 (a, b, c) 上，以下哪条查询条件能够充分利用最左前缀原则命中索引？"
  :options="[
    'WHERE b = 10 AND c = 20',
    'WHERE a = 1 AND b = 10 ORDER BY c',
    'WHERE c = 20',
    'WHERE a + 1 = 10 AND b = 10'
  ]"
  :answer="1"
  explanation="联合索引 (a, b, c) 遵循最左前缀原则：选项 B 完整使用了最左列 a 与次左列 b 做等值匹配，且有序利用 c；选项 A、C 跳过了最左列 a，选项 D 对索引列 a 做算术运算会导致索引失效。"
/>
```

> **别忘同步开关**：在文章中放入 `<QuizCard />` 后，记得在 `docs/.vitepress/curriculum.ts` 对应章节条目中加上 `hasQuiz: true`，首页进度看板里该章右侧就会自动亮起紫色「含自测」标签。

---

## 五、日常运维与进阶配置速查

### 1. 本地开发、构建与预览命令

> 环境要求：Node.js 18 / 20 / 22+（GitHub Actions 流水线使用 Node 22）。

| 命令 | 作用 | 说明 |
| --- | --- | --- |
| `npm install` | 安装依赖 | 首次克隆仓库或依赖更新后运行 |
| `npm run docs:dev` | 启动本地热更新服务 | 默认访问 `http://localhost:5173`，改 Markdown 秒级生效 |
| `npm run docs:build` | 本地生产构建与检查 | 输出到 `docs/.vitepress/dist`（已被 `.gitignore` 忽略），自动校验死链与 Vue 模板 |
| `npm run docs:preview` | 预览生产构建产物 | 构建完成后在本地验证实际静态产物效果 |
| `git config --local user.email` | 核对本仓提交邮箱 | 确认本仓保持 GitHub 隐私邮箱，不混用其他账号 |

---

### 2. 修改站点名称、副标题与 Logo

| 想修改的内容 | 目标文件 | 对应字段 / 替换方式 |
| --- | --- | --- |
| 站点标题、浏览器 Tab 模板、SEO 简介、导航栏名称、页脚文字 | `docs/.vitepress/config.mts` | `title`、`titleTemplate`、`description`、`themeConfig.siteTitle`、`themeConfig.footer` |
| 首页大标题（Hero）、主副标语、首屏操作按钮、6 张特色卡片 | `docs/index.md` | YAML frontmatter 中的 `hero.*` 与 `features` |
| 导航栏与首页 Logo | `docs/public/logo.svg` | 直接替换为同名 SVG 文件（或修改 `config.mts` 中的 `themeConfig.logo` 与 `docs/index.md` 中的 `hero.image.src`） |
| 浏览器标签页图标 | `docs/public/favicon.svg` | 直接替换为同名 SVG 文件 |
| 品牌主色调 / 深浅色配色 | `docs/.vitepress/theme/custom.css` | 修改 `:root` 与 `.dark` 中的 `--vp-c-brand-*` 变量 |

---

### 3. 绑定自定义 `.com` / `.cn` 域名（自动切换根路径）

`.github/workflows/deploy.yml` 已内置对 `docs/public/CNAME` 的自动探测逻辑，绑定独立域名无需修改任何业务代码：

1. **配置 DNS 解析**：在域名服务商后台添加一条 `CNAME` 记录，主机记录填子域名（如 `learn`），记录值指向 `333huanxi.github.io`。
2. **添加 `CNAME` 文件并推送**：新建 `docs/public/CNAME`，文件内容仅写一行你的完整域名（无 `https://` 与末尾斜杠）：
   ```text
   learn.example.com
   ```
   提交并推送到 `main` 后，流水线检测到 `docs/public/CNAME` 会**自动把 `VITEPRESS_BASE` 切换为 `/`** 并重新构建部署。
3. **在 GitHub 开启自定义域名与 HTTPS**：打开仓库 **Settings → Pages → Custom domain**，填入相同域名并保存，等待 DNS 校验通过后勾选 **Enforce HTTPS**。

---

### 4. 常见问题排障速查

| 现象 | 常见原因 | 解决方法 |
| --- | --- | --- |
| **新增的 `.md` 文件在侧边栏和首页都看不到** | 只创建了文件，忘记在 `curriculum.ts` 登记 | 打开 `docs/.vitepress/curriculum.ts`，在对应专栏的 `chapters` 数组中追加该章节对象 |
| **点击侧边栏或卡片链接出现 404** | `curriculum.ts` 中的 `link` 路径写错（漏前导 `/`、写成了 `.md` 后缀、文件名大小写不匹配） | 核对文件名与 `link`：普通页为 `'/<专栏>/<文件名>'`（不带 `.md`），专栏首页为 `'/<专栏>/'` |
| **点击文末「标记本节已学完」，首页进度总数没加 1** | `curriculum.ts` 的 `id` 与 `docs/` 相对路径不一致 | 确保 `id` 严格等于 `docs/` 相对路径去 `.md`（如 `docs/ai/my-note.md` → `id: 'ai/my-note'`） |
| **本地图片在本地正常、GitHub Pages 上裂图** | 图片未放 `docs/public/`，或写了相对路径 / 裸 HTML `<img>` 标签 | 将图片放 `docs/public/images/`，并在 Markdown 中使用 `![说明](/images/xxx.png)` |
| **`<QuizCard />` 选项显示成逐字拆开或判断永远错误** | 忘记给 `:options` 或 `:answer` 加冒号 `:`，或把 `answer` 按 1 开始计数 | 必须写成 `:options="[...]"` 与 `:answer="0"`（`0=A, 1=B, 2=C, 3=D`） |
| **推送 `main` 后线上站点迟迟没更新** | GitHub Actions 还在构建中，或构建因死链/语法报错失败 | 打开 <https://github.com/333huanxi/fullstack-ai-hub/actions>，点开最新一条 `Deploy DevCraft to GitHub Pages` 查看 `build` 与 `deploy` 日志；本地先运行 `npm run docs:build` 即可复现报错 |
| **线上站点仍显示旧内容（Actions 已变绿）** | 浏览器强缓存 | 按 `Ctrl + F5`（macOS `Cmd + Shift + R`）强制刷新即可 |
