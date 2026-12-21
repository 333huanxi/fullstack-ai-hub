---
title: Java 后端切入 AI：Spring AI 核心架构、Tool Calling 与 MCP 实战
description: 深度拆解 Java 后端落地企业级 AI Agent 的天然优势，对比 Spring AI、Spring AI Alibaba 与 LangChain4j 选型，系统实战 ChatClient、Advisor 拦截链、Structured Output、ChatMemory、基于 ToolContext 的安全权限透传、Spring Boot 原生 MCP Server/Client、pgvector + SSE 流式响应与生产级虚拟线程/降级调优。
---

# Java 后端切入 AI：Spring AI 核心架构、Tool Calling 与 MCP 实战

在很多开发者的固有印象里，AI Agent 开发似乎是 Python 的专属领地。但在真实的企业生产环境中，**核心交易、订单、工单、账号权限（RBAC）、审计日志与数据中台绝大多数依然构建在 Java / Spring Boot 体系之上**。如果为了接入大模型另起一套 Python 服务，往往不得不把复杂的鉴权体系、DTO 契约、RPC 调用和数据库事务重新胶水化封装一遍。

借助 **Spring AI**，Java 后端工程师可以直接在熟悉的 Spring Boot 生态中，以零跨语言摩擦的方式无缝复用现有 `@Service`、Spring Security、JDBC/MyBatis、Redis 与可观测链路，快速构建高可靠的企业级 Agent 服务。

---

## 一、Java 生态三大 AI 框架选型对比

在 Java 工程中切入 AI 应用，主流技术选型集中在 **Spring AI**、**Spring AI Alibaba** 与 **LangChain4j** 三者之间：

| 对比维度 | Spring AI（官方标准） | Spring AI Alibaba | LangChain4j |
| --- | --- | --- | --- |
| **核心定位** | Spring 官方推出的 AI 应用基础设施标准抽象层 | 基于 Spring AI 深度扩展，强化多 Agent 与工作流编排 | 独立于 Spring 的成熟 Java AI 框架，起步早、社区活跃 |
| **Spring 集成度** | **原生一体**：标准 Starter 自动装配、配置属性与 Micrometer 指标 | **原生一体**：完全兼容 Spring AI 接口并对接国内云原生组件 | 提供官方 Spring Boot Starter，但编程风格更独立 |
| **模型与向量支持** | OpenAI、Anthropic、Ollama、Azure、PGvector、Milvus、ES 等 | 继承 Spring AI 全部适配 + 深度优化通义千问 / DashScope 生态 | 覆盖绝大多数主流海外与国产模型及向量库 |
| **MCP 与 Graph** | 原生提供官方 MCP Server / Client Starter（WebMVC / WebFlux / stdio） | 额外提供类 LangGraph 风格的 **Spring AI Alibaba Graph** 状态图引擎 | 支持 MCP Client 与声明式 `@AiService` 代理接口 |
| **推荐选型场景** | **标准 Spring Boot 微服务团队首选**，长期演进最稳健 | 重度使用阿里云生态，或需要在 Java 侧构建复杂有状态图编排 | 非 Spring 项目（Quarkus / Micronaut / 纯 Java）或偏爱声明式接口代理 |

---

## 二、Spring AI 核心编程模型全景

Spring AI 的设计哲学与 Spring Framework 一脉相承——**面向接口抽象，屏蔽底层大模型厂商差异**。掌握以下四个核心组件，即可覆盖 80% 的日常企业开发：

### 2.1 `ChatClient` Fluent API 与 `Structured Output`

`ChatClient` 类似 `RestClient` / `WebClient`，采用极简流式链式 API；配合 `Structured Output`，Spring AI 会自动把目标 Java `record` 的结构转化为 JSON Schema 约束并反序列化，彻底告别手写正则抠 JSON：

```java
import java.util.List;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.stereotype.Service;

@Service
public class TicketTriageService {

    private final ChatClient chatClient;

    public TicketTriageService(ChatClient.Builder builder) {
        this.chatClient = builder
                .defaultSystem("你是企业研发运维工单分诊助手，仅基于输入内容客观分类，禁止臆造。")
                .build();
    }

    // Java 17+ record 作为强类型结构化输出契约
    public record TicketAnalysis(
            String severity,
            String targetTeam,
            List<String> suspectedComponents,
            String summary) {}

    public TicketAnalysis analyze(String rawTicketText) {
        return chatClient.prompt()
                .user(u -> u.text("请分析以下故障工单并输出分诊结论：\n{ticket}")
                        .param("ticket", rawTicketText))
                .call()
                .entity(TicketAnalysis.class); // 自动约束并反序列化为强类型 record
    }
}
```

