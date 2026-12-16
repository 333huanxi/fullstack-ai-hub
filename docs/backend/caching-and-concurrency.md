# 高并发与 Redis 缓存架构实战

在高并发系统中，Redis 承担着“削峰挡流、降低 P99 延迟”的关键职责。但缓存引入后，系统也从单数据源变成了多副本系统。本篇深入拆解**缓存穿透、缓存击穿、缓存雪崩**三大经典故障，以及**数据库与缓存双写一致性**的工程落地方案。

## 高并发读请求防护链路

```mermaid
flowchart TD
  Req["客户端高并发请求"] --> BF{"布隆过滤器<br/>Key 是否存在?"}
  BF -- "一定不存在" --> Reject["直接拦截返回空<br/>防止缓存穿透"]
  BF -- "可能存在" --> Cache{"查询 Redis 缓存"}
  Cache -- "命中" --> Return["毫秒级返回结果"]
  Cache -- "未命中" --> Lock{"获取分布式互斥锁<br/>SET NX PX"}
  Lock -- "获取成功" --> DB["回源查询 MySQL"]
  DB --> WriteCache["写入 Redis + 随机 TTL 抖动<br/>空值短 TTL 防穿透"]
  WriteCache --> Unlock["Lua 脚本原子释放锁"]
  Unlock --> Return
  Lock -- "获取失败" --> Wait["短暂休眠 20ms 后重试<br/>或返回降级兜底数据"]
  Wait --> Cache
```

## 一、缓存三大经典问题与生产级对策

| 故障类型 | 核心成因 | 典型现象 | 工程落地解决方案 |
| --- | --- | --- | --- |
| **缓存穿透** | 大量请求查询数据库中根本不存在的 Key（如恶意构造负数/随机 ID） | 缓存命中率骤降，所有无效流量直击 DB | ① 参数合法性前置校验；② 缓存空对象（`NULL` + 30–60s 短 TTL）；③ 大数据量场景前置布隆过滤器（Bloom Filter） |
| **缓存击穿** | 某一个**超高频热点 Key** 突然过期，瞬间数万并发同时回源重建 | 瞬时 DB CPU 飙升、连接池打满，但其余 Key 正常 | ① 互斥锁单飞（Singleflight / Redis 分布式锁）仅放行一个线程回源；② 热点数据采用“逻辑过期 + 后台异步刷新” |
| **缓存雪崩** | 大量 Key 在同一时间点集中过期，或 Redis 实例整体宕机 | 大面积请求穿透到 DB，引发级联雪崩 | ① 基础 TTL 叠加随机抖动（如 `30min + random(0, 300s)`）；② Redis 主从哨兵/Cluster 高可用 + 多级本地缓存（Caffeine）；③ 网关与服务层限流降级 |

## 二、安全分布式锁的正确写法

使用 Redis 实现回源互斥锁时，最容易踩的两个坑是：**忘记设过期时间导致死锁**，以及**误删了别人持有的锁**。加锁必须原子，解锁必须通过 Lua 脚本校验 `ownerToken`：

```java
public String loadWithMutex(String key, Supplier<String> dbLoader) {
    String cached = redis.get(key);
    if (cached != null) {
        return "__NULL__".equals(cached) ? null : cached;
    }

    String lockKey = "lock:" + key;
    String token = UUID.randomUUID().toString();
    boolean locked = Boolean.TRUE.equals(
        redis.opsForValue().setIfAbsent(lockKey, token, Duration.ofSeconds(5))
    );

    if (!locked) {
        // 轻量退避重试，避免忙等打爆 Redis
        sleepQuietly(25);
        return redis.get(key);
    }

    try {
        // Double Check：拿到锁后再查一次缓存，避免重复回源
        String secondCheck = redis.get(key);
        if (secondCheck != null) {
            return "__NULL__".equals(secondCheck) ? null : secondCheck;
        }

        String value = dbLoader.get();
        long jitterSeconds = ThreadLocalRandom.current().nextLong(60, 300);
        if (value == null) {
            redis.opsForValue().set(key, "__NULL__", Duration.ofSeconds(45));
        } else {
            redis.opsForValue().set(key, value, Duration.ofSeconds(1800 + jitterSeconds));
        }
        return value;
    } finally {
        // Lua 脚本保证“校验归属 + 删除锁”原子执行
        String unlockLua =
            "if redis.call('get', KEYS[1]) == ARGV[1] then " +
            "  return redis.call('del', KEYS[1]) " +
            "else return 0 end";
        redis.execute(new DefaultRedisScript<>(unlockLua, Long.class), List.of(lockKey), token);
    }
}
```

## 三、数据库与缓存双写一致性策略

在读多写少的业务中，业界最稳健的默认范式是 **Cache-Aside（先更新数据库，再删除缓存）**，而非“更新缓存”：

1. **为什么是“删除缓存”而不是“更新缓存”？**
   - 并发写场景下，两次“更新 DB + 更新缓存”极易因网络乱序导致旧值覆盖新值；
   - 如果某条数据被连续更新 100 次却只被读取 1 次，直接更新缓存会浪费 99 次无效计算（懒加载思维更省资源）。
2. **为什么是“先更 DB，再删缓存”而不是“先删缓存，再更 DB”？**
   - “先删后更”在并发读写时，读线程很容易在 DB 更新完成前把旧值重新回填进缓存，导致长期脏数据；
   - “先更后删”的极端并发窗口极小（需要读操作恰好缓存失效、读完旧值后被阻塞，且阻塞时间长于整个写事务 + 删缓存，工程上几乎极罕见），再配合合理 TTL 即可兜底。
3. **删除缓存失败怎么办？**
   - 对强一致敏感的核心数据，采用 **基于 MySQL Binlog（如 Canal / Debezium）订阅变更事件异步重试删除缓存**，既解耦业务代码，又保证最终一致性。

## 四、Redis 生产避坑检查清单

- **杜绝 `KEYS *` 阻塞主线程**：线上排查 Key 一律使用 `SCAN cursor MATCH pattern COUNT 200`。
- **管控 BigKey 与 HotKey**：单个 String 不超过 10KB，Hash/List/ZSet 元素数控制在 5000 以内；高频大对象配合本地 Caffeine 二级缓存分摊压力。
- **使用 Pipeline 合并批量小操作**：将 N 次网络 RTT 压缩为 1 次，但单批命令数控制在 100–500 条以内，防止占用过多输出缓冲区。

## 随堂小测验

<QuizCard
  title="缓存一致性自测"
  question="在读多写少的典型高并发业务中，采用 Cache-Aside 架构时，哪种写操作顺序最不容易产生并发脏数据，且最节省无效计算？"
  :options="[
    '先更新 Redis 缓存，再更新 MySQL 数据库',
    '先删除 Redis 缓存，再更新 MySQL 数据库',
    '先更新 MySQL 数据库，再删除 Redis 缓存（必要时结合 Binlog 异步重试）',
    '同时并发执行更新 MySQL 和更新 Redis，提升吞吐量'
  ]"
  :answer="2"
  explanation="先更新数据库再删除缓存，既避免了并发写乱序覆盖旧值以及高频写冷数据的无效缓存计算，又将并发读写产生脏数据的窗口压到极低；若删除缓存因网络抖动失败，还可通过 Binlog 订阅异步重试确保最终一致。"
/>
