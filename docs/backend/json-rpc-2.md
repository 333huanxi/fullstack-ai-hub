---
title: JSON-RPC 2.0 协议深度原理与工程实战
description: 系统拆解 JSON-RPC 2.0 官方规范（Request/Response/Notification/Batch）、标准错误码体系、stdio 帧定界（NDJSON vs Content-Length）与 HTTP/WebSocket 传输实战、四大协议选型对比、MCP 与 LSP 真实报文剖析，以及 Java/TypeScript 生产级分发器与并发多路复用实现。
---

# JSON-RPC 2.0 协议深度原理与工程实战

在微服务架构普遍谈论 REST、gRPC 和 GraphQL 的今天，一份定稿于 2010 年、全文不到两千词的轻量协议——**JSON-RPC 2.0**——却在 AI 工程与现代研发工具链中迎来了全面翻红。无论是 Anthropic 推动成为事实标准的 **MCP（Model Context Protocol）**，还是撑起 VS Code、IntelliJ 与 Neovim 智能补全底座的 **LSP（Language Server Protocol）**，底层承载的核心消息规范无一例外都是 JSON-RPC 2.0。

许多工程师在接入 MCP Server 或排查语言服务器断连时，常常因为误把 `"id": null` 当成通知、往 `stdio` 的 `stdout` 打印了一句调试日志、按字符数而非 UTF-8 字节数计算 `Content-Length`，或者误以为 Batch 响应一定与请求同序而踩下隐蔽的线上大坑。

本文将严格对齐 JSON-RPC 2.0 官方 Specification，沿「**翻红动因与生态全景 → 四大报文规范拆解 → 标准错误码设计 → 传输无关性与底层帧定界实战 → 四大通信协议选型 → MCP/LSP 真实报文剖析 → Java/TypeScript 生产级实现与避坑清单**」的主线，把这套极简却极具工程生命力的协议彻底讲透。

---

## 一、为什么古老的 JSON-RPC 2.0 在 AI 与 IDE 时代全面翻红？

协议设计的历史反复证明：**寿命最长的标准往往不是功能最全的，而是边界最克制、正交性最强的**。JSON-RPC 2.0 能在十余年后成为 AI Agent 与 IDE 生态的共同底座，核心源于四个不可替代的工程特质：

1. **单页规范、极简原语**：整份官方规范仅定义 Request、Response、Error、Notification、Batch 五个极简概念，没有任何历史包袱或复杂状态机，一名工程师半小时即可通读并完整实现。
2. **零外部 IDL 与代码生成门槛**：不同于 gRPC 必须维护 `.proto` 契约并引入 `protoc` 编译插件链，JSON-RPC 2.0 只需任意语言自带的 JSON 解析库即可落地，极其适合插件化、多语言异构（Python / TypeScript / Go / Rust / Java）快速互通。
3. **人类可读且天然契合大模型与 JSON Schema**：纯文本 JSON 载荷在抓包调试、日志审计时所见即所得；同时可无缝叠加 JSON Schema（如 MCP 的 `inputSchema`），兼顾动态扩展性与运行期强校验。
4. **彻底的传输无关性（Transport-Agnostic）**：这是 JSON-RPC 2.0 最核心的架构红利——规范**只定义消息载荷格式，完全不绑定底层传输介质**。同一套业务路由代码，本地开发可以跑在 `stdio` 子进程管道上（零端口暴露），上云部署可以直接切到 HTTP / Streamable HTTP 或 WebSocket 集群，而协议语义一行不用改。

### 主流真实工程生态全景

| 生态与协议 | 定位与典型场景 | 默认传输承载 | 选择 JSON-RPC 2.0 的关键原因 |
| --- | --- | --- | --- |
| **MCP（Model Context Protocol）** | AI Agent 连接工具、数据源与提示词模板的统一标准 | `stdio`（NDJSON）、`Streamable HTTP` | 兼顾本地 CLI 子进程与远程集群共享，天然适配工具方法调用与进度通知 |
| **LSP / DAP（语言与调试协议）** | VS Code、IntelliJ、Neovim 与各语言分析/调试引擎解耦 | `stdio`（`Content-Length` 帧）、Socket | 支持双向主动调用、单向文档变更通知与 `$/cancelRequest` 实时取消 |
| **Ethereum / 区块链节点 RPC** | 钱包、DApp 与公链节点通信（`eth_call`、`eth_getBalance` 等） | HTTP POST、WebSocket、Unix IPC | 面向动作语义直观、原生支持 Batch 合并查询降低网络 RTT |
| **Bitcoin Core / Aria2 / 本地守护进程** | 跨语言控制后台下载器、节点守护进程与嵌入式代理 | HTTP、WebSocket、本地管道 | 极轻量、无需重型框架，任意脚本语言均可直接拼装 JSON 调用 |

---

## 二、核心报文规范全拆解（严格对齐官方 Spec）

JSON-RPC 2.0 的所有通信均由 UTF-8 编码的 JSON 对象（或批量 JSON 数组）构成。下面逐一拆解官方 Specification 中最关键的约束与高频违规范例。

### 2.1 Request（请求对象）

客户端向服务端发起一次期待结果的远程调用时，发送标准 Request 对象：

```json
{
  "jsonrpc": "2.0",
  "method": "order.getDetail",
  "params": {
    "orderId": "ORD-20260918-0042",
    "includeItems": true
  },
  "id": 1001
}
```

| 字段 | 是否必选 | 类型约束 | 规范细节与工程避坑 |
| --- | --- | --- | --- |
| `jsonrpc` | **必选** | 精确字符串 `"2.0"` | 必须是字符串 `"2.0"`，传数字 `2.0` 或省略均属非法请求（`-32600`） |
| `method` | **必选** | 字符串（String） | **以 `rpc.` 开头（包含点号）的方法名由规范保留作系统内部扩展**，业务方法严禁使用 `rpc.` 前缀 |
| `params` | 可选 | **结构化值**：Array `[]` 或 Object `{}` | 若提供则只能是数组或对象；传原始值如 `"params": 123` 或 `"params": "abc"` 违反规范 |
| `id` | Request 必选 | String / Number / Null | 客户端唯一关联标识；**若彻底省略 `id` 键，则该消息变为 Notification** |

关于 `params` 与 `id` 有两处极易踩坑的规范细节：

- **按位置传参（`[]`）vs 按名称传参（`{}`）**：
  - 按位置数组如 `"params": [42, 23]` 载荷更紧凑，但调用方必须严格记住参数顺序，接口新增可选参数时极易引发错位兼容问题；
  - 按名称对象如 `"params": {"minuend": 42, "subtrahend": 23}` 自描述性强、天然支持可选字段演进，是 **MCP、LSP 与现代业务 RPC 的首选形式**。服务端若仅支持命名对象，收到数组时应明确返回 `-32602 Invalid params`。
