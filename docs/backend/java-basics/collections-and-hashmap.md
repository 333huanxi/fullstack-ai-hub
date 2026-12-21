---
title: Java 集合底层、HashMap 与 ConcurrentHashMap 演进详解
description: 全面梳理 Java 集合框架选型与 LinkedHashMap LRU 实现，逐行拆解 JDK 8 HashMap 扰动函数、2 的幂次容量、0.75 负载因子、红黑树化双条件、高低位免重算扩容神技及可变 Key 陷阱，深度对比 ConcurrentHashMap 从 JDK 7 Segment 分段锁到 JDK 8 CAS + 桶头 synchronized + 多线程协助扩容（ForwardingNode）与 CounterCell 的演进革命，以及 Fail-Fast vs Fail-Safe 机制。
---

# Java 集合底层、HashMap 与 ConcurrentHashMap 演进详解

集合框架（Java Collections Framework）是每一名 Java 开发者每天都会写上几十次的最高频基础设施，但也是技术面试与线上性能/并发事故的“重灾区”——从 `HashMap` 树化双条件与扩容位运算神技、修改可变 Key 导致元素“凭空蒸发”，到 `ConcurrentHashMap` JDK 7 → JDK 8 彻底抛弃分段锁的架构革命，再到 `CopyOnWriteArrayList` 写放大与 `foreach` 删元素抛 `ConcurrentModificationException`，每一个细节背后都凝聚着顶级的数据结构与并发工程智慧。

本文将沿着「**集合框架选型与 LRU → `HashMap` JDK 8 源码精髓 → `ConcurrentHashMap` 并发演进革命 → `Fail-Fast` vs `Fail-Safe` 迭代机制**」四步深入，彻底打通 Java 集合的任督二脉。

---

## 一、Java 集合框架全景与选型速查

Java 集合分为两大顶层接口体系：**单列集合 `Collection`**（下分 `List`、`Set`、`Queue/Deque`）与 **双列键值映射 `Map`**。

### 1.1 高频核心集合底层结构与选型速查表

| 集合类 | 底层数据结构 | 扩容机制 | 有序性 | 是否允许 `null` | 线程安全 | 核心工程选型建议 |
| --- | --- | --- | --- | --- | --- | --- |
| **`ArrayList`** | 动态 `Object[]` 数组 | 首次添加扩至 `10`，之后 **`1.5` 倍**（`old + (old >> 1)`） | 插入有序 | 允许 | 否 | **95% 列表首选**：CPU 缓存局部性极佳，随机访问 `O(1)`，务必预估初始容量减少扩容拷贝 |
| **`LinkedList`** | 双向链表 | 无需扩容，按需创建节点 | 插入有序 | 允许 | 否 | 节点额外占前驱/后继指针内存且缓存不友好，仅适合极少数高频头尾增删场景（多数时候不如 `ArrayList` 或 `ArrayDeque`） |
| **`ArrayDeque`** | **循环数组**双端队列 | 容量始终为 2 的幂，满时 2 倍扩容 | 双端 FIFO/LIFO | **禁止** | 否 | **官方明确推荐用它替代老旧 `Stack`**（`Stack` 继承自全方法加锁的 `Vector`，性能差且设计过时） |
| **`PriorityQueue`** | 基于数组的小顶**二叉堆** | 小于 64 时 `2*old + 2`，否则 `1.5` 倍 | 按比较器优先级出队 | **禁止** | 否 | Top-K 问题、定时任务调度、延迟队列底层（入队/出队 `O(log n)`） |
| **`HashMap`** | 数组 + 链表 + 红黑树（JDK 8） | 2 倍扩容（始终 2 的幂） | 无序 | 允许 1 个 `null` Key、多 `null` Value | 否 | 单线程 K-V 查询绝对主力，平均 `O(1)` |
| **`LinkedHashMap`** | `HashMap` + **双向链表** | 同 `HashMap` | 插入顺序 或 **访问顺序** | 同 `HashMap` | 否 | 保序映射；开启 `accessOrder = true` 几行代码即可手写 **LRU 缓存** |
| **`TreeMap`** | **红黑树**（自平衡二叉搜索树） | 无需数组扩容 | 按 Key 升序/自定义 `Comparator` | 默认禁止 `null` Key | 否 | 范围查询（`subMap`、`ceilingKey`）、一致性哈希环路由（`O(log n)`） |
| **`ConcurrentHashMap`** | `Node[]` + CAS + 桶头 `synchronized` + 红黑树（JDK 8） | 2 倍扩容（支持多线程协助迁移） | 无序 | **严禁 `null` Key 和 `null` Value** | **是** | 高并发键值缓存绝对主力 |

