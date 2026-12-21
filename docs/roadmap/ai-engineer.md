# AI 应用与 Agent 工程师成长路线图

大语言模型（LLM）让软件形态从“确定性规则执行”演化为“语义理解 + 工具调用 + 自主规划”。AI 应用工程师的核心任务不是从零预训练基座模型，而是**围绕业务目标构建可靠、可评估、低延迟且成本可控的 AI 工程系统**。

## AI 工程能力演进图

```mermaid
flowchart TD
  L1["L1 · Prompt 与结构化输出<br/>System Prompt / JSON Schema / Few-shot"] --> L2["L2 · Context 与 RAG 知识检索<br/>语义切分 / 混合检索 / Rerank / 引用溯源"]
  L2 --> L3["L3 · Tool Calling 与 MCP 协议<br/>函数编排 / 权限隔离 / 标准化外部连接"]
  L3 --> L4["L4 · Agent 闭环与工程治理<br/>记忆管理 / 失败重试 / Eval 评测 / 护栏"]
```

## 核心技术栈与学习重点

### 1. 基础层：理解模型边界与成本模型
- **Token 经济学**：理解 Context Window、KV Cache 命中（Prompt Caching）、输入/输出 Token 价格差异与首字延迟（TTFT）。
- **确定性控制**：合理设置 `temperature`、`top_p`、`max_tokens` 与 Structured Outputs（严格 JSON Schema 约束），杜绝“用正则从自由文本里碰运气抠字段”。

### 2. 检索层：高质量 RAG 工程化
很多 RAG 效果差并不是模型不够强，而是**召回的上下文噪音太大或关键信息被切碎**：
- **文档预处理**：保留标题层级、表格结构和代码块完整性，采用语义分块或父子块（Parent-Child Chunking）。
- **混合检索（Hybrid Search）**：结合 BM25 关键词检索（精确匹配专有名词、错误码）与 Dense Vector 语义检索，通过 RRF 融合后再接入 Reranker 精排。
- **引用与幻觉抑制**：要求模型对每个结论附带片段编号，查无依据时显式拒答。

### 3. 执行层：Function Calling 与 MCP（Model Context Protocol）
- **工具设计原则**：参数精简、语义明确、错误返回结构化提示（告诉模型“为什么失败以及下一步怎么修”），而不是抛出一整屏堆栈。
- **MCP 标准化**：将数据库、代码仓、文档库封装为统一 MCP Server，解耦“模型客户端”与“企业内部工具”，实现一次开发、多客户端复用。

### 4. 治理层：评测驱动开发（Eval-Driven Development）
没有评测体系的 Prompt 调优就是“改好一个 Case、改坏十个 Case”。上线前必须建立离线评测集：

```json
{
  "case_id": "rag-cache-001",
  "input": "缓存雪崩和缓存击穿的本质区别是什么？",
  "expected_facts": [
    "缓存击穿针对单个热点 Key 失效导致高并发打穿数据库",
    "缓存雪崩是大量 Key 同时过期或缓存集群不可用"
  ],
  "must_cite_source": true,
  "max_latency_ms": 3500
}
```

## 阶段实战项目建议

| 阶段 | 实战课题 | 核心验收指标 |
| --- | --- | --- |
| 入门 | 结构化文档摘要与工单分类服务 | Schema 解析成功率 >= 99.5%，支持流式输出 |
| 进阶 | 企业技术文档混合检索问答助手 | Top-5 召回率 >= 88%，引用可溯源，无文档时正确拒答 |
| 高阶 | 带只读排障工具的 SRE/研发 Agent | 工具调用准确率、步数上限保护、敏感操作人工审批拦截 |

## 延伸阅读（8 篇系统实战课程）

按从底层协议到企业生产落地的学习顺序，可对照以下专题逐篇精读与实战：

- **基础与全景认知**
  - [大模型核心概念与 Prompt / Context 工程实践](/ai/)
  - [RAG、Function Calling、MCP 与 AI Agent 实战架构入门](/ai/agent-mcp-rag)
- **核心协议与检索进阶**
  - [Tool Calling 与 MCP（Model Context Protocol）深度原理与实战](/ai/mcp-and-tool-calling)
  - [上下文工程、记忆系统与 Skills 渐进式架构实战](/ai/context-memory-and-skills)
  - [生产级混合 RAG 架构：切片、Hybrid Search、Rerank 与防幻觉](/ai/production-rag-architecture)
- **主流工程框架与多 Agent 编排**
  - [Java 后端切入 AI：Spring AI 核心架构、Tool Calling 与 MCP 实战](/ai/spring-ai-enterprise-agent)
  - [可控状态机与多 Agent 编排：LangGraph 与 Multi-Agent 架构模式](/ai/langgraph-and-multi-agent)
- **安全治理、可观测与评测闭环**
  - [生产级 Agent 安全治理、可观测（LLMOps）与自动化评测（Eval）体系](/ai/agent-security-eval-llmops)