- **为何官方不推荐 `id` 使用 `null` 或小数？**
  - **避免 `null`**：规范规定当服务端无法解析请求（`-32700`）或无法读取请求 `id` 时，响应中的 `id` 必须回填 `null`。如果客户端自己也发 `"id": null`，一旦出现并发错误响应，客户端将彻底无法区分它对应哪个请求；
  - **避免小数/浮点数**：JSON 规范本身不区分整数与浮点，且不同语言序列化浮点精度行为不一（如 `1.0` 在 JavaScript 中变为 `1`，`0.1 + 0.2` 产生舍入尾差），会导致哈希表关联失败。**生产实践应统一采用单调递增整型（注意不超过 JS 安全整数 `2^53 - 1`）或短字符串（如 UUID / 请求序号）**。

### 2.2 Response（响应对象）

服务端处理完一条 Request 后，必须返回一条合规的 Response 对象：

```json
// 成功响应：仅包含 result，严禁出现 error 字段
{
  "jsonrpc": "2.0",
  "result": {
    "orderId": "ORD-20260918-0042",
    "status": "PAID",
    "amountCents": 19900
  },
  "id": 1001
}

// 失败响应：仅包含 error，严禁出现 result 字段
{
  "jsonrpc": "2.0",
  "error": {
    "code": -32602,
    "message": "Invalid params",
    "data": {
      "field": "orderId",
      "reason": "必须匹配 ORD-YYYYMMDD-NNNN 格式"
    }
  },
  "id": 1001
}
```

::: warning 两条绝对不可违反的 Response 铁律
1. **`result` 与 `error` 严格互斥（XOR）**：成功时必须有 `result`（即使业务返回值为 `null`，也应写 `"result": null`）且绝不能出现 `error` 键；失败时必须有 `error` 且绝不能出现 `result` 键。**绝不允许出现 `{"result": null, "error": {...}}` 或两者同时缺失的“四不像”响应**。
2. **`id` 必须值与类型完全一致地原样回显**：客户端发送数字 `1001`，服务端必须回数字 `1001`，绝不能转成字符串 `"1001"`。仅当 JSON 解析失败（`-32700`）或请求结构非法无法获取 `id`（`-32600`）时，才在响应中返回 `"id": null`。
:::

### 2.3 Notification（通知对象）

Notification 是**不需要、也不允许服务端返回响应**的单向消息，其唯一判别标准是：**彻底省略 `id` 字段**。

```json
{
  "jsonrpc": "2.0",
  "method": "notifications/progress",
  "params": {
    "progressToken": "task-8841",
    "progress": 65,
    "total": 100
  }
}
```

::: danger 高频致命误区：`"id": null` 不是 Notification！
许多初学者在 Java/Go DTO 序列化时，直接保留了 `private Object id = null;`，结果发出去的 JSON 变成了 `{"jsonrpc":"2.0","method":"log.push","id":null}`。

按照官方规范，**显式携带 `"id": null` 的消息依然是 Request，而不是 Notification**！服务端收到后必须按 Request 处理并回发一条 `"id": null` 的响应。真正的 Notification 必须在序列化时**完全省略 `id` 键**（例如 Jackson 需结合字段存在性标记或 `@JsonInclude(Include.NON_ABSENT)` 谨慎区分“未提供”与“显式为 null”）。

同时，服务端处理 Notification 时，**即便方法不存在（`-32601`）或参数非法（`-32602`），也必须保持静默、绝不向客户端回发任何 Error Response**，仅在服务端自身记录指标与告警日志。
:::

Notification 非常适合以下场景：MCP 握手完成信号 `notifications/initialized`、长任务进度上报、客户端日志流推送、LSP 文档实时增量同步与请求取消通知。

### 2.4 Batch（批量调用）

当客户端希望在单次网络往返（RTT）中打包多条调用时，可以直接发送一个包含多个 Request 与 Notification 对象的 JSON 数组：

```json
// 客户端一次发送 3 条消息（2 条 Request + 1 条 Notification）
[
  {"jsonrpc": "2.0", "method": "inventory.get", "params": {"sku": "SKU-101"}, "id": "req-1"},
  {"jsonrpc": "2.0", "method": "metrics.emit", "params": {"event": "checkout_view"}},
  {"jsonrpc": "2.0", "method": "pricing.quote", "params": {"sku": "SKU-101", "qty": 2}, "id": "req-2"}
]

// 服务端并发处理后返回响应数组（注意：仅 2 条，且顺序可能与请求不同！）
[
  {"jsonrpc": "2.0", "result": {"unitPriceCents": 4900}, "id": "req-2"},
  {"jsonrpc": "2.0", "result": {"available": 38}, "id": "req-1"}
]
```

实现 Batch 时，必须严格遵守以下 **5 条官方边界规则**：

1. **响应顺序不保证与请求一致**：服务端完全可以并发执行批量中的子请求并按完成先后拼装响应数组，客户端**严禁按数组下标对应结果，必须通过每条响应的 `id` 字段进行关联**；
2. **Notification 不占用响应数组槽位**：批量中的 Notification 照常静默执行，不产生响应条目，因此响应数组长度可能小于请求数组；
3. **Batch 内全部为 Notification 时，必须无响应**：服务端处理完毕后不得返回空数组 `[]`，在流式通道上不写任何帧，在 HTTP 上返回 `202 Accepted` / `204 No Content`（无 Body）；
4. **客户端发送空数组 `[]` 属于非法请求**：服务端必须返回**单条**错误对象（而非数组）：`{"jsonrpc":"2.0","error":{"code":-32600,"message":"Invalid Request"},"id":null}`；
5. **数组内局部元素非法互不牵连**：若客户端发送 `[1, {"jsonrpc":"2.0","method":"ping","id":7}]`，第一项 `1` 生成一条 `-32600` 错误响应，第二项正常执行，最终返回一个包含两条结果的响应数组；只有当整段文本连合法 JSON 都无法解析时，才直接返回单条 `-32700 Parse error`。

### JSON-RPC 2.0 完整消息分发与校验流程

```mermaid
flowchart TD
  Raw["接收原始 JSON-RPC 帧"] --> Parse{"合法 UTF-8 JSON?"}
  Parse -- "否" --> EParse["返回单条错误对象<br/>-32700 Parse error<br/>(id: null)"]
  Parse -- "是" --> Shape{"顶层 JSON 类型"}

  Shape -- "标量 / 空数组 []" --> EReq["返回单条错误对象<br/>-32600 Invalid Request<br/>(id: null)"]
  Shape -- "JSON 对象 (单条)" --> CheckObj["单条规范校验<br/>jsonrpc=2.0<br/>method / params"]
  Shape -- "非空数组 (Batch)" --> FanOut["检查批量上限防 DoS<br/>逐项校验并并发执行"]

  CheckObj -- "结构非法" --> EObj["返回单条错误<br/>-32600<br/>(原 id 或 null)"]
  CheckObj -- "结构合法" --> IsNotif{"是否省略 id 键?<br/>(id:null 仍属 Request)"}

  IsNotif -- "是 (Notification)" --> ExecSilent["路由执行业务<br/>成败均静默无回包"]
  IsNotif -- "否 (Request)" --> ExecReq["路由执行与参数校验<br/>-32601 / -32602 / -32603"]
  ExecReq --> BuildResp["构造互斥响应对象<br/>result 与 error 二选一<br/>原样回显请求 id"]

  FanOut --> AllNotif{"全为 Notification?"}
  AllNotif -- "是" --> NoReply["不返回任何内容<br/>(严禁返回空数组 [])"]
  AllNotif -- "否" --> BatchResp["汇总响应为 JSON 数组<br/>顺序不保证，按 id 归位"]
```

