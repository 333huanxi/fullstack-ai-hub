---
title: 工作负载深度实战：Deployment、StatefulSet、探针与优雅停机
description: 系统剖析 Kubernetes 核心工作负载选型对照、Deployment 零停机滚动发布与 502 根因（preStop + SIGTERM + terminationGracePeriodSeconds 黄金配方）、三大探针避坑指南、StatefulSet 稳定标识与持久化实践，以及资源 QoS 等级、CPU Throttling 与 JVM 容器内存调优。
---

# 工作负载深度实战：Deployment、StatefulSet、探针与优雅停机

在前一篇理清控制面与调度机制之后，业务研发日常打交道最多的就是**工作负载（Workloads）**。但生产环境里最容易被吐槽的故障几乎都发生在这一层：
- 每次发版滚动更新，网关监控就会齐刷刷冒出一小撮 **`502 Bad Gateway`** 或 **`Connection reset by peer`**；
- 数据库仅仅抖动了 3 秒，整个后端集群几十个业务 Pod 竟然同时触发重启，引发灾难性的雪崩；
- 明明宿主机 CPU 利用率不到 30%，业务接口的 P99 延迟却莫名出现 200ms 毛刺，或者 Java 容器在内存似乎还没用满时突然被内核以 **Exit Code 137（OOMKilled）** 强杀。

本篇将聚焦生产级工作负载的每一个细节：**工作负载精准选型、零停机滚动升级与优雅停机黄金配方、三大探针深层避坑、StatefulSet 有状态部署核心机制，以及 QoS 与 JVM 容器化资源治理**。

---

## 一、核心工作负载选型全景对照

在 Kubernetes 中，几乎从不直接裸建单个 `Pod`（裸 Pod 所在节点宕机后不会自动重建），而是按业务形态选用对应的控制器对象：

| 工作负载对象 | 适用形态 | 身份与存储特征 | 典型生产场景 | 关键配置参数 |
| --- | --- | --- | --- | --- |
| **`Deployment`** | **无状态服务**（副本完全等价可互换） | Pod 名称带随机哈希；共享只读卷或无本地持久化依赖 | Web API、微服务、前端 Nginx、AI 推理网关 | `strategy.rollingUpdate`（`maxSurge`/`maxUnavailable`）、`revisionHistoryLimit` |
| **`StatefulSet`** | **有状态集群**（副本各具独立身份与数据） | 固定有序名称（`app-0`/`app-1`）、稳定 DNS 与独立 PVC | PostgreSQL 主从、Kafka、ZooKeeper、Elasticsearch、Redis Cluster | `serviceName`（Headless Service）、`volumeClaimTemplates`、`podManagementPolicy` |
| **`DaemonSet`** | **节点级守护进程**（每个符合条件的节点精确跑 1 份） | 随节点新增自动部署，随节点下线自动回收 | 日志采集（Fluent Bit）、监控代理（node-exporter）、CNI / CSI 节点插件 | `tolerations`（常需容忍控制面污点）、`updateStrategy` |
| **`Job`** | **一次性批处理任务**（跑完即退出 `Completed`） | 失败按退避策略自动重试，直至达到期望成功次数 | 数据库 Schema 迁移、离线报表导出、批量数据修复 | `completions`、`parallelism`、`backoffLimit`、`ttlSecondsAfterFinished` |
| **`CronJob`** | **定时调度批处理**（按 Cron 表达式定期生成 Job） | 独立控制上一次未跑完时的并发冲突行为 | 每日凌晨对账、定期清理过期缓存、数据快照备份 | `schedule`、`timeZone`、`concurrencyPolicy`（`Allow`/`Forbid`/`Replace`）、`startingDeadlineSeconds` |

