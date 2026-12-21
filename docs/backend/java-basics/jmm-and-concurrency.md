---
title: Java 内存模型（JMM）、volatile 与锁升级底层原理
description: 系统剖析 CPU 多级缓存与指令重排序引发的可见性/原子性/有序性难题，厘清 JMM 与 JVM 运行时数据区的本质区别、Happens-Before 8 大规则、volatile 的 LOCK 前缀与 4 种内存屏障及 DCL 单例原理、CAS 与 LongAdder 无锁并发，以及 synchronized 64 位 Mark Word 与偏向锁/轻量级锁/重量级锁（ObjectMonitor）全链路演进。
---

# Java 内存模型（JMM）、volatile 与锁升级底层原理

并发编程是 Java 后端工程师从“能写业务”迈向“高并发架构设计”的分水岭。许多线上偶发且极难复现的幽灵 Bug——标志位改了循环却停不下来、双重检查单例偶尔读出空字段、多线程计数器越算越少——背后都指向同一套底层逻辑：**现代多核 CPU 架构与 Java 内存模型（JMM）的交互博弈**。

本文将从硬件根源出发，系统贯通「**并发三大问题 → JMM 抽象与 Happens-Before → `volatile` 底层屏障与 DCL → CAS 与 `LongAdder` → `synchronized` Mark Word 与锁升级全链路**」，把每一个似懂非懂的并发概念讲清、画透。

---

## 一、并发 Bug 的三大根源：可见性、原子性、有序性

现代计算机为了抹平 **CPU 纳秒级运算速度** 与 **主内存数十纳秒延迟** 之间高达百倍的鸿沟，在硬件和编译器层面引入了三大极致优化——而这三大优化恰好在多线程时代催生了并发编程的三大核心难题：

| 并发核心问题 | 底层优化诱因 | 典型翻车现象 |
| --- | --- | --- |
| **可见性（Visibility）** | CPU 多级高速缓存（L1/L2/L3）+ **Store Buffer（写缓冲区）** + **Invalidate Queue（失效队列）** | 线程 A 把共享标志 `running = false` 写入自己的缓存/写缓冲，线程 B 一直读自己 L1 缓存里的旧值 `true`，死循环永不退出 |
| **原子性（Atomicity）** | 操作系统分时抢占与线程上下文切换 | 一句高级语言 `count++` 对应“读 → 加 1 → 写回” 3 条指令，两线程交错执行导致写覆盖、最终结果偏小 |
| **有序性（Ordering）** | 编译器优化重排序 + CPU 指令级并行重排 + 内存系统乱序读写 | 单线程内遵守 `as-if-serial` 语义的指令重排，在多线程观测下导致对象“半初始化”逃逸或状态错乱 |

### 1.1 两个经典的反直觉翻车案例

#### 案例 A：没有 `volatile` 的死循环（可见性失效）

```java
public class VisibilityBugDemo {
    // 若不加 volatile，JIT 甚至可能把 while(running) 提升为 while(true)（循环外提优化）！
    private static boolean running = true;

    public static void main(String[] args) throws InterruptedException {
        Thread worker = new Thread(() -> {
            long loops = 0;
            while (running) {
                loops++;
            }
            System.out.println("Worker stopped, loops=" + loops);
        });
        worker.start();

        Thread.sleep(200);
        running = false; // 主线程改完后，worker 线程极大概率永远看不到这一修改！
        System.out.println("Main set running = false");
    }
}
```

#### 案例 B：指令重排序引发的“不可能结果”（有序性失效）

假设初始 `a = 0, b = 0, x = 0, y = 0`，两个线程并发执行：
- 线程 1：`a = 1; x = b;`
- 线程 2：`b = 1; y = a;`

直觉上无论两个线程怎么交替，`(x, y)` 只可能是 `(0, 1)`、`(1, 0)` 或 `(1, 1)`。但在真实多核 CPU 上压测数万次，**必然会出现 `x == 0 && y == 0`！**
原因很简单：由于线程 1 的 `a = 1` 先进入 CPU1 的 **Store Buffer** 尚未刷入共享缓存，CPU1 紧接着从缓存读到 `b == 0`；同时 CPU2 把 `b = 1` 放入自己的 Store Buffer，紧接着读到 `a == 0`——在外部观察者眼里，等价于读操作被重排到了写操作之前！

