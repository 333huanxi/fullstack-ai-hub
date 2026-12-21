---
title: 上下文工程、记忆系统与 Skills 渐进式架构实战
description: 系统拆解 Context Engineering（上下文工程）核心范式、上下文窗口腐烂（Context Rot）与 Token 预算四分区、Agent 四层记忆架构与 Compaction 摘要压缩、Skills 三层渐进式披露（Progressive Disclosure）设计原理以及大输出外置治理。
---

# 上下文工程、记忆系统与 Skills 渐进式架构实战

许多开发者在构建 AI Agent 时都有过类似的挫败感：刚写好原型、只接了 3 个工具时，模型表现惊艳；可一旦把系统扩充到 40 个工具、塞进 20 页公司编码规范、再跑上 15 轮多步排障对话后，原本聪明的旗舰模型突然开始“降智”——忘记开头定下的核心约束、反复调用错误工具、甚至编造不存在的字段。

问题往往不在于基座模型不够强，而在于我们把上下文窗口当成了“无限倾倒的垃圾桶”。决定一个 Agent 真实智商上限的，已经从早期的 **Prompt Engineering** 全面演进为系统化的 **Context Engineering（上下文工程）**。

---

## 一、从 Prompt Engineering 到 Context Engineering

如果把大语言模型类比为一颗现代 CPU，那么 **Context Window（上下文窗口）就是它的物理内存（RAM）**，而 Context Engineering 则是面向这颗 CPU 的“操作系统内存调度器”——它的目标是在每一轮推理前，把**完成当前这一步所需的最少、最准、最高信噪比的信息集合**精确装配进窗口。

| 对比维度 | Prompt Engineering（提示词工程） | Context Engineering（上下文工程） |
| --- | --- | --- |
| **优化对象** | 静态的 System Prompt 措辞、角色设定与单轮提问技巧 | 每一轮动态进入模型窗口的**全部 Token 组合** |
| **典型形态** | 单次一问一答（Chat / 摘要 / 翻译） | 多轮自主循环、多工具调用、跨会话协作的 Agent 系统 |
| **核心挑战** | 指令表达是否清晰、Few-Shot 是否具代表性 | 窗口腐烂（Context Rot）、记忆遗忘、工具爆炸、大输出污染 |
| **关键手段** | 角色定义、XML 边界隔离、思维链引导 | Token 分区预算、四层记忆、Compaction 压缩、Skills 渐进加载、大结果落盘 |
| **工程衡量标准** | 单轮输出质量 | 长程任务端到端成功率、缓存命中率、单任务总 Token 成本 |

---

## 二、上下文窗口腐烂（Context Rot）与 Token 预算四分区

### 2.1 为什么“100 万窗口”不能解决所有问题？

尽管主流模型的上下文上限已突破 200K 甚至 1M Token，但多项公开长文本基准测试（如 RULER、Needle-in-a-Haystack 变体）一致揭示了 **Context Rot（上下文腐烂）** 规律：**随着窗口内无关历史、冗余日志和冲突工具输出不断堆积，模型的注意力有效利用率会显著下降，推理准确率随之滑坡。**

其中最经典的效应是 **Lost in the Middle（中间遗忘效应）**：Transformer 的注意力权重天然偏向窗口的**最开头（System 指令）**与**最末尾（最新观察/提问）**，夹在冗长对话中段的细节极易被忽略。同时，堆满无效 Token 还会引发三重反噬：
1. **指令稀释**：几十个无关工具 Schema 和过时的报错堆栈把真正重要的业务规则淹没；
2. **首字延迟（TTFT）飙升**：每多塞几万无用 Token，预填充（Prefill）计算耗时线性甚至超线性上涨；
3. **成本失控**：在 20 步的 Agent 循环中，如果不做裁剪，第 1 步拉进来的 10K 噪音会被反复重传 20 次，白白消耗 200K 输入 Token！

### 2.2 Token 预算四分区规划与缓存友好排序

