---
title: Kubernetes 网络全景：CNI、Service、Ingress、Gateway API 与 CoreDNS
description: 全面解析 Kubernetes 网络模型与 Pause 沙箱容器、Flannel/Calico/Cilium CNI 底层转发差异、Service 类型与 kube-proxy iptables/IPVS/eBPF 演进、CoreDNS ndots:5 性能陷阱调优、Nginx Ingress 与新一代 Gateway API 实战，以及 NetworkPolicy 东西向零信任隔离。
---

# Kubernetes 网络全景：CNI、Service、Ingress、Gateway API 与 CoreDNS

如果说工作负载决定了容器“怎么活”，那么网络就决定了流量“怎么通、有多快、安不安全”。Kubernetes 并没有把网络实现硬编码在核心代码里，而是定下了简洁的**扁平网络契约**，将底层连通交给 **CNI**、集群内服务发现交给 **Service 与 CoreDNS**、南北向七层路由交给 **Ingress / Gateway API**，并将东西向零信任微隔离交给 **NetworkPolicy**。

本文将把一条外部请求穿透 K8s 每一层网络组件的底层路径彻底拆开，同时带你避开 `kube-proxy` 性能拐点、`externalTrafficPolicy` 源 IP 丢失与 CoreDNS `ndots:5` 解析放大等高频生产深坑。

---

## 一、K8s 网络四大基本假设与 Pod 底层模型

### 1.1 四大扁平网络契约

任何符合 Kubernetes 规范的集群网络（无论底层跑在物理机、私有云还是公有云）都必须满足以下四条基本假设：
1. **每个 Pod 拥有独立且唯一的集群 IP**，而非多个容器拼命做宿主机端口映射；
2. **任意两个 Pod 之间（无论是否在同一节点）可直接通过对方 Pod IP 互通，无需 NAT**；
3. **节点上的代理程序（如 `kubelet`）可与该节点上所有 Pod 直接通信**；
4. **Pod 内部看到的自身 IP，与外部其他 Pod 看到的它的 IP 完全一致**（消灭传统容器时代各种内外端口映射带来的服务注册混乱）。

### 1.2 同 Pod 多容器通信基石：Pause 沙箱容器

每次创建 Pod 时，`containerd` 都会先拉起一个极小的 **`registry.k8s.io/pause`** 基础设施容器，由它占据一个全新的 Linux **Network Namespace（以及 IPC Namespace）**，再由 CNI 插件为其插上一对 `veth pair` 虚拟网卡并配置 Pod IP 与默认路由。

随后同一个 Pod 里的所有业务容器和 Sidecar 容器，都会通过共享该 Pause 容器的 Network Namespace 启动。这就带来了两个直接推论：
- 同 Pod 内多个容器可以直接通过 **`127.0.0.1`（`localhost`）** 极速通信（不走外部网络）；
- 同 Pod 内多个容器**不能监听相同的端口号**，否则会直接报 `address already in use`。

---

## 二、CNI 网络插件底层原理与选型对比

CNI（Container Network Interface）是 `kubelet` 在创建/销毁 Pod 沙箱时调用的标准网络插件接口。生产环境中最主流的三款 CNI 架构差异极大：

| 对比维度 | **Flannel** | **Calico** | **Cilium** |
| --- | --- | --- | --- |
| **默认数据面模式** | **VXLAN Overlay**（UDP 8472 二次封包） | **BGP 三层纯路由**（同二层可直通、跨子网支持 IPIP/VXLAN） | **eBPF 内核态程序**（支持原生路由或 VXLAN/Geneve 隧道） |
| **转发性能与开销** | 中等（存在封包/解包与 MTU 缩减开销） | **高**（BGP 模式零封包开销，接近宿主机原生线速） | **极高**（eBPF 绕过大量内核协议栈与 iptables 钩子） |
| **替代 `kube-proxy`** | 不支持 | 部分场景支持（eBPF 数据面模式） | **原生核心优势**（彻底替代 `kube-proxy`，Socket 级负载均衡） |
| **NetworkPolicy 支持** | **不支持**（仅负责连通） | 完整支持 L3/L4 及企业增强策略 | 支持 L3/L4 与 **L7（HTTP/gRPC/DNS 路径级）零信任策略** |
| **网络可观测性** | 弱 | 中等 | **极强**（内置 **Hubble** 实时观测全集群 L3–L7 流量与丢包） |
| **内核与运维门槛** | 极低，开箱即用 | 中等（BGP 需对接物理交换机或启用 IPIP/VXLAN） | 较高（需 Linux Kernel >= 5.10 以发挥全部 eBPF 特性） |
| **生产推荐场景** | 开发测试集群、极简边缘小集群 | 传统金融/政企生产标准、IDC 物理机三层组网 | **现代中大型云原生集群首选**（高性能、大规模 Service、强安全可观测） |