---

## 二、JMM（Java Memory Model）抽象与常见概念纠偏

不同 CPU 架构的内存一致性强弱迥异（例如 x86-64 属于较强的 TSO 模型，仅允许 Store-Load 重排；而 ARM / PowerPC 属于弱内存模型，几乎允许任意读写重排）。为了让 Java 程序实现“一次编写，在任何硬件平台并发语义一致”，**JSR 133 定义了 Java 内存模型（JMM）**。

### 2.1 主内存、工作内存与 8 种内存交互原语

JMM 是一套**抽象规范**，它屏蔽了 L1/L2 缓存、Store Buffer 和寄存器差异，将并发通信抽象为两层：
- **主内存（Main Memory）**：存储所有线程共享的变量（实例字段、静态字段、数组元素）；
- **工作内存（Working Memory）**：每个线程独享的私有抽象空间，保存了该线程所使用共享变量的**主内存副本**。线程对变量的所有读写都必须在工作内存中进行，不能直接操作主内存，也不能直接访问其他线程的工作内存；线程间通信必须经过主内存。

早期 JMM 规范用 **8 种原子内存操作**刻画工作内存与主内存之间的交互（后续 JSR 133 在形式化规范中简化为 Happens-Before，但 8 原语依然极助于建立心智模型）：
- **读取路径**：`read`（主存传输）→ `load`（载入工作内存副本）→ `use`（交给执行引擎）；
- **写回路径**：`assign`（执行引擎赋值）→ `store`（传回主存）→ `write`（覆盖主存变量）；
- **同步控制**：`lock`（锁定主存变量独占）与 `unlock`（解锁并强制把工作内存修改同步回主存）。

### 2.2 面试高频混淆点：JMM ≠ JVM 运行时数据区！

很多候选人在面试中被问到“说说 JMM”，张口就背“堆、栈、方法区、程序计数器”——**这是最典型的概念混淆！**

| 对比维度 | JMM（Java Memory Model，内存模型） | JVM 运行时数据区（Runtime Data Areas） |
| --- | --- | --- |
| **本质定位** | **多线程并发语义规范**（定义可见性、重排边界与 Happens-Before） | **JVM 内存物理/逻辑空间划分**（决定对象、类元数据、栈帧存在哪） |
| **核心组成** | 主内存、工作内存、内存屏障、Happens-Before 规则 | 堆（Heap）、元空间（Metaspace）、虚拟机栈、本地方法栈、程序计数器 |
| **与硬件的映射关系** | 主内存大致对应物理内存/堆，工作内存主要抽象 CPU 寄存器与多级高速缓存 | 全部位于进程虚拟内存空间内（堆/栈/本地内存） |
| **解决的问题** | 解决多线程共享数据读写的一致性与有序性问题 | 解决对象内存分配、方法调用栈管理与垃圾回收（GC）问题 |

---

## 三、Happens-Before 8 大黄金规则与实战推导

如果要求程序员写每行业务代码时都要去操心 L1 缓存和 CPU 内存屏障，并发编程将彻底不可维护。因此 JMM 对开发者提供了一套极其优雅的高层契约——**Happens-Before（先行发生原则）**。

::: tip 准确理解 Happens-Before 的真正含义
**`A happens-before B` 并不意味着操作 A 在物理时间上一定早于操作 B 执行！**
它的真正含义是：**前一个操作 A 的执行结果，保证对后一个操作 B 可见**。只要不破坏最终观测结果（遵守 `as-if-serial` 与 Happens-Before 约束），JVM 和 CPU 依然可以自由重排指令来榨干硬件性能。
:::

### 3.1 JMM 规定的 8 条天然 Happens-Before 规则