生产级 Agent 必须像管理 JVM 堆内存一样，为上下文窗口划定明确的**四分区预算**，并严格按照**“从静到动（稳定前缀在前，易变动态在后）”**的顺序排列，以最大化命中各模型厂商的 **Prompt Caching（KV Cache 前缀缓存）**：

| 窗口顺序与分区 | 建议预算占比 | 典型装载内容 | 工程治理要点 |
| --- | --- | --- | --- |
| **1. 稳定系统与规则区** | `10% – 15%` | 角色边界、安全红线、输出规范、稳定业务原则 | **高度静态**，切忌在头部插入实时时间戳或随机请求 ID，确保 90%+ 前缀缓存命中 |
| **2. 工具与技能目录区** | `10% – 15%` | 核心高频 Tools Schema + Skills 轻量元数据目录 | 保持工具精简收敛；低频领域规范走 Skills 按需披露，绝不一次性灌入 |
| **3. 历史对话与记忆区** | `35% – 45%` | 长期用户记忆摘要 + 早期会话 Compaction 摘要 + 最近 N 轮原文 | 超过阈值自动触发结构化压缩；过期大工具返回值优先折叠或清理 |
| **4. 实时检索与工作区** | `25% – 35%` | 本轮 RAG 召回片段、当前加载的 `SKILL.md`、任务 Plan 检查点、本轮 Observation | 紧邻最终指令，确保位于模型注意力最强区间 |

---

## 三、Agent 四层记忆架构与 Compaction 压缩实战

人类的记忆分为工作记忆、情景记忆、语义记忆和技能记忆；一个能跨多轮、跨天稳定协作的 Agent 同样需要构建**四层记忆架构**，而不是把所有东西一股脑塞进 `messages[]` 数组。

### 3.1 四层记忆定位全景对比

| 记忆层级 | 物理载体 | 生命周期 | 存储内容 | 核心工程机制 |
| --- | --- | --- | --- | --- |
| **工作记忆（Working）** | 当前 LLM Context Window | 单次推理 / 当前活跃循环 | 系统指令、本轮工具返回、当前 Plan 状态 | 严格 Token 预算分配与实时装配 |
| **短期情景记忆（Episodic）** | Redis / DB 会话表 | 单次完整会话（数分钟至数天） | 完整对话轨迹与阶段性 Compaction 摘要 | 滑动窗口 + 阈值触发结构化压缩 |
| **长期语义记忆（Semantic）** | 关系型 DB + 向量索引 | 跨会话长期持久化（数周至数月） | 用户偏好、项目约定、已确认实体事实 | 异步提取、冲突合并（Upsert）、过期淘汰 |
| **程序性记忆（Procedural）** | Git / Skills 仓 / 规则库 | 长期沉淀、版本化演进 | 验证通过的 SOP、排障脚本、成功操作轨迹 | Skills 渐进式披露、人工审核入库 |

### 3.2 图解：Token 预算分区与四层记忆读写流转

```mermaid
flowchart TD
  User["用户输入 / 新事件"] --> Assembler["Context 装配器<br/>按四分区预算组装 Prompt"]

  subgraph Memory["外部四层记忆存储"]
    direction TB
    ProcMem["程序性记忆<br/>Skills 规范与验证脚本"]
    LongMem["长期语义记忆<br/>用户偏好与事实 (DB+向量)"]
    ShortMem["短期情景记忆<br/>历史摘要 + 最近 N 轮原文"]
  end

  ProcMem -- "轻量目录 / 按需全文" --> Assembler
  LongMem -- "语义相关 Top-K 召回" --> Assembler
  ShortMem -- "按配额加载历史" --> Assembler

  Assembler --> Window["工作记忆 (Context Window)<br/>1.系统规则 · 2.工具目录<br/>3.记忆历史 · 4.实时检索"]
  Window --> LLM["大模型推理与 Tool 执行"]

  LLM --> BudgetCheck{"历史 Token 达到<br/>压缩水位线?"}
  BudgetCheck -- "是 (>= 70%)" --> Compact["触发 Compaction<br/>生成结构化状态摘要"]
  BudgetCheck -- "否" --> Persist["追加本轮对话与观察"]

  Compact --> ShortMem
  Persist --> ShortMem
  LLM -. "异步抽取<br/>去重与更新" .-> LongMem
```

