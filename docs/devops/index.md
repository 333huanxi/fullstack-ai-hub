# Docker 与 Docker Compose 生产落地清单

“本地能跑”和“生产稳跑”之间隔着镜像安全、资源隔离、日志防打满和持久化边界。本篇给出一份可直接套用的 **Dockerfile 多阶段构建模板** 与 **Docker Compose 生产规范清单**。

## 一、多阶段构建（Multi-Stage Build）黄金模板

多阶段构建的核心价值：把编译器、构建工具链和源码留在 `builder` 阶段，最终运行时镜像只保留产物与极简基础环境，镜像体积通常可缩减 **70%–90%**，同时显著缩小漏洞攻击面。

```dockerfile
# ---------- Stage 1: 构建阶段 ----------
FROM node:22-alpine AS builder
WORKDIR /app

# 优先拷贝清单与锁文件，最大化利用 Docker 层缓存
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

# ---------- Stage 2: 生产运行阶段 ----------
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production

# 创建非 root 系统用户与用户组
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

COPY --from=builder --chown=appuser:appgroup /app/dist ./dist
COPY --from=builder --chown=appuser:appgroup /app/package.json ./
COPY --from=builder --chown=appuser:appgroup /app/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

USER appuser
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1

CMD ["node", "dist/server.js"]
```

::: tip 别忘了 `.dockerignore`
在项目根目录创建 `.dockerignore`，排除 `node_modules`、`.git`、`dist`、`*.log` 和 `.env*`。既能加速构建上下文传输，又能彻底防止把本地敏感 `.env` 文件误打进镜像层！
:::

## 二、Docker Compose 生产编排模板

生产环境绝不能“裸跑”默认配置，必须显式声明 **重启策略、日志轮转上限、健康检查依赖、内存/CPU 配额与独立数据卷**：

```yaml
services:
  api:
    image: example/devcraft-api:1.2.0
    restart: unless-stopped
    env_file:
      - .env.prod
    ports:
      - "127.0.0.1:8080:8080"   # 仅绑定本机回环，由宿主机 Nginx/网关统一暴露 TLS
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_healthy
    deploy:
      resources:
        limits:
          cpus: "2.0"
          memory: 1536M
    logging:
      driver: json-file
      options:
        max-size: "50m"
        max-file: "5"
    networks:
      - app-net

  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: appdb
      POSTGRES_USER: appuser
      POSTGRES_PASSWORD: ${DB_PASSWORD:?DB_PASSWORD must be set}
    volumes:
      - pg-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U appuser -d appdb"]
      interval: 10s
      timeout: 5s
      retries: 5
    logging:
      driver: json-file
      options:
        max-size: "30m"
        max-file: "3"
    networks:
      - app-net

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes", "--maxmemory", "256mb", "--maxmemory-policy", "allkeys-lru"]
    volumes:
      - redis-data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 3s
      retries: 5
    networks:
      - app-net

volumes:
  pg-data:
  redis-data:

networks:
  app-net:
    driver: bridge
```

## 三、生产上线前 8 项必检清单

| 序号 | 检查维度 | 达标标准 |
| --- | --- | --- |
| 1 | **固定镜像版本** | 严禁在生产使用 `:latest`，锁定明确语义版本号或 Digest |
| 2 | **最小权限运行** | 容器内以非 `root` 用户运行，必要时启用 `read_only: true` |
| 3 | **日志轮转防爆盘** | 务必设置 `max-size` 与 `max-file`，防止默认无限增长的 JSON 日志写满宿主机根分区 |
| 4 | **端口最小暴露** | 数据库、Redis 不映射公网 `0.0.0.0`，仅通过内部 `bridge` 网络互通 |
| 5 | **优雅处理 PID 1 信号** | Node/Python/Shell 入口使用 exec 格式 `CMD ["node", ...]`，确保能收到 `SIGTERM` 优雅退出 |
| 6 | **健康检查就绪依赖** | `depends_on` 配合 `condition: service_healthy`，避免应用先于数据库启动报错重启 |
| 7 | **资源配额护栏** | 设置合理的内存与 CPU 上限，防止单个异常容器拖垮整机 |
| 8 | **数据持久化与备份** | 状态数据挂载命名 Volume 或宿主机独立数据盘，并验证定期备份恢复流程 |

## 四、Kubernetes 系统实战课程导航

当服务从单机容器走向多节点编排与生产高可用，本专栏按「基础速查 → K8s 核心架构与调度 → K8s 网络与存储 → 安全、编排与生产运维」共 8 篇体系化推进，建议按以下顺序系统通读：

1. **核心对象速查**：[Kubernetes 核心对象与线上排障速查](/devops/kubernetes-essentials)
2. **K8s 核心架构与调度**：
   - [Kubernetes 控制面架构、etcd、调度器与声明式协调循环](/devops/k8s-architecture-and-scheduling)
   - [工作负载深度实战：Deployment、StatefulSet、探针与优雅停机](/devops/k8s-workloads-and-probes)
3. **K8s 网络与存储**：
   - [Kubernetes 网络全景：CNI、Service、Ingress、Gateway API 与 CoreDNS](/devops/k8s-networking-and-ingress)
   - [Kubernetes 持久化存储、ConfigMap/Secret 与配置管理实战](/devops/k8s-storage-and-config)
4. **安全、编排与生产运维**：
   - [Kubernetes 安全体系（RBAC、Pod 安全）与 Helm / Kustomize 多环境交付](/devops/k8s-security-helm-gitops)
   - [Kubernetes 弹性伸缩（HPA/PDB）、可观测体系与生产故障排障实战](/devops/k8s-autoscaling-observability-ops)