| 序号 | 规则名称 | 核心语义 |
| --- | --- | --- |
| 1 | **程序次序规则** | 同一线程内，按控制流顺序书写在前面的操作 happens-before 后面的操作 |
| 2 | **管程锁定规则** | 对同一个锁的 `unlock` 操作 happens-before 随后对该锁的 `lock` 操作 |
| 3 | **`volatile` 变量规则** | 对一个 `volatile` 变量的写操作 happens-before 随后对该变量的读操作 |
| 4 | **线程启动规则** | 主线程调用 `t.start()` happens-before 线程 `t` 内的任何动作 |
| 5 | **线程终止规则** | 线程 `t` 内的所有操作 happens-before 其他线程从 `t.join()` 成功返回 |
| 6 | **线程中断规则** | 对线程调用 `t.interrupt()` happens-before 被中断线程检测到中断事件（`isInterrupted()` / `InterruptedException`） |
| 7 | **对象终结规则** | 一个对象的构造器初始化完成 happens-before 它的 `finalize()` 方法开始 |
| 8 | **传递性规则** | 若 `A happens-before B` 且 `B happens-before C`，则 `A happens-before C` |

### 3.2 真实代码推导：如何用 3 条规则证明“安全发布”？

```java
public class HappensBeforePublish {
    private int configTimeout = 0;         // 普通非 volatile 变量
    private volatile boolean ready = false; // volatile 标志位

    // 线程 A 调用
    public void initConfig() {
        configTimeout = 3000;  // 操作 1
        ready = true;          // 操作 2（volatile 写）
    }

    // 线程 B 调用
    public int readTimeout() {
        if (ready) {           // 操作 3（volatile 读，假设读到 true）
            return configTimeout; // 操作 4：一定能读到 3000 吗？
        }
        return -1;
    }
}
```

**严格推导**：
1. 根据 **规则 1（程序次序）**：`操作 1 (configTimeout = 3000)` happens-before `操作 2 (ready = true)`；
2. 根据 **规则 3（`volatile` 规则）**：当线程 B 读到 `ready == true` 时，`操作 2` happens-before `操作 3 (read ready)`；
3. 根据 **规则 1（程序次序）**：`操作 3` happens-before `操作 4 (return configTimeout)`；
4. 根据 **规则 8（传递性）**：`操作 1` happens-before `操作 4`！

结论：即便 `configTimeout` 本身**不是 `volatile`**，只要借助 `volatile` 变量 `ready` 搭桥，线程 B 也 **100% 保证看到 `3000`**！这也是无锁队列、不可变配置热刷新在工业界广泛使用的“安全发布（Safe Publication）”技法。

---

## 四、`volatile` 底层原理与 DCL 单例深度拆解

`volatile` 是 JVM 提供的最轻量级同步原语，它精确具备两大语义：**保证内存可见性**、**禁止特定方向的指令重排序**——但**不保证复合操作的原子性**。

### 4.1 硬件与字节码揭秘：`LOCK` 前缀、MESI 与 4 种内存屏障

当字段被 `volatile` 修饰后，字节码中会打上 `ACC_VOLATILE` 访问标志。在执行 `volatile` 写操作时，HotSpot 在 x86-64 平台上会向生成的汇编指令流中插入一条看似毫无意义的空加法指令——却带着威力巨大的 **`LOCK` 前缀**：

```asm
lock addl $0x0, (%rsp)   ; 对栈顶指针加 0，纯为借助 LOCK 前缀的硬件副作用！
```

这条 `LOCK` 前缀指令在多核 CPU 上瞬间完成三件关键大事：
1. **冲刷 Store Buffer 到主存/共享缓存**：强制把当前处理器写缓冲区的所有待写数据立即写回缓存子系统/主内存；
2. **触发缓存一致性协议（如 MESI）**：在总线或片上互联网络发出嗅探/失效广播，使其他 CPU 核心中缓存了同一内存地址（Cache Line）的副本状态置为 **`I`（Invalid，失效）**；其他线程后续读取该变量时发生 Cache Miss，被迫重新加载最新值（保障可见性）；
3. **充当全能内存屏障（Full Memory Barrier）**：硬件层面严格禁止 `LOCK` 前后的读写指令越过该指令重排序！

为了兼容所有 CPU 架构，JMM 定义了 4 种抽象内存屏障，并采用一套**保守插入策略**确保 `volatile` 语义：

