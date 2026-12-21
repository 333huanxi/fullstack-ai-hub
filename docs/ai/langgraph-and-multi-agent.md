---
title: 可控状态机与多 Agent 编排：LangGraph 与 Multi-Agent 架构模式
description: 系统讲解 Workflow 与 Autonomous Agent 的架构选型边界、LangGraph 有状态图（State/Node/Edge/Checkpointer）核心原语、基于 interrupt() 与 Command(resume) 的 Human-in-the-Loop 人工审批卡点实战、5 大 Multi-Agent 协作模式全景对比与防死循环失控设计。
---

# 可控状态机与多 Agent 编排：LangGraph 与 Multi-Agent 架构模式

很多团队第一次做复杂业务 Agent 时，喜欢走两个极端：要么把一切逻辑写成死板的 `if-else` 流水线，遇到稍有变化的输入就报错；要么把 20 个工具全扔进一个自由循环的“万能自治 Agent”，结果它在生产环境里像无头苍蝇一样反复绕圈、跳过必经审批步骤，甚至烧掉几十倍 Token 仍交不出稳定结果。

真正成熟的企业级 Agent 工程，核心追求从来不是“100% 自由放飞”，而是**“在确定的状态机轨道上，把恰当粒度的自主决策权交给模型”**。本文将沿着「**Workflow vs Agent 选型边界 → LangGraph 有状态图与人工审批实战 → 5 大 Multi-Agent 编排模式 → 防失控工程护栏**」的主线系统拆解。

---

## 一、架构选型第一原则：Workflow vs Autonomous Agent

Anthropic 在《Building Effective Agents》中提出了一条被业界奉为圭臬的区分准则：
- **Workflow（工作流）**：大语言模型和工具的执行路径由**预先编排好的确定性代码**主导，流程稳定、延迟与成本可预测；
- **Autonomous Agent（自主智能体）**：由**模型自己在循环中动态决定**下一步拆解思路、调用哪个工具以及何时结束，适合探索路径无法预先穷举的开放任务。

| 编排范式 | 控制权归属 | 延迟与成本可控性 | 最佳适用场景 |
| --- | --- | --- | --- |
| **单次增强 LLM** | 确定性代码 | **极高** | 检索问答、结构化抽取、单步工具查询 |
| **Prompt Chaining** | 确定性串行 | **高** | 固定多步加工（大纲 → 扩写 → 校验翻译） |
| **Routing（路由分发）** | 轻量分类 + 确定性分支 | **高** | 客服工单按意图分流到账单/退款/技术支持专职链路 |
| **Parallelization** | 确定性并发扇出聚合 | **中高** | 多维度并行审查（安全/性能/规范同时评审）、多路检索 |
| **Orchestrator-Workers** | 主管模型动态派工 | **中** | 需动态拆解未知数量子任务的复杂研究或跨文件重构 |
| **Evaluator-Optimizer** | 生成与评审循环打回 | **中** | 有明确验收标准的代码生成、SQL 优化、高质量报告撰写 |
| **Autonomous Agent** | 模型自主规划与反思 | **较低（需强熔断）** | 开放式线上根因排障、探索性编程与端到端修复 |

::: tip 生产架构铁律：先从最简单的可控模式起步
**能用单次调用 + RAG 搞定的，别上工作流；能用确定性工作流（Workflow）覆盖 90% 主干路径的，别交给自由循环 Agent；能用单 Agent + 清晰 Tools + Skills 解决的，绝不盲目拆分 Multi-Agent！** 每增加一层自主性与角色跳转，测试复杂度与长尾故障率都会成倍放大。
:::

---

## 二、LangGraph 有状态图编排核心原语

当业务同时需要**条件分支、循环重试、跨节点共享强类型状态、崩溃断点恢复以及人工审批挂起**时，普通 DAG 流水线（不能成环）与裸写 `while` 循环（难持久化、难调试）都会显得力不从心。**LangGraph** 引入了基于有向循环状态图（Cyclic State Graph）的编排原语，完美填补了这段空白：

| 核心原语 | 工程本质 | 关键设计要点 |
| --- | --- | --- |
| **`State`** | 贯穿整张图的强类型共享状态（`TypedDict` / Pydantic） | 为列表类字段声明 **Reducer**（如 `Annotated[list, operator.add]`），确保多节点并发写入时是追加合并而非互相覆写 |
| **`Node`** | 状态转换纯函数 / LLM 调用 / 工具执行单元 | 接收当前完整 `State`，**只返回需要更新的增量字段字典** |
| **`Edge` / `Conditional Edge`** | 静态流转边与动态条件路由函数 | 路由函数读状态（如 `risk_level`、`retry_count`）决定下一个节点，既可写确定性规则，也可依据模型输出跳转 |
| **`Checkpointer`** | 每步 Super-step 自动落库的状态快照引擎 | 绑定 `thread_id` 持久化至 PostgreSQL / Redis，天然赋予图 **断点续跑、跨天挂起审批与 Time-Travel 状态回溯** 能力 |