---

## 三、Service 四种类型、`kube-proxy` 与源 IP 保留

Pod 是易逝的——滚动更新或节点故障后 Pod IP 立刻变化。**Service** 负责为一组带相同 Label 的 Pod 提供**永久不变的虚拟 VIP（ClusterIP）与稳定 DNS 域名**，并动态跟踪其背后的 `EndpointSlice`。

### 3.1 Service 类型全景对照表

| Service 类型 | 暴露范围 | 底层实现机制 | 典型适用场景 |
| --- | --- | --- | --- |
| **`ClusterIP`**（默认） | 仅集群内部 | 分配虚拟 VIP，由 `kube-proxy` / eBPF 拦截转发到后端 Pod IP | 绝大多数内部微服务互调（订单调库存、API 调缓存） |
| **`Headless Service`**（`clusterIP: None`） | 仅集群内部 | **不分配 VIP**；CoreDNS 直接返回所有健康 Pod 的真实 IP 列表（或单 Pod A 记录） | `StatefulSet`（数据库主从、Kafka）、需要客户端自主负载均衡的 gRPC/Dubbo |
| **`NodePort`** | 集群外部 | 在**所有工作节点**的同一端口（默认 `30000–32767`）开放监听并转发至 ClusterIP | 无云厂商 LB 的自建机房临时暴露，或作为外部硬件 F5/HAProxy 的上游后端 |
| **`LoadBalancer`** | 集群外部 | 调用云厂商 API 自动创建公网/内网四层 LB，流量直指集群节点或直通 Pod | 公有云生产环境暴露 Ingress Controller 或非 HTTP TCP/UDP 服务 |
| **`ExternalName`** | 集群内部 | 无 Selector、无转发规则，仅在 CoreDNS 返回一条 **CNAME** 记录指向外部域名 | 把集群外托管 RDS（`rds-prod.cloud.example.com`）伪装成内部 Service 名平滑迁移 |

### 3.2 `kube-proxy` 的 `iptables` vs `IPVS` vs `eBPF` 演进

- **`iptables` 模式（早期默认）**：每增加一个 Service 就在 Netfilter 链表中追加多条规则，数据包匹配复杂度为 **`O(n)`**。当集群 Service 超过 3,000–5,000 个时，不仅转发延迟上升，而且任何单个 Pod IP 变动都需要整表重写锁死数秒；
- **`IPVS` 模式**：基于 Linux 内核 IPVS 模块，采用**哈希表查找，时间复杂度 `O(1)`**，支持万级 Service 毫无压力，并且原生提供轮询（`rr`）、最少连接（`lc`）、源地址哈希（`sh`）等丰富均衡算法；
- **Cilium `eBPF` 模式**：直接把负载均衡逻辑挂载到内核 Socket 层（`connect`/`sendmsg` 钩子），在数据包尚未进入完整 TCP/IP 协议栈前就改写目标地址，进一步消除 `conntrack` 与内核上下文切换损耗。

### 3.3 `externalTrafficPolicy: Local` vs `Cluster`

当外部流量经由 `NodePort` 或 `LoadBalancer` 进入节点时：
- **默认 `Cluster`**：哪怕本节点没有目标 Pod，也会做一次 **SNAT** 转发到有 Pod 的其他节点——结果导致**业务容器看到的客户端源 IP 变成了节点内网 IP**，既破坏了审计与限流，又平白多了一跳跨节点网络延迟；
- **设为 `Local`**：流量只转发给**本节点上运行的健康 Pod**，不做 SNAT，**完整保留客户端真实源 IP** 且零跨节点跳转！
  - **代价提醒**：使用 `Local` 时，外部 LB 必须结合 `healthCheckNodePort` 剔除没有目标 Pod 的节点，且如果各节点上目标 Pod 数量不均匀，流量分布也会随之不均（因此常配合 `DaemonSet` 或均匀分布的 Ingress Controller 使用）。

### 3.4 图解：外部请求穿透 K8s 网络全链路