| 屏障类型 | 指令示例 | 核心限制作用 | 在 `volatile` 中的插入位置 |
| --- | --- | --- | --- |
| **`StoreStore`** | `Store1; StoreStore; Store2` | 确保 `Store1` 的写数据在 `Store2` 之前对其他处理器可见 | **`volatile` 写之前**（防前面普通写重排到后面） |
| **`StoreLoad`** | `Store1; StoreLoad; Load2` | **开销最大的全能屏障**：刷写缓冲并阻止前写后读重排 | **`volatile` 写之后**（防与后续 `volatile` 读/写重排） |
| **`LoadLoad`** | `Load1; LoadLoad; Load2` | 确保 `Load1` 数据装载先于 `Load2` 及后续所有装载指令 | **`volatile` 读之后**（防后面普通读重排到前面） |
| **`LoadStore`** | `Load1; LoadStore; Store2` | 确保 `Load1` 装载先于 `Store2` 刷回主存 | **`volatile` 读之后**（防后面普通写重排到前面） |

### 4.2 图解：JMM 可见性、`volatile` 内存屏障与 MESI 同步链路

```mermaid
flowchart TB
  subgraph ThreadA["线程 A（CPU 核心 1）"]
    direction TB
    A1["普通写：config = 3000"] --> B1["StoreStore 屏障<br/>禁止上方普通写下沉"]
    B1 --> A2["volatile 写：ready = true<br/>触发 LOCK 前缀指令"]
    A2 --> B2["StoreLoad 屏障<br/>冲刷 Store Buffer 至主存"]
  end

  subgraph Bus["共享主内存与 MESI 缓存一致性总线"]
    direction TB
    MainMem["主内存更新<br/>config = 3000 · ready = true"] --> MESI["MESI 失效广播<br/>核心 2 旧缓存行置为 Invalid"]
  end

  subgraph ThreadB["线程 B（CPU 核心 2）"]
    direction TB
    T1["volatile 读：if (ready)<br/>缓存失效，回源加载 true"] --> B3["LoadLoad + LoadStore 屏障<br/>禁止下方读写上浮"]
    B3 --> T2["普通读：读取 config<br/>必然观测到 3000"]
  end

  B2 --> MainMem
  MESI --> T1
```

### 4.3 为什么 `volatile` 不保证 `count++` 原子性？

```java
private volatile int count = 0;
public void increment() {
    count++; // 字节码拆为 3 步：getfield(读) → iadd(加1) → putfield(写)
}
```

`volatile` 只保证“读最新值”和“写完立刻刷新”，但**无法把“读-改-写”三步打包成一个不可分割的事务**：
1. 线程 A 和线程 B 同时读到最新值 `count = 10`；
2. 线程 A 在工作内存算完 `11` 并写回主存（使线程 B 缓存行失效）；
3. 但线程 B 此时**已经完成了第一步 `getfield`**，正拿着操作数栈里的旧值 `10` 执行 `iadd` 算出 `11` 并写回主存——两次自增最终只加了 1，数据丢失！

### 4.4 经典架构考题：DCL 双重检查锁单例为何必须加 `volatile`？

```java
public class ConfigManager {
    // 必须加 volatile！否则并发下可能拿到“半初始化”的残缺对象！
    private static volatile ConfigManager instance;

    private final String env;

    private ConfigManager() {
        this.env = "production";
    }

    public static ConfigManager getInstance() {
        if (instance == null) {                     // 第 1 次检查：避免每次获取都加锁
            synchronized (ConfigManager.class) {
                if (instance == null) {             // 第 2 次检查：防止多线程同时通过第 1 次检查后重复创建
                    instance = new ConfigManager(); // 关键风险点！
                }
            }
        }
        return instance;
    }
}
```

**拆解 `instance = new ConfigManager()` 在底层对应的 3 个步骤**：
1. `memory = allocate()`：在堆中分配对象内存空间（字段此时全是零值，`env == null`）；
2. `ctorInstance(memory)`：调用构造器初始化对象（把 `env` 赋值为 `"production"`）；
3. `instance = memory`：将 `instance` 引用指向刚分配的内存地址（此时 `instance != null`）。

