# 全栈工程师成长路线图

全栈工程师的核心竞争力不是“每种框架都浅尝辄止”，而是**具备跨前后端、基础设施与可观测性的端到端问题归因和系统设计能力**。本文梳理从工程底座到架构落地的四个关键阶段，并给出每个阶段可验证的实战里程碑。

## 成长阶段全景图

```mermaid
flowchart LR
  S1["阶段 1：工程底座<br/>Git / HTTP / SQL / Linux"] --> S2["阶段 2：全栈交付<br/>React+TS / Java / Docker"]
  S2 --> S3["阶段 3：高并发与云原生<br/>Redis / MQ / K8s / 可观测性"]
  S3 --> S4["阶段 4：AI 与架构演进<br/>RAG / MCP / Agent / 领域建模"]
```

## 四大阶段能力矩阵

| 阶段 | 核心聚焦领域 | 必掌握关键技能 | 可验证交付里程碑 |
| --- | --- | --- | --- |
| **阶段 1：工程底座** | 计算机网络、数据存储与协作规范 | HTTP/2、TLS 握手、关系型索引与事务隔离、Git Rebase/Bisect、Linux 进程与网络排查 | 独立搭建规范化单体项目，能用 `curl`/`ss`/`EXPLAIN` 定位慢请求 |
| **阶段 2：全栈交付** | 前后端分离工程化与容器打包 | TypeScript 类型体操、React 状态分层、REST/OpenAPI 契约、Spring Boot 分层架构、Docker Compose | 一键 `docker compose up` 拉起完整全栈应用并跑通端到端测试 |
| **阶段 3：高并发与云原生** | 缓存、异步解耦与弹性编排 | Redis 缓存防护、消息队列幂等与死信、Kubernetes Deployment/Service/Ingress、Prometheus + OpenTelemetry | 压测下定位瓶颈并优化 P99 延迟，完成滚动发布与灰度回滚演练 |
| **阶段 4：AI 与系统演进** | AI 工作流与复杂系统治理 | 上下文工程、混合检索 RAG、Tool Calling / MCP 协议、评测基准（Eval）与成本/延迟治理 | 将 LLM 工作流嵌入业务闭环，具备可观测的准确率和降级策略 |

## 推荐学习节奏与实践原则

### 1. 先打通纵向闭环，再横向拓宽广度
不要在每个技术栈里背完所有 API 才开始写项目。正确节奏是：**用一个真实小系统串联前后端、数据库、缓存和 Docker 部署**，再针对暴露出的性能、稳定性或可维护性痛点做深度专题突破。

### 2. 建立“证据驱动”的调试习惯
无论是前端白屏、接口超时还是容器 OOM，优先查看**日志、网络抓包、指标曲线与源码堆栈**，避免凭直觉盲改配置。详细方法论可结合阅读 [线上问题系统化排查方法论](/troubleshooting/)。

### 3. 每学完一章都做输出沉淀
- **画一张图**：把数据流、调用链或状态机画成 Mermaid 流程图；
- **写一份 Checklist**：提炼上线前必检项与排障命令；
- **做一次自测**：检验自己是否真正理解原理而非记住结论。

## 你的全站学习进度

<LearningDashboard compact />

## 下一步推荐阅读

- 正在向 AI 工程方向转型？继续阅读 [AI 应用与 Agent 工程师成长路线图](/roadmap/ai-engineer)
- 准备夯实高并发后端？直接进入 [高并发与 Redis 缓存架构实战](/backend/caching-and-concurrency)
- 系统攻克云原生与生产编排？按序精读 Kubernetes 6 篇深度专题：[控制面架构与调度](/devops/k8s-architecture-and-scheduling) · [工作负载与优雅停机](/devops/k8s-workloads-and-probes) · [网络与 Gateway API](/devops/k8s-networking-and-ingress) · [持久化存储与配置](/devops/k8s-storage-and-config) · [RBAC 安全与 Helm/GitOps](/devops/k8s-security-helm-gitops) · [HPA 弹性与生产排障](/devops/k8s-autoscaling-observability-ops)
