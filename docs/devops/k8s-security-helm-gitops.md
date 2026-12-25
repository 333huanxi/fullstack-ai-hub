---
title: Kubernetes 安全体系（RBAC、Pod 安全）与 Helm / Kustomize 多环境交付
description: 深度拆解 kube-apiserver 认证、RBAC 最小权限鉴权与准入控制三道安全门、Pod SecurityContext 加固与 Pod Security Standards 三级基线、Helm 3 与 Kustomize 多环境编排选型实战及离线打包交付，以及 Argo CD GitOps Pull 模式持续交付闭环。
---

# Kubernetes 安全体系（RBAC、Pod 安全）与 Helm / Kustomize 多环境交付

当团队开始把核心业务部署到多套集群（开发、预发、生产、甚至离线私有化交付环境）时，两个棘手问题立刻浮出水面：
1. **安全与权限边界失控**：为了图省事，给 CI 流水线、排障同学甚至业务容器都绑了 `cluster-admin`，容器一律默认 `root` 裸奔——一旦某个业务接口暴露 RCE 漏洞，攻击者拿到容器内自动挂载的 Token 就能秒级接管整个集群！
2. **YAML 拷贝地狱与发布漂移**：几十个微服务的 `Deployment`/`Service`/`Ingress` 在 dev/staging/prod 三套环境里复制粘贴出上百份 YAML，改一个公共探针要手改 30 处；有人在生产集群里偷偷跑了 `kubectl edit`，下次发版又被无情覆盖回旧配置。

本篇聚焦生产集群的两大工程支柱：**纵深安全体系（API Server 三道门、RBAC 最小权限与 Pod 运行时加固）** 与 **标准化多环境交付（Helm 3、Kustomize 与 GitOps）**。

---

## 一、API Server 请求安全三道门

每一条发往 `kube-apiserver` 的操作请求（无论是研发敲的 `kubectl`、CI 流水线、还是 Pod 内进程调 K8s API），在落地写入 `etcd` 之前，都必须依次闯过**三道严格安检门**，任意一道拒绝即立刻中断返回 `401` 或 `403`：

1. **第一道门：Authentication（认证 — “你是谁？”）**
   - **X.509 客户端证书**：由集群 CA 签发，证书 `CN` 为用户名、`O` 为用户组（`kubectl` 管理员常用）；
   - **OIDC / Webhook Bearer Token**：企业生产推荐对接统一身份平台（OIDC/LDAP/SSO），实现员工离职自动回收集群权限；
   - **ServiceAccount Bound Token**：面向集群内工作负载的身份凭据。现代 K8s 通过 `TokenRequest` API 为 Pod 签发**带自动轮换、有过期时间且绑定目标受众（Audience）的短期 JWT**，取代了早期永不过期的 Secret Token。
2. **第二道门：Authorization（鉴权 — “你能干什么？”）**
   - 生产标准为 **RBAC（Role-Based Access Control）**，遵循“**默认全部拒绝，仅显式累加放行**”原则（没有 Deny 规则）。
3. **第三道门：Admission Control（准入控制 — “这份对象合不合规？”）**
   - **Mutating Admission（变更准入）**：可自动改写对象，例如注入 Istio/日志 Sidecar、补充默认 `LimitRange` 资源配额；
   - **Object Schema Validation**：校验 YAML 字段类型与必填项；
   - **Validating Admission（校验准入）**：只做合规审判不改写对象，例如内置的 **Pod Security Admission（PSA）** 拦截特权容器，以及 **OPA Gatekeeper / Kyverno** 强制拦截 `:latest` 镜像或未标 Owner 标签的资源。

### 图解：API Server 三道安全门与准入控制流水线

```mermaid
flowchart TD
  Req["HTTPS API 请求<br/>kubectl / CI / Pod ServiceAccount"] --> AuthN{{"第 1 道门 · Authentication<br/>X.509 / OIDC / SA Bound Token"}}
  AuthN -- "身份无效" --> E401["401 Unauthorized<br/>直接拒绝"]
  AuthN -- "识别 User/Group/SA" --> AuthZ{{"第 2 道门 · Authorization<br/>RBAC Role / ClusterRole 匹配"}}
  AuthZ -- "无匹配放行规则" --> E403["403 Forbidden<br/>权限不足"]
  AuthZ -- "鉴权通过" --> Mutate["第 3 道门 A · Mutating Admission<br/>自动注入默认配额 / Sidecar + Schema 校验"]
  Mutate --> Validate{{"第 3 道门 B · Validating Admission<br/>Pod Security / Kyverno / OPA"}}
  Validate -- "违反安全基线" --> E403B["403 Forbidden<br/>拦截特权或违规配置"]
  Validate -- "全部合规" --> ETCD[("持久化写入 etcd")]
```