::: tip `CronJob` 生产必配的三个防雪崩参数
1. **`concurrencyPolicy: Forbid`**：如果上一轮对账任务超时还没结束，直接跳过本轮触发，防止任务堆积把数据库拖垮（若只需保留最新一轮，可用 `Replace`）；
2. **`successfulJobsHistoryLimit: 3` & `failedJobsHistoryLimit: 3`**：限制保留的历史 Job/Pod 对象数量，避免成千上万个历史 `Completed` Pod 塞满 `etcd`；
3. **`timeZone: "Asia/Shanghai"`**（K8s 1.27+ GA）：显式指定时区，杜绝默认 UTC 导致定时任务偏差 8 小时。
:::

---

## 二、Deployment 零停机滚动升级与优雅停机黄金配方

### 2.1 滚动节奏控制：`maxSurge`、`maxUnavailable` 与 `minReadySeconds`

假设当前 `replicas: 4`，生产环境追求**发布全程不掉容量**，标准滚动策略是：
- **`maxUnavailable: 0`**：滚动过程中任何时刻可用副本数不能少于 4（严禁先杀旧 Pod 再拉新 Pod）；
- **`maxSurge: 1`（或 `25%`）**：允许先额外拉起 1 个新版本 Pod，等它通过 `readinessProbe` 并且稳定存活满 `minReadySeconds`（如 10 秒）后，再摘除 1 个旧版本 Pod。

### 2.2 揭秘生产滚动发布 502 的真正根因

很多团队明明配了 `maxUnavailable: 0` 和 `readinessProbe`，却依然在每次发版时收到零星 502 报错。根因在于 **Kubernetes 终止 Pod 与摘除流量规则是“并行异步”发生的**！

当旧 Pod 进入 `Terminating` 状态时，以下两条链路**同时并发启动**：
1. **数据面链路（耗时约 1–5 秒）**：API Server 将 Pod 标记 `DeletionTimestamp` → EndpointSlice Controller 把该 Pod IP 从就绪列表中删除 → 所有节点的 `kube-proxy` 与 Ingress Controller Watch 到变更并刷新本地 `iptables`/`IPVS`/Nginx upstream 规则；
2. **容器退出链路（毫秒级！）**：目标节点的 `kubelet` 几乎在同一毫秒就向业务容器进程发送 `SIGTERM`。如果业务进程立刻关闭监听端口或直接退出，此时其他节点的 `kube-proxy` 和网关还没来得及删掉它的 IP，新请求依然源源不断打过来，直接撞上 **`Connection refused` / `502 Bad Gateway`**！

### 2.3 零停机优雅退出黄金时序图

解决异步竞态的核心做法只有一句话：**用 `lifecycle.preStop` 主动“拖住”容器几秒钟，等全网流量彻底切走后再优雅关闭进程**。

```mermaid
sequenceDiagram
  autonumber
  participant API as kube-apiserver
  participant Net as EndpointSlice /<br/>kube-proxy / Ingress
  participant Kubelet as 目标节点 kubelet
  participant App as 业务容器进程

  API->>API: 标记旧 Pod 进入 Terminating
  par 链路 A：异步摘除流量（约 1~5s）
    API-->>Net: 推送 Pod 移出 Ready Endpoints
    Net->>Net: 刷新 IPVS / iptables / Ingress Upstream<br/>此后不再转发任何新请求到该 Pod
  and 链路 B：优雅停机倒计时（terminationGracePeriodSeconds: 45）
    API-->>Kubelet: 通知终止 Pod
    Kubelet->>App: 1. 先执行 lifecycle.preStop (sleep 10)
    Note over App: 期间端口仍正常响应滞留过来的零星新请求
    Kubelet->>App: 2. preStop 结束，发送 SIGTERM 信号
    App->>App: 3. 停止接收新连接，<br/>处理完在途请求并刷新缓冲
    App-->>Kubelet: 4. 干净退出 (Exit 0)
  end
```

### 2.4 生产级 Deployment 完整黄金模板（含探针 + 优雅停机 + JVM 参数）

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: payment-service
  namespace: prod