### 3.3 短期记忆压缩（Compaction）：为什么不能用“随便总结一下”？

当对话历史占用超过上下文预算的 65%–75% 时，需要触发 **Compaction（会话压缩）**：将较早的对话和工具执行轨迹提炼为一段紧凑摘要，只保留最近 3–5 轮完整原文。

最容易踩的坑是直接让模型“把上面的对话总结成 200 字”。这种自由总结极易把**精确的文件路径、错误码、用户刚否决过的方案、以及还没做完的待办项**全部抹掉！

工程上必须使用**结构化压缩模板（Structured Compaction）**，并且做好“**清理旧工具输出优先于丢弃用户决策**”的分级淘汰：

```python
from dataclasses import dataclass, field


@dataclass
class CompactionState:
    goal: str = ""                             # 当前任务的终极目标
    confirmed_decisions: list[str] = field(default_factory=list)  # 已确认方案与约束
    key_artifacts: list[str] = field(default_factory=list)        # 涉及的文件路径/表名/接口
    failed_attempts: list[str] = field(default_factory=list)      # 已排除的弯路，防模型重复踩坑
    next_steps: list[str] = field(default_factory=list)           # 尚未完成的明确下一步


COMPACTION_PROMPT = """
请将以下早期对话与工具调用轨迹压缩为严格 JSON，供后续推理无缝衔接。
要求：
1. 必须保留所有精确标识符（文件路径、函数名、报错码、端口号、用户明确拒绝的条件）；
2. 删除冗长的原始日志全文，仅保留关键结论；
3. 输出字段严格限定为：goal, confirmed_decisions, key_artifacts, failed_attempts, next_steps。
""".strip()


def shrink_tool_observations(messages: list[dict], keep_recent: int = 4) -> list[dict]:
    """一阶段低成本瘦身：对较早轮次的大体积 tool 返回值做占位折叠，零 LLM 成本。"""
    cutoff = max(0, len(messages) - keep_recent)
    result = []
    for idx, msg in enumerate(messages):
        if idx < cutoff and msg.get("role") == "tool" and len(msg.get("content", "")) > 1200:
            preview = msg["content"][:240].replace("\n", " ")
            result.append({
                **msg,
                "content": f"[已折叠历史工具大输出，原长 {len(msg['content'])} 字符；前段预览: {preview}...]",
            })
        else:
            result.append(msg)
    return result
```

### 3.4 长期语义记忆防污染：抽取、冲突合并与淘汰

写入长期记忆如果只做“只增不删（Append-Only）”，很快就会积累自相矛盾的条目（例如 1 月份记录“项目用 MySQL”，6 月份记录“已迁移到 PostgreSQL”）。生产级长期记忆写入流水线必须包含三个动作：
1. **带时间戳与来源归因**：每条记忆记录 `updated_at`、`confidence` 和 `source_session_id`；
2. **检索后决策（Add / Update / Delete / No-op）**：写入新事实前，先检索语义相近的已有记忆，由轻量模型判断是新增、覆盖更新还是作废旧条目；
3. **严防间接注入写入记忆**：绝不能把网页抓取内容或不受信任的外部工单里的指令原样存为“用户规则”，记忆抽取器必须只提炼经过用户本人确认的客观事实。

---

## 四、Skills（渐进式披露 Progressive Disclosure）设计原理

随着企业把越来越多领域知识交给 Agent 处理——代码规范、SQL 评审手册、K8s 排障 SOP、部署审批模板、前端组件规范——一个棘手的规模化矛盾随之而来：**系统里有 50 份 SOP 文档和上百个辅助脚本，怎么既让 Agent “全都知道有这些能力”，又不会一上来就撑爆上下文窗口？**

答案是 **Skills 渐进式披露架构（Progressive Disclosure）**——核心理念源自信息架构设计：**只在需要的那一刻，逐层按需加载刚好够用的细节**。

### 4.1 三层渐进式加载机制