---

## 二、RBAC 最小权限实战

### 2.1 RBAC 四大对象精准区分

| 对象类型 | 作用域 | 核心作用 | 高频组合规律 |
| --- | --- | --- | --- |
| **`Role`** | **单 Namespace** | 定义某个命名空间内对哪些 API 资源拥有哪些动作（`verbs`） | 仅适用于单一命名空间权限 |
| **`ClusterRole`** | **全集群（也可作复用模板）** | 定义集群级资源（`nodes`、`pv`）权限，或定义一套通用命名空间权限模板 | 搭配 `RoleBinding` 可在多个命名空间复用同一套只读模板！ |
| **`RoleBinding`** | **单 Namespace** | 把 `Role` 或 `ClusterRole` 授予某个主体，**权限严格锁定在本命名空间内** | 研发/运维多租户隔离首选 |
| **`ClusterRoleBinding`** | **全集群生效** | 把 `ClusterRole` 授予某个主体，使其在**全集群所有命名空间**生效 | 极高危，严格控制审批（严禁随意绑 `cluster-admin`） |

### 2.2 生产实战 YAML：只读排障账号（零越权、禁读 Secret、禁 `exec`）

业务研发或值班同学排查线上故障时，通常只需查看 `prod` 命名空间里的 Pod 状态、容器日志与事件，**绝不需要读取 `Secret` 密码，也不应拥有 `pods/exec` 进入生产容器改文件的权限**：

```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: ops-readonly
  namespace: prod
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: prod-pod-log-reader
  namespace: prod
rules:
  # 仅允许只读查看 Pod、Pod 日志、Events 与 Deployment 状态
  - apiGroups: [""]
    resources: ["pods", "pods/log", "events", "services", "endpoints"]
    verbs: ["get", "list", "watch"]
  - apiGroups: ["apps"]
    resources: ["deployments", "replicasets", "statefulsets"]
    verbs: ["get", "list", "watch"]
  # 注意：刻意不包含 secrets 与 pods/exec！
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: bind-ops-readonly
  namespace: prod
subjects:
  - kind: ServiceAccount
    name: ops-readonly
    namespace: prod
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: prod-pod-log-reader
```

### 2.3 用 `kubectl auth can-i` 实测权限边界

RBAC 写完不能“凭感觉生效”，务必用 `kubectl auth can-i --as=...` 逐项验证正反用例：

```bash
# 1. 验证预期允许的操作：查看 prod 命名空间的 Pod 与日志 -> 应返回 yes
kubectl auth can-i get pods -n prod --as=system:serviceaccount:prod:ops-readonly
kubectl auth can-i get pods/log -n prod --as=system:serviceaccount:prod:ops-readonly

# 2. 验证预期拒绝的高危操作：读 Secret、exec 进容器、删 Pod、跨命名空间读 -> 均应返回 no
kubectl auth can-i get secrets -n prod --as=system:serviceaccount:prod:ops-readonly
kubectl auth can-i create pods/exec -n prod --as=system:serviceaccount:prod:ops-readonly
kubectl auth can-i delete pods -n prod --as=system:serviceaccount:prod:ops-readonly
kubectl auth can-i get pods -n kube-system --as=system:serviceaccount:prod:ops-readonly
```

::: tip 业务 Pod 顺手关掉无用 Token 自动挂载
绝大多数普通业务微服务（如订单接口、前端页面）根本不需要调用 Kubernetes API。务必在其 `ServiceAccount` 或 `Pod.spec` 中配置 **`automountServiceAccountToken: false`**，防止容器被攻破后 `/var/run/secrets/kubernetes.io/serviceaccount/token` 成为攻击者内网横向探测的跳板。
:::

---

## 三、Pod 与容器运行时安全加固清单

即使攻击者通过应用层漏洞（如反序列化、命令注入）在容器内执行了 Shell，一套扎实的 **`securityContext` + Pod Security Standards（PSS）** 依然能将其死死锁死在极小沙箱里，彻底阻断容器逃逸。