---

## 三、标准错误码体系与业务异常设计

JSON-RPC 2.0 将 `-32768` 至 `-32000` 整个区间划为协议预留错误码段，其中核心标准错误码与自定义扩展区间如下表所示：

| 错误码（`code`） | 标准名称（`message`） | 触发条件 | 响应 `id` 处理 | 归属层级 |
| --- | --- | --- | --- | --- |
| **`-32700`** | `Parse error` | 服务端收到无法解析的非法 JSON 文本 | 固定为 `null` | 协议解析层 |
| **`-32600`** | `Invalid Request` | JSON 语法正确但不是合规 Request（如缺 `jsonrpc:"2.0"`、空 Batch `[]`、`params` 为标量） | 无法确定时为 `null` | 协议校验层 |
| **`-32601`** | `Method not found` | 调用的 `method` 不存在或未注册 | 原样回显请求 `id` | 路由分发层 |
| **`-32602`** | `Invalid params` | 缺少必填参数、字段类型不匹配或未通过 Schema 校验 | 原样回显请求 `id` | 参数校验层 |
| **`-32603`** | `Internal error` | 服务端内部未预期故障（如空指针、连接池耗尽、未捕获异常） | 原样回显请求 `id` | 服务端运行时 |
| **`-32000` ~ `-32099`** | `Server error` | 规范预留给框架与具体协议实现的扩展服务端错误（如 LSP `-32002 ServerNotInitialized`） | 原样回显请求 `id` | 框架 / 协议扩展层 |
| **自定义区间** | 业务自定义语义 | 避开 `-32768 ~ -32000`，业务推荐正整数（如 `10001` 权限不足、`20003` 库存不足） | 原样回显请求 `id` | 业务领域层 |

### `error.data` 结构化诊断设计最佳实践

规范允许 `error.data` 承载任意类型的附加信息。在生产工程中，建议约定统一的只读结构化诊断对象，便于调用方自动重试、字段级报错与链路追踪：

```json
{
  "jsonrpc": "2.0",
  "error": {
    "code": 20003,
    "message": "Insufficient inventory",
    "data": {
      "errorType": "BUSINESS_RULE_VIOLATION",
      "retryable": false,
      "traceId": "trc-9b4e2f10a7",
      "details": {
        "sku": "SKU-101",
        "requested": 10,
        "available": 3
      }
    }
  },
  "id": 2048
}
```

::: tip 协议层 `error` vs 应用语义结果（以 MCP 为例）
并不是所有“执行失败”都适合塞进 JSON-RPC 的 `error` 字段。在 **MCP 协议** 中，官方明确区分了两个层次：
- **协议或工具不存在/参数完全违背 Schema**：返回标准 JSON-RPC `error`（如 `-32601`、`-32602`），由 MCP Client 框架层处理；
- **工具已成功被调度，但外部业务返回错误（如查询的工单号不存在、日期超出范围）**：协议层依然返回成功的 `result`，并在业务载荷中标记 `"isError": true` 与可读修复建议，让大语言模型直接读取观察结果并自主修正重试。
:::

---

## 四、传输无关性与底层承载实战（极易踩坑！）

JSON-RPC 2.0 规范刻意只定义“信件内容格式（Payload）”，不规定“信封如何封口、用什么交通工具寄送”。这种解耦带来了极高的灵活性，但也意味着**一旦落到具体传输层，帧定界（Framing）、日志隔离、状态码映射与异步并发关联都必须由工程层严谨补齐**。

### 4.1 `stdio` 管道承载：粘包/半包与两种主流帧定界

操作系统管道（`stdin` / `stdout`）与 TCP 一样，本质都是**无消息边界的连续字节流**。单次 `read()` 可能只读到半个 JSON 对象（**半包**），也可能一次读出两条粘在一起的 JSON（**粘包**）。工程中形成了两种最成熟的 `stdio` 帧定界规范：

| 对比维度 | NDJSON（换行分隔，MCP `stdio` 采用） | `Content-Length` 头部定界（LSP / DAP 采用） |
| --- | --- | --- |
| **帧格式** | 单行紧凑 JSON + `\n`（消息内严禁原始换行符） | 类 HTTP 头部 `Content-Length: <字节数>\r\n\r\n` + JSON 载荷 |
| **解析复杂度** | 极低，按行切分（`readline` / `BufferedReader`）即可 | 中等，需维护状态机先读 Header 解析字节长度，再精确读满 N 字节 |
| **二进制与多行容忍度** | 不允许美化缩进 JSON，必须单行紧凑输出 | 允许载荷内含任意换行甚至 Pretty-print JSON，边界绝对确定 |
| **头号实现陷阱** | 第三方库误打印普通文本行或 pretty JSON 破坏切分 | **误用字符串字符数代替 UTF-8 字节数**，遇到中文/多字节字符立即帧错位 |

LSP 标准的 `Content-Length` 报文示例如下（注意 `Content-Length` 必须是载荷 UTF-8 编码后的**精确字节数**）：

```http
Content-Length: 112\r\n
Content-Type: application/vscode-jsonrpc; charset=utf-8\r\n
\r\n
{"jsonrpc":"2.0","id":1,"method":"textDocument/hover","params":{"textDocument":{"uri":"file:///app/Main.java"}}}
```

以中文字符串 `"你好"` 为例：Java/JS 的 `.length` 返回 `2`，但其 UTF-8 字节数组长度为 `6`。如果把 `2` 写进 `Content-Length`，对端只会截取前 2 字节导致非法 UTF-8 与 JSON 解析崩溃，后续整条管道的消息流全部错位不可恢复！正确做法永远是先 `Buffer.byteLength(json, 'utf8')`（Node.js）或 `json.getBytes(StandardCharsets.UTF_8).length`（Java）。