```mermaid
flowchart TD
  subgraph NorthSouth["第 1 段 · 南北向流量接入与七层路由"]
    direction LR
    Client["外部客户端<br/>HTTPS 请求"] --> LB["四层负载均衡<br/>Cloud LB / MetalLB"]
    LB --> Ingress["Ingress / Gateway<br/>TLS 终结 + Host/Path 匹配"]
  end

  subgraph ClusterNet["第 2 段 · 集群四层转发与 CNI 落地 Pod"]
    direction LR
    Svc["Service 虚拟入口<br/>ClusterIP + EndpointSlice"] --> Proxy["转发引擎<br/>IPVS / iptables / eBPF"]
    Proxy --> CNI["CNI 跨节点路由<br/>VXLAN / BGP / eBPF"]
    CNI --> Pod["目标 Pod 容器<br/>Pause 共享 netns"]
  end

  Ingress --> Svc
```

---

## 四、CoreDNS 内部域名解析与高频 `ndots:5` 性能坑

Kubernetes 集群内几乎所有服务发现都依赖 `kube-system` 下的 **CoreDNS**。每个 Service 都会自动注册标准 FQDN：
`<service-name>.<namespace>.svc.cluster.local`

- 访问**同命名空间**服务：直接写短名 `order-service`；
- 访问**跨命名空间**服务：推荐写 `order-service.prod` 或 `order-service.prod.svc.cluster.local`。

### 4.1 揭秘经典 `ndots:5` 域名解析放大与 5 秒偶发超时

进入任意一个默认配置 `dnsPolicy: ClusterFirst` 的 Pod 查看 `/etc/resolv.conf`，你会看到如下配置：

```text
nameserver 10.96.0.10
search prod.svc.cluster.local svc.cluster.local cluster.local
options ndots:5
```

**`ndots:5` 的含义是：只要被查询的域名里包含的点号（`.`）数量少于 5 个，解析器就不认为它是完整外部域名，必须先依次拼接 `search` 里的所有内部后缀去试探！**

于是当业务容器访问一个普通的外部域名 **`api.example.com`**（只有 2 个点 `< 5`）时，会发生惊人的“查询放大”：
1. 先查 `api.example.com.prod.svc.cluster.local` → `NXDOMAIN`（A + AAAA 共 2 次 UDP 请求）
2. 再查 `api.example.com.svc.cluster.local` → `NXDOMAIN`（2 次）
3. 再查 `api.example.com.cluster.local` → `NXDOMAIN`（2 次）
4. 最后才真正查询 `api.example.com.` → 成功命中！（2 次）

**仅仅解析 1 个外部域名，竟然向 CoreDNS 发出了 8 次无效与有效混合的 DNS 查询！** 高并发下不仅让 CoreDNS CPU 飙高，还会叠加 Linux 内核 `conntrack` 并发 UDP 源端口竞争（A 与 AAAA 同时从同一 socket 发出导致一条包被丢弃），引发臭名昭著的 **DNS 偶发 5 秒超时（glibc 默认重试间隔 5s）**。

### 4.2 图解：`ndots:5` 解析放大与 `iptables` / `IPVS` / `eBPF` 对比

```mermaid
flowchart TD
  subgraph DNS["CoreDNS ndots:5 解析放大路径（以 api.example.com 为例，仅 2 个点）"]
    direction TB
    Q0["应用查询 api.example.com"] --> Q1["1. 试探 api.example.com.prod.svc.cluster.local<br/>返回 NXDOMAIN"]
    Q1 --> Q2["2. 试探 api.example.com.svc.cluster.local<br/>返回 NXDOMAIN"]
    Q2 --> Q3["3. 试探 api.example.com.cluster.local<br/>返回 NXDOMAIN"]
    Q3 --> Q4["4. 最终查询根域 api.example.com.<br/>命中外部上游返回 IP（浪费 6 次无效包）"]
  end

  subgraph DataPlane["Service 数据面转发模式演进对比"]
    direction LR
    M1["iptables 模式<br/>O(n) 线性链遍历<br/>大集群刷新锁顿"] --> M2["IPVS 模式<br/>O(1) 内核哈希表<br/>支持多均衡算法"] --> M3["Cilium eBPF 模式<br/>Socket 层内核直通<br/>跳过 Netfilter 钩子"]
  end

  DNS ~~~ DataPlane
```

### 4.3 生产级 DNS 性能调优三板斧

1. **Pod 级调整 `dnsConfig`**：把 `ndots` 降为 `2`（同命名空间短名 `order-service` 0 个点、跨命名空间 `order-service.prod` 1 个点，依然自动补全；而 2 个点的外部域名 `api.example.com` 直查根域，立刻砍掉 75% 无效查询！），同时加上 `single-request-reopen` 缓解并发 `conntrack` 丢包：