### 1.2 15 行代码基于 `LinkedHashMap` 实现极简 LRU 缓存

`LinkedHashMap` 内部为每个 `Entry` 额外维护了 `before` / `after` 双向链表指针。只要构造时把第 3 个参数 `accessOrder` 设为 **`true`**，每次 `get` 或 `put` 都会自动把被访问的节点挪到链表尾部；再重写 `removeEldestEntry()` 淘汰链表头部最久未访问的元素，一个 `O(1)` 时间复杂度的 LRU 缓存即刻成型：

```java
import java.util.LinkedHashMap;
import java.util.Map;

public class SimpleLruCache<K, V> extends LinkedHashMap<K, V> {
    private final int maxCapacity;

    public SimpleLruCache(int maxCapacity) {
        // 关键：accessOrder = true 开启“按访问顺序排序”（最近访问移至表尾，最久未访问留在表头）
        super(16, 0.75f, true);
        this.maxCapacity = maxCapacity;
    }

    @Override
    protected boolean removeEldestEntry(Map.Entry<K, V> eldest) {
        // 超出上限时自动移除表头最久未使用的条目
        return size() > maxCapacity;
    }

    public static void main(String[] args) {
        SimpleLruCache<String, Integer> cache = new SimpleLruCache<>(2);
        cache.put("A", 1);
        cache.put("B", 2);
        cache.get("A");    // 访问 A，A 移至表尾，此时 B 成为最老元素
        cache.put("C", 3); // 触发淘汰 B！
        System.out.println(cache.keySet()); // 输出: [A, C]
    }
}
```

> 生产提示：`LinkedHashMap` 本身非线程安全，并发场景下需外加锁，或直接使用工业级本地缓存 **Caffeine**（采用更先进的 W-TinyLFU 淘汰算法，命中率远超传统 LRU）。

---

## 二、`HashMap` 核心设计精髓（JDK 8 源码级剖析）

JDK 8 的 `HashMap` 是位运算与数据结构工程美学的巅峰之作。底层由 **`Node<K,V>[] table` 哈希桶数组 + 单向链表 + 红黑树（`TreeNode`）** 组成，几乎每一行源码设计背后都有严密的数学推演。

### 2.1 扰动函数：为什么 `(h = key.hashCode()) ^ (h >>> 16)`？

```java
static final int hash(Object key) {
    int h;
    // key 为 null 固定落在 0 号桶；非 null 则把高 16 位无符号右移并异或到低 16 位
    return (key == null) ? 0 : (h = key.hashCode()) ^ (h >>> 16);
}
```

**为什么要做这一下“高位异或低位”？**
当 `HashMap` 数组长度 `n` 较小时（例如默认 `16`，掩码 `n - 1 = 15 = 0b0000_1111`），计算桶位 `(n - 1) & hash` **只会用到 `hashCode()` 最末尾的 4 个比特位**，高 28 位信息被完全丢弃！如果一批 Key 的低位特征非常相似（比如等差递增的浮点数或内存地址），就会全部扎堆碰撞进同一个桶！
通过 `h ^ (h >>> 16)`，仅用 **1 次右移 + 1 次异或** 的极低代价，就让高 16 位的随机特征充分混合进低 16 位，大幅降低了小数组下的哈希碰撞概率。

### 2.2 为什么容量 `table.length` 必须是 **2 的幂次**？

