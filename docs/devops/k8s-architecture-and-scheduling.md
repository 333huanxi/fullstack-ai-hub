---
title: Kubernetes 控制面架构、etcd、调度器与声明式协调循环
description: 深度剖析 Kubernetes Control Plane 与 Worker Node 核心组件职责、kubectl apply 背后的 List-Watch 与 Informer 缓存机制、声明式 Reconcile 水平触发调谐循环、etcd Raft 法定人数与备份运维，以及 kube-scheduler 预选优选算法与生产级亲和性、污点、拓扑分布约束实战。
---

# Kubernetes 控制面架构、etcd、调度器与声明式协调循环

很多人刚接触 Kubernetes 时，会先背下 `kubectl apply -f deploy.yaml` 和十几个 YAML 字段；但一旦集群遇到 **Pod 卡死在 `Pending`、API Server 响应缓慢、etcd 磁盘抖动导致整集群失联、或同一服务的 3 个副本全挤在一台宿主机上导致宕机全挂** 时，仅靠背 YAML 根本无法根治问题。

真正掌握 Kubernetes 的分水岭，在于理解它的**内核运行哲学**：它不是一台“远程批量起容器的脚本引擎”，而是一套以 `etcd` 为唯一状态真相源、以 `kube-apiserver` 为总线、由无数自治控制器通过 **List-Watch 与声明式 Reconcile 调谐循环**持续把现实收敛到期望状态的分布式操作系统。

本文将沿「**控制面与节点组件全景 → List-Watch 与 Informer 缓存 → 声明式 Reconcile 原理 → etcd 强一致与运维红线 → kube-scheduler 调度算法与生产 YAML 实战**」主线，把 K8s 最核心的底层架构彻底讲透。

---

## 一、Control Plane 与 Worker Node 核心组件全景

Kubernetes 集群在逻辑上清晰划分为**控制面**（Control Plane）与**工作节点**（Worker Node）两层。控制面负责“大脑决策与全局状态存储”，工作节点负责“落地执行容器、维护网络与上报健康状态”。

### 1.1 控制面与节点组件职责对照

| 所属平面 | 核心组件 | 核心职责 | 关键工程特征 |
| --- | --- | --- | --- |
| **Control Plane** | **`kube-apiserver`** | 集群唯一 HTTP/REST 入口，负责认证、鉴权、准入控制、对象校验、版本转换与访问 `etcd` | **无状态**，可多副本水平扩展（前端挂负载均衡）；集群中**唯一直接读写 `etcd` 的组件** |
| **Control Plane** | **`etcd`** | 分布式强一致键值存储，持久化集群全部声明对象、状态与配置 | 基于 **Raft 共识算法**，对磁盘 `fsync` 延迟与网络 RTT 极其敏感 |
| **Control Plane** | **`kube-scheduler`** | 监听未绑定节点（`spec.nodeName == ""`）的 Pod，经预选过滤与优选打分为其挑选最佳节点 | 通过 **Leader Election** 实现多副本主备高可用；只负责写入绑定结果，不负责拉起容器 |
| **Control Plane** | **`kube-controller-manager`** | 聚合数十个内置控制器（Deployment、ReplicaSet、Node、EndpointSlice、Job 等），持续纠偏 | 同样采用主备选主；每个控制器独立运行 Reconcile 循环，互不强耦合 |
| **Control Plane** | **`cloud-controller-manager`** | 对接公有云或私有云基础设施 API（创建 LoadBalancer、挂载云盘、同步节点生命周期） | 云厂商解耦扩展点；纯裸金属自建集群可不启用 |
| **Worker Node** | **`kubelet`** | 每个工作节点的“大管家”，监听分配到本节点的 Pod，驱动容器运行时管理生命周期并执行探针 | 通过 **CRI（Container Runtime Interface）** 调用 `containerd`，通过 **CSI** 挂载卷，通过 **CNI** 配网络 |
| **Worker Node** | **`kube-proxy`** | 监听 Service 与 EndpointSlice 变化，在节点内核维护流量转发与四层负载均衡规则 | 支持 `iptables`、`IPVS` 模式；在 Cilium eBPF 方案中可被完全替代 |
| **Worker Node** | **容器运行时（`containerd` / `CRI-O`）** | 负责镜像拉取、解压与通过 `runc` 创建 Linux Namespace / Cgroup 隔离容器进程 | 自 K8s 1.24 起已移除 `dockershim`，生产标准运行时为 `containerd` 或 `CRI-O` |