spec:
  replicas: 4
  revisionHistoryLimit: 5
  minReadySeconds: 10
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  selector:
    matchLabels:
      app: payment-service
  template:
    metadata:
      labels:
        app: payment-service
    spec:
      # 总宽限期必须大于 preStop (10s) + 应用最大在途请求耗时 (如 30s)
      terminationGracePeriodSeconds: 45
      containers:
        - name: payment-service
          image: registry.example.com/apps/payment-service:3.1.0
          ports:
            - name: http
              containerPort: 8080
          env:
            # JDK 11+/17+ 容器内存百分比自适应，预留 25%~30% 给 Metaspace/栈/堆外内存
            - name: JAVA_TOOL_OPTIONS
              value: >-
                -XX:MaxRAMPercentage=72.0
                -XX:InitialRAMPercentage=72.0
                -XX:+UseG1GC
                -XX:+ExitOnOutOfMemoryError
          resources:
            requests:
              cpu: "1000m"
              memory: "2Gi"
            limits:
              cpu: "2000m"
              memory: "2Gi"

          # 1. 启动探针：最多给慢启动 Spring Boot 应用 18 * 5s = 90s 启动预算
          startupProbe:
            httpGet:
              path: /actuator/health/liveness
              port: http
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 18

          # 2. 就绪探针：决定是否挂载到 Service Endpoints 接流量
          readinessProbe:
            httpGet:
              path: /actuator/health/readiness
              port: http
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 3
            successThreshold: 1

          # 3. 存活探针：仅检测自身 JVM 进程活性，绝不级联检查外部 DB/Redis
          livenessProbe:
            httpGet:
              path: /actuator/health/liveness
              port: http
            periodSeconds: 10
            timeoutSeconds: 2
            failureThreshold: 3

          # 4. 优雅停机钩子：等待全网 EndpointSlice 同步摘流完成
          lifecycle:
            preStop:
              exec:
                command: ["/bin/sh", "-c", "sleep 10"]
```

::: warning 三个容易让优雅停机彻底失效的细节
1. **应用自身必须能收到 `SIGTERM`**：Dockerfile 的 `ENTRYPOINT`/`CMD` 必须用 **exec JSON 数组格式**（`CMD ["java", "-jar", "app.jar"]`）；若误用 Shell 形态（`CMD java -jar app.jar`），PID 1 会变成 `/bin/sh`，导致 `SIGTERM` 传不到 Java 进程，最终苦等 45 秒后被 `SIGKILL` 粗暴强杀！
2. **Spring Boot / Node / Go 需开启应用级优雅关机**：例如 Spring Boot 2.3+ 需在配置中启用 `server.shutdown=graceful` 与 `spring.lifecycle.timeout-per-shutdown-phase=25s`，确保收到 `SIGTERM` 后继续处理完已进入的 HTTP 请求再关机。
3. **无 Shell 的精简 Distroless 镜像**：容器内没有 `/bin/sh` 和 `sleep` 时，可在 K8s 1.30+ 直接使用原生 **`lifecycle.preStop.sleep: { seconds: 10 }`**，或在应用内提供专用 `/internal/prestop` 延迟接口供 `httpGet` 调用。
:::

发布与极速回滚常用命令：

```bash
# 观察滚动发布实时进度（CI/CD 流水线必加）
kubectl rollout status deployment/payment-service -n prod --timeout=5m

# 查看历史发布版本记录
kubectl rollout history deployment/payment-service -n prod