### 2.2 `Advisor` 拦截器链：AI 领域的 Spring Interceptor

如果你熟悉 Spring MVC 的 `HandlerInterceptor` 或 Servlet `Filter`，就能瞬间理解 Spring AI 的 **`Advisor`（顾问/拦截器）** 机制：每一次请求发往大模型之前与响应返回之后，都会像洋葱模型一样依次穿过已注册的 `Advisor` 链。

常见横切能力一律通过 `Advisor` 优雅解耦，绝不散落在业务 Service 代码中：
- **会话记忆注入**：`MessageChatMemoryAdvisor`（结合 `ChatMemory` + JDBC / Redis 按 `conversationId` 自动读写最近 N 轮历史）；
- **RAG 知识增强**：`QuestionAnswerAdvisor` / `RetrievalAugmentationAdvisor`（自动执行向量召回、Query 改写与上下文拼接）；
- **企业合规护栏与审计**：自定义 `CallAdvisor` / `StreamAdvisor`，统一完成入参 PII 脱敏、敏感词拦截、Token 消耗计量与结构化审计日志落库。

```java
import org.springframework.ai.chat.client.ChatClientRequest;
import org.springframework.ai.chat.client.ChatClientResponse;
import org.springframework.ai.chat.client.advisor.api.CallAdvisor;
import org.springframework.ai.chat.client.advisor.api.CallAdvisorChain;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public class AuditAndPiiMaskAdvisor implements CallAdvisor {

    private static final Logger log = LoggerFactory.getLogger(AuditAndPiiMaskAdvisor.class);

    @Override
    public String getName() {
        return "AuditAndPiiMaskAdvisor";
    }

    @Override
    public int getOrder() {
        return 0; // 数值越小越靠外层，优先拦截入参、最后记录响应
    }

    @Override
    public ChatClientResponse adviseCall(ChatClientRequest request, CallAdvisorChain chain) {
        long start = System.currentTimeMillis();
        // 1. 前置：可对 request.prompt() 做手机号/密钥脱敏或高危注入初筛
        ChatClientResponse response = chain.nextCall(request);
        // 2. 后置：记录耗时与 Token 用量，接入 Micrometer / OpenTelemetry
        var usage = response.chatResponse() != null
                ? response.chatResponse().getMetadata().getUsage()
                : null;
        log.info("llm_call elapsedMs={} promptTokens={} completionTokens={}",
                System.currentTimeMillis() - start,
                usage != null ? usage.getPromptTokens() : -1,
                usage != null ? usage.getCompletionTokens() : -1);
        return response;
    }
}
```

---

## 三、企业级 `@Tool` 实战与 `ToolContext` 安全透传

在 Spring AI 中，给大模型挂载本地 Spring Service 能力非常直观：只需在方法上标注 **`@Tool`**，并用 **`@ToolParam`** 为每个参数写清楚面向模型的语义描述即可。

但在真实多租户企业系统中，隐藏着一个**极其致命的高危安全陷阱**——**千万不要把当前用户的 `userId`、`tenantId` 或 `roles` 暴露成普通工具参数让大模型去填！**

```java
// 危险反例：把 userId 暴露给模型，遭遇 Prompt Injection 将直接越权查他人订单！
@Tool(description = "查询用户的最近订单列表")
public List<OrderDto> listOrdersBroken( // [!code --]
        @ToolParam(description = "当前用户 ID") String userId, // [!code --]
        @ToolParam(description = "最大返回条数") int limit) { // [!code --]
    return orderRepository.findRecentByUser(userId, limit);
}

// 正确实战：通过 ToolContext 从服务端鉴权上下文安全透传身份，模型既看不见也改不了！
@Tool(description = "查询当前登录用户本人的最近订单列表（只读，最多返回 20 条）")
public List<OrderDto> listMyRecentOrders( // [!code ++]
        @ToolParam(description = "最大返回条数，范围 1~20") int limit, // [!code ++]
        ToolContext toolContext) { // [!code ++]
    String userId = (String) toolContext.getContext().get("userId");
    String tenantId = (String) toolContext.getContext().get("tenantId");
    if (userId == null || tenantId == null) {
        throw new SecurityException("缺少可信用户身份上下文，拒绝执行查询");
    }
    int safeLimit = Math.max(1, Math.min(limit, 20));
    return orderRepository.findRecentByTenantAndUser(tenantId, userId, safeLimit);
}
```