**如果不加 `volatile`**：JIT 或处理器发现步骤 2 与步骤 3 在单线程下互不依赖，可能将其重排序为 **`1 → 3 → 2`**！当线程 A 刚执行完步骤 3（`instance` 已非空，但构造器步骤 2 尚未执行完毕），线程 B 恰好走到外层 `if (instance == null)`，发现非空直接把对象返回给业务层——业务层读取 `manager.env` 拿到的是 **`null`**，直接引发线上诡异 `NullPointerException`！

加上 `volatile` 后，`StoreStore` / `StoreLoad` 屏障彻底锁死了步骤 2 与步骤 3 的相对顺序，确保其他线程看到 `instance != null` 时，构造器必然已经执行完毕。

---

## 五、CAS 与无锁并发编程

加锁（如 `synchronized`）属于**悲观并发策略**（假设一定会冲突，先抢锁再干活），线程阻塞和唤醒涉及用户态/内核态切换，开销高昂。**CAS（Compare-And-Swap，比较并交换）**则是**乐观无锁并发**的基石。

### 5.1 CAS 硬件指令与 `AtomicInteger` 自旋原理

CAS 接收三个操作数：**内存偏移地址 `V`、预期旧值 `A`、目标新值 `B`**。仅当当前内存值等于 `A` 时，才原子性地将其更新为 `B`，整个过程由单条 CPU 硬件原子指令保证（x86-64 下为 **`lock cmpxchg`**）。

JDK 中的 `AtomicInteger.getAndIncrement()` 底层（JDK 8 通过 `Unsafe`，JDK 9+ 过渡到 `VarHandle`/内部 `jdk.internal.misc.Unsafe`）就是典型的“CAS + 循环重试（自旋）”：

```java
// AtomicInteger 底层自旋累加核心逻辑示意
public final int getAndAddInt(Object obj, long offset, int delta) {
    int expected;
    do {
        expected = getIntVolatile(obj, offset); // 读取当前最新值
    } while (!compareAndSetInt(obj, offset, expected, expected + delta)); // CAS 失败则重试
    return expected;
}
```

### 5.2 高并发热点写救星：`LongAdder` 分段累加与消除伪共享

虽然 `AtomicLong` 避免了阻塞锁，但在超高并发（例如 64 核压测接口 QPS 计数器）下，所有线程死磕同一个 `value` 变量的 CAS，导致 **90% 以上的线程都在空转自旋 + Cache Line 疯狂失效**，性能反而断崖式暴跌！

JDK 8 引入的 **`LongAdder`** 用“**空间换时间 + 分而治之**”彻底打破瓶颈：
1. **低竞争时**：直接 CAS 累加单个 `base` 字段，与 `AtomicLong` 一致；
2. **高竞争时**：懒加载并动态扩容一个 **`Cell[] cells`** 数组，根据当前线程的哈希探针值把不同线程分散映射到不同的 `Cell` 槽位各自独立累加，竞争瞬间下降一个数量级；
3. **消除伪共享（False Sharing）**：`Cell` 类上标注了 **`@jdk.internal.vm.annotation.Contended`** 注解，JVM 会自动在其前后填充空白字节，确保每个 `Cell` 独占一条 **64 字节 CPU Cache Line**，杜绝相邻 `Cell` 在不同核心间互相触发缓存行失效（Ping-Pong 效应）；
4. **最终读取**：调用 `sum()` 时遍历累加 `base + ∑cells[i].value`（注意：`sum()` 无全局锁，返回的是弱一致性快照值，非常适合监控统计、埋点计数，但不适合需要强一致精确序列号发号的场景）。

### 5.3 CAS 的 3 大经典缺陷与工程解法

| 缺陷 | 根因与风险场景 | 标准工程解法 |
| --- | --- | --- |
| **1. ABA 问题** | 线程 1 读到值 `A` 准备改成 `C`；期间线程 2 把值改成 `B` 又改回 `A`。线程 1 CAS 误以为“从未变过”直接成功！在**无锁栈/链表**节点复用场景下会破坏数据结构！ | 引入单调递增版本号或标记位：<br/>**`AtomicStampedReference<V>`**（携带整型版本号 `stamp`）或 **`AtomicMarkableReference<V>`** |
| **2. 高并发自旋 CPU 空转** | 冲突激烈时 `while (!cas)` 长时间失败，持续占用 CPU 100% 却不做有效功 | 计数场景换 **`LongAdder`**；复杂临界区直接用 `synchronized` / `ReentrantLock` 挂起让出 CPU |
| **3. 只能保护单个共享变量** | 一条 CAS 指令只能原子更新一个内存位置，无法同时原子更新两个字段 | 把多个字段打包成不可变对象（如 Java 16+ `record`），使用 **`AtomicReference<State>`** 一次原子替换引用，或直接加锁 |