### 1.2 图解：控制面与工作节点 List-Watch 交互全景

集群内部各组件之间**并不存在网状 RPC 互相调用**，而是全部以 `kube-apiserver` 为中心，通过松耦合的 List-Watch 异步协作：

```mermaid
flowchart TD
  Client["kubectl / CI / Operator<br/>提交声明式 YAML"] -->|HTTPS REST| CP

  subgraph CP["Control Plane 控制面（所有组件收口至 API Server）"]
    API["kube-apiserver<br/>认证 / 鉴权 / 准入<br/>唯一读写入口"]
    ETCD[("etcd 集群<br/>Raft 唯一真相源")]
    CM["controller-manager<br/>Deployment / RS / Node<br/>声明式调谐控制器"]
    SCH["kube-scheduler<br/>Filtering 预选<br/>Scoring 优选绑定"]
    API -->|gRPC 读写| ETCD
    API -->|List-Watch| CM
    API -->|Watch + Bind| SCH
  end

  subgraph Node["Worker Node 工作节点（每台宿主机运行）"]
    Kubelet["kubelet<br/>Watch 本节点 Pod<br/>与探针执行"]
    KProxy["kube-proxy<br/>Watch Service 与<br/>EndpointSlice"]
    CRI["containerd (CRI)<br/>Pause 沙箱与业务容器"]
    Plugins["CNI 网络与 CSI 存储<br/>分配 Pod IP 与挂卷"]
    Kubelet -->|CRI gRPC| CRI
    Kubelet -->|CNI / CSI| Plugins
    KProxy --> NetRule["IPVS / iptables / eBPF<br/>四层负载均衡转发"]
  end

  CP -->|"List-Watch 增量订阅与状态回写（均经 API Server）"| Node
```

::: tip 为什么设计成“所有组件只连 API Server，严禁直连 etcd”？
如果 `scheduler`、`kubelet` 和各类 Operator 都直接读写 `etcd`，集群就会彻底失去统一的安全防线与数据契约。收口到 `kube-apiserver` 带来四大收益：
1. **统一权限与审计**：所有读写都经过 AuthN、RBAC 与审计日志；
2. **数据合法性保障**：OpenAPI Schema 校验、默认值填充与准入 Webhook 统一拦截非法对象；
3. **版本解耦**：`etcd` 存储单一内部版本，API Server 透明提供 `v1`、`apps/v1` 等多版本 API 兼容；
4. **Watch 缓存卸载压力**：API Server 内存维护 `WatchCache` 环形缓冲，大量客户端 Watch 变更直接从内存扇出，不会击穿 `etcd`。
:::

---

## 二、`kubectl apply` 背后的 List-Watch、Informer 与乐观锁

在大规模集群（例如 1,000 个节点、数万个 Pod）中，如果每个控制器和 `kubelet` 都每隔 1 秒轮询（Polling）全量拉取 `GET /api/v1/pods`，API Server 与 `etcd` 会在几秒内被序列化和带宽彻底打垮。Kubernetes 用一套精巧的 **List-Watch + Informer 本地缓存 + `resourceVersion` 乐观锁**机制解决了高并发一致性难题。

### 2.1 List-Watch 协议与 `resourceVersion`