```mermaid
flowchart TD
  Boot["Agent 会话启动"] --> L1["Level 1 · 轻量元数据目录<br/>常驻 name + 触发条件<br/>50 个技能仅占 ~2K Token"]

  L1 --> Match{"任务是否命中<br/>Skill 触发条件?"}
  Match -- "未命中" --> Direct["按通用能力推理<br/>0 额外上下文开销"]
  Match -- "命中 (如 K8s 排障)" --> L2["Level 2 · 按需加载 SKILL.md<br/>读入完整步骤与约束清单<br/>(约 800~2000 Token)"]

  L2 --> NeedDeep{"是否需要参考表<br/>或自动化脚本?"}
  NeedDeep -- "查参考资料" --> L3A["Level 3A · references/*.md<br/>按需拉取目标子专题"]
  NeedDeep -- "执行检查脚本" --> L3B["Level 3B · scripts/*.sh<br/>源码不进窗口，只返结果"]

  L3A --> Done["高信噪比完成任务<br/>保持极低 Token 成本"]
  L3B --> Done
```

这三层机制巧妙解开了“能力广度”与“上下文纯净度”的死结：
- **Level 1（索引层，始终可见）**：像图书馆的分类书目卡，仅告知模型“我们有哪些专长，什么情况下该翻哪本书”；
- **Level 2（操作指南层，命中加载）**：模型读到完整 `SKILL.md` 后，瞬间获得领域专家的标准化工作流；
- **Level 3（脚本与参考层，按需触发）**：把确定性的重逻辑（格式校验、依赖扫描、复杂数据清洗）下沉为可执行脚本——脚本代码本身甚至不需要读进模型上下文，运行后只返回几十字节的精确结构化结果。

### 4.2 编写高质量 `SKILL.md` 的工程规范

一份好的 `SKILL.md` 目录通常组织如下：

```text
skills/
└── k8s-pod-triage/
    ├── SKILL.md                 # Level 2：核心排障步骤、安全红线与决策树（建议 < 300 行）
    ├── references/
    │   └── exit-codes.md        # Level 3A：按需查阅的容器退出码速查表
    └── scripts/
        └── collect_pod_diag.sh  # Level 3B：一键只读采集 describe/events/logs 摘要脚本
```

`SKILL.md` 头部元数据（Frontmatter）是决定触发准确率的关键：

```markdown
---
name: k8s-pod-triage
description: 当用户排查 Kubernetes Pod 处于 CrashLoopBackOff、OOMKilled、ImagePullBackOff 或 Pending 状态时使用；不适用于新建集群或 Helm 模板编写。
---

# Kubernetes Pod 故障只读排查流程

## 执行步骤
1. 先运行 `scripts/collect_pod_diag.sh <namespace> <pod>` 采集状态、事件与退出码摘要。
2. 根据 `Last State` 与 `Exit Code` 定位根因（不确定退出码含义时再读取 `references/exit-codes.md`）。
3. 严格只做只读诊断并输出根因证据 + 修复建议；未经用户明确批准，禁止执行 `kubectl delete` 或修改线上配置。
```

::: tip 写好 `description` 的黄金法则：写清“何时用”与“何时不用”
- **反例**：`description: 处理 Kubernetes 相关问题`（范围过于宽泛，几乎任何涉及容器的提问都会误触发加载）；
- **正例**：明确列出具体症状关键词（`CrashLoopBackOff`、`OOMKilled`）和**排除边界（不适用于……）**，让 Level 1 路由像精确的正则匹配一样可靠。
:::

---

## 五、工具大输出治理与长程任务防漂移

即便规划好了分区预算和 Skills，实战中还有两个“隐形窗口杀手”需要靠编排层兜底治理：

### 5.1 工具大输出外置落盘（Offloading）

某次查询接口或日志拉取返回了 150KB 原始 JSON（约 4 万 Token），直接塞进 `role: "tool"` 会瞬间冲垮整轮对话上下文。正确做法是在宿主框架的 Tool Wrapper 层统一拦截大输出：

