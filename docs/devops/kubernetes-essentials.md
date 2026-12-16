# Kubernetes 核心对象与线上排障速查

Kubernetes 的强大在于**声明式期望状态管理（Declarative Reconciliation）**，但线上一旦出现 `Pending`、`CrashLoopBackOff` 或 `502 Bad Gateway`，如果不清楚核心对象之间的映射关系，排查就会像大海捞针。本篇帮你建立清晰的流量链路心智模型与 5 分钟定位决策树。

## 一、核心对象与流量入口关系

一条外部 HTTPS 请求抵达业务容器，依次经过以下标准链路：

1. **Ingress / Gateway**：七层 HTTP(S) 路由与 TLS 终结，按域名与路径把流量转发到对应 Service。
2. **Service**：稳定的四层虚拟 IP（ClusterIP）与集群内 DNS 名称，通过 `selector` 匹配后端健康的 Pod，并把活跃 IP 维护在 `EndpointSlice` 中。
3. **Deployment → ReplicaSet → Pod**：Deployment 管理版本迭代与滚动升级策略，控制 ReplicaSet 保持期望副本数；每个 Pod 是最小调度与网络共享单元。
4. **ConfigMap / Secret**：把配置项与密钥从镜像中剥离，以环境变量或文件卷形式注入 Pod。

## 二、线上 Pod 异常排障决策树

```mermaid
flowchart TD
  Start["发现 Pod 异常<br/>kubectl get pods -n ns"] --> Status{"观察 STATUS 状态"}
  Status -- "Pending" --> Pending["kubectl describe pod<br/>查看 Events"]
  Pending --> PendingCause["常见根因：<br/>资源不足 / PVC 未绑定<br/>污点 Taint / 亲和性不匹配"]

  Status -- "ImagePullBackOff" --> Img["检查镜像名、Tag、<br/>imagePullSecrets 与网络"]

  Status -- "CrashLoopBackOff" --> Crash["查看崩溃前日志：<br/>kubectl logs pod --previous"]
  Crash --> ExitCode{"检查 Exit Code"}
  ExitCode -- "137 (OOMKilled)" --> OOM["容器超内存上限<br/>调大 limits 或排查泄漏"]
  ExitCode -- "1 / 126 / 127" --> AppErr["应用配置缺失、依赖不通<br/>或启动命令权限错误"]

  Status -- "Running 但不通" --> Net["排查 Service 与探针：<br/>kubectl get endpoints"]
  Net --> NetCause["检查 readinessProbe 状态<br/>selector 与 targetPort 配置"]
```

## 三、三类探针（Probes）精准区分

线上很多“明明进程没死，服务却被反复重启或摘流”的故障都源自探针配置不当：

| 探针类型 | 核心作用 | 失败后的动作 | 适用场景 |
| --- | --- | --- | --- |
| **startupProbe（启动探针）** | 保护慢启动应用（如大型 Java 服务） | 超过阈值重启容器；**成功前会阻塞存活与就绪探针** | 启动耗时 30–120s 的服务，防止刚启动就被误杀 |
| **readinessProbe（就绪探针）** | 判断 Pod 是否能承接流量 | **从 Service Endpoints 摘除**，不重启容器 | 依赖初始化未完成、主动预热或优雅摘流期间 |
| **livenessProbe（存活探针）** | 判断进程是否陷入死锁/假死 | **杀死并重启容器** | 仅检测本进程自身健康；**切忌在 liveness 里级联检查数据库/Redis**，否则 DB 抖动会引发全集群 Pod 雪崩重启！ |

## 四、一线排障高频 `kubectl` 命令速查

```bash
# 1. 查看异常 Pod 概览及所在节点、IP
kubectl get pods -n prod -o wide

# 2. 查看事件流（按时间排序，定位调度/拉镜像/探针失败最快）
kubectl get events -n prod --sort-by='.lastTimestamp' | tail -n 30

# 3. 查看崩溃重启前的遗言日志（排查 CrashLoopBackOff 必杀技）
kubectl logs -n prod <pod-name> -c <container-name> --previous --tail=200

# 4. 验证 Service 是否成功关联到了 Pod IP（若为空说明 selector 或 readinessProbe 异常）
kubectl get endpoints -n prod <service-name>

# 5. 对无 shell 的精简镜像使用临时调试容器排查网络/DNS
kubectl debug -it <pod-name> -n prod --image=nicolaka/netshoot --target=<container-name>

# 6. 实时观测 Pod CPU / 内存水位
kubectl top pod -n prod --sort-by=memory
```

## 随堂小测验

<QuizCard
  title="Kubernetes 探针设计自测"
  question="生产环境中，一个 Spring Boot 服务依赖 MySQL 数据库。关于 livenessProbe（存活探针）和 readinessProbe（就绪探针）的设计，以下哪项最符合高可用最佳实践？"
  :options="[
    '在 livenessProbe 中检查 MySQL 连通性，一旦数据库闪断立刻重启所有业务 Pod',
    '只配置 livenessProbe，不需要配置 readinessProbe 和 startupProbe',
    'livenessProbe 仅检测应用自身进程活性（不强耦合外部 DB），将外部依赖就绪校验放在 readinessProbe，并为慢启动服务加 startupProbe',
    '把 livenessProbe 的 timeoutSeconds 设为 1 秒、failureThreshold 设为 1，以追求最快故障感知'
  ]"
  :answer="2"
  explanation="若 livenessProbe 强耦合外部数据库，数据库短暂抖动会导致所有业务 Pod 被 Kubelet 集体杀掉重启，恢复后又叠加冷启动风暴引发雪崩。livenessProbe 应只关注进程自身是否假死，而 readinessProbe 负责在依赖不可用时平滑摘流，startupProbe 保护慢启动过程。"
/>