### 3.1 Pod Security Standards（PSS）三级别基线

自 K8s 1.25 移除老旧的 PSP（PodSecurityPolicy）后，官方内置的 **Pod Security Admission（PSA）** 通过在 Namespace 上打标签即可零成本强制执行三档安全基线：

| PSS 级别 | 核心防护约束 | 适用命名空间 |
| --- | --- | --- |
| **`privileged`** | 无任何限制，允许特权模式与宿主机命名空间 | 仅限 `kube-system`、CNI/CSI 基础设施命名空间 |
| **`baseline`** | 禁止 `privileged: true`、`hostNetwork`/`hostPID`/`hostPath` 与高危 Linux Capability | 存量老旧业务迁移过渡期最低底线 |
| **`restricted`** | 在 `baseline` 之上，强制**非 root 运行、禁止提权、丢弃全部 `ALL` Capabilities、启用 Seccomp** | **所有现代生产业务命名空间推荐标准** |

在命名空间启用 PSA（采用“**enforce 强制阻断 + audit 审计 + warn 提示**”渐进推行）：

```bash
kubectl label namespace prod \
  pod-security.kubernetes.io/enforce=restricted \
  pod-security.kubernetes.io/audit=restricted \
  pod-security.kubernetes.io/warn=restricted
```

### 3.2 符合 `restricted` 标准的生产级 `securityContext` 黄金配置

```yaml
spec:
  automountServiceAccountToken: false
  securityContext:
    runAsNonRoot: true
    runAsUser: 10001
    runAsGroup: 10001
    fsGroup: 10001
    seccompProfile:
      type: RuntimeDefault    # 启用默认系统调用白名单，拦截高危内核 syscall
  containers:
    - name: api
      image: registry.example.com/apps/order-api:2.4.1
      securityContext:
        allowPrivilegeEscalation: false   # 彻底禁止子进程通过 setuid 等途径提权
        readOnlyRootFilesystem: true      # 根文件系统只读：黑客无法向容器落地木马或篡改二进制
        capabilities:
          drop:
            - ALL                         # 丢弃所有 Linux 内核特权能力（如 NET_RAW 等）
      volumeMounts:
        - name: tmp
          mountPath: /tmp                 # 仅把必要临时目录挂载为限额 emptyDir
  volumes:
    - name: tmp
      emptyDir:
        sizeLimit: 256Mi
```

---

## 四、多环境应用交付：Helm 3 vs Kustomize 选型与实战

### 4.1 Helm 3：云原生领域的“应用包管理器”

Helm 3（已彻底移除 Helm 2 存在严重安全隐患的服务端 Tiller 组件，直接复用本地 `kubeconfig` 与 RBAC）将一整套微服务或中间件的 YAML 打包为版本化的 **Chart**：

```text
order-service-chart/
├── Chart.yaml          # Chart 元数据、版本号（version）与应用版本（appVersion）
├── values.yaml         # 默认公共配置参数（副本数、镜像仓库、探针、资源限额）
├── values-prod.yaml    # 生产环境差异化覆盖参数（高副本、高配额、TLS 域名）
├── charts/             # 依赖的子 Chart 归档包（离线交付时打包进此处）
└── templates/
    ├── _helpers.tpl    # 复用命名与标签片段的 Go Template 辅助函数
    ├── deployment.yaml
    ├── service.yaml
    └── ingress.yaml
```

Helm 3 高频生产交付与审计命令：

```bash
# 1. 上线前先本地渲染完整 YAML 审计（不碰集群，结合 helm-diff 查看精准变更行）
helm template order-api ./order-service-chart -f values.yaml -f values-prod.yaml -n prod > rendered.yaml

# 2. 生产级原子安装/升级：发布超时或探针失败自动回滚到上一个健康 Release！
helm upgrade --install order-api ./order-service-chart \
  -n prod --create-namespace \
  -f values.yaml \
  -f values-prod.yaml \
  --set image.tag=2.4.1 \
  --atomic \
  --timeout 5m

# 3. 查看 Release 历史与一键回滚
helm history order-api -n prod
helm rollback order-api 3 -n prod
```