即便你传入 `new HashMap<>(10)`，`tableSizeFor(10)` 也会通过 5 次位或右移自动把它向上取整为 **`16`**（2 的 4 次幂）。这背后有两大杀手级数学红利：

1. **用位与 `(n - 1) & hash` 完美替代昂贵的取模 `hash % n`**：
   - 当且仅当 `n = 2^k` 时，`n - 1` 的二进制低 `k` 位**全为 `1`**（如 `16 - 1 = 0b1111`），此时 `(n - 1) & hash` 既在数学上严格等于 `hash % n`，计算速度又快数倍，且每个桶位都能被均匀命中；
   - 反例：若 `n = 15`（非 2 的幂），`n - 1 = 14 = 0b1110`，最末位永远是 `0`——意味着所有奇数号桶（`1, 3, 5, 7, 9, 11, 13`）永远无法被命中，浪费一半空间且碰撞翻倍！
2. **为 JDK 8 扩容“零重算高低位拆分”铺平道路**（见 2.4 节）！

### 2.3 `putVal` 完整流程、负载因子 `0.75` 与红黑树化“双条件”

1. **懒初始化**：`new HashMap<>()` 刚创建时 `table == null`，**直到第一次 `put`** 才真正分配默认容量 `16` 的数组（避免空 Map 浪费堆内存）；
2. **负载因子为何默认 `0.75f`？**
   - 扩容阈值 `threshold = capacity * loadFactor`（默认 `16 * 0.75 = 12`）；
   - 源码注释给出了精确统计依据：负载因子过高（如 `1.0`）虽省内存但哈希冲突激增、链表拉长；过低（如 `0.5`）虽冲突少但空间浪费一半且扩容翻倍。在 **`0.75`** 下，单个桶内链表长度遵循参数 `λ ≈ 0.5` 的**泊松分布**，链表长度达到 `8` 的概率低至 **`0.00000006`（不到千万分之一！）**——这意味着正常情况下根本不会触发树化，树化仅用于抵御极端哈希碰撞（如恶意 Hash DoS 攻击或劣质 `hashCode` 实现）把查询退化从 `O(n)` 拯救回 `O(log n)`！
3. **面试最高频陷阱——红黑树化必须同时满足“双条件”！**
   - **条件 ①**：单个桶内链表长度**超过 `TREEIFY_THRESHOLD = 8`**（插入第 9 个节点时，源码循环计数 `binCount >= 7` 触发 `treeifyBin`）；
   - **条件 ②**：进入 `treeifyBin(tab, hash)` 后，首行代码会检查 **`if (tab == null || (n = tab.length) < MIN_TREEIFY_CAPACITY)`**（`MIN_TREEIFY_CAPACITY = 64`）——如果当前数组长度 **小于 `64`**，**绝不转为红黑树，而是优先执行 `resize()` 扩容打散元素**！
   - **退化阈值 `UNTREEIFY_THRESHOLD = 6`**：当扩容拆分或删除节点使红黑树节点数 `<= 6` 时，退化回普通链表。之所以树化是 `8` 而退化是 `6`（留出 `7` 作为缓冲带），是为了防止在临界点频繁增删时反复“树化 ↔ 退化”剧烈抖动！

### 2.4 JDK 8 扩容神技：为什么只需 `(e.hash & oldCap) == 0` 就能原地高低位拆分？

JDK 7 扩容时，每个节点都要重新执行 `indexFor(e.hash, newCapacity)` 重算新桶位；而 **JDK 8 彻底省去了重新取模计算**，只凭一句位运算 **`(e.hash & oldCap) == 0`** 就把一条旧链表优雅拆成 `loHead` 和 `hiHead` 两条新链表！

**用具体二进制一眼看穿它的数学奇迹**：
假设扩容前 `oldCap = 16`（二进制 `1_0000`），旧掩码 `oldCap - 1 = 15`（`0_1111`）；扩容 2 倍后 `newCap = 32`，新掩码 `newCap - 1 = 31`（`1_1111`）。