---

## 三、Human-in-the-Loop（人工审批卡点）实战

企业落地生产级运维或财务变更 Agent 时，最刚性的需求就是**人工介入卡点（Human-in-the-Loop）**：查监控、分析根因、生成变更方案可以全自动跑完，但在真正执行高危写操作（如扩容集群、回滚配置、发对外通知）前，图必须**原地冻结并持久化到数据库**——即使审批人 3 小时后才在手机端点“同意”（甚至期间后端 Pod 重启过），恢复后依然能精准续跑，绝不丢失上下文！

### 3.1 图解：状态机 + Checkpointer 持久化 + 审批暂停/恢复流转

```mermaid
flowchart TD
  Start["发起任务<br/>thread_id = ops-402"] --> Analyze["Node 1 · 根因分析<br/>只读采集 + 产出变更方案"]
  Analyze --> RiskGate{"Conditional Edge<br/>操作风险等级?"}

  RiskGate -- "只读 / 低风险" --> Exec["Node 3 · 执行变更<br/>并校验最终结果"]
  RiskGate -- "高危写操作" --> Approval["Node 2 · 人工审批卡点<br/>调用 interrupt(待审摘要)"]

  Approval --> Freeze["Checkpointer 持久化快照<br/>挂起状态并释放线程"]
  Freeze -. "审批人稍后提交决策" .-> Resume["Command(resume=决策)<br/>按 thread_id 唤醒续跑"]

  Resume --> Decision{"审批结果?"}
  Decision -- "approve / edit" --> Exec
  Decision -- "reject 驳回" --> Abort["Node 4 · 记录驳回<br/>安全中止不写库"]

  Exec --> EndNode["写入审计快照 -> END"]
  Abort --> EndNode
```

### 3.2 完整 Python（LangGraph）人工审批代码实战

```python
from typing import Annotated, Literal, TypedDict
import operator
from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import StateGraph, START, END
from langgraph.types import Command, interrupt


class OpsState(TypedDict):
    service: str
    proposed_action: str
    target_replicas: int
    risk_level: Literal["low", "high"]
    logs: Annotated[list[str], operator.add]  # 使用 Reducer 追加日志，不覆写历史
    final_status: str


def analyze_node(state: OpsState) -> dict:
    # 模拟只读分析阶段产出扩容方案
    is_high_risk = state["target_replicas"] > 6
    return {
        "risk_level": "high" if is_high_risk else "low",
        "logs": [
            f"分析完成: 建议对 {state['service']} 执行 {state['proposed_action']} "
            f"(目标副本 {state['target_replicas']})"
        ],
    }


def route_by_risk(state: OpsState) -> Literal["approval_gate", "execute_action"]:
    return "approval_gate" if state["risk_level"] == "high" else "execute_action"


def approval_gate_node(
    state: OpsState,
) -> Command[Literal["execute_action", "abort_action"]]:
    # 核心：触发 interrupt() 冻结图状态并向调用方吐出待审批 payload
    review = interrupt({
        "title": "生产高危副本变更审批",
        "service": state["service"],
        "action": state["proposed_action"],
        "target_replicas": state["target_replicas"],
    })

    if review.get("decision") == "approve":
        # 允许审批人微调参数（如将副本数从 12 调低为 8）后再放行
        approved_replicas = review.get("target_replicas", state["target_replicas"])
        return Command(
            goto="execute_action",
            update={
                "target_replicas": approved_replicas,
                "logs": [f"审批通过（审批人确认副本数={approved_replicas}）"],
            },
        )

    return Command(
        goto="abort_action",
        update={"logs": [f"审批驳回，原因: {review.get('reason', '未说明')}"]},
    )


def execute_action_node(state: OpsState) -> dict:
    return {
        "final_status": "EXECUTED",
        "logs": [f"已执行 {state['proposed_action']} -> replicas={state['target_replicas']}"],
    }


def abort_action_node(state: OpsState) -> dict:
    return {"final_status": "REJECTED", "logs": ["变更已安全中止"]}


# 构建并编译带 Checkpointer 的状态图（生产环境替换为 PostgresSaver）
builder = StateGraph(OpsState)
builder.add_node("analyze", analyze_node)
builder.add_node("approval_gate", approval_gate_node)
builder.add_node("execute_action", execute_action_node)
builder.add_node("abort_action", abort_action_node)

builder.add_edge(START, "analyze")
builder.add_conditional_edges("analyze", route_by_risk)
builder.add_edge("execute_action", END)
builder.add_edge("abort_action", END)

graph = builder.compile(checkpointer=MemorySaver())

# 1. 首次触发：遇到高危副本数自动在 approval_gate 处冻结挂起
config = {"configurable": {"thread_id": "ops-402"}}
paused = graph.invoke(
    {
        "service": "order-api",
        "proposed_action": "scale_deployment",
        "target_replicas": 12,
        "risk_level": "high",
        "logs": [],
        "final_status": "PENDING",
    },
    config=config,
)

# 2. 审批人批准并将副本数修正为 8，传入同一 thread_id 从断点续跑
completed = graph.invoke(
    Command(resume={"decision": "approve", "target_replicas": 8}),
    config=config,
)
```