::: danger `stdio` 模式头号生产事故：绝对禁止向 `stdout` 打印业务日志！
在 `stdio` 承载模式下，`stdout` 已被独占为 JSON-RPC 2.0 协议帧通道。只要你的业务代码、Spring Boot 启动 Banner、Logback 默认 ConsoleAppender，或者某个第三方 SDK 往 `stdout` 打了一行诸如 `Server started on port ...` 或 `console.log("debug")` 的文本，对端宿主在尝试把这一行解析为 JSON-RPC 帧时会**瞬间触发 `-32700` 或直接判定子进程协议损坏并强杀连接**。

**黄金铁律**：
- Node.js / TypeScript：一律用 `console.error(...)` 或专用 logger 输出到 `process.stderr`；
- Python：禁用 `print(...)`，将 `logging.StreamHandler` 显式绑定到 `sys.stderr`；
- Java / Spring Boot：关闭 Banner（`spring.main.banner-mode=off`），并将 Logback/Log4j2 的 `ConsoleAppender` 配置 `<target>System.err</target>` 或只落盘日志文件。
:::

### 4.2 HTTP 与 Streamable HTTP 承载

在跨主机微服务与远程 AI 能力中心中，JSON-RPC 2.0 常运行在 HTTP 之上（统一单入口 `POST /rpc` 或 MCP 的 `POST /mcp`，请求头 `Content-Type: application/json`）：

- **HTTP 状态码与 JSON-RPC 错误的清晰分层**：
  - **传输与网关层异常**：认证失效（`401`）、权限拒绝（`403`）、请求体超限（`413`）、不支持的媒体类型（`415`）、网关限流（`429`）和上游超时（`504`）仍由标准 HTTP 状态码表达；
  - **应用层已产出合规 JSON-RPC 响应（含 `-32601` / `-32602` / 业务错误码）**：行业通用实践返回 **`200 OK`** + 完整 JSON-RPC Error Body，避免中间代理、CDN 或负载均衡器把 `4xx`/`5xx` 响应体替换成默认 HTML 错误页；
  - **单条 Notification 或全 Notification Batch**：由于 JSON-RPC 规范禁止回传响应载荷，服务端在接收或处理后应返回 **`202 Accepted`** 或 **`204 No Content`**（响应体为空）。
- **长耗时流式响应（Streamable HTTP + SSE）**：传统单次 HTTP POST 难以在耗时 30 秒的工具调用期间推送中间进度。现代 **Streamable HTTP** 规范允许客户端携带 `Accept: application/json, text/event-stream`：短请求直接返回普通 JSON 响应；长任务则由服务端将本次 POST 响应升级为 `Content-Type: text/event-stream`，先通过 SSE 持续发送多条 `notifications/progress` 通知，最后发送一条与请求 `id` 匹配的 JSON-RPC Response 闭合流。

### 4.3 WebSocket 全双工承载

当两端需要高频低延迟交互或**双向主动发起 RPC** 时，WebSocket 是 JSON-RPC 2.0 的绝配：

1. **天然帧边界**：WebSocket 协议本身提供完整的 Text Message 帧边界，彻底免去手工拆粘包逻辑；
2. **对等双向调用（Bidirectional Peer-to-Peer）**：同一条 TCP 连接上，客户端和服务端可以同时既是 Caller 又是 Callee。例如在 MCP 中，Server 可以反向向 Client 发送 `sampling/createMessage` 请求模型采样，或发送 `roots/list` 查询工作区根目录；
3. **异步并发多路复用（Multiplexing）**：客户端可以连续不阻塞地发出 `id=101, 102, 103` 三条请求，服务端并发执行后可能按 `id=102 → 103 → 101` 的乱序回包。客户端只需维护一张内存中的 `Pending Map`（`id -> Promise / CompletableFuture`），收到任意 Response 时按 `id` 查找并唤醒对应等待方，即可在单条长连接上榨干吞吐量。

### 传输层承载与多路复用架构全景

```mermaid
flowchart TB
  subgraph Eco["上层协议与应用生态"]
    MCP["MCP (AI Agent)<br/>initialize / tools/list<br/>tools/call"]
    LSP["LSP (IDE 语言服务)<br/>didOpen / completion<br/>cancelRequest"]
    RPC["节点与内部服务 RPC<br/>Batch 批量查询<br/>长连接事件流"]
  end

  subgraph Proto["JSON-RPC 2.0 载荷层（传输无关）"]
    Codec["协议校验与路由分发器<br/>Request / Response<br/>Notification / Batch"]
    Mux["异步并发多路复用层<br/>Pending Map (id -> Future)<br/>乱序回包精准匹配"]
  end

  subgraph Trans["底层传输适配层"]
    Stdio["stdio 管道承载<br/>NDJSON (MCP) /<br/>Content-Length (LSP)<br/>业务日志全走 stderr"]
    Http["HTTP / Streamable HTTP<br/>POST 单端点 + 202/204 通知<br/>长任务按需升级 SSE 流"]
    WS["WebSocket 全双工承载<br/>原生帧边界 + 双向主动调用<br/>单连接高并发异步复用"]
  end

  MCP --> Codec
  LSP --> Codec
  RPC --> Codec
  Codec <--> Mux
  Mux <--> Stdio
  Mux <--> Http
  Mux <--> WS
```

---

## 五、四大主流通信协议选型对比表

架构设计中没有“银弹”。下面从工程最关心的七个维度，横向对比 **JSON-RPC 2.0、RESTful HTTP、gRPC (Protobuf) 与 GraphQL**：

| 对比维度 | JSON-RPC 2.0 | RESTful HTTP | gRPC (Protobuf) | GraphQL |
| --- | --- | --- | --- | --- |
| **核心建模范式** | **面向动作 / 远程过程**（`tools/call`、`order.cancel`） | **面向资源**（URL + HTTP 动词 `GET/POST/PUT/DELETE`） | **面向强契约服务接口**（Service + RPC Method） | **面向数据图查询**（Query / Mutation / Subscription） |
| **Schema 与代码生成** | 无强制 IDL；可按需叠加 JSON Schema 校验 | 无强制；常用 OpenAPI / Swagger 补充文档 | **强类型 `.proto` IDL**，依赖 `protoc` 生成桩代码 | **强类型 SDL Schema**，支持自省与前端类型生成 |
| **传输解耦能力** | **极强（完全传输无关）**：`stdio` / HTTP / WS / IPC | 强绑定 HTTP 语义与状态码 | 强绑定 HTTP/2（浏览器需 gRPC-Web 代理） | 主要绑定 HTTP，订阅需叠加 WebSocket / SSE |
| **双向通信与通知** | 原生支持单向 Notification 与双向对等 RPC（WS/stdio） | 原生单向请求-响应，推送需额外叠加 SSE / WS | 原生支持单向流与 HTTP/2 双向全双工流 | 通过 Subscription 支持服务端推送 |
| **序列化开销与性能** | 文本 JSON，序列化开销中等，高并发略逊于二进制 | 文本 JSON，中等；但天然享有 HTTP GET/CDN/ETag 缓存 | **二进制 Protobuf + HTTP/2 多路复用**，吞吐最高、延迟最低 | 文本 JSON + 服务端 AST 解析与防 N+1（DataLoader）开销 |
| **调试与接入成本** | **极低**，人眼可读、任意语言零依赖快速联调 | **极低**，`curl` 与浏览器原生直调，生态最成熟 | 中等，需开启 Server Reflection 或配合专用调试工具 | 中等，依赖 GraphiQL/Playground，需额外治理查询深度复杂度 |
| **最佳适用场景** | AI Agent 工具协议（MCP）、IDE 插件/语言服务器（LSP）、区块链节点、跨进程轻量控制总线 | 对外开放 API、标准 CRUD 资源管理、需要 HTTP 缓存/CDN 的 Web 服务 | 内部高并发微服务网格、多语言强契约通信、大流量流式数据传输 | 复杂前端聚合查询（BFF）、多端按需裁剪字段减少冗余流量 |