每次控制器或 `kubelet` 启动同步资源时，都会严格执行两步：
1. **List（全量快照）**：发起一次全量列表查询，拿到当前所有对象以及一个全局单调递增的逻辑版本号 **`resourceVersion`**（底层直接映射 `etcd` 的 MVCC `ModRevision`）；
2. **Watch（增量长连接）**：携带上一步拿到的 `resourceVersion` 建立 HTTP Chunked / HTTP/2 长连接（`GET /api/v1/pods?watch=true&resourceVersion=84920`），此后 `etcd` 每发生一次 `ADDED`、`MODIFIED`、`DELETED` 事件，API Server 都会实时推送增量变更，避免高频轮询。

如果长连接因网络抖动断开，客户端只需带着本地已处理的最新 `resourceVersion` 重新发起 Watch 即可无缝续传；若断开太久导致该版本已被 `etcd` 压缩清理，API Server 返回 **`410 Gone`**，客户端自动降级重新执行一次全量 List + Watch（Relist）。

### 2.2 Informer 本地缓存如何保护 API Server

在 K8s 客户端库（`client-go`）中，控制器几乎从不直接对 API Server 发起单点 `Get` 查询，而是复用 **SharedInformer** 机制：
- **Reflector**：负责执行 List-Watch，把收到的变更事件写入内存队列 `DeltaFIFO`；
- **DeltaFIFO**：按对象 Key 合并连续变更，保证消费不丢事件；
- **Indexer（本地只读内存缓存）**：按命名空间、标签等索引将对象缓存在本地内存，业务代码读对象时走微秒级内存查询，零网络开销；
- **WorkQueue（限速重试队列）**：收到事件后，回调**只把对象的 `namespace/name` Key 入队**，而不在回调里直接做耗时操作；Worker 协程取出 Key 后，从本地 Indexer 读取**此刻最新对象**执行调谐，失败则按指数退避重新入队。

### 2.3 基于 `resourceVersion` 的乐观并发控制（OCC）

当两个控制器同时修改同一个对象的 `spec` 或 `status` 时，Kubernetes 不使用分布式悲观锁，而是采用**乐观锁（Optimistic Concurrency Control）**：
- 读取对象时，其 `metadata.resourceVersion` 为 `"1024"`；
- 提交 `PUT` 更新时必须原样带回 `"1024"`；
- 若此时另一方已先一步把版本改成了 `"1025"`，`etcd` 事务比对失败，API Server 立刻拒绝本次写入并返回 **`409 Conflict`**；
- 控制器捕获 `409 Conflict` 后重新从缓存拉取最新版本、重新计算变更并重试，确保不会静默覆盖他人写入。

### 2.4 图解：从 `kubectl apply` 到容器运行完整时序

当你执行 `kubectl apply -f deployment.yaml` 创建一个 Deployment 时，幕后至少经过 **4 次异步接力写入**，全程没有任何组件直接通知下一个组件：

```mermaid
sequenceDiagram
  autonumber
  participant User as kubectl
  participant API as kube-apiserver<br/>& etcd
  participant CM as Controller<br/>Manager
  participant SCH as kube-scheduler
  participant Kubelet as 目标节点<br/>kubelet

  User->>API: POST/PATCH Deployment (YAML)
  API->>API: 校验通过并持久化至 etcd (RV=101)
  API-->>User: 200 OK（立刻返回，不等容器起完）

  API-->>CM: Watch 推送 Deployment 变更
  CM->>API: 创建 ReplicaSet 与未调度 Pod<br/>（写 etcd，Status: Pending）

  API-->>SCH: Watch 推送未调度 Pod
  SCH->>SCH: Filtering 预选 +<br/>Scoring 优选出 Node-B
  SCH->>API: 提交 Binding 写入 etcd<br/>（spec.nodeName = Node-B）

  API-->>Kubelet: Watch 发现本节点新 Pod
  Kubelet->>Kubelet: 调 CNI 配 IP、CSI 挂卷<br/>containerd 拉镜像启容器
  Kubelet->>API: Patch Pod.status = Running & Ready<br/>（持久化最新状态至 etcd）
```

---

## 三、声明式 API 与 Reconcile 调谐循环