::: warning `interrupt()` 的重要执行细节：节点幂等性
当图从 `interrupt()` 恢复时，LangGraph 会**从当前审批节点的头部重新执行到 `interrupt()` 处并注入 `resume` 返回值**。因此，**切忌把有外部副作用的代码（如扣款、发邮件、写库）放在 `interrupt()` 调用之前！** 正确做法是让审批节点只负责冻结与决策路由，把真正的写操作放在审批之后的独立执行节点。
:::

---

## 四、5 大经典 Multi-Agent 协作模式全景对比

当单个 Agent 面临“上下文跨度过大、职责冲突严重（既当运动员又当裁判员）、或存在大量可并行子任务”三大瓶颈时，才值得升级为 **Multi-Agent 协作架构**。业界沉淀最成熟的五大模式如下：

```mermaid
flowchart TB
  subgraph P1["1. Router · 路由分发"]
    direction TB
    RIn["用户请求"] --> RNode["意图路由"]
    RNode --> RA["账务专员"]
    RNode --> RB["排障专员"]
  end

  subgraph P2["2. Parallelization · 并发聚合"]
    direction TB
    MIn["变更代码"] --> M1["安全审查"]
    MIn --> M2["性能审查"]
    M1 --> MAgg["聚合汇总"]
    M2 --> MAgg
  end

  subgraph P3["3. Supervisor · 主管统筹"]
    direction TB
    Sup["Coordinator 主管<br/>拆解 · 派单 · 验收"] --> W1["检索专员"]
    Sup --> W2["执行专员"]
    W1 --> Sup
    W2 --> Sup
  end

  subgraph P4["4. Handoff · 对等接力"]
    direction LR
    H1["接待分诊"] --> H2["技术专家"] --> H3["售后回访"]
  end

  subgraph P5["5. Evaluator-Optimizer · 评审闭环"]
    direction LR
    Gen["生成器"] --> Eval["独立评审"]
    Eval -- "打回重做" --> Gen
    Eval -- "通过" --> Out["最终交付"]
  end

  RA ~~~ H1
  MAgg ~~~ H2
  W1 ~~~ Gen
```

### 五大协作模式工程对比表

| 协作模式 | 协调方式 | 核心优势 | 主要风险 / 成本 | 典型企业场景 |
| --- | --- | --- | --- | --- |
| **Router 路由分发** | 轻量分类器一次性分发到专职链路 | 延迟最低、各专职 Prompt 高度聚焦不干扰 | 跨领域复合问题需二次汇聚 | 多业务线客服、企业知识库分领域问答 |
| **Parallelization 并发** | 同一输入扇出到多个独立子 Agent 并行处理后汇总 | 端到端耗时接近最慢单路，视角覆盖极全 | 单次并发消耗多份 Token | PR 多维自动审查、多数据源并行调研 |
| **Supervisor 主管统筹** | 中心主管负责拆任务、派发、监控与验收汇报 | **架构最清晰、权限可控、子上下文物理隔离** | 主管节点是串行协调中枢，设计不当易成瓶颈 | 研发任务编排、跨系统复杂故障排查 |
| **Handoff 对等移交** | 各专职 Agent 持有对话权，按条件直接移交控制权 | 减少中间主管中转成本，对话体验自然 | 缺少全局视角，容易出现 A↔B 互相踢皮球 | 分级客服转接、多步骤引导式业务办理 |
| **Evaluator-Optimizer** | 生成端产出结果，独立评审端按 Rubric 打分并打回修改 | 消除“自己查自己”的盲区，大幅拉高复杂交付质量 | 需严控最大打回轮次（通常 `<= 3`），防无限挑刺 | 高质量代码重构、SQL 优化、自动化文档生成 |