**底层原理解析**：Spring AI 在生成发给大模型的工具 JSON Schema 时，会**自动识别并剔除 `ToolContext` 参数**。大模型只能看到 `limit` 这一个业务入参；等到模型发出工具调用、Spring AI 反射执行 `listMyRecentOrders` 时，框架才把你在服务端通过 `.toolContext(Map.of("userId", ...))` 注入的可信上下文原样传进方法！

```mermaid
flowchart TD
  Client["前端 / API 调用方<br/>携带 JWT / Session 令牌"] --> Auth["Spring Security 鉴权<br/>解析 userId / tenantId"]
  Auth --> Chat["ChatClient.prompt()<br/>注入 Advisors / Tools<br/>与可信 ToolContext"]

  subgraph Pipeline["Advisor 洋葱拦截链"]
    direction TB
    A1["1. AuditAndPiiMaskAdvisor<br/>入参脱敏与耗时/Token 审计"] --> A2["2. ChatMemoryAdvisor<br/>按会话 ID 读写记忆"]
    A2 --> A3["3. QuestionAnswerAdvisor<br/>按 tenantId 过滤 RAG 检索"]
  end

  Chat --> A1
  A3 --> LLM["大语言模型推理<br/>(Schema 不含 ToolContext)"]

  LLM -- "tool_calls(limit=10)" --> Exec["Spring AI Tool 执行器<br/>合并入参 + ToolContext"]
  Exec --> Biz["@Tool OrderTools<br/>按 tenantId+userId 查库"]
  Biz -- "只读脱敏结果" --> LLM
  LLM -- "最终答复" --> Stream["SSE Flux&lt;String&gt;<br/>流式响应前端"]
```

---

## 四、用 Spring Boot 原生构建企业级 MCP Server 与 Client

如果你的企业已经用 Spring Boot 沉淀了大量订单、资产、发布单、监控查询微服务，无需另起 Node.js 或 Python 进程——通过 Spring AI 官方 MCP Starter，**不到 30 行配置代码就能把现有 Java `@Service` 直接暴露为标准 MCP Server**，供所有 IDE、桌面助手和其他语言编排的 Agent 统一复用！

### 4.1 暴露 Spring Boot MCP Server（Streamable HTTP / WebMVC）

引入官方 Starter（如 `org.springframework.ai:spring-ai-starter-mcp-server-webmvc`），然后将标注了 `@Tool` 的业务 Bean 注册到 `ToolCallbackProvider`：

```java
import org.springframework.ai.tool.ToolCallbackProvider;
import org.springframework.ai.tool.method.MethodToolCallbackProvider;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class McpServerConfig {

    @Bean
    public ToolCallbackProvider enterpriseToolCallbacks(
            OrderReadonlyTools orderTools,
            ReleaseStatusTools releaseTools) {
        // 自动扫描指定 Bean 上的全部 @Tool 方法，并按 MCP tools/list 标准协议暴露
        return MethodToolCallbackProvider.builder()
                .toolObjects(orderTools, releaseTools)
                .build();
    }
}
```

配合精简的 `application.yml`：

```yaml
spring:
  ai:
    mcp:
      server:
        name: enterprise-ops-mcp-server
        version: 1.0.0
        type: SYNC
        capabilities:
          tool: true
          resource: true
          prompt: false
```

### 4.2 在 Spring Boot Agent 服务中消费多个外部 MCP Server

当你的 Java Agent 需要调用外部或其他团队提供的 MCP Server 时，引入 `spring-ai-starter-mcp-client`，在配置文件中声明远端端点，框架会自动装配 `ToolCallbackProvider` 并无缝挂进 `ChatClient`：

```yaml
spring:
  ai:
    mcp:
      client:
        enabled: true
        request-timeout: 15s
        streamable-http:
          connections:
            ops-hub:
              url: https://mcp-gateway.example.com/v1/ops/mcp
            docs-hub:
              url: https://mcp-gateway.example.com/v1/docs/mcp
```