Kubernetes 之所以能实现强大的“自愈（Self-Healing）”能力，根本原因在于它摒弃了传统脚本的**命令式**（Imperative）思维，全面拥抱**声明式**（Declarative）与**水平触发**（Level-Triggered）控制循环。

### 3.1 命令式 vs 声明式，边沿触发 vs 水平触发

| 维度 | 命令式 / 边沿触发（Edge-Triggered） | 声明式 / 水平触发（Level-Triggered） |
| --- | --- | --- |
| **表达方式** | 告诉系统**怎么做**（如“在机器 A 启 1 个容器、把 IP 加进 Nginx 配置”） | 只声明**最终期望状态（Desired State）**（如 `replicas: 3`） |
| **触发依据** | 严格依赖**单次事件本身**（“收到第 3 条扩容消息才加 1 个副本”） | 仅把事件当“唤醒闹钟”，核心逻辑永远对比**当前完整状态 vs 期望状态** |
| **网络丢消息或控制器重启** | 丢掉一条事件就造成状态永久漂移，极难手工对齐 | 重启后全量 List 一次即可重新计算差值，自动修复一切漂移 |
| **典型示例** | 早期自动化运维脚本、消息队列无幂等消费者 | K8s Deployment、ReplicaSet、StatefulSet、各类 Operator |

### 3.2 Reconcile 循环的核心伪代码与幂等铁律

几乎所有内置控制器与自定义 Operator 的核心逻辑都遵循同一套极简而强大的调谐范式：

```go
// 伪代码：标准水平触发 Reconcile 调谐循环（以 ReplicaSet 为例）
func (r *ReplicaSetReconciler) Reconcile(ctx context.Context, key string) error {
    // 1. 从本地 Informer 缓存读取最新 Desired State（不依赖旧事件载荷）
    rs, err := r.rsLister.Get(key)
    if apierrors.IsNotFound(err) {
        return nil // 对象已删除，GC 负责级联清理子资源
    }

    // 2. 读取当前实际存活的受控 Pod 列表（Current State）
    activePods := r.listOwnedActivePods(rs)
    diff := int(*rs.Spec.Replicas) - len(activePods)

    // 3. 计算差值并执行幂等纠偏（Diff -> Action）
    if diff > 0 {
        return r.createPods(ctx, rs, diff)      // 副本不足 -> 补建
    } else if diff < 0 {
        return r.deleteExcessPods(ctx, activePods, -diff) // 副本过多 -> 裁剪
    }

    // 4. 更新 Status 子资源，反映最新观测事实
    return r.updateStatus(ctx, rs, len(activePods))
}
```

::: warning 编写控制器或理解自愈时的两条铁律
1. **调谐逻辑必须严格幂等（Idempotent）**：由于网络超时重试或定期全量 Resync，同一个 Key 可能被连续 Reconcile 多次。执行 1 次和执行 10 次必须收敛到完全一致的结果，不能产生重复副作用。
2. **`Spec` 与 `Status` 严格分离**：用户与上级控制器只写 `Spec`（表达意图），底层控制器与 `kubelet` 只写 `Status`（汇报客观事实）；两者在 API Server 中甚至拆分为独立子资源（`/status`）与独立 RBAC 权限，防止状态回写误覆盖用户配置。
:::

---

## 四、`etcd` 在 K8s 中的核心地位与运维红线

如果说 `kube-apiserver` 是无状态的交通枢纽，那么 **`etcd` 就是整个集群唯一不能丢数据的心脏**。一旦 `etcd` 失去法定人数（Quorum），虽然工作节点上已经跑起来的业务容器短期内仍能继续对外提供服务，但整个集群会陷入“植物人”状态——无法创建/重建 Pod、无法滚动发布、无法扩缩容、无法故障迁移。

### 4.1 Raft 法定人数（Quorum）与奇数节点铁律

`etcd` 使用 Raft 共识协议，任何一次写请求都必须同步落盘到**超过半数节点**（Quorum = `⌊N/2⌋ + 1`）才算提交成功。

