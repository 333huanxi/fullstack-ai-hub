# RAG、Function Calling、MCP 与 AI Agent 实战架构入门

如果把大语言模型比作一颗“高智商但与外界隔绝的大脑”，那么 **RAG** 为它接入了私有知识库，**Function Calling** 赋予它调用外部工具的双手，**MCP（Model Context Protocol）** 统一了工具与数据源的“USB-C 接口标准”，而 **AI Agent** 则是把“感知 → 规划 → 调用工具 → 观察反馈”串起来的自主执行闭环。

## AI Agent 执行闭环架构图

```mermaid
flowchart TD
  User["用户任务输入"] --> Orch["Agent 编排器 / Context 组装"]
  Orch --> RAG["RAG 混合检索<br/>BM25 + 向量检索 + Rerank"]
  RAG --> LLM["大语言模型推理决策"]
  LLM --> Decide{"需要调用工具?"}
  Decide -- "需要 (Tool Call)" --> Guard["安全护栏与权限校验<br/>只读直通 / 写操作人工审批"]
  Guard --> MCP["MCP Client -> MCP Server<br/>统一连接 DB / Git / 文档 / API"]
  MCP --> Obs["工具返回结果清洗与截断<br/>(Observation)"]
  Obs --> StepCheck{"达到上限或完成?"}
  StepCheck -- "未超限，继续推理" --> LLM
  StepCheck -- "超限降级" --> Final["汇总进展与阻塞点<br/>输出结构化结果"]
  Decide -- "已有明确结论" --> Final
```

## 一、四大核心能力定位对比

| 技术范式 | 解决的核心痛点 | 典型应用场景 | 关键工程指标 |
| --- | --- | --- | --- |
| **RAG（检索增强生成）** | 弥补模型知识过时与私有业务知识缺失，抑制幻觉 | 企业知识库问答、技术手册检索、客服辅助 | 召回率（Recall@K）、忠实度（Faithfulness）、引用溯源 |
| **Function Calling** | 让模型按声明式 Schema 触发确定性代码与外部 API | 查订单状态、创建工单、执行 SQL 统计 | 工具选型准确率、参数 Schema 合法率 |
| **MCP 协议** | 解决“M 个模型客户端 × N 个工具系统”的重复对接爆炸 | 跨 IDE、Chat 客户端与自研 Agent 复用同一套工具服务 | 协议标准化、最小权限隔离、可插拔复用 |
| **AI Agent** | 处理需要多步拆解、动态观察与纠错的复杂任务 | 自动代码审查修复、根因排障助手、多源研报生成 | 任务端到端完成率、平均步数、单任务 Token 成本 |

## 二、高质量 RAG 流水线设计要点

1. **文档切分（Chunking）不要“一刀切 500 字”**：按 Markdown 标题、段落与代码块边界切分；对表格保留表头上下文；采用**小块检索、父块召回**策略兼顾精准度与语义完整性。
2. **混合检索 + 重排（Hybrid + Rerank）**：向量检索擅长理解“同义改写”（如“服务挂了”匹配“Pod CrashLoopBackOff”），但对错误码、类名、缩写（如 `ERR_CONNECTION_REFUSED`）不如 BM25 精准。两者融合后再用 Rerank 模型精选 Top 5 送入 LLM，准确率通常提升显著。
3. **显式拒答机制**：当重排最高分低于阈值时，直接提示用户“知识库未收录相关内容”，宁可诚实拒答也绝不编造。

## 三、Function Calling & MCP 工具定义示范

设计给模型使用的工具时，**工具名称、参数描述和错误提示**本身就是 Prompt 的一部分。清晰、收敛的 Schema 能让调用准确率飙升：

```ts
// 标准化工具声明示例（兼容 OpenAI / MCP Tool Schema 规范）
export const queryServiceHealthTool = {
  name: 'query_service_health',
  description: '查询指定微服务在某环境下的实时实例数、错误率与最近 5 分钟 P99 延迟（只读操作）',
  inputSchema: {
    type: 'object',
    properties: {
      serviceName: {
        type: 'string',
        description: '标准服务名，例如 order-api、payment-worker'
      },
      env: {
        type: 'string',
        enum: ['staging', 'production'],
        description: '目标运行环境'
      }
    },
    required: ['serviceName', 'env'],
    additionalProperties: false
  }
}
```

## 四、生产级 Agent 必须安装的四道护栏

1. **最大步数与 Token 预算上限（Max Steps / Budget Cap）**：防止模型陷入死循环反复调用同一个报错接口烧光预算。
2. **读写分离与 Human-in-the-Loop（人工审批）**：查询类只读工具可自动执行；涉及删库、变更生产配置、对外发消息或资金流转的写工具，必须暂停等待人类显式确认。
3. **工具输出防御与截断**：对超大返回体做摘要截断，并对来自外部网页/工单的不可信文本做边界标记，防止间接提示词注入（Indirect Prompt Injection）。
4. **全链路 Trace 可观测**：记录每一次推理输入、工具入参、耗时与最终结论，以便失败复盘并沉淀到自动化 Eval 评测集。

## 随堂小测验

<QuizCard
  title="RAG 与 Agent 架构自测"
  question="在构建企业级技术文档 RAG 问答系统时，用户经常同时提问自然语言问题（如“如何防止缓存同时失效”）以及精确错误码（如“Exit Code 137”）。以下哪种检索架构最合理？"
  :options="[
    '仅使用纯向量检索（Dense Vector），并把 Top-K 调大到 50 全部塞给大模型',
    '采用“BM25 关键词检索 + 向量语义检索”混合召回，经 RRF 融合与 Rerank 精排后取高相关片段注入上下文，并保留来源引用',
    '放弃检索，把全公司文档拼接到 System Prompt 里依靠模型超长窗口硬读',
    '完全不做文档切分，按随机固定每 200 字符暴力截断以加快向量化速度'
  ]"
  :answer="1"
  explanation="BM25 能精准命中错误码、命令参数和专有名词，向量检索擅长捕获语义同义表达；两者混合召回再经 Rerank 精选 Top 片段，既能防止精准词漏召回，又能控制上下文噪声、降低成本并支持引用溯源。"
/>