对比新旧两次位与计算（聚焦**从右往左第 5 个比特位**，恰好就是 `oldCap = 16` 对应的那唯一一个 `1`！）：

| 节点示例 | `e.hash` 低 5 位 | 旧下标 `hash & 0_1111` | `(e.hash & 16)` 判定 | 新下标 `hash & 1_1111` | 归属结论 |
| --- | --- | --- | --- | --- | --- |
| 节点 X | `0_0101` | `0101` = **`5`** | **`0`**（该位为 `0`） | `0_0101` = **`5`** | **留在原位 `j`（进 `loHead`）** |
| 节点 Y | `1_0101` | `0101` = **`5`** | **`16 ≠ 0`**（该位为 `1`） | `1_0101` = `16 + 5` = **`21`** | **精准右移 `j + oldCap`（进 `hiHead`）** |

看明白了吗？因为容量翻倍只是把掩码往左多亮起了 **1 个比特位**，所以同一个旧桶里的所有节点，扩容后要么**留在原下标 `j`**，要么平移到 **`j + oldCap`**——不仅省掉了重新定位的计算，还天然把碰撞严重的旧长链表均匀一分为二，同时采用**尾插法**保持了节点原有顺序！

### 2.5 图解：`HashMap` JDK 8 `put` 流程、树化双条件与高低位扩容

```mermaid
flowchart TD
  Start["put(k, v) → 计算扰动 hash<br/>(h = key.hashCode()) ^ (h >>> 16)"] --> Init{"table 为空?"}
  Init -- "是" --> FirstResize["懒初始化分配默认容量 16"] --> Slot
  Init -- "否" --> Slot["计算桶下标<br/>i = (n - 1) & hash"]

  Slot --> Empty{"table[i] 为空?"}
  Empty -- "是" --> DirectPut["直接新建 Node 写入 table[i]"] --> SizeCheck
  Empty -- "否（哈希冲突）" --> KeyEq{"头节点 key 相同?<br/>hash 相等且 == 或 equals"}
  KeyEq -- "是" --> Overwrite["直接覆盖旧 value"]
  KeyEq -- "否" --> IsTree{"节点是 TreeNode?"}
  IsTree -- "是" --> TreePut["红黑树插入 / 覆盖"] --> SizeCheck
  IsTree -- "否（遍历链表尾插）" --> LenCheck{"链表长度 > 8?"}
  LenCheck -- "否" --> SizeCheck
  LenCheck -- "是 · 进入 treeifyBin()" --> CapCheck{"数组容量 n >= 64?"}
  CapCheck -- "否（优先扩容打散）" --> Resize
  CapCheck -- "是（双条件满足）" --> Treeify["转为红黑树 TreeNode"] --> SizeCheck

  SizeCheck{"++size > threshold<br/>(默认 n * 0.75)?"} -- "是" --> Resize["2 倍扩容 resize()<br/>按 (e.hash & oldCap) == 0 拆分<br/>=0 留原位 j · !=0 移至 j + oldCap"]
  SizeCheck -- "否" --> Done["返回旧值 / null"]
```

### 2.6 `HashMap` 两大致命工程深坑

::: warning 深坑 1：并发死循环与数据覆盖
- **JDK 7 头插法成环死循环**：多线程同时触发 `resize()` 时，JDK 7 的头插法会逆转链表顺序，极易导致两个节点形成 `A.next = B; B.next = A` 的环形链表，后续任意线程调用 `get()` 命中该桶即陷入死循环，瞬间打满 CPU 100%！
- **JDK 8 尾插法只是不再成环，依然绝对不是线程安全的！** 并发 `put` 时，两个线程同时判定同一个空桶为空或同时向链表尾部追加节点，必然产生**静默写覆盖丢数据**与 `++size` 计数不准！多线程环境严禁使用 `HashMap`，请使用 `ConcurrentHashMap`！
:::