| 集群节点数 `N` | 法定人数 Quorum | 最大容忍故障节点数 | 生产选型建议 |
| --- | --- | --- | --- |
| **1** | 1 | **0** | 仅限本地开发 / 测试环境，任意单点故障即不可用 |
| **2** | 2 | **0** | **绝对反模式**：故障概率翻倍，容错能力仍为 0 |
| **3** | 2 | **1** | **中小及绝大多数生产集群标准配置**（容忍单机/单可用区宕机） |
| **4** | 3 | **1** | **不推荐**：多花 1 台机器成本，容错数与 3 节点完全相同，且写延迟增加 |
| **5** | 3 | **2** | **高核心大规模生产集群标准配置**（升级维护 1 台期间仍可容忍再坏 1 台） |
| **7** | 4 | **3** | 极少需要；节点过多会显著放大 Raft 日志复制与选举网络开销 |

### 4.2 磁盘 `fsync` 延迟敏感度与空间配额

生产 `etcd` 最常见的雪崩原因**不是 CPU 满载，而是磁盘 I/O 抖动**：
- Raft 每次写入与心跳持久化都必须调用 `fdatasync`/`fsync` 将 WAL（Write-Ahead Log）强刷到物理磁盘；
- 官方建议 `etcd` 数据目录必须独占低延迟 **NVMe / 企业级 SSD**，保证 **`wal_fsync_duration_seconds` P99 < 10ms**；如果与业务容器日志、数据库或高吞吐镜像拉取共用一块机械盘或低配云盘，一旦 I/O 飙升，Leader 无法及时发出心跳，就会触发频繁重新选主（Leader Election Storm），导致 `kube-apiserver` 大量报 `etcdserver: request timed out`。
- **空间配额与碎片整理**：`etcd` 默认存储配额仅 **2 GB**（生产常按需调至 `--quota-backend-bytes=8589934592` 即 8 GB）。MVCC 每次更新都保留历史版本，虽然 K8s 控制面会定期自动 Compact（压缩），但已删除页仍占磁盘空间；若触发 `mvcc: database space exceeded` 只读告警，需先执行历史压缩（Compact）、碎片整理（Defrag）再解除告警（`alarm disarm`）。

### 4.3 `etcd` 生产快照备份与健康巡检命令

生产集群务必通过定时任务（如每日/每小时）对 `etcd` 执行热快照并异地归档：

```bash
# 1. 检查 etcd 集群成员健康与 Leader / DB 大小状态
ETCDCTL_API=3 etcdctl \
  --endpoints=https://10.0.1.11:2379,https://10.0.1.12:2379,https://10.0.1.13:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key \
  endpoint status --write-out=table

# 2. 创建一致性热快照（单节点执行即可，不阻塞集群读写）
ETCDCTL_API=3 etcdctl \
  --endpoints=https://10.0.1.11:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key \
  snapshot save /var/backups/etcd/snapshot-$(date +%Y%m%d-%H%M).db

# 3. 校验快照文件完整性（确认 Hash、Revision 与 Total Keys 正常）
etcdutl snapshot status /var/backups/etcd/snapshot-20261225-0200.db --write-out=table

# 4. 灾难恢复时将快照还原到新数据目录（需在各 etcd 节点分别执行并指定初始集群拓扑）
etcdutl snapshot restore /var/backups/etcd/snapshot-20261225-0200.db \
  --data-dir=/var/lib/etcd-restored \
  --name=etcd-1 \
  --initial-cluster=etcd-1=https://10.0.1.11:2380,etcd-2=https://10.0.1.12:2380,etcd-3=https://10.0.1.13:2380 \
  --initial-advertise-peer-urls=https://10.0.1.11:2380
```

::: warning 灾难恢复的两个关键提醒
1. **光备份 `etcd` 快照还不够**：同时要异地备份 `/etc/kubernetes/pki/` 下的集群 CA 证书与密钥（以及 `EncryptionConfiguration` 静态加密密钥），否则即使恢复了 `etcd`，节点证书体系也无法互信。
2. **定期在隔离环境做恢复演练**：未经恢复演练验证的备份等于没有备份。
:::

