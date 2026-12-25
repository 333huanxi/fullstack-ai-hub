# Java 后端工程核心知识地图

现代 Java 后端已经从早期的“SSM 增删改查”演进到高吞吐、云原生、可观测的分布式工程体系。本篇以工程落地为导向，梳理 Java 后端必须打牢的五大知识域与线上调优速查。

## 核心知识全景

```mermaid
flowchart TB
  Root["Java 后端工程核心体系"] --> JVM["JVM 与运行时<br/>内存区域 / G1 & ZGC / 虚拟线程"]
  Root --> Conc["并发与异步<br/>线程池 / CompletableFuture / 锁优化"]
  Root --> Data["存储与缓存<br/>MySQL 索引 / Redis / 事务一致性"]
  Root --> Spring["微服务与框架<br/>Spring Boot 3 / 优雅停机 / 契约校验"]
  Root --> Obs["稳定性与可观测<br/>限流熔断 / Trace / Metrics / 慢查询"]
```

## 一、JVM 与现代 Java 特性（JDK 17 / 21+）

1. **优先拥抱 LTS 版本（JDK 17 / 21）**：
   - `record` 不可变数据传输对象，大幅减少 DTO 样板代码；
   - `sealed` 类 + `switch` 模式匹配，让业务状态机在编译期完备检查；
   - **Virtual Threads（JDK 21 虚拟线程）**：对于大量阻塞 I/O（HTTP 下游调用、JDBC 查询）的服务，可显著提高并发吞吐，但要注意避免在虚拟线程内长时间持有 `synchronized` 锁触发 Pinning（可用 `ReentrantLock` 替代，或在 JDK 24+ 利用 JEP 491 消除限制）。
2. **容器化 JVM 内存黄金配置**：

```bash
java \
  -XX:+UseContainerSupport \
  -XX:MaxRAMPercentage=70.0 \
  -XX:+UseG1GC \
  -XX:MaxGCPauseMillis=200 \
  -XX:+HeapDumpOnOutOfMemoryError \
  -XX:HeapDumpPath=/var/log/app/heapdump.hprof \
  -Xlog:gc*:file=/var/log/app/gc.log:time,uptime,level,tags:filecount=5,filesize=20M \
  -jar app.jar
```

::: tip 为什么 `MaxRAMPercentage` 不建议设为 90%？
JVM 进程除了 Heap（堆内存），还需要 Metaspace、CodeCache、线程栈以及 Netty DirectBuffer 等堆外内存。在 Kubernetes / Docker 中将堆比例控制在 `65%–75%`，能有效避免触发宿主机 CGroup `OOMKilled (Exit Code 137)`。
:::

## 二、数据库设计与 SQL 性能底线

| 检查项 | 工程规范 | 典型反例 |
| --- | --- | --- |
| **复合索引设计** | 遵循最左前缀原则，等值列在前、范围列在后，高频查询尽量覆盖索引 | 对低基数字段（如性别、布尔状态）单独建索引 |
| **深分页治理** | 采用游标分页（`WHERE id > last_id ORDER BY id LIMIT 20`）或延迟关联 | `LIMIT 100000, 20` 触发大量回表扫描 |
| **长事务拦截** | 严禁在 `@Transactional` 内执行 RPC、HTTP 请求或发邮件 | 事务持锁等待外部接口超时，拖垮数据库连接池 |
| **幂等与防重** | 核心写接口引入唯一业务键 + 数据库唯一索引，或状态机 CAS 更新 | 仅靠前端按钮防抖防止重复扣款/重复下单 |

## 三、线程池与优雅停机规范

线上绝对不要使用 `Executors.newFixedThreadPool` 或 `newCachedThreadPool`（无界队列或无界线程数极易引发 OOM）。始终显式声明有界 `ThreadPoolExecutor` 并配置业务语义清晰的线程名前缀与拒绝策略：

```java
ThreadPoolExecutor ioExecutor = new ThreadPoolExecutor(
    16,
    32,
    60L, TimeUnit.SECONDS,
    new ArrayBlockingQueue<>(500),
    r -> {
        Thread t = new Thread(r);
        t.setName("order-async-" + t.getId());
        t.setDaemon(false);
        return t;
    },
    new ThreadPoolExecutor.CallerRunsPolicy()
);
```

同时在 Spring Boot 中启用优雅停机，确保滚动发布期间正在处理的请求完整结束、零 502 抖动：

```yaml
server:
  shutdown: graceful
spring:
  lifecycle:
    timeout-per-shutdown-phase: 30s
```

## 下一步深入实战

### Java 基础核心难点专题（6 篇硬核长文）

- **[Java 泛型完全详解](/backend/java-basics/generics)**：系统掌握 PECS 黄金法则、类型擦除与桥方法、运行时 Super Type Token 反射及 8 大限制。
- **[Java 反射、动态代理与注解原理详解](/backend/java-basics/reflection-and-proxy)**：吃透 `Class` 初始化差异、`Inflation` 阈值与 `MethodHandle`、JDK 动态代理 vs CGLIB（`FastClass`）、注解代理本质与 Spring `@Transactional` / MyBatis Mapper 落地原理。
- **[Java 内存模型（JMM）、volatile 与锁升级底层原理](/backend/java-basics/jmm-and-concurrency)**：厘清 JMM 与运行时数据区区别、Happens-Before 8 大规则、`volatile` 内存屏障与 DCL 单例、CAS/`LongAdder` 以及 `synchronized` Mark Word 与锁升级全链路。
- **[AQS、ReentrantLock、线程池与 ThreadLocal 深度剖析](/backend/java-basics/aqs-and-threadpool)**：穿透 AQS 双向同步队列与 `ConditionObject`、读写锁降级、`ThreadPoolExecutor` 真实提交流程与 `Worker` 不可重入锁设计，以及 `ThreadLocal` 强弱引用链与线程池复用避坑。
- **[JVM 类加载机制、双亲委派与内存/GC 核心原理](/backend/java-basics/jvm-classloading-and-gc)**：掌握类初始化主动/被动引用、双亲委派与 SPI/Tomcat 打破委派、64 位对象布局与压缩指针、三色标记并发漏标（CMS 增量更新 vs G1 SATB）及 G1/ZGC 排障速查。
- **[Java 集合底层、HashMap 与 ConcurrentHashMap 演进详解](/backend/java-basics/collections-and-hashmap)**：拆解集合选型与 LRU、`HashMap` 扰动函数/树化双条件/高低位扩容神技、`ConcurrentHashMap` JDK 7→8 桶头锁与多线程协助扩容，以及 `Fail-Fast` vs `Fail-Safe`。

### 分布式架构、通信协议与缓存进阶

- **[高并发与 Redis 缓存架构实战](/backend/caching-and-concurrency)**：缓存与高并发是后端面试和生产事故的最高频领域，系统掌握穿透/击穿/雪崩防护、双写一致性与分布式锁实战。
- **[JSON-RPC 2.0 协议深度原理与工程实战](/backend/json-rpc-2)**：穿透 MCP 与 LSP 的共同底层协议，系统掌握 Request/Response/Notification/Batch 官方规范、标准错误码、`stdio` 帧定界与并发多路复用实战。