# 线上新版本异常时秒级回滚到上一个稳定版本
kubectl rollout undo deployment/payment-service -n prod
```

---

## 三、三大探针深度实战与致命误区

在速查篇里我们知道了三类探针的定义，而在真实高并发生产环境中，**探针接口实现逻辑**与**超时阈值计算**才是决定系统稳不稳的分水岭。

### 3.1 探针检测方式与参数精细对照

- **检测手段**：优先选 `httpGet`（业务 HTTP 服务，返回 200–399 为健康）或 `grpc`（K8s 1.27+ 原生支持 gRPC 健康检查协议）；非 HTTP 中间件选 `tcpSocket`；**慎用 `exec`**（每次探测都会在容器内 `fork` 新进程，高频下容易引发宿主机 PID 压力与僵尸进程泄漏）。
- **核心时序关系**：
  - 只要配置了 `startupProbe`，在它首次通过之前，`livenessProbe` 与 `readinessProbe` 会完全挂起，避免慢启动服务（如加载大型缓存或模型权重）刚跑到一半就被 `livenessProbe` 杀掉进入无限重启死循环；
  - `startupProbe` 通过后功成身退，此后不再执行，由 `readinessProbe` 和 `livenessProbe` 接管全生命周期。

::: warning 生产头号致命反模式：在 `livenessProbe` 中检测下游 MySQL / Redis
假设一个电商系统有 30 个订单服务 Pod，全部把 `livenessProbe` 指向了包含数据库连通性检查的 `/actuator/health`。某天 MySQL 主从切换闪断 15 秒：
1. 30 个订单 Pod 的 `livenessProbe` 全部连续 3 次失败；
2. `kubelet` 将 30 个本没有任何代码问题的健康进程**集体杀掉并同时重启**；
3. 15 秒后 MySQL 刚恢复，30 个 JVM 同时冷启动、重建连接池、并发查表预热缓存，瞬间把刚刚恢复的数据库再次打挂——原本 15 秒的轻微抖动演变成 20 分钟全站 P0 故障！

**铁律**：
- `livenessProbe` 只回答一个问题：**“我自己的进程是不是已经死锁、内存卡死或无法处理任何请求，唯有重启能救？”**（如 Spring Boot 专用的 `/actuator/health/liveness`，只看应用内部状态，**绝不连外部依赖**）；
- 即使在 `readinessProbe` 中，也需谨慎决定是否绑定强依赖：如果把所有依赖放进 `readinessProbe`，下游挂掉会让所有 Pod 同时摘流变成全站 503，无法返回友好的降级兜底响应。
:::

---

## 四、StatefulSet 有状态部署核心机制

无状态服务的 Pod 像“编号随机的游击队员”，坏了就地扔掉换个新名字；但数据库主从、分布式消息队列（Kafka）、协调服务（ZooKeeper）里的每个实例都有独一无二的**节点角色、固定网络地址和专属持久化数据盘**，这就是 `StatefulSet` 的用武之地。

### 4.1 三大稳定基石

1. **稳定且唯一的网络标识（搭配 Headless Service）**：
   - 将 Service 的 `clusterIP: None` 即构成 **Headless Service（无头服务）**，CoreDNS 不再为 Service 分配虚拟负载均衡 IP，而是直接为每个 Pod 生成独立 A 记录：
     `<pod-name>.<headless-svc>.<namespace>.svc.cluster.local`
   - 例如 `pg-0.pg-headless.db.svc.cluster.local` 永远指向主节点，`pg-1` 永远指向从节点——即便 `pg-0` 宿主机宕机飘移到另一台物理机并换了新 Pod IP，其内部域名依然丝毫不变。
2. **稳定且独立的持久化存储（`volumeClaimTemplates`）**：
   - `StatefulSet` 会为每个序号 Pod 自动派生专属 PVC（如 `data-pg-0`、`data-pg-1`）。
   - **安全保护机制**：即使执行 `kubectl scale statefulset pg --replicas=1` 缩容甚至删除 `StatefulSet`，**对应的 PVC 和底层云盘默认不会被自动删除**（防止误操作清空生产数据），再次扩容回 `pg-1` 时仍会无缝挂回原来的 `data-pg-1`。
3. **有序启停与并行模式**：
   - 默认 `podManagementPolicy: OrderedReady`：启动时严格按 `0 → 1 → 2` 顺序等前一个 `Ready` 再起下一个；缩容或删除时按 `2 → 1 → 0` 逆序执行（适合主从逐个初始化场景）。
   - 若应用本身具备自治选主能力（如现代 Kafka KRaft、Elasticsearch 集群），可切换为 **`podManagementPolicy: Parallel`** 加速批量扩缩容与故障恢复。

### 4.2 生产级 StatefulSet + Headless Service 示例（以 PostgreSQL 为例）

```yaml
apiVersion: v1
kind: Service
metadata:
  name: pg-headless
  namespace: db