---

## 五、`kube-scheduler` 调度算法与生产级策略实战

当一个新 Pod 被创建且 `spec.nodeName` 为空时，`kube-scheduler` 会将其拉入调度流水线，核心经历**两阶段决策**（Filtering + Scoring）再执行 Binding：

1. **Filtering（预选过滤阶段）**：对所有节点跑一遍“一票否决”硬门槛插件，淘汰不符合条件的节点：
   - `NodeUnschedulable`：节点是否被 `kubectl cordon` 标记为不可调度；
   - `NodeResourcesFit`：节点剩余可分配 CPU / 内存 / 临时存储是否满足 Pod `requests`；
   - `TaintToleration`：节点存在 `NoSchedule` / `NoExecute` 污点时，Pod 是否具备匹配容忍；
   - `NodeAffinity` / `PodAffinity` / `PodTopologySpread`（硬约束）：节点标签与拓扑分布硬规则；
   - `VolumeBinding`：所挂载持久化卷（如云盘可用区）是否与节点拓扑兼容。
   > 若 Filtering 后候选节点数为 **0**，Pod 会停留在 `Pending` 状态，并在 `kubectl describe pod` 的 Events 中清晰打印每台节点被淘汰的原因（`FailedScheduling`）。
2. **Scoring（优选打分阶段）**：对通过预选的节点按多项权重指标分别打分（0–100 分），汇总加权总分选出冠军节点（同分则随机打散避免热点）：
   - `NodeResourcesBalancedAllocation` / `LeastAllocated`：优先选择剩余资源更充裕、CPU 与内存比例更均衡的节点；
   - `ImageLocality`：如果某节点本地已经缓存了该 Pod 所需的大体积镜像，给予额外加分以加快启动；
   - `InterPodAffinity` / `PodTopologySpread`（软约束）：优先把同服务副本打散到不同主机或可用区。

### 5.1 生产级调度策略对比选型

| 策略机制 | 作用对象与方向 | 硬约束 / 软约束 | 典型生产场景 |
| --- | --- | --- | --- |
| **`nodeSelector`** | Pod 主动选节点（仅支持等值匹配） | 仅硬约束 | 极简场景，如 `disktype: nvme` |
| **`nodeAffinity`** | Pod 主动选节点（支持 `In`/`NotIn`/`Gt`/`Exists` 等表达式） | 硬（`required`）+ 软（`preferred`） | 优先跑在计算型节点，或强制限定在指定业务池 |
| **`podAntiAffinity`** | Pod 排斥同标签其他 Pod | 硬 + 软 | **高可用核心服务防单点**：避免多副本挤在同一宿主机或同一可用区 |
| **`Taints & Tolerations`** | **节点主动排斥**不匹配的 Pod | `NoSchedule` / `PreferNoSchedule` / `NoExecute` | **GPU 节点 / 中间件专用节点隔离**，防止普通业务 Pod 误占昂贵算力 |
| **`topologySpreadConstraints`** | 控制同组 Pod 在各拓扑域（节点/AZ）的数量差值 | `DoNotSchedule`（硬）/ `ScheduleAnyway`（软） | **现代首选**：比 `podAntiAffinity` 更灵活地实现多副本在跨可用区、跨节点间的精确均匀分布 |

### 5.2 生产实战 YAML 1：亲和性、反亲和性与拓扑均匀分布

下面是一份典型核心无状态微服务（如订单接口）的生产调度配置：既限定运行在通用业务节点池，又强制跨可用区均匀分布，并尽量避免同宿主机部署两个副本。

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: order-api
  namespace: prod