::: tip 离线 / 私有化客户交付环境的 Helm 打包清单
在无公网访问的私有化 K8s 交付现场，推荐按三步生成自包含离线交付包：
1. 执行 `helm dependency update` 拉齐子依赖后运行 `helm package ./order-service-chart` 生成 `.tgz` 离线 Chart 包；
2. 用 `helm template ... | grep -E 'image:' | sort -u` 自动提取该 Chart 用到的**全部精确镜像列表**，通过 `skopeo` 或 `docker save` 导出并导入现场私有镜像仓库；
3. 在现场只需通过 `--set global.imageRegistry=registry.customer.local` 统一替换镜像前缀即可一键拉起整套平台。
:::

### 4.2 Kustomize：声明式无模板叠加（原生内置于 `kubectl`）

如果你不需要对外分发复杂第三方软件，而是管理团队内部微服务在 `dev` / `staging` / `prod` 三套环境的配置差异，Go Template 的双重花括号（<code v-pre>{{ ... }}</code>）反而会让 YAML 变得难以阅读。**Kustomize** 采用**无模板的 `base + overlays` 补丁叠加思想**，直接用 `kubectl apply -k` 即可交付：

```text
deploy/order-api/
├── base/
│   ├── kustomization.yaml
│   ├── deployment.yaml
│   └── service.yaml
└── overlays/
    ├── dev/
    │   └── kustomization.yaml       # 覆盖 replicas: 1 与开发配置
    └── prod/
        ├── kustomization.yaml       # 覆盖 replicas: 4、镜像 Tag 与生产补丁
        └── resources-patch.yaml
```

`overlays/prod/kustomization.yaml` 示例（内置的 **`configMapGenerator`** 会自动给 ConfigMap 名称追加内容哈希后缀，配置一改自动触发无损滚动发布！）：

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: prod
resources:
  - ../../base
images:
  - name: registry.example.com/apps/order-api
    newTag: "2.4.1"
replicas:
  - name: order-api
    count: 4
configMapGenerator:
  - name: order-api-config
    literals:
      - LOG_LEVEL=INFO
      - CACHE_TTL=300s
patches:
  - path: resources-patch.yaml
```

### 4.3 Helm 3 vs Kustomize 选型对照表

| 对比维度 | **Helm 3** | **Kustomize** |
| --- | --- | --- |
| **核心范式** | 参数化模板渲染（Go Template + `values.yaml`） | 纯声明式 YAML 补丁叠加（`base` + `overlays`） |
| **学习与维护成本** | 复杂模板调试偏重，但变量复用极强 | 极低，所有文件均为原生合法 YAML，内置于 `kubectl apply -k` |
| **版本发布与回滚管理** | **原生支持 Release 历史、Hook 与 `--atomic` 自动回滚** | 仅负责渲染输出 YAML，版本历史依赖 Git 与 GitOps 工具 |
| **最佳适用场景** | **打包分发复杂软件/中间件**（Prometheus、Ingress、私有化产品交付） | **内部自研微服务多环境配置管理**与微调 |
| **组合黄金模式** | **Helm + Kustomize 联用**：先用 Helm 渲染第三方上游 Chart，再用 Kustomize（或 Argo CD）打公司内部定制补丁，无需 Fork 上游模板！ |

---

## 五、GitOps 持续交付（Argo CD 核心理念）

传统 CI/CD 发布采用 **Push 模式**：CI 流水线（Jenkins / GitHub Actions）构建完镜像后，拿着一把高权限 `kubeconfig` 直接 `kubectl apply` 推向生产集群。这种模式存在三大痛点：
1. **高权限凭据暴露面大**：生产集群管理员密钥被迫存在外部 CI 系统中；
2. **配置漂移（Drift）不可见**：一旦有人线上手工 `kubectl edit` 改了副本数或环境变量，集群实际状态与 Git 代码彻底脱节；
3. **回滚与审计割裂**：很难一键追溯“昨天下午 3 点生产集群到底跑着哪一份完整配置”。

**GitOps（以 Argo CD / Flux 为代表）** 将 Kubernetes 的声明式协调思想彻底延伸到了发布层，采用 **Pull 模式闭环**：
- **Git 仓库是唯一真相源（Single Source of Truth）**：CI 只负责编译、跑单测、推镜像并向配置仓库提交一条修改镜像 Tag 的 PR；
- **集群内 Agent 主动拉取对齐**：运行在集群内部的 Argo CD 持续比对 Git 期望状态（支持原生 Helm Chart 与 Kustomize 目录）与集群实时状态；
- **自动漂移自愈与秒级回滚**：一旦检测到手工篡改（OutOfSync），可自动告警或开启 `selfHeal` 自动纠偏；生产版本异常时，只需在 Git 执行一次 `git revert`，全集群声明式状态立刻平滑回滚。

### 图解：Helm / Kustomize 多环境交付与 GitOps 同步闭环

```mermaid
flowchart TD
  Dev["研发提交业务代码"] --> CI["CI 流水线<br/>单测 / 构建 / 推送版本镜像"]
  CI --> GitOpsRepo["配置仓库 Git (唯一真相源)<br/>Helm / Kustomize 配置<br/>仅提交镜像 Tag 或 PR"]

  subgraph Cluster["目标 Kubernetes 集群（无外部 CI Push 高权限凭据）"]
    Argo["Argo CD 控制器<br/>定时 Pull 监听 Git 仓库"] --> Diff{{"比对 Git 期望状态<br/>vs 集群实时状态"}}
    Diff -- "配置更新" --> Apply["自动同步 Sync<br/>渲染 Helm / Kustomize<br/>声明式生效"]
    Diff -- "集群被手工篡改" --> Drift["检测手工漂移 OutOfSync<br/>告警或 Self-Heal 纠偏"]
    Drift --> Apply
  end

  GitOpsRepo -->|Pull 监听与拉取| Argo