::: warning 深坑 2：修改已入 Map 的可变 Key 字段 → 元素“凭空蒸发”！
假设自定义了一个可变类 `UserKey`，重写了 `equals` 和 `hashCode`（基于 `name` 字段）：
```java
UserKey key = new UserKey("Alice");
Map<UserKey, String> map = new HashMap<>();
map.put(key, "VIP"); // 按 "Alice" 的 hashCode 存入了 3 号桶

key.setName("Bob");  // 致命操作：修改了已入 Map 的 Key 字段！ // [!code --]

// 此时去查：按 "Bob" 算出的新 hashCode 落在了 11 号桶 → 返回 null！
System.out.println(map.get(key));    // null！元素找不到了！
// 你想删它也删不掉，但旧条目永远留在 3 号桶里无法释放 → 静默内存泄漏！
System.out.println(map.size());      // 依然是 1！
```
**工程铁律**：作为 `HashMap` / `HashSet` 的 Key，**务必使用不可变对象**（如 `String`、`Integer`、`UUID` 或 Java 16+ 不可变 `record`），并永远同时正确重写 `equals()` 与 `hashCode()`！
:::

---

## 三、`ConcurrentHashMap` 从 JDK 7 到 JDK 8 的并发革命

在多线程场景下，`Hashtable` 和 `Collections.synchronizedMap()` 对整张表加一把大锁，所有读写串行排队，高并发下吞吐量惨不忍睹。`ConcurrentHashMap` 则是并发容器演进史上最经典的教科书案例。

### 3.1 JDK 7 vs JDK 8 架构全面对比

| 对比维度 | `ConcurrentHashMap`（JDK 7） | `ConcurrentHashMap`（JDK 8+） |
| --- | --- | --- |
| **底层数据结构** | `Segment[]` + 每个 `Segment` 内套一个小 `HashEntry[]` + 链表 | 彻底抛弃 `Segment`！回归 **`Node[]` + 链表 + 红黑树** |
| **锁机制与粒度** | `Segment` 继承 **`ReentrantLock`**；**分段锁**（默认 16 段，初始化后并发度写死不可扩） | **空桶 `CAS` 无锁插入 + 冲突桶 `synchronized (headNode)`**；**锁粒度细化到每一个数组桶头节点**，随数组扩容并发度无限提升！ |
| **读操作 `get()`** | 无锁（`volatile` 修饰 `HashEntry.value` 与 `next`） | 完全无锁（`volatile` 修饰 `Node.val` 与 `next` + `Unsafe.getObjectVolatile` 读桶） |
| **哈希定位次数** | 需 2 次定位（先定位 `Segment`，再定位桶） | 仅 1 次定位（`(n - 1) & spread(hash)`） |
| **扩容机制** | 各 `Segment` 内部独立扩容（单线程） | **多线程并发协助扩容（`ForwardingNode` + `helpTransfer`）** |
| **`size()` 计数** | 先无锁尝试统计 2 次对比 `modCount`，冲突则锁全部分段 | **`CounterCell[]` 分段累加**（仿 `LongAdder` 架构，避免单点计数热点） |

::: tip 面试必问：JDK 8 为什么反而把 `ReentrantLock` 换回了 `synchronized`？
1. **锁性能追平**：经过 JDK 6+ 的轻量级锁、自适应自旋和锁粗化优化，`synchronized` 在桶级极短临界区上的吞吐量已完全不输 `ReentrantLock`；
2. **极度节省内存**：如果给每个数组桶都配一把 `ReentrantLock`，百万级容量就要额外创建百万个 `ReentrantLock` + AQS 节点对象，内存直接爆炸！而 `synchronized` 直接复用每个桶头 `Node` 对象自带的对象头 Mark Word，**零额外对象内存开销**！
:::

### 3.2 JDK 8 源码 4 大核心机密

#### 1. `sizeCtl` 状态机（整个类最关键的协调变量）
`private transient volatile int sizeCtl;` 根据取值不同身兼 4 职：
- **`sizeCtl == 0`**：默认初始值，表尚未初始化；
- **`sizeCtl == -1`**：有线程正在执行 `initTable()` 初始化数组（谁 CAS 把 `0` 改成 `-1` 谁就负责初始化，其他线程 `Thread.yield()` 让出 CPU 等待）；
- **`sizeCtl < -1`**：数组正在并发扩容中（高 16 位存基于当前容量生成的扩容戳记 `resizeStamp(n)`，低 16 位编码当前参与扩容的线程数 `1 + N`）；
- **`sizeCtl > 0`**：初始化前表示指定的初始容量；初始化完成后表示**下一次触发扩容的阈值（`0.75 * n`）**。