```yaml
spec:
  dnsPolicy: ClusterFirst
  dnsConfig:
    options:
      - name: ndots
        value: "2"
      - name: single-request-reopen
      - name: timeout
        value: "2"
      - name: attempts
        value: "2"
```

2. **代码/配置对外部域名加尾随点（Trailing Dot）**：将第三方 API 地址写成 `https://api.example.com.`（注意末尾的点，视客户端 TLS SNI 兼容性测试后使用），可直接跳过 `search` 列表。
3. **大规模集群部署 `NodeLocal DNSCache`**：在每个节点以 `DaemonSet` 跑一层本地 DNS 缓存，本地走无连接追踪直连，向上游 CoreDNS 改用 TCP 长连接复用，彻底根治 UDP `conntrack` 5 秒超时。

---

## 五、南北向入口：Nginx Ingress 与新一代 Gateway API

### 5.1 生产级 Nginx Ingress 实战模板

在大量存量集群中，Ingress（尤其是 `ingress-nginx`）仍是主力七层入口，负责域名路由、TLS 证书终结、路径重写与 WebSocket 代理：

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web-gateway
  namespace: prod
  annotations:
    # 1. 允许上传 50MB 大文件（默认仅 1m，超出会直接报 413 Request Entity Too Large）
    nginx.ingress.kubernetes.io/proxy-body-size: "50m"
    # 2. WebSocket / SSE 流式长连接（如 AI 对话输出）必须拉长读写超时并关闭缓冲
    nginx.ingress.kubernetes.io/proxy-read-timeout: "3600"
    nginx.ingress.kubernetes.io/proxy-send-timeout: "3600"
    nginx.ingress.kubernetes.io/proxy-buffering: "off"
    # 3. 子路径剥离重写：把 /api/order/v1/list 重写为 /v1/list 发给后端
    nginx.ingress.kubernetes.io/use-regex: "true"
    nginx.ingress.kubernetes.io/rewrite-target: /$2
spec:
  ingressClassName: nginx
  tls:
    - hosts:
        - app.example.com
      secretName: app-example-tls
  rules:
    - host: app.example.com
      http:
        paths:
          - path: /api/order(/|$)(.*)
            pathType: ImplementationSpecific
            backend:
              service:
                name: order-api
                port:
                  number: 8080
```

### 5.2 为什么社区推出新一代 Gateway API？

Ingress API 诞生很早，核心规范过于简陋——一旦涉及**按权重灰度发布（90%/10%）、按 HTTP Header 路由、流控、TCP/gRPC 路由或跨命名空间共享网关**，每个厂商都不得不发明几十上百个互不兼容的私有 `annotations`，迁移与权限治理极其痛苦。

Kubernetes 官方推出的 **Gateway API**（已 GA，被 Envoy Gateway、Cilium、Traefik、APISIX、Istio 广泛原生支持）通过**面向角色的资源分层**彻底重构了流量入口：
- **`GatewayClass`**（基础设施管理员维护）：定义底层网关实现（类似 `StorageClass`）；
- **`Gateway`**（集群运维团队维护）：管理监听端口、公网 IP 与 TLS 证书等共享基础设施；
- **`HTTPRoute` / `GRPCRoute` / `TCPRoute`**（各业务研发团队各自维护）：在自己命名空间声明路径、Header、权重灰度规则，挂载到共享 `Gateway` 上（跨命名空间引用还可配合 `ReferenceGrant` 做显式安全授权）。

下面展示一套原生支持**金丝雀权重灰度 + 指定测试 Header 直通新版本**的 Gateway API 完整配置（零私有 Annotation！）：

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: prod-gateway
  namespace: gateway-infra
spec:
  gatewayClassName: envoy
  listeners:
    - name: https
      protocol: HTTPS
      port: 443
      hostname: "app.example.com"
      tls:
        mode: Terminate
        certificateRefs:
          - name: app-example-tls
      allowedRoutes:
        namespaces:
          from: Selector
          selector:
            matchLabels:
              gateway-access: "allowed"
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: order-api-canary
  namespace: prod
spec:
  parentRefs:
    - name: prod-gateway
      namespace: gateway-infra
  hostnames:
    - "app.example.com"
  rules:
    # 规则 1：内部测试人员带 X-Canary: true 请求头时 100% 路由到 v2 金丝雀版本
    - matches:
        - path:
            type: PathPrefix
            value: /api/orders
          headers:
            - name: X-Canary
              value: "true"
      backendRefs:
        - name: order-api-v2
          port: 8080

    # 规则 2：常规生产流量按 90% v1 / 10% v2 原生权重灰度切流
    - matches:
        - path:
            type: PathPrefix
            value: /api/orders
      backendRefs:
        - name: order-api-v1
          port: 8080
          weight: 90
        - name: order-api-v2
          port: 8080
          weight: 10
```