```

---

## 六、随堂小测验

<QuizCard
  title="RBAC 最小权限与 Pod 安全加固自测"
  question="生产环境需要为值班研发创建一个仅能在 prod 命名空间排障的 ServiceAccount，并要求该命名空间下的业务 Pod 符合 Pod Security Standards 的 restricted 基线。以下配置组合完全正确的是？"
  :options="[
    '使用 ClusterRoleBinding 绑定内置 cluster-admin 角色，并给 Pod 配 privileged: true 方便排查网络问题',
    '在 prod 命名空间创建 Role（仅授予 pods、pods/log、events 的 get/list/watch，不含 secrets 与 pods/exec）并通过 RoleBinding 绑定；业务 Pod 启用 runAsNonRoot、allowPrivilegeEscalation: false、readOnlyRootFilesystem: true、capabilities.drop: [ALL] 与 automountServiceAccountToken: false',
    '只要给容器开启 readOnlyRootFilesystem: true，就不必限制 runAsNonRoot 和 RBAC 权限',
    '使用 RoleBinding 绑定 Role 后，该账号默认自动具备全集群所有命名空间的只读权限'
  ]"
  :answer="1"
  explanation="RoleBinding 将权限严格限定在单一命名空间内（排除 D）；生产排障最小权限应排除 secrets 与 pods/exec，且严禁给普通角色绑 cluster-admin（排除 A）；容器安全需要纵深防御，不能只靠单一只读文件系统（排除 C）。B 完整符合 RBAC 最小权限与 restricted 安全基线。"
/>

<QuizCard
  title="Helm、Kustomize 与 GitOps 持续交付自测"
  question="关于多环境交付工具 Helm 3、Kustomize 与 GitOps（Argo CD）的选型与机制，以下说法正确的是？"
  :options="[
    'Helm 3 依然必须在集群内部署高权限的 Tiller 服务端组件才能执行安装与回滚',
    'Kustomize 只能配合私有插件使用，无法通过原生 kubectl 命令直接部署',
    'Helm 3 擅长版本化打包分发与 --atomic 失败自动回滚，Kustomize 擅长无模板 base + overlays 多环境补丁叠加；配合 Argo CD Pull 模式 GitOps，可避免在外部 CI 中暴露生产高权限 kubeconfig，并自动发现与修复集群配置漂移',
    '采用 GitOps 后，在线上紧急排查时应直接长期通过 kubectl edit 修改生产 Deployment 并跳过 Git 提交'
  ]"
  :answer="2"
  explanation="Helm 3 早已彻底移除 Tiller（排除 A）；Kustomize 已原生内置在 kubectl apply -k 中（排除 B）；GitOps 强调 Git 为唯一真相源，手工 kubectl edit 会制造 Drift 并在下次同步时被覆写或告警（排除 D）。C 准确概括了三者的核心定位与协同优势。"
/>