#### 2. `putVal` 无锁与桶头锁的丝滑配合
1. 若 `table` 未初始化，调用 `initTable()`；
2. 若目标桶 `tabAt(tab, i) == null`，直接用 **`casTabAt(tab, i, null, new Node(...))`** 无锁写入，成功即结束；
3. 若发现桶头节点的 `hash == MOVED (-1)`（即该桶已被替换成 `ForwardingNode` 迁移占位节点），当前写线程绝不干等，立刻调用 **`helpTransfer(tab, f)` 加入扩容大军一起搬砖**！
4. 否则仅对当前桶头节点加细粒度锁 **`synchronized (f)`**，执行链表尾插或红黑树插入，结束后判断是否达到树化或扩容条件。

#### 3. 多线程协助扩容（`ForwardingNode` + 分段认领 `transfer`）
面对千万级条目的大 Map，单线程扩容会造成长时间卡顿。JDK 8 把原数组按步长 `stride`（最小为 `16` 个桶）切分成若干任务块，通过原子字段 **`transferIndex`** 从高位向低位派发迁移区间：
- 任意线程触发扩容或写操作遇到正在迁移的桶时，均可 CAS 扣减 `transferIndex` 认领一段 `[bound, nextIndex)` 桶区间，并把对应旧桶的数据按同样的 `(hash & n) == 0` 高低位拆入新表 `nextTable`；
- 每搬空一个旧桶，就在旧数组该槽位放一个特殊的 **`ForwardingNode`**（`hash = MOVED = -1`，内部指向 `nextTable`）；
- **读线程 `get()` 完全不阻塞**：如果读到旧桶是普通节点直接读；如果读到 `ForwardingNode`，自动顺着它无缝路由去 `nextTable` 里读，实现**扩容期间读操作全程无锁**！

#### 4. `CounterCell` 分段计数
为了避免成百上千个线程执行 `put` 后抢着更新同一个 `size` 变量，JDK 8 直接复刻了 `LongAdder` 的思想：无竞争时 CAS 累加 `baseCount`；一旦出现竞争就懒初始化 **`CounterCell[]`**（带 `@Contended` 防伪共享），各线程按哈希探针分散累加；调用 `size()` 或 `mappingCount()`（返回 `long`，突破 `int` 上限，官方更推荐）时汇总 `baseCount + ∑CounterCell[i].value`。

### 3.3 灵魂拷问：为什么 `ConcurrentHashMap` 严禁 `null` 键与 `null` 值？

在 `HashMap` 里 `map.put(null, null)` 完全合法，但 `ConcurrentHashMap` 中只要 Key 或 Value 任意一个为 `null`，首行就直接抛出 **`NullPointerException`**！

**根本原因：并发环境下的语义二义性无法消除！**
假设允许存储 `null` 值，当你调用 `V val = map.get(k)` 拿到 `null` 时，存在两种完全不同的可能：
1. 键 `k` 根本不在 Map 中；
2. 键 `k` 存在，只是它映射的 Value 恰好是 `null`。

- 在**单线程 `HashMap`** 中，你可以补调一句 `map.containsKey(k)` 轻松分辨；
- 但在**多线程 `ConcurrentHashMap`** 中，**`get(k)` 和 `containsKey(k)` 之间没有原子性**！当你刚调完 `get(k)` 拿到 `null`、正准备调用 `containsKey(k)` 的纳秒间隙，另一个线程可能已经插入了 `(k, "ok")` 或者删掉了 `k`！Doug Lea 明确指出：“在并发映射中，容忍 `null` 带来的二义性是不可接受的”（同理 `ConcurrentSkipListMap`、`Hashtable` 均禁止 `null`）。