::: tip 架构选型速决原则
- 需要**同时运行在本地子进程 `stdio` 与远程网络**、强面向“命令/动作”且跨语言零编译门槛 → 首选 **JSON-RPC 2.0**；
- 面向公网第三方开发者、强调标准化 CRUD 与 HTTP 缓存生态 → 首选 **RESTful HTTP + OpenAPI**；
- 内部高 QPS 微服务调用、极致性能/带宽敏感与强版本契约 → 首选 **gRPC (Protobuf)**；
- 多终端页面数据结构差异极大、需要避免 Over-fetching/Under-fetching → 考虑 **GraphQL**。
:::

---

## 六、两大现实工程案例深度剖析

脱离真实协议只背规范很难形成肌肉记忆。下面直接拆解当前业界最具代表性的两大 JSON-RPC 2.0 工程落地的真实报文流。

### 案例 A：MCP（Model Context Protocol）握手与工具调用全报文

MCP 完整复用了 JSON-RPC 2.0 的 Request、Response 与 Notification 三种语义。一次标准的客户端连接、发现工具与执行调用包含四个阶段：

```json
// 1. Client -> Server: initialize 请求（协商协议版本与双方能力）
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "initialize",
  "params": {
    "protocolVersion": "2025-03-26",
    "capabilities": { "roots": { "listChanged": true } },
    "clientInfo": { "name": "devcraft-agent-host", "version": "1.2.0" }
  }
}

// 1-Resp. Server -> Client: 返回协商结果与服务端支持的能力原语
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "protocolVersion": "2025-03-26",
    "capabilities": { "tools": { "listChanged": true } },
    "serverInfo": { "name": "order-readonly-mcp", "version": "1.0.0" }
  }
}

// 2. Client -> Server: 握手就绪通知（注意：无 id 字段，服务端绝不回包！）
{
  "jsonrpc": "2.0",
  "method": "notifications/initialized"
}

// 3. Client -> Server: 动态发现可用工具及其参数 JSON Schema
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/list",
  "params": {}
}

// 4. Client -> Server: 触发具体业务工具调用
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "query_order_status",
    "arguments": { "orderId": "ORD-20260918-0042" }
  }
}

// 4-Resp. Server -> Client: 工具返回结构化文本结果（业务异常可通过 isError: true 告知模型）
{
  "jsonrpc": "2.0",
  "id": 3,
  "result": {
    "content": [
      {
        "type": "text",
        "text": "{\"orderId\":\"ORD-20260918-0042\",\"status\":\"SHIPPED\",\"carrier\":\"SF-Express\"}"
      }
    ],
    "isError": false
  }
}
```

可以看到，MCP 在设计上极其精准地利用了 JSON-RPC 2.0 的每一项特性：`initialize` 作为强顺序门控请求确保能力协商完成；`notifications/initialized` 作为无 `id` 通知消除多余一次 RTT 等待；`tools/list` 与 `tools/call` 全部采用对象型 `params` 保证未来向后兼容扩展。

> 想进一步掌握 MCP 的 Host / Client / Server 三层角色、Tools / Resources / Prompts 三大原语与企业级安全防线，可延伸阅读本站专题 [Tool Calling 与 MCP（Model Context Protocol）深度原理与实战](/ai/mcp-and-tool-calling)。

### 案例 B：LSP（Language Server Protocol）高频输入下的实时取消机制

在 IDE 编码场景中，开发者每秒可能敲击十多次键盘。如果编辑器每敲一个字符就同步阻塞等待补全结果，界面会瞬间卡死。LSP 基于 JSON-RPC 2.0 + `Content-Length` 帧定界设计了一套极为优雅的**异步通知 + 可取消请求**协作模式：

```json
// 1. Client -> Server: 打开文档通知（无 id，不阻塞也不等回包，服务端静默解析 AST）
{
  "jsonrpc": "2.0",
  "method": "textDocument/didOpen",
  "params": {
    "textDocument": {
      "uri": "file:///workspace/src/OrderService.java",
      "languageId": "java",
      "version": 1,
      "text": "public class OrderService { void run() { orderRepo. } }"
    }
  }
}

// 2. Client -> Server: 触发代码补全请求（携带递增 id: 108）
{
  "jsonrpc": "2.0",
  "id": 108,
  "method": "textDocument/completion",
  "params": {
    "textDocument": { "uri": "file:///workspace/src/OrderService.java" },
    "position": { "line": 0, "character": 51 }
  }
}

// 3. Client -> Server: 用户在 30ms 后继续输入，旧补全已过时，发送取消通知（无 id）
{
  "jsonrpc": "2.0",
  "method": "$/cancelRequest",
  "params": { "id": 108 }
}

// 4. Server -> Client: 即使被取消，原 Request (id: 108) 依然必须返回终态响应！
{
  "jsonrpc": "2.0",
  "id": 108,
  "error": {
    "code": -32800,
    "message": "Request cancelled"
  }
}
```

::: info 细节洞察：为什么 `$/cancelRequest` 取消后，服务端仍必须回一条 `-32800` 响应？
这是工程实践中非常精妙的一笔：**所有发出过 `id` 的 Request 都必须在生命周期终点收到一条 Response**。客户端在发起 `id: 108` 时已在 `Pending Map` 里登记了回调句柄；如果服务端取消后直接装死不回包，客户端的 `Pending Map` 就会永远悬空、直至超时甚至内存泄漏。通过返回 LSP 扩展错误码 `-32800 (RequestCancelled)`，客户端可以第一时间释放句柄并静默忽略该过时结果。
:::

---

## 七、动手写一个生产可用的极简 JSON-RPC 2.0 分发器

掌握协议最好的方式就是亲手写出符合规范的核心骨架。下面分别给出 **Java（JDK 17+ / Jackson）** 与 **TypeScript（Node.js）** 双语言的生产级极简实现，完整覆盖：
- **服务端分发器**：严格校验 `jsonrpc:"2.0"`、`rpc.` 保留前缀、`params` 结构化限制、Notification 精确判定、Batch 上限防护与全通知静默规则、标准错误码封装；
- **客户端异步多路复用器**：基于 `Map<id, CompletableFuture / Promise>` 实现乱序并发回包匹配、超时清理与断连释放。