```mermaid
flowchart TD
  subgraph Consumers["多端 AI 消费方 (MCP Clients)"]
    direction LR
    IDE["IDE 编程助手"]
    Desktop["桌面效率客户端"]
    AgentSvc["自研编排 Agent 服务"]
  end

  Gateway["企业级 MCP Gateway<br/>OAuth 2.1 鉴权 / RBAC 过滤 / 审计日志"]

  IDE --> Gateway
  Desktop --> Gateway
  AgentSvc --> Gateway

  subgraph SpringBoot["Spring Boot 微服务群 (Spring AI MCP Server)"]
    direction LR
    S1["订单只读微服务<br/>@Tool OrderReadonlyTools"]
    S2["发布运维微服务<br/>@Tool ReleaseStatusTools"]
    S3["知识库检索微服务<br/>PGvector + Hybrid RAG"]
  end

  Gateway -- "Streamable HTTP" --> S1
  Gateway -- "Streamable HTTP" --> S2
  Gateway -- "Streamable HTTP" --> S3
```

---

## 五、完整生产范例：Spring AI + `pgvector` + SSE 流式问答后端

下面整合 `ChatClient`、`ChatMemory`、`VectorStore`（PostgreSQL `pgvector`）、`ToolContext` 安全透传与 Spring Web `Flux<String>` SSE 流式输出，展示一个可直接演进上线的核心 Controller 与 Service 骨架：

```java
import java.util.Map;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.client.advisor.MessageChatMemoryAdvisor;
import org.springframework.ai.chat.client.advisor.vectorstore.QuestionAnswerAdvisor;
import org.springframework.ai.chat.memory.ChatMemory;
import org.springframework.ai.vectorstore.SearchRequest;
import org.springframework.ai.vectorstore.VectorStore;
import org.springframework.ai.vectorstore.filter.FilterExpressionBuilder;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import reactor.core.publisher.Flux;

@RestController
@RequestMapping("/api/v1/assistant")
public class EnterpriseAgentController {

    private final ChatClient chatClient;
    private final VectorStore vectorStore;
    private final ChatMemory chatMemory;
    private final OrderReadonlyTools orderTools;

    public EnterpriseAgentController(
            ChatClient.Builder builder,
            VectorStore vectorStore,
            ChatMemory chatMemory,
            OrderReadonlyTools orderTools) {
        this.vectorStore = vectorStore;
        this.chatMemory = chatMemory;
        this.orderTools = orderTools;
        this.chatClient = builder
                .defaultSystem("""
                        你是企业业务与技术支持智能助手。
                        1. 仅基于检索到的知识片段与工具返回的真实数据作答，严禁编造字段或状态；
                        2. 若知识库与工具均无相关记录，请直接说明信息缺失。
                        """)
                .defaultAdvisors(new AuditAndPiiMaskAdvisor())
                .build();
    }

    public record ChatReq(String sessionId, String message) {}

    @PostMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public Flux<String> streamChat(
            @RequestBody ChatReq req,
            @AuthenticationPrincipal AuthUser currentUser) {

        // 1. 构造带租户隔离的向量检索过滤条件（严防跨租户检索）
        var filterExpr = new FilterExpressionBuilder()
                .eq("tenant_id", currentUser.tenantId())
                .build();

        var qaAdvisor = QuestionAnswerAdvisor.builder(vectorStore)
                .searchRequest(SearchRequest.builder()
                        .topK(5)
                        .similarityThreshold(0.65)
                        .filterExpression(filterExpr)
                        .build())
                .build();

        var memoryAdvisor = MessageChatMemoryAdvisor.builder(chatMemory).build();

        // 2. 流式调用：按 sessionId 绑定记忆，按 ToolContext 安全透传可信身份
        return chatClient.prompt()
                .user(req.message())
                .advisors(memoryAdvisor, qaAdvisor)
                .advisors(spec -> spec.param(
                        ChatMemory.CONVERSATION_ID,
                        currentUser.tenantId() + ":" + req.sessionId()))
                .tools(orderTools)
                .toolContext(Map.of(
                        "userId", currentUser.userId(),
                        "tenantId", currentUser.tenantId()))
                .stream()
                .content();
    }
}
```

---

## 六、Java Agent 服务生产部署调优要点