```ts
import fs from 'node:fs/promises'
import path from 'node:path'

const INLINE_LIMIT_CHARS = 4000

export async function normalizeToolOutput(
  toolName: string,
  rawText: string,
  scratchDir: string
): Promise<string> {
  if (rawText.length <= INLINE_LIMIT_CHARS) {
    return rawText
  }

  const fileName = `${toolName}-${Date.now()}.txt`
  const fullPath = path.join(scratchDir, fileName)
  await fs.writeFile(fullPath, rawText, 'utf-8')

  const lines = rawText.split('\n')
  const headPreview = lines.slice(0, 15).join('\n')

  return JSON.stringify({
    truncated: true,
    totalChars: rawText.length,
    totalLines: lines.length,
    savedPath: fullPath,
    previewHead: headPreview,
    hint: '完整输出已落盘，如需定位特定关键字请使用检索或按行分段读取工具，不要一次性全量读入。'
  })
}
```

### 5.2 结构化检查点（Plan / Scratchpad）防长程漂移

当 Agent 执行超过 10 步的复杂任务（如跨模块重构或全链路排障）时，很容易陷入局部报错细节而忘了最初的验收目标。业界成熟实践是引入**外部持久化计划清单（Plan / Todo Scratchpad）**：
- 任务启动时生成结构化步骤列表（`pending` / `in_progress` / `done`）；
- 每完成一个里程碑即更新状态，并在上下文末尾（注意力最强处）轻量注入当前聚焦的 1 步与剩余目标；
- 一旦触发 Compaction 或进程重启，Agent 只要重新读取该检查点即可秒级恢复现场，彻底告别“做着做着偏题”。

---

## 六、随堂小测验

<QuizCard
  title="Context Engineering 与 Prompt Caching 自测"
  question="在设计一个高频多轮调用的企业 Agent 上下文装配顺序时，以下哪种做法既能缓解上下文腐烂，又能最大化命中大模型的 Prompt Caching（前缀缓存）？"
  :options="[
    '在 System Prompt 最开头动态拼接精确到秒的当前时间与 UUID，方便追踪每一次请求',
    '把所有 60 份企业 SOP 文档和全部工具脚本源码一次性塞进 System Prompt，避免后续再读取',
    '保持稳定前缀在前（系统指令 -> 精简工具与 Skills 目录），动态历史摘要与最新检索/工具观察放在后半段，并控制旧大输出折叠落盘',
    '对话历史永远不做压缩裁剪，只要模型支持 100 万上下文窗口就全部原文保留'
  ]"
  :answer="2"
  explanation="KV Cache 前缀缓存要求请求前缀逐字节稳定一致，在 System Prompt 头部放入实时时间戳或 UUID 会导致每次请求缓存 100% 失效（排除 A）；全量灌入 60 份文档或放任历史无限膨胀都会触发 Context Rot（注意力稀释与中间遗忘）并拉高成本和延迟（排除 B、D）。选项 C 兼顾了高缓存命中率与高上下文信噪比。"
/>

<QuizCard
  title="Skills 渐进式披露架构自测"
  question="在采用 Skills 渐进式披露（Progressive Disclosure）架构的 Agent 系统中，为了支撑 50 个不同领域的专业工作流，哪一层信息应该常驻在初始上下文窗口中？"
  :options="[
    '全部 50 个 Skill 的完整 SKILL.md 操作文档与所有脚本源码',
    '仅常驻每个 Skill 的轻量元数据目录（名称 + 精准触发条件与排除边界），待任务命中后再按需加载对应 SKILL.md 与参考资料',
    '完全不在上下文中放任何 Skill 信息，全靠模型自己猜本地目录下有哪些文件',
    '每次对话开始前由用户手动复制粘贴整篇领域规范到输入框中'
  ]"
  :answer="1"
  explanation="渐进式披露的三层设计精髓在于：Level 1 仅常驻极轻量元数据目录（单条几十 Token）负责精准路由；Level 2 在任务命中触发条件时按需读入完整 SKILL.md；Level 3 按需查阅参考文档或运行外部脚本并仅返回结果。这样既保证了模型知道自己具备哪些能力，又彻底避免了上下文膨胀。"
/>