### 7.1 服务端核心分发器（Java & TypeScript 双实现）

::: code-group

```java [Java 17+ (Jackson 分发器)]
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

public class JsonRpcDispatcher {

    public static final int PARSE_ERROR = -32700;
    public static final int INVALID_REQUEST = -32600;
    public static final int METHOD_NOT_FOUND = -32601;
    public static final int INVALID_PARAMS = -32602;
    public static final int INTERNAL_ERROR = -32603;

    private static final int MAX_BATCH_SIZE = 32;

    @FunctionalInterface
    public interface RpcHandler {
        JsonNode handle(JsonNode params) throws RpcException;
    }

    public static class RpcException extends Exception {
        private final int code;
        private final Object data;

        public RpcException(int code, String message, Object data) {
            super(message);
            this.code = code;
            this.data = data;
        }
        public int code() { return code; }
        public Object data() { return data; }
    }

    private final ObjectMapper mapper = new ObjectMapper();
    private final Map<String, RpcHandler> handlers = new ConcurrentHashMap<>();

    public void register(String method, RpcHandler handler) {
        if (method == null || method.isBlank() || method.startsWith("rpc.")) {
            throw new IllegalArgumentException("非法方法名或占用保留前缀 rpc.: " + method);
        }
        handlers.put(method, handler);
    }

    /**
     * 处理原始 JSON-RPC 2.0 报文。
     * 返回 Optional.empty() 表示无需回复（单条 Notification 或全 Notification Batch）。
     */
    public Optional<String> dispatch(String rawPayload) {
        JsonNode root;
        try {
            root = mapper.readTree(rawPayload);
        } catch (JsonProcessingException e) {
            return Optional.of(toJson(errorResponse(NullNode.getInstance(), PARSE_ERROR, "Parse error", null)));
        }

        if (root == null) {
            return Optional.of(toJson(errorResponse(NullNode.getInstance(), INVALID_REQUEST, "Invalid Request", null)));
        }

        // 1. Batch 批量调用分支
        if (root.isArray()) {
            if (root.isEmpty()) {
                return Optional.of(toJson(errorResponse(NullNode.getInstance(), INVALID_REQUEST, "Invalid Request", "Batch must not be empty")));
            }
            if (root.size() > MAX_BATCH_SIZE) {
                return Optional.of(toJson(errorResponse(NullNode.getInstance(), INVALID_REQUEST, "Batch size exceeds limit", Map.of("max", MAX_BATCH_SIZE))));
            }
            ArrayNode responses = mapper.createArrayNode();
            for (JsonNode item : root) {
                handleSingle(item).ifPresent(responses::add);
            }
            // 规范要求：全为 Notification 时不得返回空数组 []，必须无响应
            return responses.isEmpty() ? Optional.empty() : Optional.of(toJson(responses));
        }

        // 2. 单条消息分支
        if (root.isObject()) {
            return handleSingle(root).map(this::toJson);
        }

        return Optional.of(toJson(errorResponse(NullNode.getInstance(), INVALID_REQUEST, "Invalid Request", null)));
    }

    private Optional<ObjectNode> handleSingle(JsonNode node) {
        if (node == null || !node.isObject()) {
            return Optional.of(errorResponse(NullNode.getInstance(), INVALID_REQUEST, "Invalid Request", null));
        }

        // 关键：必须用 has("id") 判定，显式 "id": null 仍属于 Request，只有彻底省略才是 Notification
        boolean hasId = node.has("id");
        JsonNode idNode = hasId ? node.get("id") : null;

        // 校验 id 合法类型（String / Number / Null）
        if (hasId && !(idNode.isTextual() || idNode.isNumber() || idNode.isNull())) {
            return Optional.of(errorResponse(NullNode.getInstance(), INVALID_REQUEST, "Invalid Request", "id must be string, number or null"));
        }

        JsonNode version = node.get("jsonrpc");
        JsonNode methodNode = node.get("method");
        JsonNode paramsNode = node.get("params");

        boolean validVersion = version != null && version.isTextual() && "2.0".equals(version.asText());
        boolean validMethod = methodNode != null && methodNode.isTextual() && !methodNode.asText().isEmpty();
        boolean validParams = !node.has("params") || paramsNode.isObject() || paramsNode.isArray();

        if (!validVersion || !validMethod || !validParams) {
            return Optional.of(errorResponse(hasId ? idNode : NullNode.getInstance(), INVALID_REQUEST, "Invalid Request", null));
        }

        String method = methodNode.asText();
        RpcHandler handler = handlers.get(method);
        if (handler == null) {
            // Notification 即使方法不存在也必须静默，严禁回包
            return hasId
                ? Optional.of(errorResponse(idNode, METHOD_NOT_FOUND, "Method not found", Map.of("method", method)))
                : Optional.empty();
        }

        try {
            JsonNode result = handler.handle(paramsNode);
            if (!hasId) {
                return Optional.empty();
            }
            ObjectNode resp = mapper.createObjectNode();
            resp.put("jsonrpc", "2.0");
            resp.set("result", result == null ? NullNode.getInstance() : result);
            resp.set("id", idNode); // 原样回显 id，绝不改变其 JSON 类型
            return Optional.of(resp);
        } catch (RpcException e) {
            return hasId
                ? Optional.of(errorResponse(idNode, e.code(), e.getMessage(), e.data()))
                : Optional.empty();
        } catch (Exception e) {
            // 生产中应把完整异常堆栈记入服务端日志，对外仅返回脱敏摘要
            return hasId
                ? Optional.of(errorResponse(idNode, INTERNAL_ERROR, "Internal error", null))
                : Optional.empty();
        }
    }

    private ObjectNode errorResponse(JsonNode idNode, int code, String message, Object data) {
        ObjectNode resp = mapper.createObjectNode();
        resp.put("jsonrpc", "2.0");
        ObjectNode err = mapper.createObjectNode();
        err.put("code", code);
        err.put("message", message);
        if (data != null) {
            err.set("data", mapper.valueToTree(data));
        }
        resp.set("error", err);
        resp.set("id", idNode == null ? NullNode.getInstance() : idNode);
        return resp;
    }

    private String toJson(JsonNode node) {
        try {
            return mapper.writeValueAsString(node);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Serialize JSON-RPC response failed", e);
        }
    }
}
```