spec:
  replicas: 6
  selector:
    matchLabels:
      app: order-api
  template:
    metadata:
      labels:
        app: order-api
    spec:
      affinity:
        # 1. 节点亲和性：硬性要求落在业务工作池，软性优先选 NVMe 机型
        nodeAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
            nodeSelectorTerms:
              - matchExpressions:
                  - key: node-pool
                    operator: In
                    values:
                      - app-general
          preferredDuringSchedulingIgnoredDuringExecution:
            - weight: 80
              preference:
                matchExpressions:
                  - key: storage-tier
                    operator: In
                    values:
                      - nvme

        # 2. Pod 软反亲和：尽量把同服务副本打散到不同物理宿主机（权重 100）
        podAntiAffinity:
          preferredDuringSchedulingIgnoredDuringExecution:
            - weight: 100
              podAffinityTerm:
                topologyKey: kubernetes.io/hostname
                labelSelector:
                  matchLabels:
                    app: order-api

      # 3. 现代拓扑均匀分布约束：跨可用区副本数差值不超过 1（硬约束），跨节点尽量均匀（软约束）
      topologySpreadConstraints:
        - maxSkew: 1
          topologyKey: topology.kubernetes.io/zone
          whenUnsatisfiable: DoNotSchedule
          labelSelector:
            matchLabels:
              app: order-api
        - maxSkew: 1
          topologyKey: kubernetes.io/hostname
          whenUnsatisfiable: ScheduleAnyway
          labelSelector:
            matchLabels:
              app: order-api

      containers:
        - name: order-api
          image: registry.example.com/apps/order-api:2.4.1
          resources:
            requests:
              cpu: "500m"
              memory: "1Gi"
            limits:
              cpu: "1000m"
              memory: "1Gi"
```

::: warning `podAntiAffinity` 硬约束的经典踩坑
如果你把 `podAntiAffinity` 按 `kubernetes.io/hostname` 设为硬约束（`required`），当集群只有 3 台业务节点、而你在滚动更新或扩容到 4 个副本时，第 4 个 Pod 会立刻卡死在 `Pending`！对于跨节点打散，通常优先使用**软反亲和**或 **`topologySpreadConstraints`（`maxSkew: 1`）**——后者在 3 节点 6 副本场景下会优雅地按 `2 + 2 + 2` 均匀铺开，而不会像硬反亲和那样把每个节点锁死在最多 1 个副本。
:::

### 5.3 生产实战 YAML 2：污点（Taints）与容忍（Tolerations）隔离专用 GPU 节点

假设集群接入了昂贵的 GPU 节点，目标要求：**普通 Web 服务绝不能调度上来，只有显式声明容忍的 AI 推理服务才能落到 GPU 节点**。

第一步：为 GPU 节点同时打上标签（Label）和污点（Taint）：

```bash
# 1. 打标签：方便推理服务用 nodeAffinity 主动选中 GPU 节点
kubectl label nodes gpu-node-01 accelerator=nvidia-a100

# 2. 打污点：排斥一切未声明对应 Toleration 的普通 Pod
kubectl taint nodes gpu-node-01 workload-type=gpu:NoSchedule
```

第二步：推理服务 Pod **同时配置 `tolerations`（获得准入通行证）+ `nodeAffinity`（确保一定落到 GPU 节点，而不是漂去普通 CPU 节点）**：

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: llm-inference
  namespace: ai-serving
spec:
  replicas: 2
  selector:
    matchLabels:
      app: llm-inference
  template:
    metadata:
      labels:
        app: llm-inference
    spec:
      # 通行证：容忍 GPU 专用污点；同时定制节点失联时的驱逐宽限期
      tolerations:
        - key: "workload-type"
          operator: "Equal"
          value: "gpu"
          effect: "NoSchedule"
        - key: "node.kubernetes.io/unreachable"
          operator: "Exists"
          effect: "NoExecute"
          tolerationSeconds: 60

      # 主动吸引：只允许调度到带 nvidia-a100 标签的节点
      affinity:
        nodeAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
            nodeSelectorTerms:
              - matchExpressions:
                  - key: accelerator
                    operator: In
                    values:
                      - nvidia-a100

      containers:
        - name: inference
          image: registry.example.com/ai/vllm-server:0.6.3
          resources:
            limits:
              nvidia.com/gpu: "1"
              memory: "24Gi"
```

