# 大模型核心概念与 Prompt / Context 工程实践

2025 年以来，AI 应用开发的核心重心正从“雕琢几句神奇 Prompt 咒语”演进为系统化的 **Context Engineering（上下文工程）**：即在有限的上下文窗口内，以最小噪声、最清晰的层次结构，向模型实时组装它完成当前任务所需的一切指令、知识、工具定义与历史状态。

## 一、大模型推理核心概念速查

| 概念 | 工程含义 | 实战调优建议 |
| --- | --- | --- |
| **Token & Context Window** | 模型按子词（Token）计费与处理；中文通常约 1–1.8 汉字对应 1 Token | 上下文越长并不总是越准，存在“中间遗忘（Lost in the Middle）”效应，务必精简无关噪音 |
| **TTFT / TPS** | TTFT 为首字延迟，TPS 为每秒生成 Token 数 | 对话类场景优先开启 SSE 流式输出（Streaming）并命中 Prompt Caching 降低 TTFT |
| **Temperature** | 采样随机性控制（0 更确定，0.7–1.0 更发散） | 代码生成、分类、JSON 提取建议设为 `0.0–0.2`；头脑风暴/创意文案设 `0.7–0.9` |
| **Structured Outputs** | 强制模型按严格 JSON Schema 解码输出 | 任何进入下游程序逻辑的结果，一律用 Schema 约束而非靠 Prompt 祈祷“请只输出 JSON” |
| **Prompt Caching** | 对多次请求共享的稳定前缀复用 KV Cache | 把稳定的系统指令、静态文档和工具 Schema 放最前面，动态用户输入与时间戳放最后面 |

## 二、高可靠 Prompt 的四段式工程模板

将指令与数据用清晰的 XML 标签或 Markdown 边界物理隔离，不仅能大幅提升指令遵循率，还能显著降低 Prompt Injection（提示词注入）风险：

```xml
<role>
你是一名资深后端架构师，擅长以简洁、准确、可落地的风格审查 SQL 与接口设计。
</role>

<rules>
1. 仅基于 <context> 提供的表结构与查询语句做分析，禁止臆造未出现的索引或字段。
2. 输出必须严格满足指定 JSON Schema，不要附加额外寒暄。
3. 若信息不足无法判断，请在 status 中返回 "NEED_MORE_INFO" 并指出缺失字段。
</rules>

<context>
{{schema_and_sql_snippet}}
</context>

<output_format>
{"status": "OK | NEED_MORE_INFO", "risk_level": "LOW | MEDIUM | HIGH", "issues": [], "suggestions": []}
</output_format>
```

## 三、Context Engineering 五大实战原则

1. **指令前置、数据隔离、目标收尾**：把最核心的约束放在 System Prompt 头部，并在用户消息末尾重申关键输出要求。
2. **动态裁剪而非无限堆叠历史**：长对话采用“最近 N 轮原文 + 更早对话结构化摘要”的滑动窗口，防止历史冗余稀释当前意图。
3. **工具返回结果做摘要瘦身**：上游 API 一次返回 50KB 原始 JSON 时，应在代码侧先做字段白名单过滤，只把模型决策需要的核心字段塞进上下文。
4. **用 Few-Shot 示例消除边界歧义**：与其写 500 字抽象规则，不如给出 2–3 个包含边界案例（Edge Case）的“输入 → 期望输出”高质量示范。
5. **版本化管理与回归评测**：把 Prompt 模板当作代码纳入 Git 管理，每次修改都在固定评测集上对比准确率、格式合规率与 Token 消耗。

## 四、AI Agent 系统实战课程导航

本专栏按「基础入门 → 核心协议与检索 → 框架工程实战 → 生产治理与评测」共 8 篇循序渐进展开，建议按以下顺序系统通读：

1. **全景入门**：[RAG、Function Calling、MCP 与 AI Agent 实战架构入门](/ai/agent-mcp-rag)
2. **核心协议与检索**：
   - [Tool Calling 与 MCP（Model Context Protocol）深度原理与实战](/ai/mcp-and-tool-calling)
   - [上下文工程、记忆系统与 Skills 渐进式架构实战](/ai/context-memory-and-skills)
   - [生产级混合 RAG 架构：切片、Hybrid Search、Rerank 与防幻觉](/ai/production-rag-architecture)
3. **框架工程实战**：
   - [Java 后端切入 AI：Spring AI 核心架构、Tool Calling 与 MCP 实战](/ai/spring-ai-enterprise-agent)
   - [可控状态机与多 Agent 编排：LangGraph 与 Multi-Agent 架构模式](/ai/langgraph-and-multi-agent)
4. **生产治理与评测**：
   - [生产级 Agent 安全治理、可观测（LLMOps）与自动化评测（Eval）体系](/ai/agent-security-eval-llmops)