spec:
  clusterIP: None   # 关键：无头服务，为每个 Pod 生成稳定独立 DNS A 记录
  selector:
    app: postgres
  ports:
    - name: pg
      port: 5432
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: pg
  namespace: db
spec:
  serviceName: pg-headless
  replicas: 2
  podManagementPolicy: OrderedReady
  selector:
    matchLabels:
      app: postgres
  template:
    metadata:
      labels:
        app: postgres
    spec:
      terminationGracePeriodSeconds: 60
      containers:
        - name: postgres
          image: postgres:16-alpine
          ports:
            - containerPort: 5432
              name: pg
          env:
            # 必须把 PGDATA 放在挂载卷的子目录中，避开云盘根目录自带的 lost+found 文件夹导致初始化失败
            - name: PGDATA
              value: /var/lib/postgresql/data/pgdata
          volumeMounts:
            - name: pg-data
              mountPath: /var/lib/postgresql/data
  volumeClaimTemplates:
    - metadata:
        name: pg-data
      spec:
        accessModes: ["ReadWriteOnce"]
        storageClassName: fast-ssd
        resources:
          requests:
            storage: 100Gi
```

::: tip 中间件落盘有状态部署的两个实战要点
1. **避开块存储根目录 `lost+found`**：ext4/xfs 格式化云盘根目录下默认存在 `lost+found`，PostgreSQL、MySQL、Kafka 等组件若直接以挂载根目录作为数据目录会报“目录非空拒绝初始化”，务必像上面那样将 `PGDATA` 或 `log.dirs` 指向子目录（如 `/data/pgdata`、`/data/kafka-logs`）。
2. **持久化元数据防 Cluster ID 冲突**：像 Kafka（`meta.properties`）与 ZooKeeper（`myid`）都会把集群身份与节点序号持久化在数据目录里；务必确保元数据文件与业务日志同样落在 `volumeClaimTemplates` 的持久卷中，而不是留在容器临时可写层，避免 Pod 重启后丢失节点身份或因 Cluster ID 不一致拒绝入群。
:::

---

## 五、资源配额（`requests`/`limits`）、QoS 三等级与 JVM 内存避坑

合理设置 `requests`（调度保底预留值）和 `limits`（运行期 Cgroup 硬上限），是决定节点稳定性与业务 P99 延迟的核心防线。

### 5.1 三大 QoS 服务质量等级与驱逐顺序

Kubernetes 会根据 Pod 内所有容器的 `requests`/`limits` 组合，自动打上三档 **QoS Class**，当宿主机面临内存紧张（`MemoryPressure`）时严格按优先级由低到高逐出：

| QoS 等级 | 触发条件 | 节点内存不足时的驱逐顺序 | 适用业务 |
| --- | --- | --- | --- |
| **`Guaranteed`**（最高保障） | Pod 内**所有容器**都同时配置了 CPU 和 Memory 的 `requests` 与 `limits`，且 **`requests == limits`** | **最后才被驱逐**（仅在系统组件都受威胁时） | 核心交易服务、数据库、状态中间件 |
| **`Burstable`**（弹性突发） | 至少有一个容器配置了 CPU 或 Memory 的 `requests`（或 `limits > requests`），但不满足 Guaranteed | **第二批被驱逐**（优先杀掉实际用量超出 `requests` 比例最高的 Pod） | 绝大多数常规微服务与中后台应用 |
| **`BestEffort`**（尽力而为） | Pod 内所有容器均未配置任何 `requests` 与 `limits` | **第一时间最先被驱逐** | 仅限临时测试或完全可随时中断的离线脚本 |

### 5.2 图解：三大探针状态流转与 QoS 驱逐优先级

```mermaid
flowchart TD
  subgraph Probes["三大探针运行期状态流转"]
    direction TB
    Start["容器进程启动"] --> Startup{{"startupProbe 启动探针<br/>未超阈值持续重试"}}
    Startup -- "超过 failureThreshold" --> Kill1["kubelet 重启容器<br/>保护慢启动不误杀"]

    Startup -- "首次成功（退出阶段）" --> Parallel["进入稳态运行期<br/>并行运行就绪与存活探针"]

    Parallel --> Ready{{"readinessProbe<br/>就绪探针"}}
    Ready -- "成功" --> AddEP["加入 Service Endpoints<br/>开始接收业务流量"]
    Ready -- "失败" --> DelEP["移出 Service Endpoints<br/>平滑摘流，不重启容器"]

    Parallel --> Live{{"livenessProbe<br/>存活探针"}}
    Live -- "成功" --> Keep["保持运行"]
    Live -- "连续失败超阈值" --> Kill2["kubelet 杀死并重启<br/>自愈死锁/假死进程"]
  end

  subgraph QoS["节点内存紧张驱逐优先级（由先到后）"]
    direction LR
    Q1["1. BestEffort<br/>无任何配额<br/>最先被驱逐"] --> Q2["2. Burstable<br/>limits > requests<br/>次优被驱逐"] --> Q3["3. Guaranteed<br/>requests == limits<br/>最后受保护"]
  end

  Probes ~~~ QoS