::: tip 区分污点的三种 `effect` 与“污点 ≠ 强制落点”
- **`NoSchedule`**：新 Pod 无容忍不调度上来；节点上已在运行的旧 Pod **不会被驱逐**。
- **`PreferNoSchedule`**：尽量不调度，实在没别的地方可去时仍会勉强放入。
- **`NoExecute`**：不仅阻止新 Pod，还会立刻驱逐节点上已在运行且无容忍的存量 Pod（节点故障 `node.kubernetes.io/not-ready` 触发的自动迁移正是利用 `NoExecute` + 默认 300s `tolerationSeconds` 实现的）。
- **常见误区**：只配 `tolerations` 只是拿到“允许进入 GPU 节点的入场券”，并不代表“只能去 GPU 节点”；必须配合 `nodeAffinity` 或 `nodeSelector` 才能确保推理服务严格落在 GPU 节点上。
:::

---

## 六、随堂小测验

<QuizCard
  title="List-Watch、乐观锁与 Reconcile 原理自测"
  question="在 Kubernetes 大规模集群中，为什么控制器（Controller）普遍使用 SharedInformer（List-Watch + 本地缓存）和水平触发（Level-Triggered）Reconcile，而不是每秒轮询 API Server 或直连 etcd？"
  :options="[
    '因为 etcd 不支持并发读取，每秒只能处理 10 个查询请求',
    '所有组件收口到 API Server 统一做鉴权与校验，通过 List-Watch 增量推送与本地 Indexer 缓存大幅降低 API Server 压力；水平触发每次对比期望状态与当前完整状态，即使丢事件或控制器重启也能幂等自愈',
    '因为 kubectl apply 只有在所有容器完全 Running 后才会返回，必须靠 Informer 阻塞等待',
    '因为 resourceVersion 相当于全局悲观分布式锁，可以锁定整个命名空间防止并发写入'
  ]"
  :answer="1"
  explanation="kubectl apply 在对象写入 etcd 后即立刻返回（排除 C）；resourceVersion 实现的是乐观并发控制（冲突返回 409 Conflict）而非悲观锁（排除 D）。统一经由 API Server + Informer 本地缓存与 List-Watch 既保护了控制面与 etcd，又配合水平触发 Reconcile 实现了强容错与自愈能力。"
/>

<QuizCard
  title="etcd 法定人数与 GPU 节点调度自测"
  question="某生产集群准备部署高可用 etcd，同时希望将一批 GPU 节点专供 AI 推理服务独占（普通微服务禁止调度上去，且 AI 推理服务必须落到 GPU 节点）。以下方案最合理的是？"
  :options="[
    '部署 4 个 etcd 节点以获得比 3 节点更高的容错数；仅给 AI 服务配 Toleration 即可保证它一定落到 GPU 节点',
    '部署 3 或 5 个奇数节点 etcd（独占低延迟 SSD 并定期热快照备份）；给 GPU 节点同时打 Taint（NoSchedule）和 Label，为 AI 推理服务同时配置匹配的 Toleration 与 required nodeAffinity',
    '部署 2 个 etcd 节点节省成本；给普通服务全部手写 nodeSelector 避开 GPU 节点',
    '给所有普通服务加上 hard podAntiAffinity，并把 GPU 节点设为 PreferNoSchedule'
  ]"
  :answer="1"
  explanation="etcd 法定人数为 ⌊N/2⌋ + 1，2 节点容错为 0，4 节点容错仍只有 1（与 3 节点相同却增加写延迟），生产应选 3 或 5 个奇数节点并保障 SSD 低 fsync 延迟。隔离专用节点时，Taint 负责把无关 Pod 拒之门外，Toleration 仅授予准入资格，还必须叠加 nodeAffinity 才能确保目标 Pod 准确落在 GPU 节点上。"
/>