---

## 六、`synchronized` 锁升级全链路底层原理

在 JDK 1.5 之前，`synchronized` 每次加锁都要直接向操作系统申请互斥量（Mutex），被诟病为“笨重的重量级锁”。自 **JDK 6** 起，HotSpot 团队对 `synchronized` 进行了脱胎换骨的重构，引入了**偏向锁、轻量级锁、自适应自旋、锁消除与锁粗化**，使其性能在绝大多数场景下完全追平甚至反超 `ReentrantLock`。

### 6.1 一切锁状态的载体：64 位对象头 Mark Word

在 64 位 HotSpot JVM 中，每个 Java 对象在堆内存的最前面都携带一个 **对象头（Object Header）**，其中最核心的 8 字节（64 bit）就是 **Mark Word**。为了极度节省内存，Mark Word 会根据对象当前的锁状态动态复用这 64 个比特位：

| 锁状态 | 64 位 Mark Word 高位内容（61 / 62 bit） | 偏向位（1 bit） | 锁标志位（2 bit） |
| --- | --- | --- | --- |
| **无锁（Normal）** | `unused(25)` \| `identity_hashCode(31)` \| `unused(1)` \| `分代年龄(4)` | `0` | **`01`** |
| **偏向锁（Biased）** | `偏向线程 ID(54)` \| `Epoch(2)` \| `unused(1)` \| `分代年龄(4)` | `1` | **`01`** |
| **轻量级锁（Lightweight）** | `指向当前线程栈帧中 Lock Record 的指针(62)` | — | **`00`** |
| **重量级锁（Heavyweight）** | `指向堆/本地内存中 ObjectMonitor 对象的指针(62)` | — | **`10`** |
| **GC 标记（Marked）** | `空（供垃圾收集器临时标记使用）` | — | **`11`** |

::: tip 面试高频追问：为什么调用 `hashCode()` 会破坏偏向锁？
仔细观察上表你就会恍然大悟：**无锁状态**下 `identity_hashCode`（31 位）存放在 Mark Word 中；而**偏向锁**把那片区域占用来存 54 位线程 ID 和 2 位 Epoch，**根本没地方同时存 `hashCode`！**
因此：
1. 若一个对象在无锁态**已经计算过 `identityHashCode`**，它就**永远无法进入偏向锁**，加锁直接跳过偏向态升级为轻量级锁（因为轻量级锁可以把原 Mark Word 备份到栈帧 Lock Record 中，重量级锁可以备份到 `ObjectMonitor` 中）；
2. 若一个对象**正处于偏向锁态**，期间突然收到 `identityHashCode` 计算请求，JVM 会立刻撤销偏向锁并**直接膨胀为重量级锁**（把 hashCode 存进 `ObjectMonitor`）！
:::

### 6.2 锁升级 4 阶段全链路拆解

#### 阶段 1：无锁（`001`）→ 阶段 2：偏向锁（`101`）
- **设计初衷**：统计发现大量同步块（如 `StringBuffer`、`Hashtable`）在运行期往往始终由**同一个线程**反复进入。偏向锁只需首次进入时用一次 CAS 把自己的线程 ID 刻入 Mark Word；此后同一线程再次重入时，只需做一次极轻量的线程 ID 比对（连 CAS 都不需要！），几乎零开销。
- **重要版本演进（JDK 15 JEP 374 默认禁用与废弃）**：
  - 现代多核微服务应用往往多线程并发才是常态，很少有“永久单线程独享锁”；
  - 更糟的是，一旦第二个线程来争抢偏向锁，JVM 必须等到全局安全点（**Safepoint，STW 停顿！**）才能安全撤销偏向锁，撤销代价极其昂贵，反而拖慢了现代并发程序；
  - 因此自 **JDK 15（JEP 374）** 起，HotSpot 已**默认关闭并正式废弃偏向锁**（JDK 18+ 已基本移除开启参数支持），对象默认直接从**无锁（`001`）升级到轻量级锁（`00`）**！面试时主动指出这一 JDK 15+ 演进，能瞬间拉开与背旧八股文候选人的差距。