```ts [TypeScript (通用异步分发器)]
export const RPC_ERROR = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603
} as const

export type JsonRpcId = string | number | null
export type JsonRpcParams = Record<string, unknown> | unknown[]

export interface JsonRpcResponse {
  jsonrpc: '2.0'
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
  id: JsonRpcId
}

export class RpcError extends Error {
  constructor(
    public readonly code: number,
    message: string,
    public readonly data?: unknown
  ) {
    super(message)
  }
}

type RpcHandler = (params?: JsonRpcParams) => Promise<unknown> | unknown

const MAX_BATCH_SIZE = 32

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function makeError(id: JsonRpcId, code: number, message: string, data?: unknown): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    error: data === undefined ? { code, message } : { code, message, data },
    id
  }
}

export class JsonRpcDispatcher {
  private readonly handlers = new Map<string, RpcHandler>()

  register(method: string, handler: RpcHandler): void {
    if (!method || method.startsWith('rpc.')) {
      throw new Error(`非法方法名或使用了协议保留前缀 rpc.: ${method}`)
    }
    this.handlers.set(method, handler)
  }

  /** 返回 null 表示无须发送响应（单条 Notification 或全 Notification Batch） */
  async dispatch(rawPayload: string): Promise<string | null> {
    let parsed: unknown
    try {
      parsed = JSON.parse(rawPayload)
    } catch {
      return JSON.stringify(makeError(null, RPC_ERROR.PARSE_ERROR, 'Parse error'))
    }

    if (Array.isArray(parsed)) {
      if (parsed.length === 0) {
        return JSON.stringify(makeError(null, RPC_ERROR.INVALID_REQUEST, 'Invalid Request'))
      }
      if (parsed.length > MAX_BATCH_SIZE) {
        return JSON.stringify(
          makeError(null, RPC_ERROR.INVALID_REQUEST, 'Batch size exceeds limit', {
            max: MAX_BATCH_SIZE
          })
        )
      }
      const settled = await Promise.all(parsed.map((item) => this.handleSingle(item)))
      const responses = settled.filter((r): r is JsonRpcResponse => r !== null)
      return responses.length === 0 ? null : JSON.stringify(responses)
    }

    if (isPlainObject(parsed)) {
      const resp = await this.handleSingle(parsed)
      return resp ? JSON.stringify(resp) : null
    }

    return JSON.stringify(makeError(null, RPC_ERROR.INVALID_REQUEST, 'Invalid Request'))
  }

  private async handleSingle(msg: unknown): Promise<JsonRpcResponse | null> {
    if (!isPlainObject(msg)) {
      return makeError(null, RPC_ERROR.INVALID_REQUEST, 'Invalid Request')
    }

    const hasId = Object.prototype.hasOwnProperty.call(msg, 'id')
    const rawId = msg.id
    if (hasId && !(typeof rawId === 'string' || typeof rawId === 'number' || rawId === null)) {
      return makeError(null, RPC_ERROR.INVALID_REQUEST, 'Invalid Request')
    }
    const id: JsonRpcId = hasId ? (rawId as JsonRpcId) : null

    const hasParams = Object.prototype.hasOwnProperty.call(msg, 'params')
    const validParams = !hasParams || Array.isArray(msg.params) || isPlainObject(msg.params)
    if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string' || !msg.method || !validParams) {
      return makeError(hasId ? id : null, RPC_ERROR.INVALID_REQUEST, 'Invalid Request')
    }

    const handler = this.handlers.get(msg.method)
    if (!handler) {
      return hasId
        ? makeError(id, RPC_ERROR.METHOD_NOT_FOUND, 'Method not found', { method: msg.method })
        : null
    }

    try {
      const result = await handler(msg.params as JsonRpcParams | undefined)
      if (!hasId) return null
      return { jsonrpc: '2.0', result: result === undefined ? null : result, id }
    } catch (err) {
      if (!hasId) return null
      if (err instanceof RpcError) {
        return makeError(id, err.code, err.message, err.data)
      }
      return makeError(id, RPC_ERROR.INTERNAL_ERROR, 'Internal error')
    }
  }
}
```

:::

### 7.2 客户端异步并发多路复用实现（`Map<id, Future>` 乱序关联）

在 `stdio` 与 WebSocket 等全双工长连接上，客户端绝不应“发一条、死等一条”，而应通过 `Map<id, CompletableFuture>` 实现非阻塞并发与乱序匹配，同时务必在**超时**和**连接断开**时清理悬挂句柄：

::: code-group

```java [Java (CompletableFuture 多路复用)]
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.util.Map;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;

public class AsyncJsonRpcClient {

    private final ObjectMapper mapper = new ObjectMapper();
    private final AtomicLong idGen = new AtomicLong(1);
    private final ConcurrentHashMap<Long, CompletableFuture<JsonNode>> pending = new ConcurrentHashMap<>();
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private final Consumer<String> frameSender;

    public AsyncJsonRpcClient(Consumer<String> frameSender) {
        this.frameSender = frameSender;
    }

    public CompletableFuture<JsonNode> call(String method, Map<String, Object> params, long timeoutMs) {
        long id = idGen.getAndIncrement();
        CompletableFuture<JsonNode> future = new CompletableFuture<>();
        pending.put(id, future);

        // 超时自动清理 Pending Map，防止连接慢响应引发内存泄漏
        ScheduledFuture<?> timeoutTask = timer.schedule(() -> {
            CompletableFuture<JsonNode> stale = pending.remove(id);
            if (stale != null) {
                stale.completeExceptionally(new TimeoutException("RPC timeout: " + method + ", id=" + id));
            }
        }, timeoutMs, TimeUnit.MILLISECONDS);

        future.whenComplete((ok, ex) -> timeoutTask.cancel(false));

        try {
            ObjectNode req = mapper.createObjectNode();
            req.put("jsonrpc", "2.0");
            req.put("id", id);
            req.put("method", method);
            if (params != null) {
                req.set("params", mapper.valueToTree(params));
            }
            frameSender.accept(mapper.writeValueAsString(req));
        } catch (Exception sendErr) {
            pending.remove(id);
            future.completeExceptionally(sendErr);
        }
        return future;
    }

    /** 底层传输层收到任意一帧 JSON-RPC 响应时回调此方法（支持乱序到达） */
    public void onMessage(String rawFrame) {
        try {
            JsonNode msg = mapper.readTree(rawFrame);
            if (!msg.isObject() || msg.has("method") || !msg.has("id") || !msg.get("id").isIntegralNumber()) {
                return; // 服务端推送的 Notification 或双向反向 Request 交由服务端分发器处理
            }
            long id = msg.get("id").asLong();
            CompletableFuture<JsonNode> future = pending.remove(id);
            if (future == null) {
                return; // 已超时清理的迟到响应，直接丢弃
            }
            if (msg.has("error")) {
                JsonNode err = msg.get("error");
                future.completeExceptionally(new IllegalStateException(
                    "RPC error " + err.path("code").asInt() + ": " + err.path("message").asText()
                ));
            } else {
                future.complete(msg.get("result"));
            }
        } catch (Exception ignored) {
            // 实际生产需记录解析失败指标与告警
        }
    }

    /** 连接断开时立即 fail-fast 释放全部在途请求 */
    public void onTransportClosed(Throwable cause) {
        pending.forEach((id, future) -> {
            if (pending.remove(id, future)) {
                future.completeExceptionally(cause);
            }
        });
    }
}
```