### 3.4 图解：`ConcurrentHashMap` JDK 8 并发写入与多线程协助扩容架构

```mermaid
flowchart TB
  Put["线程调用 put(k, v)<br/>先校验 k != null 且 v != null"] --> Bucket["定位槽位 i = (n - 1) & spread(hash)"]
  Bucket --> Check{"读取 table[i]<br/>（volatile 语义）"}

  Check -- "槽位为空 null" --> CAS["CAS 无锁写入新 Node<br/>失败则自旋重试"]
  Check -- "f.hash == MOVED (-1)<br/>遇到 ForwardingNode" --> Help["不阻塞等待！<br/>调用 helpTransfer() 认领 stride 区间<br/>多线程并发协助迁移数据至 nextTable"]
  Check -- "正常节点 / 树根" --> Sync["synchronized (f) 仅锁单个桶头节点<br/>其他桶读写完全并发互不干扰"]

  Sync --> Insert["链表尾插 / 红黑树插入<br/>超阈值则树化或触发扩容"]
  CAS --> Count["addCount() 分段计数<br/>baseCount + CounterCell[]（@Contended）"]
  Insert --> Count
  Help --> Put
```

---

## 四、迭代器并发安全机制：`Fail-Fast` vs `Fail-Safe`

### 4.1 `Fail-Fast`（快速失败）与 `foreach` 删元素陷阱

`ArrayList`、`HashMap`、`HashSet` 等 `java.util` 包下的非线程安全集合均采用 **Fail-Fast（快速失败）** 策略：
- 集合内部维护一个修改次数计数器 **`modCount`**（每次 `add` / `remove` / `clear` 都会 `modCount++`）；
- 创建迭代器时拍下当前快照 `expectedModCount = modCount`；
- 遍历过程中每次调用 `next()` 都会检查 `modCount != expectedModCount`——一旦不相等，立即抛出 **`ConcurrentModificationException`**，尽早暴露潜在的结构并发破坏。

::: warning 单线程踩坑重灾区：在增强 `for` 循环中直接调用 `list.remove(x)`！
```java
List<String> tags = new ArrayList<>(Arrays.asList("Java", "Temp", "JVM"));

// 踩坑写法：增强 for 底层使用 Iterator，调用 list.remove() 只改 modCount 不改 expectedModCount！
for (String tag : tags) {
    if ("Temp".equals(tag)) {
        tags.remove(tag); // 下一轮 next() 立刻抛出 ConcurrentModificationException！ // [!code --]
    }
}

// 正确写法 A（Java 8+ 最简洁推荐）：removeIf 底层安全批量原地压缩
tags.removeIf("Temp"::equals); // [!code ++]

// 正确写法 B：显式使用 Iterator.remove()（会同步更新 expectedModCount = modCount）
Iterator<String> it = tags.iterator();
while (it.hasNext()) {
    if ("Temp".equals(it.next())) {
        it.remove(); // [!code ++]
    }
}
```
:::

### 4.2 `Fail-Safe`（安全失败）与 `CopyOnWriteArrayList` 写放大警示

`java.util.concurrent` 包下的并发集合（如 `CopyOnWriteArrayList`、`ConcurrentHashMap`）迭代时绝不抛出 `ConcurrentModificationException`，称为 **Fail-Safe（弱一致性迭代）**。

其中 **`CopyOnWriteArrayList`（写时复制列表）** 是非常典型的读写分离设计：
- **读操作（`get` / 迭代）**：直接读 `private transient volatile Object[] array`，**全程完全无锁**，并发读性能拉满；
- **写操作（`add` / `set` / `remove`）**：加互斥锁 → 把原数组**完整 `Arrays.copyOf` 复制一份新数组（长度 `+1` 或 `-1`）** → 在新数组完成修改 → 把 `volatile` 引用 `array` 原子指向新数组 → 解锁！