#### 阶段 3：轻量级锁（`00`）——无实质竞争的交替执行
当多个线程在不同时间片**交替进入**同步块（无真正同时冲突）时，轻量级锁大显身手：
1. 线程进入同步块前，JVM 在**当前线程的栈帧**中开辟一块空间叫 **Lock Record（锁记录）**；
2. 线程先把对象头原本的 Mark Word 复制一份存入 Lock Record（称为 `Displaced Mark Word`）；
3. 线程尝试使用 **CAS** 将对象头的 Mark Word 替换为**指向自己栈帧 Lock Record 的指针**，并将锁标志位改为 `00`；
4. 若 CAS 成功，持锁完毕；若重入，则在栈帧再压入一条 `Displaced Mark Word == null` 的 Lock Record 记录重入次数；
5. 若 CAS 失败，说明有其他线程正在持锁竞争：先执行短暂**自适应自旋**（由 JVM 根据历史自旋成功率动态调整自旋次数）；若自旋仍拿不到锁，立即触发锁膨胀，升级为重量级锁！

#### 阶段 4：重量级锁（`10`）——`ObjectMonitor` 管程模型
一旦锁膨胀为重量级锁，Mark Word 标志位变为 `10`，指向 HotSpot C++ 层的 **`ObjectMonitor`** 结构体（字节码层面对应 `monitorenter` / `monitorexit`，编译器会自动生成异常表保证抛异常时也必执行 `monitorexit`；同步方法则靠方法标志位 `ACC_SYNCHRONIZED` 隐式触发）。

`ObjectMonitor` 内部由 4 个关键结构协同运作：
- **`_owner`**：指向当前持有该锁的线程；
- **`_recursions`**：当前线程的重入次数（释放至 `0` 才真正交出锁）；
- **`_EntryList`（及竞争栈 `_cxq`）**：所有抢锁失败的线程进入此队列阻塞挂起，Java 线程状态为 **`BLOCKED`**；
- **`_WaitSet`**：已持锁线程调用 `obj.wait()` 后，主动释放锁并进入此队列等待唤醒，Java 线程状态为 **`WAITING` / `TIMED_WAITING`**；当其他线程调用 `notify()`/`notifyAll()` 时，线程从 `_WaitSet` 移回 `_EntryList`（或 `_cxq`）重新参与锁竞争。

::: info 补充：锁升级通常是不可逆的，但存在 JIT 级“锁优化”
在单对象运行期，锁升级（无锁 → 偏向 → 轻量 → 重量）总体单向演进（高版本 HotSpot 在 STW 清理空闲 Monitor 时可回收降级，但业务不可依赖）。同时，JIT 编译器还会在编译期做两项静默加速：
1. **锁消除（Lock Elimination）**：借助**逃逸分析（Escape Analysis）**发现某个加锁对象（如方法局部变量 `new StringBuffer()`）绝不会逃逸出当前线程，直接把加解锁指令彻底删掉！
2. **锁粗化（Lock Coarsening）**：发现循环体内反复对同一个对象加解锁（如 `for (...) { synchronized(lock) { ... } }`），编译器会自动把加锁边界扩大到整个循环外部，避免几千次无谓的加解锁开销。
:::

### 6.3 图解：`synchronized` 锁升级全链路状态机