大模型推理接口的特点是**高延迟（2–30 秒）、低 CPU、纯长等待网络 I/O**，这与传统 50ms 响应的 CRUD 接口截然不同，直接按默认 Tomcat 配置上线极易触发线程池打满雪崩：

| 生产风险点 | 典型故障现象 | 工程调优解法 |
| --- | --- | --- |
| **阻塞主 Web 线程池** | 200 个并发 AI 对话把 Tomcat 默认 200 工作线程全部占死，普通健康检查与登录接口跟着超时 | 升级 **Java 21 并开启虚拟线程**（`spring.threads.virtual.enabled=true`），或为阻塞型 Tool 调用配置独立隔离线程池 |
| **客户端读超时过短** | 复杂多步推理或推理模型思考耗时 45 秒，被默认 10s/30s `ReadTimeout` 提前掐断 | 区分 `ConnectTimeout`（3–5s）与 `ReadTimeout`（90–120s），并优先使用 **SSE 流式输出** 持续发送心跳保活 |
| **上下游网关代理缓冲** | 后端明明在流式吐字，前端却等了 20 秒一次性弹出来 | 在 Nginx / Ingress 为 SSE 路径关闭响应缓冲（`proxy_buffering off`、`X-Accel-Buffering: no`） |
| **单模型供应商抖动 / 429** | 上游模型 API 临时限流或故障，导致全站智能助手不可用 | 结合 Resilience4j 配置单用户令牌桶限流 + 熔断器，触发故障时自动 Fallback 降级到备用模型或轻量模型 |
| **Tool 执行死循环与慢 SQL** | 模型反复调用某查询工具拖垮下游业务库 | 为 Tool 层配置严格语句超时（3–5s）、结果行数上限与最大单轮工具调用轮次上限 |

---

## 七、随堂小测验

<QuizCard
  title="Spring AI ToolContext 安全透传自测"
  question="在基于 Spring AI 构建多租户订单查询 Agent 时，为什么必须通过 ToolContext 传递当前登录用户的 userId 和 tenantId，而不能将其定义为 @ToolParam 参数由大模型传入？"
  :options="[
    '因为 @ToolParam 不支持 String 类型参数，只能传整数',
    '因为暴露为 @ToolParam 会进入模型的 JSON Schema，攻击者可通过 Prompt Injection 诱导模型填入他人的 userId 造成越权泄露；而 ToolContext 由服务端鉴权层强注入且自动从模型 Schema 中剔除，模型既不可见也不可篡改',
    '因为使用 ToolContext 可以自动把工具执行速度加快 10 倍',
    '因为 Spring AI 规定每个 @Tool 方法最多只能有一个普通参数'
  ]"
  :answer="1"
  explanation="凡是暴露在 @ToolParam 中的字段都处于不可信的模型控制面，在 Prompt Injection 场景下极易被篡改导致越权查库（横向越权）。Spring AI 会自动把 ToolContext 排除在发送给大模型的工具 Schema 之外，确保身份与租户信息始终由可信的 Spring Security / JWT 鉴权链路注入。"
/>

<QuizCard
  title="Java AI 服务高并发与流式部署自测"
  question="一个基于 Spring Boot + Spring AI 的 SSE 流式问答服务上线后，一旦同时有 200 多名用户发起对话，同进程里的 /health 健康检查和普通 CRUD 接口也全部卡死无响应。最可能的根因与首选解法是什么？"
  :options="[
    'JVM 垃圾回收停止了所有网络端口，应该把堆内存强行调大到 128GB',
    '慢速 LLM 网络 I/O 与同步工具调用占满了有限的传统平台工作线程池，应启用 Java 21 虚拟线程（或采用非阻塞响应式/独立隔离线程池）并合理配置分级超时',
    'Spring AI 不支持并发请求，必须为每个用户单独部署一个 JVM 进程',
    '把所有 SSE 流式接口改回同步阻塞等待完整结果再返回即可解决线程池耗尽'
  ]"
  :answer="1"
  explanation="LLM 接口属于长耗时 I/O 等待（数秒至数十秒），在传统一请求一平台线程模型下极易耗尽 Tomcat 工作线程池，波及健康检查等关键接口。开启 Java 21 虚拟线程（高并发 I/O 挂载/卸载成本极低）或将 AI / 工具调用隔离在独立线程池，并配合 SSE 流式输出和网关关闭缓冲，才是生产级正解。"
/>
