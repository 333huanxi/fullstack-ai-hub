export interface ChapterItem {
  /** Stable canonical ID derived from docs relativePath without .md */
  id: string
  /** Display title */
  title: string
  /** Optional sidebar sub-group title within the track (e.g. 'Java 基础') */
  group?: string
  /** Short badge/tag */
  level: '核心' | '进阶' | '实战'
  /** Estimated read time in minutes */
  minutes: number
  /** VitePress route path starting with / */
  link: string
  /** Whether this chapter includes interactive quiz */
  hasQuiz?: boolean
}

export type TrackKey =
  | 'roadmap'
  | 'backend'
  | 'frontend'
  | 'devops'
  | 'ai'
  | 'troubleshooting'

export interface TrackSection {
  key: TrackKey | string
  title: string
  shortTitle: string
  description: string
  indexLink: string
  chapters: ChapterItem[]
}

export const CURRICULUM: TrackSection[] = [
  {
    key: 'roadmap',
    title: '学习路线',
    shortTitle: '成长路线',
    description: '从全栈底座到 AI Agent 工程化，梳理阶段目标、核心能力与可验证实战里程碑。',
    indexLink: '/roadmap/',
    chapters: [
      {
        id: 'roadmap/index',
        title: '全栈工程师成长路线图',
        level: '核心',
        minutes: 10,
        link: '/roadmap/'
      },
      {
        id: 'roadmap/ai-engineer',
        title: 'AI 应用与 Agent 工程师成长路线图',
        level: '进阶',
        minutes: 12,
        link: '/roadmap/ai-engineer'
      }
    ]
  },
  {
    key: 'backend',
    title: '后端与架构',
    shortTitle: '后端架构',
    description: '围绕 Java 核心、JVM、并发、Redis 缓存与数据一致性，构建高可用服务端系统。',
    indexLink: '/backend/',
    chapters: [
      {
        id: 'backend/index',
        title: 'Java 后端工程核心知识地图',
        level: '核心',
        minutes: 12,
        link: '/backend/'
      },
      {
        id: 'backend/caching-and-concurrency',
        title: '高并发与 Redis 缓存架构实战',
        level: '实战',
        minutes: 15,
        link: '/backend/caching-and-concurrency',
        hasQuiz: true
      },
      {
        id: 'backend/json-rpc-2',
        title: 'JSON-RPC 2.0 协议深度原理与工程实战',
        level: '核心',
        minutes: 20,
        link: '/backend/json-rpc-2',
        hasQuiz: true
      },
      {
        id: 'backend/java-basics/generics',
        title: 'Java 泛型完全详解',
        group: 'Java 基础',
        level: '核心',
        minutes: 25,
        link: '/backend/java-basics/generics',
        hasQuiz: true
      },
      {
        id: 'backend/java-basics/reflection-and-proxy',
        title: 'Java 反射、动态代理与注解原理详解',
        group: 'Java 基础',
        level: '核心',
        minutes: 22,
        link: '/backend/java-basics/reflection-and-proxy',
        hasQuiz: true
      },
      {
        id: 'backend/java-basics/jmm-and-concurrency',
        title: 'Java 内存模型（JMM）、volatile 与锁升级底层原理',
        group: 'Java 基础',
        level: '进阶',
        minutes: 25,
        link: '/backend/java-basics/jmm-and-concurrency',
        hasQuiz: true
      },
      {
        id: 'backend/java-basics/aqs-and-threadpool',
        title: 'AQS、ReentrantLock、线程池与 ThreadLocal 深度剖析',
        group: 'Java 基础',
        level: '进阶',
        minutes: 25,
        link: '/backend/java-basics/aqs-and-threadpool',
        hasQuiz: true
      },
      {
        id: 'backend/java-basics/jvm-classloading-and-gc',
        title: 'JVM 类加载机制、双亲委派与内存/GC 核心原理',
        group: 'Java 基础',
        level: '核心',
        minutes: 26,
        link: '/backend/java-basics/jvm-classloading-and-gc',
        hasQuiz: true
      },
      {
        id: 'backend/java-basics/collections-and-hashmap',
        title: 'Java 集合底层、HashMap 与 ConcurrentHashMap 演进详解',
        group: 'Java 基础',
        level: '核心',
        minutes: 24,
        link: '/backend/java-basics/collections-and-hashmap',
        hasQuiz: true
      }
    ]
  },
  {
    key: 'frontend',
    title: '前端开发',
    shortTitle: '现代前端',
    description: '覆盖 TypeScript 类型体系、React 组件架构、状态分层与现代构建性能优化。',
    indexLink: '/frontend/',
    chapters: [
      {
        id: 'frontend/index',
        title: '现代 TypeScript + React 前端工程化实践',
        level: '核心',
        minutes: 12,
        link: '/frontend/'
      },
      {
        id: 'frontend/vite-and-performance',
        title: 'Vite / Rsbuild 构建优化与前端性能实战',
        level: '进阶',
        minutes: 11,
        link: '/frontend/vite-and-performance'
      }
    ]
  },
  {
    key: 'devops',
    title: '云原生与运维',
    shortTitle: '云原生运维',
    description: '聚焦 Docker 生产安全规范与 Kubernetes 核心对象、网络链路及线上排障指南。',
    indexLink: '/devops/',
    chapters: [
      {
        id: 'devops/index',
        title: 'Docker 与 Docker Compose 生产落地清单',
        level: '核心',
        minutes: 12,
        link: '/devops/'
      },
      {
        id: 'devops/kubernetes-essentials',
        title: 'Kubernetes 核心对象与线上排障速查',
        level: '实战',
        minutes: 15,
        link: '/devops/kubernetes-essentials',
        hasQuiz: true
      },
      {
        id: 'devops/k8s-architecture-and-scheduling',
        title: 'Kubernetes 控制面架构、etcd、调度器与声明式协调循环',
        group: 'K8s 核心架构与调度',
        level: '核心',
        minutes: 24,
        link: '/devops/k8s-architecture-and-scheduling',
        hasQuiz: true
      },
      {
        id: 'devops/k8s-workloads-and-probes',
        title: '工作负载深度实战：Deployment、StatefulSet、探针与优雅停机',
        group: 'K8s 核心架构与调度',
        level: '核心',
        minutes: 25,
        link: '/devops/k8s-workloads-and-probes',
        hasQuiz: true
      },
      {
        id: 'devops/k8s-networking-and-ingress',
        title: 'Kubernetes 网络全景：CNI、Service、Ingress、Gateway API 与 CoreDNS',
        group: 'K8s 网络与存储',
        level: '进阶',
        minutes: 26,
        link: '/devops/k8s-networking-and-ingress',
        hasQuiz: true
      },
      {
        id: 'devops/k8s-storage-and-config',
        title: 'Kubernetes 持久化存储、ConfigMap/Secret 与配置管理实战',
        group: 'K8s 网络与存储',
        level: '核心',
        minutes: 22,
        link: '/devops/k8s-storage-and-config',
        hasQuiz: true
      },
      {
        id: 'devops/k8s-security-helm-gitops',
        title: 'Kubernetes 安全体系（RBAC、Pod 安全）与 Helm / Kustomize 多环境交付',
        group: '安全、编排与生产运维',
        level: '进阶',
        minutes: 24,
        link: '/devops/k8s-security-helm-gitops',
        hasQuiz: true
      },
      {
        id: 'devops/k8s-autoscaling-observability-ops',
        title: 'Kubernetes 弹性伸缩（HPA/PDB）、可观测体系与生产故障排障实战',
        group: '安全、编排与生产运维',
        level: '实战',
        minutes: 25,
        link: '/devops/k8s-autoscaling-observability-ops',
        hasQuiz: true
      }
    ]
  },
  {
    key: 'ai',
    title: 'AI 与工程实践',
    shortTitle: 'AI 工程',
    description: '从 Prompt 与上下文工程到 RAG、Function Calling、MCP 与可控 Agent 闭环。',
    indexLink: '/ai/',
    chapters: [
      {
        id: 'ai/index',
        title: '大模型核心概念与 Prompt / Context 工程实践',
        level: '核心',
        minutes: 12,
        link: '/ai/'
      },
      {
        id: 'ai/agent-mcp-rag',
        title: 'RAG、Function Calling、MCP 与 AI Agent 实战架构入门',
        level: '实战',
        minutes: 16,
        link: '/ai/agent-mcp-rag',
        hasQuiz: true
      },
      {
        id: 'ai/mcp-and-tool-calling',
        title: 'Tool Calling 与 MCP（Model Context Protocol）深度原理与实战',
        group: '核心协议与检索',
        level: '核心',
        minutes: 22,
        link: '/ai/mcp-and-tool-calling',
        hasQuiz: true
      },
      {
        id: 'ai/context-memory-and-skills',
        title: '上下文工程、记忆系统与 Skills 渐进式架构实战',
        group: '核心协议与检索',
        level: '核心',
        minutes: 22,
        link: '/ai/context-memory-and-skills',
        hasQuiz: true
      },
      {
        id: 'ai/production-rag-architecture',
        title: '生产级混合 RAG 架构：切片、Hybrid Search、Rerank 与防幻觉',
        group: '核心协议与检索',
        level: '进阶',
        minutes: 25,
        link: '/ai/production-rag-architecture',
        hasQuiz: true
      },
      {
        id: 'ai/spring-ai-enterprise-agent',
        title: 'Java 后端切入 AI：Spring AI 核心架构、Tool Calling 与 MCP 实战',
        group: '框架工程实战',
        level: '实战',
        minutes: 26,
        link: '/ai/spring-ai-enterprise-agent',
        hasQuiz: true
      },
      {
        id: 'ai/langgraph-and-multi-agent',
        title: '可控状态机与多 Agent 编排：LangGraph 与 Multi-Agent 架构模式',
        group: '框架工程实战',
        level: '进阶',
        minutes: 25,
        link: '/ai/langgraph-and-multi-agent',
        hasQuiz: true
      },
      {
        id: 'ai/agent-security-eval-llmops',
        title: '生产级 Agent 安全治理、可观测（LLMOps）与自动化评测（Eval）体系',
        group: '生产治理与评测',
        level: '实战',
        minutes: 24,
        link: '/ai/agent-security-eval-llmops',
        hasQuiz: true
      }
    ]
  },
  {
    key: 'troubleshooting',
    title: '实战踩坑录',
    shortTitle: '排障踩坑',
    description: '沉淀系统化线上排障方法论，涵盖构建、依赖源、网络与容器高频故障根因速查。',
    indexLink: '/troubleshooting/',
    chapters: [
      {
        id: 'troubleshooting/index',
        title: '线上问题系统化排查方法论',
        level: '核心',
        minutes: 10,
        link: '/troubleshooting/'
      },
      {
        id: 'troubleshooting/common-build-and-docker-pitfalls',
        title: '常见构建、依赖源与容器排障速查',
        level: '实战',
        minutes: 13,
        link: '/troubleshooting/common-build-and-docker-pitfalls'
      }
    ]
  }
]

export const ALL_CHAPTERS: (ChapterItem & { trackKey: string; trackTitle: string })[] =
  CURRICULUM.flatMap((track) =>
    track.chapters.map((chapter) => ({
      ...chapter,
      trackKey: track.key,
      trackTitle: track.title
    }))
  )

export function normalizeChapterId(relativePath: string): string {
  return relativePath.replace(/\\/g, '/').replace(/\.md$/i, '')
}