---

## 五、Multi-Agent 生产踩坑与防失控设计

多 Agent 系统在 Demo 阶段最炫酷，但在生产中最容易翻车。上线前必须堵死三个高频失控口：

### 1. 强制设置“双保险熔断器”防死循环互踢
- **全局图步数上限**：在 LangGraph 调用时显式传入 `recursion_limit`（例如 `{"recursion_limit": 20}`），同时在 `State` 里维护 `review_rounds` 计数器，超过 3 轮评审不通过直接走人工升级分支；
- **Token 与金额预算熔断**：为每个 `thread_id` 绑定单任务 Token 上限与总超时上限，一旦击穿立刻停止派工并返回阶段性进展报告。

### 2. 子 Agent 上下文严格隔离（防互相污染）
很多初学者写 Multi-Agent 时，习惯把所有 Agent 塞进同一个共享 `messages` 大数组，结果“代码检索专员”读进来的 3 万字原始文件全暴露给了“评审专员”和“主管”，瞬间引发全员上下文腐烂！

**正确设计是“共享精简契约，隔离私有过程”**：
- 主管向子 Agent 派工时，只传递清晰的**任务目标、范围约束与验收标准**；
- 子 Agent 在自己独立的上下文里完成 10 轮检索与试错，结束时只向主管返回**精简的结构化结论 + 产物路径**；
- 如此既极大节省全局 Token，又保证了独立评审（Blind Review）的客观公正。

### 3. 警惕“错误放大”与“过度角色扮演”
如果把一个原本 1 步就能完成的任务强行拆成“产品经理 Agent → 架构师 Agent → 编码 Agent → 测试 Agent → 总结 Agent” 5 棒串行交接：假设每一棒的信息保真率是 85%，经过 5 次转述后，最终保真率只剩 `0.85^5 ≈ 44%`，且端到端延迟翻了 5 倍！**只有当角色之间存在真实的上下文隔离收益、并行加速收益或独立校验收益时，拆分才有价值。**

---

## 六、随堂小测验

<QuizCard
  title="Workflow 与 Multi-Agent 选型自测"
  question="某团队需要实现一个固定 3 步的合同审查功能：1. 提取甲方/乙方与金额字段；2. 并发对照合规条款库和财务规则库做风险标注；3. 汇总生成结构化 JSON 审查单。以下哪种编排设计最合理？"
  :options="[
    '把所有工具扔给一个无限制自由循环的 Autonomous Agent，让它自己决定先查什么、查几遍',
    '拆成 6 个拟人化角色（助理、律师、CFO、总监等）进行多轮自由群聊辩论',
    '采用确定性状态图/工作流（提取 -> Parallelization 并发双路校验 -> 结构化汇总），只在规则不明确处引入局部 LLM 决策',
    '完全不用编排，把整本 500 页公司合规手册和合同拼在一个 Prompt 里一次问完'
  ]"
  :answer="2"
  explanation="该任务步骤清晰固定且天然适合第 2 步并发扇出。遵循“优先确定性工作流”原则，用结构化 Workflow + Parallelization 实现，既能获得最低延迟、最稳输出与可控成本，又能避免自由 Agent 绕圈或拟人化多角色群聊带来的信息失真与 Token 浪费。"
/>

<QuizCard
  title="LangGraph 人工审批与 Checkpointer 自测"
  question="在 LangGraph 中结合 Checkpointer 和 interrupt() 实现高危生产变更的人工审批卡点时，以下哪项工程实践是正确且必须遵守的？"
  :options="[
    '因为审批节点在恢复时会重新执行到 interrupt() 处，所以有外部副作用的真实写操作必须放在审批通过后的独立执行节点，绝不能写在 interrupt() 之前',
    '为了省事，审批挂起期间让 HTTP 请求线程一直 sleep 等待 2 小时直到审批人点击按钮',
    '生产环境多副本部署时，使用内存版 MemorySaver 就能实现跨 Pod 重启恢复审批现场',
    '审批恢复时必须生成一个新的随机 thread_id，以防覆盖旧状态'
  ]"
  :answer="0"
  explanation="LangGraph 在 Command(resume=...) 恢复时会重放当前节点直至 interrupt()，把副作用放在 interrupt() 之前会导致重复执行风险（A 正确）；Checkpointer 的价值就是持久化状态后立刻释放线程，生产多副本需使用 PostgresSaver 等持久化存储（排除 B、C），且恢复必须复用同一个 thread_id 才能加载对应快照（排除 D）。"
/>