---

## 六、东西向零信任隔离：`NetworkPolicy`

Kubernetes 默认网络是“**全通（Allow All）**”的——只要一个前端静态服务 Pod 被黑客攻破，攻击者就能直接从该 Pod 内扫描并连接整个集群里的数据库和核心账务微服务。

在支持策略的 CNI（Calico / Cilium）上，生产核心命名空间应推行“**默认拒绝一切入站 + 最小白名单按标签精确放行**”的 `NetworkPolicy`：

```yaml
# 1. 在 prod 命名空间建立兜底基线：默认拒绝所有未显式放行的入站流量
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-ingress
  namespace: prod
spec:
  podSelector: {}   # 空选择器 = 命中该命名空间内全部 Pod
  policyTypes:
    - Ingress
---
# 2. 精确放行：仅允许带 app=api-gateway 标签的网关 Pod 访问 order-api 的 8080 端口
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: allow-gateway-to-order
  namespace: prod
spec:
  podSelector:
    matchLabels:
      app: order-api
  policyTypes:
    - Ingress
  ingress:
    - from:
        - podSelector:
            matchLabels:
              app: api-gateway
      ports:
        - protocol: TCP
          port: 8080
```

::: warning 配置 Egress（出站）拦截时别忘了放行 CoreDNS！
一旦为命名空间启用了 `default-deny-egress`（默认拒绝所有出站），Pod 连域名都解析不了。务必专门加一条 Egress 规则放行前往 `kube-system` 命名空间 CoreDNS（UDP/TCP **53 端口**）的流量，否则所有按服务名发起的调用都会瞬间瘫痪。
:::

---

## 七、随堂小测验

<QuizCard
  title="CoreDNS ndots:5 与网络性能优化自测"
  question="生产集群中某微服务高频调用外部第三方域名 api.partner.example.com，监控发现 CoreDNS 负载飙高且业务偶发 5 秒 DNS 解析超时。最核心的原因与优化方案是？"
  :options="[
    'CoreDNS 默认不支持解析公网域名，必须改用 ExternalName Service 映射所有外部接口',
    'Pod 默认 options ndots:5 导致点号少于 5 个的外部域名先依次拼接 3 个集群内部 search 后缀做多次无效 A/AAAA 查询，放大 DNS 流量并加剧 conntrack UDP 竞争；应通过 dnsConfig 将 ndots 调小（如 2）、开启 single-request-reopen 并部署 NodeLocal DNSCache',
    '因为 Service 没有设为 Headless Service 导致域名循环解析',
    '把 kube-proxy 从 IPVS 退回 iptables 模式即可彻底消除 5 秒 DNS 超时'
  ]"
  :answer="1"
  explanation="默认的 ndots:5 会让外部域名（如 3 个点的 api.partner.example.com）先尝试 3 个内部搜索域，使单次域名解析放大为 8 次 UDP 包，叠加 Linux conntrack 并发竞争极易诱发 5 秒重试超时。调小 ndots、启用 single-request-reopen 或引入 NodeLocal DNSCache 是标准解法。"
/>

<QuizCard
  title="Ingress、Gateway API 与源 IP 保留自测"
  question="关于 Kubernetes 流量暴露与 Gateway API，以下哪项描述是正确的？"
  :options="[
    '将 Service 的 externalTrafficPolicy 设为 Local 可以保留客户端真实源 IP 并避免跨节点二次跳转，但要求外部负载均衡器只将流量发给运行了该 Pod 的节点',
    'Gateway API 是为了完全取代 Service 而设计的，使用 HTTPRoute 后集群不再需要创建 Service 对象',
    '在同一个 Pod 内的两个业务容器各自拥有独立的 Pod IP，因此它们可以同时监听 8080 端口且不会冲突',
    '配置了 default-deny-ingress 的 NetworkPolicy 后，使用 Flannel 默认模式即可自动拦截所有跨 Pod 非法流量'
  ]"
  :answer="0"
  explanation="Gateway API 仍将路由指向后端 Service（排除 B）；同 Pod 多容器共享 Pause 容器的同一个 Network Namespace 和 IP，监听相同端口会冲突（排除 C）；Flannel 原生不支持 NetworkPolicy，需用 Calico 或 Cilium（排除 D）。A 完整准确地说明了 externalTrafficPolicy: Local 的优势与前置条件。"
/>