```ts [TypeScript (Promise 多路复用)]
interface PendingCall {
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class AsyncJsonRpcClient {
  private seq = 1
  private readonly pending = new Map<number, PendingCall>()

  constructor(private readonly sendFrame: (payload: string) => void) {}

  call<T = unknown>(method: string, params?: Record<string, unknown>, timeoutMs = 10_000): Promise<T> {
    const id = this.seq++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) {
          reject(new Error(`RPC timeout (${timeoutMs}ms): ${method} [id=${id}]`))
        }
      }, timeoutMs)

      this.pending.set(id, {
        resolve: (v) => resolve(v as T),
        reject,
        timer
      })

      const frame = JSON.stringify({
        jsonrpc: '2.0',
        id,
        method,
        ...(params ? { params } : {})
      })

      try {
        this.sendFrame(frame)
      } catch (err) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  /** 处理底层 WebSocket / stdio 乱序到达的响应帧 */
  handleIncoming(rawFrame: string): void {
    const msg = JSON.parse(rawFrame) as Record<string, unknown>
    if ('method' in msg || typeof msg.id !== 'number') return

    const entry = this.pending.get(msg.id)
    if (!entry) return

    clearTimeout(entry.timer)
    this.pending.delete(msg.id)

    if (msg.error && typeof msg.error === 'object') {
      const errObj = msg.error as { code?: number; message?: string }
      entry.reject(new Error(`RPC error ${errObj.code}: ${errObj.message}`))
    } else {
      entry.resolve(msg.result)
    }
  }

  /** 断连时一次性清理全部悬空 Promise */
  closeAll(reason: Error): void {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer)
      this.pending.delete(id)
      entry.reject(reason)
    }
  }
}
```

:::

### 7.3 生产级 6 条核心避坑检查清单

1. **严防 `stdio` 下 `stdout` 污染**：子进程模式下所有业务日志、框架横幅与诊断输出必须定向到 `stderr` 或本地文件，绝不可向 `stdout` 写入任何非 JSON-RPC 帧数据；
2. **写操作显式幂等键与超时取消**：超时重试极易造成重复扣款或重复建单，非幂等方法应在 `params` 显式携带 `idempotencyKey`；长耗时调用配合超时定时器 + 取消通知（如 `$/cancelRequest`），并在超时与断连路径及时清理 `Pending Map` 防止内存泄漏；
3. **严格保障 `id` 类型一致（防 `1` vs `"1"` 失配）**：服务端必须按原始 JSON 类型回显 `id`，不得隐式转成字符串或浮点数；客户端统一采用安全范围内的单调整数或短字符串，杜绝跨语言类型漂移；
4. **限制 Batch 条数与单帧体积防 DoS 放大**：服务端必须同时限制单帧最大字节数（例如 `4 MB`）与单次 Batch 最大调用条数（例如 `20–50` 条），防止攻击者用单个 HTTP 请求打包数万次昂贵计算瞬间打垮后端线程池；
5. **在分发层前置强 Schema 校验**：不要把原始 `Map<String, Object>` 裸透给业务代码；在路由分发前统一接入 JSON Schema / Zod / Bean Validation 校验参数类型、边界与额外字段，不合规则精准返回 `-32602 Invalid params`；
6. **严禁在 `error.data` 泄露堆栈、SQL 或敏感凭据**：捕获未预期运行时异常后，仅将完整堆栈与上下文落入服务端日志，对外统一返回 `-32603 Internal error` 与脱敏 `traceId`，绝不把异常堆栈、文件路径、内部拓扑或凭据直接塞进 `error.data`。

---

## 八、随堂小测验

<QuizCard
  title="JSON-RPC 2.0 报文与 Batch 规范自测"
  question="根据 JSON-RPC 2.0 官方 Specification，以下关于 Request、Notification 与 Batch 行为的描述哪一项是完全正确的？"
  :options="[
    '客户端发送 {&quot;jsonrpc&quot;:&quot;2.0&quot;,&quot;method&quot;:&quot;log.push&quot;,&quot;id&quot;:null} 属于 Notification，服务端不得返回响应',
    '当客户端发送的 Batch 数组中全部都是 Notification（均省略 id）时，服务端处理完毕后必须返回空数组 []',
    '客户端发送 Batch 批量请求时，服务端可以并发执行并按完成顺序乱序返回响应数组，客户端必须根据每条响应的 id 关联结果；若收到空数组 [] 则应返回单条 -32600 Invalid Request 错误',
    '当某次请求执行失败时，服务端为了方便前端统一解构，应在响应中同时返回 &quot;result&quot;: null 与 &quot;error&quot;: {...}'
  ]"
  :answer="2"
  explanation="显式带有 &quot;id&quot;: null 的消息依然属于 Request 而非 Notification，彻底省略 id 键才是 Notification（排除 A）；Batch 内全为 Notification 时，服务端必须不返回任何内容，绝不可返回空数组 []（排除 B）；Response 中的 result 与 error 严格互斥，不可同时出现（排除 D）。选项 C 准确概括了 Batch 乱序回包与空数组返回单条 -32600 的官方规范。"
/>

<QuizCard
  title="传输层帧定界与工程实战避坑自测"
  question="在基于 stdio 或 WebSocket 实现生产级 JSON-RPC 2.0 服务（如 MCP Server 或 LSP Server）时，以下哪项工程实践是正确的？"
  :options="[
    '在 stdio 模式下，直接使用 console.log 或 System.out.println 打印业务启动日志，方便宿主程序在 stdout 中一并收集',
    '实现 LSP 的 Content-Length 帧定界时，Content-Length 的值必须按载荷 UTF-8 编码后的精确字节数计算，而不是按字符串的字符数（.length）计算',
    '使用 WebSocket 承载时，客户端每次发送一条 Request 后都必须同步阻塞等待该条 Response 回来，才能发送下一条请求',
    '服务端捕获未知运行时异常后，应把完整堆栈信息、SQL 语句和环境变量原样写入 error.data 返回给调用方以便快速定位'
  ]"
  :answer="1"
  explanation="stdio 模式下 stdout 是协议帧唯一通道，打印普通日志会直接破坏 JSON-RPC 解析流导致断连，日志必须走 stderr（排除 A）；WebSocket 全双工连接完全支持客户端连续异步发送多条带不同 id 的请求，并通过 Pending Map 按 id 乱序关联回包（排除 C）；error.data 严禁泄露堆栈、SQL 与敏感凭据，只应返回脱敏 traceId 等诊断字段（排除 D）。选项 B 精准指出了 Content-Length 必须按 UTF-8 字节数计数的经典避坑要点。"
/>