```mermaid
flowchart TD
  Start["新对象诞生：无锁状态<br/>Mark Word = 001"] --> CheckJDK{"JDK 版本与偏向开关"}

  CheckJDK -- "JDK 8–14 启用偏向锁<br/>且未计算 hashCode" --> Biased["偏向锁（101）<br/>CAS 写入当前线程 ID<br/>同线程重入零 CAS 开销"]
  CheckJDK -- "JDK 15+ 默认禁用偏向锁<br/>或已计算 hashCode" --> Light

  Biased -- "另一线程竞争<br/>Safepoint 撤销偏向" --> Light["轻量级锁（00）<br/>栈帧分配 Lock Record 备份 Mark Word<br/>CAS 替换对象头指针"]

  Light -- "无实质冲突 · 交替释放" --> UnlockL["CAS 还原 Mark Word<br/>回到无锁 001"]
  Light -- "多线程同时竞争<br/>自适应自旋失败 → 锁膨胀" --> Heavy["重量级锁（10）<br/>Mark Word 指向 ObjectMonitor"]

  Heavy --> Owner["持锁线程占有 _owner<br/>_recursions 记录重入"]
  Heavy --> Entry["抢锁失败进 _EntryList / _cxq<br/>线程状态 BLOCKED（内核挂起）"]
  Owner -- "调用 obj.wait() 释放锁" --> WaitSet["进入 _WaitSet 队列<br/>线程状态 WAITING"]
  WaitSet -- "notify() / notifyAll()" --> Entry
```

---

## 七、随堂小测验

用两道深度原理题检验对 JMM、`volatile`、`CAS` 与 `synchronized` 锁升级的掌握度：

<QuizCard
  title="JMM、volatile 与 DCL 单例原理自测"
  question="在经典的双重检查锁（DCL）单例模式中，将静态实例字段声明为 private static volatile Singleton instance 的最核心原因是什么？"
  :options="[
    '因为 volatile 可以让 instance = new Singleton() 整个过程变成不可分割的原子事务，替代 synchronized 锁',
    '因为 synchronized 代码块退出时不刷新工作内存，必须靠 volatile 补充可见性',
    '防止 new Singleton() 底层的“分配内存 → 初始化对象 → 引用赋值”发生重排序（变成先赋值再初始化），导致其他线程在外层判空拿到半初始化的残缺对象',
    '因为只有声明为 volatile 的静态字段才能存放在主内存（堆）中，否则存放在线程私有虚拟机栈中'
  ]"
  :answer="2"
  explanation="选项 C 完全正确：new Singleton() 在底层拆解为 3 步，不加 volatile 时步骤 2（构造器初始化）与步骤 3（引用赋值）可能被重排，导致其他线程在外层无锁判空看到 instance != null 却读到未初始化完的零值字段。加上 volatile 借助内存屏障禁止重排，彻底杜绝半初始化对象逃逸。选项 A 错误：volatile 不保证复合操作原子性，锁仍靠 synchronized；选项 B 错误：管程锁定规则保证 synchronized 解锁时必然刷新主存；选项 D 错误：静态字段永远位于共享内存，JMM 工作内存并非虚拟机栈。"
/>

<QuizCard
  title="synchronized 锁升级与 Mark Word 细节自测"
  question="关于 HotSpot JVM 中 synchronized 的锁升级与对象头 Mark Word 机制，以下哪项说法是正确的？"
  :options="[
    '一个已经计算并缓存了 identityHashCode 的无锁对象，在任何 JDK 版本下首次加锁都会先进入偏向锁（101）以提升性能',
    '自 JDK 15（JEP 374）起，HotSpot 默认禁用并废弃了偏向锁，因为现代多核并发场景下偏向锁在 Safepoint 撤销的停顿代价往往高于收益',
    '轻量级锁发生竞争时会立刻挂起线程并切换到操作系统内核态，绝不进行自旋尝试',
    '在 ObjectMonitor 中，调用 obj.wait() 的线程与抢锁失败被阻塞的线程都会进入同一个 _EntryList 队列，且线程状态均为 BLOCKED'
  ]"
  :answer="1"
  explanation="选项 B 正确：JDK 15（JEP 374）默认禁用了偏向锁，现代应用多核竞争常态化使偏向锁的 Safepoint 撤销成本得不偿失，对象直接从无锁升至轻量级锁。选项 A 错误：无锁态的 identityHashCode 与偏向锁线程 ID 复用同一片 Mark Word 空间，已计算 hashCode 的对象无法进入偏向锁，会直接升轻量级锁；选项 C 错误：轻量级锁竞争时会先执行自适应自旋，自旋失败后才膨胀为重量级锁挂起；选项 D 错误：抢锁失败进 _EntryList（BLOCKED），调用 wait() 释放锁后进 _WaitSet（WAITING / TIMED_WAITING）。"
/>