**`CopyOnWriteArrayList` 的适用边界与两大生产隐患**：
- **黄金场景**：**读极多、写极少且数据量不大**（如事件监听器注册表、本地配置白名单、路由黑名单）；
- **隐患 1（严重写放大与内存双倍峰值）**：如果列表里存了 10 万条数据还频繁 `add`，每次写入都全量拷贝整张大数组，瞬间触发剧烈堆内存翻倍与高频 Young/Full GC！
- **隐患 2（弱一致性）**：迭代器持有的永远是创建那一刻的旧数组快照，无法实时读到迭代中途新写入的数据。

---

## 五、随堂小测验

用两道覆盖源码精髓的高频题，检验对 `HashMap` 与 `ConcurrentHashMap` 底层的掌握程度：

<QuizCard
  title="HashMap JDK 8 红黑树化与扩容位运算自测"
  question="在 JDK 8 的 HashMap 中，当前数组容量为 32，某个桶内已经通过哈希冲突挂载了 8 个链表节点，此时再次向该桶插入第 9 个不同 Key 的新节点，HashMap 接下来最准确的行为是什么？"
  :options="[
    '立刻把该桶的 9 个节点全部转化为红黑树，因为链表长度已经超过 TREEIFY_THRESHOLD (8)',
    '进入 treeifyBin() 后检测到数组容量 32 < MIN_TREEIFY_CAPACITY (64)，因此不转为红黑树，而是优先执行 resize() 将数组扩容至 64，并按 (e.hash & 32) == 0 把节点拆分成原下标 j 与 j + 32 两条链表',
    '直接抛出 HashCollisionException 提示用户重写 hashCode()',
    '把第 9 个节点采用头插法插入链表头部，并将数组容量扩容 1.5 倍至 48'
  ]"
  :answer="1"
  explanation="选项 B 精准无误：JDK 8 HashMap 树化必须同时满足双条件——链表长度超过 8（插入第 9 个节点）且数组总容量 >= 64（MIN_TREEIFY_CAPACITY）。当前容量仅为 32，进入 treeifyBin() 后会优先选择 2 倍扩容至 64 打散冲突，并利用 (e.hash & oldCap) == 0 的高低位神技把旧桶节点免重算拆分到原位 j 和 j + 32！选项 A 忽略了容量 >= 64 的第二条件；选项 D 错把 ArrayList 的 1.5 倍扩容和 JDK 7 头插法混进了 JDK 8 HashMap。"
/>

<QuizCard
  title="ConcurrentHashMap JDK 8 演进与空值限制自测"
  question="关于 JDK 8 中 ConcurrentHashMap 的并发设计与限制，以下哪项描述是完全正确的？"
  :options="[
    'JDK 8 依然保留了 JDK 7 的 16 个 Segment 分段锁结构，只是把每个 Segment 里的链表换成了红黑树',
    '当写线程遇到正在扩容迁移的槽位（ForwardingNode，hash == -1）时，线程会直接挂起睡眠，直到发起扩容的那个单线程把整张表搬完为止',
    'JDK 8 彻底抛弃分段锁，采用 Node[] + CAS（空桶插入）+ synchronized（锁单个桶头节点）+ 多线程协助扩容；且因并发下无法消除 get(k)==null 是“键不存在”还是“值为 null”的语义二义性，严格禁止 null 键与 null 值',
    'ConcurrentHashMap 允许存入 null 值，只需业务层随后补调一次 containsKey(k) 即可在多线程下准确分辨'
  ]"
  :answer="2"
  explanation="选项 C 完全正确：JDK 8 ConcurrentHashMap 抛弃 Segment 改用桶级细粒度控制（空桶 CAS + 冲突桶 synchronized 锁头节点），支持遇到 ForwardingNode 时通过 helpTransfer() 多线程协同扩容，并用 CounterCell[] 分段计数；同时因为多线程下 get(k) 与 containsKey(k) 之间存在竞态窗口无法消除二义性，严禁 null 键和 null 值。选项 A 混淆了 JDK 7 架构；选项 B 忽略了多线程协助扩容机制；选项 D 正是 Doug Lea 禁止 null 的反面教材。"
/>