```

### 5.3 CPU Throttling 与 Memory OOMKilled 本质区别

- **CPU 是可压缩资源（Compressible）**：当容器瞬时算力触及 `limits.cpu` 时，容器**不会被杀掉**，而是由 Linux CFS 调度器按 100ms 周期强行限流（**CPU Throttling**）。比如一个 4 核宿主机上你把容器设为 `limits.cpu: 500m`（每 100ms 最多用 50ms CPU 时间），若一个多线程 Java/Go 服务在 10ms 内同时调动 5 个线程吃光了 50ms 配额，剩下 **90ms 整个容器所有线程都会被内核冻住等待下个周期**！这就是为什么生产中常出现“监控平均 CPU 才 20%，P99 延迟却飙升到数百毫秒”的现象。
  - **工程建议**：内存必须严格设置 `limits.memory` 且常设 `requests == limits` 防超卖 OOM；对于延迟敏感型高频核心服务，可以适当放大 `limits.cpu`（或结合集群成熟监控评估是否取消过紧的 CPU Limit），避免不合理的 CFS 限流毛刺。
- **Memory 是不可压缩资源（Incompressible）**：一旦容器实际占用内存（RSS + 匿名页 + tmpfs 等）触碰 `limits.memory`，Linux 内核 OOM Killer 会直接发出不可捕获的 `SIGKILL`，容器瞬间死亡，状态呈现 **`OOMKilled`（Exit Code 137 = 128 + 9）**。

### 5.4 JVM 容器内存调优避坑清单

1. **老版本 JDK 陷阱**：JDK 8u131 以前不识别 Cgroup 内存限额，会按宿主机物理内存（如 64GB）的 1/4 分配堆内存（16GB），结果容器限额只有 2GB，一跑就秒触发 `OOMKilled`。生产环境请使用 **JDK 11 / 17 / 21**（或至少 JDK 8u191+），它们默认开启 `-XX:+UseContainerSupport`。
2. **切勿把 `-Xmx` 设为等于 `limits.memory`**：容器内存总量 = **JVM Heap + Metaspace + DirectByteBuffer（Netty 堆外内存） + 线程栈（线程数 × `Xss`） + CodeCache + GC 原生结构 + OS 页缓存**。如果容器配了 `2Gi` 却把 `-Xmx` 设成 `2g`，哪怕堆内存才用 70%，加上 400MB 堆外与元空间也会立刻击穿 2Gi 被内核 OOM 强杀！
3. **黄金比例配方**：推荐直接用 **`-XX:MaxRAMPercentage=70.0` 到 `75.0`**（给堆外与 Native 预留 25%–30% 缓冲，若 Netty 堆外用量大则调低至 60% 并显式配置 `-XX:MaxDirectMemorySize`），且让 `InitialRAMPercentage == MaxRAMPercentage` 避免运行期动态扩堆带来的额外 GC 抖动。

---

## 六、随堂小测验

<QuizCard
  title="零停机滚动升级与 502 根因自测"
  question="某无状态 Deployment 配置了 maxUnavailable: 0 和 readinessProbe，但每次滚动发布期间，网关监控仍会偶发少量 502 Bad Gateway 错误。以下对根因的判断与修复方案最准确的是？"
  :options="[
    '必须把 maxSurge 调大到 100%，这样新 Pod 启动后就不会出现 502',
    '原因是终止 Pod 时 Endpoints 摘除与 kube-proxy/Ingress 规则同步是异步的，旧容器先收到 SIGTERM 立即关端口，导致在途和滞留请求打到已关闭端口；应增加 preStop（如 sleep 10）配合应用优雅停机并确保 terminationGracePeriodSeconds 足够大',
    '因为没有给该 Deployment 配置 StatefulSet 的 Headless Service 导致域名漂移',
    '将 livenessProbe 的 periodSeconds 缩短到 1 秒即可彻底消灭滚动发布期间的 502'
  ]"
  :answer="1"
  explanation="滚动发版偶发 502 的经典根因就是 EndpointSlice 异步传播慢于 kubelet 发送 SIGTERM。通过在 lifecycle.preStop 中延迟数秒等待全网规则摘流完毕，再让应用响应 SIGTERM 平滑处理完在途请求，并设置大于二者之和的 terminationGracePeriodSeconds，即可实现真正的零停机发布。"
/>

<QuizCard
  title="StatefulSet 与 JVM 容器内存排障自测"
  question="一个运行在 K8s 的 Java 服务容器 limits.memory 为 2Gi，JVM 启动参数配置了 -Xmx2048m。上线后虽然 JVM 监控显示堆内存最高仅使用 1.4Gi，Pod 却频繁因 Exit Code 137 (OOMKilled) 被重启。最可能的原因与正确调优方式是？"
  :options="[
    'Exit Code 137 说明容器触发了 CPU Throttling 限流，应调大 limits.cpu',
    '容器内存限额统计的是整个 Cgroup 内存（含 JVM 堆、Metaspace、线程栈、Netty 堆外 DirectMemory 与原生开销），堆设为 2048m 加上堆外轻松击穿 2Gi 被内核 OOM Killer 强杀；应改用 -XX:MaxRAMPercentage=70.0~75.0 为非堆内存预留足够空间',
    '因为 livenessProbe 超时触发了 Exit 137，调大 timeoutSeconds 即可解决',
    '应当删除所有 limits.memory 并将 QoS 降为 BestEffort 以避免内存限制'
  ]"
  :answer="1"
  explanation="Exit Code 137（128 + SIGKILL 9）在 K8s 中是典型的内核 OOMKilled 信号（CPU 超限只会限流不会杀进程，排除 A）。容器内存 Cgroup 计算整个进程树 RSS 与非堆开销，把 -Xmx 顶满 limits.memory 必然导致频繁 OOMKilled；生产中应预留 25%–30% 堆外缓冲（如 -XX:MaxRAMPercentage=72.0），并严禁裸奔删除 limits。"
/>
