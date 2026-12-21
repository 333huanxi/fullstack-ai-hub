---
title: JVM 类加载机制、双亲委派与内存/GC 核心原理
description: 全面拆解 JVM 类加载 7 阶段与主动/被动引用、双亲委派源码与 JDBC SPI/Tomcat 打破委派机制、运行时数据区与 64 位对象内存布局及压缩指针、GC Roots 与四种引用、并发标记三色标记法及 CMS 增量更新 vs G1 SATB 写屏障原理，以及主流收集器（G1/ZGC）对比与线上排障命令速查。
---

# JVM 类加载机制、双亲委派与内存/GC 核心原理

当业务服务线上突然发生 Full GC 停顿飙升、`Metaspace OOM`、容器被 Kubernetes `OOMKilled (Exit Code 137)`，或者 Tomcat 多应用部署报出匪夷所思的 `ClassCastException: com.demo.User cannot be cast to com.demo.User` 时，仅停留在框架 API 层面往往束手无策。真正能一针见血定位根因的，是对 **JVM 类加载子系统、运行时内存布局与垃圾回收底层原理**的透彻理解。

本文将沿着「**类生命周期与被动引用 → 双亲委派与打破委派 → 内存布局与压缩指针 → 可达性分析与分代算法 → 三色标记并发漏标破局 → G1/ZGC 演进与线上排障速查**」的主线，帮你构建硬核的 JVM 底层知识体系。

---

## 一、类的生命周期 7 阶段与初始化触发边界

一个 Java 类从 `.class` 字节码文件被读入内存，到最终从方法区卸载，会严格经历 **7 个阶段**：

> **加载（Loading）→ 验证（Verification）→ 准备（Preparation）→ 解析（Resolution）→ 初始化（Initialization）→ 使用（Using）→ 卸载（Unloading）**
> （其中“验证、准备、解析”三步统称为**链接 Linking**；解析阶段在动态绑定场景下可在初始化之后按需发生。）

### 1.1 最易混淆考点：准备阶段 vs 初始化阶段

- **准备阶段（Preparation）**：仅在方法区为 **`static` 类变量**分配内存并赋**数据类型的零值**（`int` 为 `0`、`boolean` 为 `false`、引用为 `null`）；**不包含实例变量**（实例变量随对象实例化在堆中分配）；
- **初始化阶段（Initialization）**：执行 `javac` 自动收集所有静态变量赋值语句与 `static {}` 静态代码块合成的 **`<clinit>()`** 方法，才真正把用户代码里写的初始值赋进去！

```java
public class InitPhaseDemo {
    // ① 普通 static 变量：准备阶段赋零值 0；初始化阶段执行 <clinit>() 才改为 123
    public static int normalValue = 123;

    // ② 编译期常量（static final + 基本类型或字面量 String，含 ConstantValue 属性）：
    //    准备阶段就一步到位直接赋值为 456！
    public static final int COMPILE_CONST = 456;

    // ③ 注意陷阱：虽然也是 static final，但需要运行期调用方法计算，不是编译期常量！
    //    准备阶段为 null，初始化阶段执行 <clinit>() 才赋值！
    public static final String RUNTIME_CONST = String.valueOf(System.currentTimeMillis());
}
```

::: tip `<clinit>()` 的天然线程安全保障
JVM 规范强制保证：多线程同时首次初始化同一个类时，虚拟机会自动加锁，**有且仅有一个线程执行 `<clinit>()`**，其他线程阻塞等待直到初始化完毕。这正是 **静态内部类单例模式（Initialization-on-Demand Holder Idiom）** 既实现懒加载、又零锁开销且 100% 线程安全的底层原理！
:::

### 1.2 主动引用 vs 被动引用（3 个经典“不触发初始化”案例）

JVM 严格规定了 6 种必须立即触发类初始化的**主动引用**（如 `new` 对象、读写非常量静态字段、调用静态方法、`Class.forName` 反射、初始化子类先初始化父类、启动类 `main` 方法）。除此之外的所有引用方式称为**被动引用，绝对不会触发该类的 `<clinit>()`**：

```java
class SuperModel {
    static { System.out.println("SuperModel init!"); }
    public static int parentVal = 100;
    public static final String TAG = "V1";
}

class SubModel extends SuperModel {
    static { System.out.println("SubModel init!"); }
}

public class PassiveReferenceDemo {
    public static void main(String[] args) {
        // 被动引用 1：通过子类引用父类的静态字段 → 只初始化 SuperModel，绝不初始化 SubModel！
        System.out.println(SubModel.parentVal);

        // 被动引用 2：定义对象数组 → 触发的是 JVM 合成数组类 [LSuperModel;，不初始化 SuperModel！
        SuperModel[] arr = new SuperModel[10];

        // 被动引用 3：引用类的编译期常量 → 编译期已直接内联进当前类常量池，不触发定义类初始化！
        System.out.println(SuperModel.TAG);
    }
}
```

---

## 二、类加载器、双亲委派模型与打破委派的 3 大经典场景

### 2.1 三层类加载器体系（JDK 8 vs JDK 9+）

| 层级 | JDK 8 名称 | JDK 9+（JPMS）名称 | 加载路径与职责 |
| --- | --- | --- | --- |
| **启动类加载器** | `Bootstrap ClassLoader` | `Bootstrap ClassLoader` | C++ 实现（Java 侧 `getClassLoader()` 返回 **`null`**），加载 `java.base` 等核心类库（`rt.jar`） |
| **平台/扩展加载器** | `ExtClassLoader` | **`PlatformClassLoader`** | 加载平台扩展模块（JDK 8 为 `jre/lib/ext`；JDK 9+ 负责 `java.sql`、`java.xml` 等平台模块） |
| **应用类加载器** | `AppClassLoader` | `AppClassLoader` | 加载用户 `classpath` / 模块路径下的业务代码与三方依赖（默认系统类加载器） |
| **自定义加载器** | 继承 `java.lang.ClassLoader` | 继承 `java.lang.ClassLoader` | 热部署、插件隔离、加密字节码解密加载（**遵守委派重写 `findClass()`；打破委派才重写 `loadClass()`**） |

### 2.2 双亲委派模型（Parents Delegation Model）源码逻辑

核心源码藏在 `java.lang.ClassLoader.loadClass(String name, boolean resolve)` 中：

```java
protected Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {
    synchronized (getClassLoadingLock(name)) {
        // 1. 先检查当前类加载器是否已经加载过该类（避免重复加载）
        Class<?> c = findLoadedClass(name);
        if (c == null) {
            try {
                // 2. 永远优先向上委派给父加载器尝试加载！
                if (parent != null) {
                    c = parent.loadClass(name, false);
                } else {
                    c = findBootstrapClassOrNull(name);
                }
            } catch (ClassNotFoundException e) {
                // 父加载器反馈无法完成加载
            }
            if (c == null) {
                // 3. 只有所有父加载器都找不到，才调用自身 findClass() 自己加载！
                c = findClass(name);
            }
        }
        return c;
    }
}
```

**双亲委派的两大核心使命**：
1. **核心 API 沙箱防篡改**：哪怕攻击者自己写了一个恶意的 `java.lang.String` 放到业务 `classpath` 里，请求加载时一路向上委派给 Bootstrap，最终加载的永远是 JDK 官方核心库里的 `String`，自定义假类根本无从生效；
2. **避免类的重复加载**：父类已经加载过的类，子类绝不再重复加载一份，保证类在内存中全局一致。

### 2.3 打破双亲委派的 3 大经典架构场景

双亲委派并非不可违背的铁律，以下三大工业级框架场景恰恰需要主动“打破”它：

1. **JDBC / JNDI SPI 逆向委派（线程上下文类加载器）**：
   - **矛盾**：`java.sql.DriverManager` 位于核心/平台库，由上层启动/平台类加载器加载；但它需要在初始化时加载各数据库厂商（如 MySQL `com.mysql.cj.jdbc.Driver`）放在用户 `classpath` 里的实现类——**父加载器根本看不到子加载器路径下的类！**
   - **破局**：JDK 引入了 **TCCL（`Thread.currentThread().getContextClassLoader()`）**，默认持有 `AppClassLoader`。`DriverManager` 通过 `ServiceLoader` 借道 TCCL **反向委托下层 `AppClassLoader` 加载驱动实现**，优雅打破“只能子委派父”的单向约束！
2. **Tomcat `WebAppClassLoader`（多应用隔离与共享）**：
   - **矛盾**：一台 Tomcat 容器可能同时跑两个 WAR 应用，App A 依赖 Spring 5，App B 依赖 Spring 6——如果遵守双亲委派全扔给公共父加载器，两个版本立刻冲突！
   - **破局**：Tomcat 为每个 Web 应用分配独立的 `WebAppClassLoader`，重写 `loadClass()` 策略为：**除 JDK 核心类（防篡改，仍先委派给 Bootstrap/Ext）外，优先自己加载 `/WEB-INF/classes` 与 `/WEB-INF/lib`**，自己找不到才向上委派给 `SharedClassLoader` / `CommonClassLoader`！
3. **OSGi 模块化 / 热部署（Spring Boot DevTools、Arthas）**：
   - OSGi 按需构建平级网状委派关系；Spring Boot DevTools 的 `RestartClassLoader` 每次监听到代码修改，直接丢弃旧的 `RestartClassLoader` 并新建一个重新加载业务类，而把不变的三方依赖 jar 留在父类 `AppClassLoader` 中，从而实现毫秒级热重启。

::: warning 诡异 `ClassCastException` 的底层真凶：类的唯一性双因子
在 JVM 中，判定两个 `Class` 是否是“同一个类”，必须同时满足两个条件：**① 全限定类名完全相同**；**② 由同一个类加载器实例加载**！
如果同一份 `User.class` 字节码分别被 `CustomLoaderA` 和 `CustomLoaderB` 各加载了一次，JVM 会认为它们是两个毫不相干的类，执行 `instanceof` 返回 `false`，强转直接抛出令人抓狂的 `ClassCastException: com.demo.User cannot be cast to com.demo.User`！
:::

### 2.4 图解：标准双亲委派 vs JDBC SPI 与 Tomcat 打破委派对比

```mermaid
flowchart TB
  subgraph Standard["标准双亲委派（先向上委派，失败再自查）"]
    direction TB
    SBoot["Bootstrap ClassLoader<br/>加载 java.base 核心类"]
    SPlat["Platform / Ext ClassLoader<br/>加载平台扩展模块"]
    SApp["Application ClassLoader<br/>加载业务 classpath"]
    SApp -- "1. 向上委派" --> SPlat
    SPlat -- "2. 向上委派" --> SBoot
    SBoot -. "3. 找不到，逐层回退 findClass" .-> SApp
  end

  subgraph Break["打破双亲委派（SPI 逆向委派 & Tomcat 优先自加载）"]
    direction TB
    BDriver["DriverManager（核心层）<br/>无法直接加载 classpath 下 MySQL Driver"]
    BTCCL["线程上下文类加载器 TCCL<br/>Thread.getContextClassLoader()"]
    BApp["AppClassLoader 加载厂商驱动"]
    BDriver -- "ServiceLoader 反向借道" --> BTCCL --> BApp

    TReq["Tomcat 收到应用类加载请求"] --> TCore{"是否 JDK 核心类?"}
    TCore -- "是" --> TBoot["先走 Bootstrap（保障安全）"]
    TCore -- "否" --> TWeb["WebAppClassLoader 优先自加载<br/>实现多 WAR 包依赖隔离"]
  end
```

---

## 三、JVM 运行时数据区与 64 位对象内存布局

### 3.1 运行时数据区全景（线程私有 vs 线程共享）

| 内存区域 | 共享性 | 核心存放内容 | 常见异常与生产参数 |
| --- | --- | --- | --- |
| **程序计数器（PC Register）** | 线程私有 | 当前线程正在执行的字节码指令行号（执行 Native 方法时为 `undefined`） | **JVM 规范中唯一不会抛出 `OutOfMemoryError` 的区域** |
| **Java 虚拟机栈（VM Stack）** | 线程私有 | 每个方法调用创建一个**栈帧（Stack Frame）**，内含 4 部分：**局部变量表、操作数栈、动态链接、方法返回地址** | 递归过深抛 `StackOverflowError`；单线程栈由 `-Xss` 控制（如 `-Xss256k` 或 `-Xss1m`） |
| **本地方法栈（Native Stack）** | 线程私有 | 为 `native` 本地 C/C++ 方法服务（HotSpot 将其与虚拟机栈合二为一） | 同虚拟机栈 |
| **Java 堆（Heap）** | **线程共享** | 几乎所有对象实例与数组（TLAB 仅是堆内分配加速缓冲，仍属堆）；分**新生代（Eden/S0/S1）**与**老年代** | `java.lang.OutOfMemoryError: Java heap space`；`-Xms` / `-Xmx` / `-XX:MaxRAMPercentage` |
| **方法区 / 元空间（Metaspace）** | **线程共享** | 类元数据、运行时常量池、字段/方法信息、JIT 编译后的热点机器码元数据 | `java.lang.OutOfMemoryError: Metaspace`；**生产务必配置 `-XX:MaxMetaspaceSize=512m`** |

#### 为什么 JDK 8 彻底移除永久代（PermGen），改用元空间（Metaspace）？
1. **消除堆内固定上限 OOM**：永久代属于堆内连续空间，大小受限于 `-XX:MaxPermSize`，大量使用 CGLIB 动态代理、反射、JSP 或 Groovy 脚本时极易打爆永久代；
2. **迁入本地内存（Native Memory）**：Metaspace 直接使用宿主机操作系统本地内存，按需弹性扩展，不再与 Java 堆争夺空间（注意：正因默认无上限，容器化部署**必须显式设置 `-XX:MaxMetaspaceSize`** 防止类加载器泄漏撑爆 Pod 触发 CGroup OOMKill！）；
3. **字符串常量池与静态变量迁入堆中**：自 JDK 7 起字符串常量池（`StringTable`）与类静态变量已全部移至 Java 堆中，受正常 GC 管理，进一步减轻方法区压力。

### 3.2 64 位 HotSpot 对象内存布局与压缩指针（`UseCompressedOops`）

一个普通的 Java 对象在堆内存中由 **3 大块**组成：

1. **对象头（Object Header）**：
   - **Mark Word（8 字节）**：存哈希码、GC 分代年龄（4 bit，最大 15）、锁状态标志与锁指针；
   - **Klass Pointer（类型指针）**：指向方法区中该对象的类元数据。64 位 JVM 下默认开启 `-XX:+UseCompressedClassPointers`，占 **4 字节**（关闭则占 **8 字节**）；
   - **数组长度（Array Length，仅数组对象有）**：占 **4 字节**；
2. **实例数据（Instance Data）**：对象真正存储的字段内容（包含从父类继承的字段）。HotSpot 会按宽度重排字段以减少空洞（顺序：`long/double` → `int/float` → `short/char` → `byte/boolean` → 对象引用 `reference`）；
3. **对齐填充（Padding）**：HotSpot 内存管理系统要求**每个对象的总字节数必须是 8 字节的整数倍**，不足则用填充字节补齐！

**动手算一道经典实战题**：64 位 JVM（默认开启压缩指针）下，`new Object()` 占多少字节？
- `Mark Word (8B)` + `Klass Pointer (4B)` + `实例数据 (0B)` = `12B`；
- 必须向 8 字节对齐 → 补齐 `4B` Padding → **总共占 `16 字节`**！

::: tip 生产架构黄金常识：为什么单台 JVM 堆大小不要设为 `32GB`–`40GB`？
64 位 JVM 开启 **压缩普通对象指针（`-XX:+UseCompressedOops`，默认开启）** 后，对象引用只占 **4 字节（32 bit）** 而不是 8 字节。因为所有对象天然 **8 字节对齐**，地址末尾 3 位永远是 `000`，JVM 存取指针时左移/右移 3 位即可把 32 位偏移的寻址能力扩大 8 倍：`2^32 × 8 字节 = 32GB`！
一旦把 `-Xmx` 设为 **32GB 或更大**，压缩指针会被 JVM **自动强制关闭**，所有引用瞬间从 4 字节膨胀为 8 字节，导致堆内实际能装的对象数反而骤降 15%–25% 且 CPU 缓存命中率下降！因此超大内存机器上通常将 `-Xmx` 封顶在 **`30g`–`31g`**（或直接迈向 `48g+`）。
:::

---

## 四、垃圾回收底层：可达性分析、四种引用与分代算法

### 4.1 为什么 JVM 不用“引用计数法”而用“可达性分析”？

- **引用计数法**：每个对象挂一个计数器，被引用 `+1`、引用失效 `-1`，为 `0` 即回收。致命硬伤是**无法解决对象循环引用**（`a.next = b; b.next = a;` 外部断开后两者计数仍为 `1`，永远泄漏！）；
- **可达性分析（Reachability Analysis）**：从一组被称为 **GC Roots** 的根对象集合出发，沿着引用链（Reference Chain）向下遍历标记；遍历结束后，凡是无法到达的对象即判定为不可达垃圾。

**哪些对象可以充当 GC Roots？（面试高频清单）**
1. 虚拟机栈中各个栈帧的**局部变量表**正在引用的对象；
2. 方法区中类的**静态属性（`static` 字段）**引用的对象；
3. 方法区中**常量**引用的对象（如字符串常量池里的引用）；
4. 本地方法栈中 **JNI（Native 方法）**引用的对象；
5. JVM 内部常驻引用（基本数据类型 `Class`、`NullPointerException` 等常驻异常、系统类加载器）；
6. 所有被 **`synchronized` 同步锁持有**的对象。

### 4.2 Java 四种引用类型全景对比

| 引用级别 | 对应 API | 垃圾回收时机 | 典型工程用途 |
| --- | --- | --- | --- |
| **强引用（Strong）** | `Object o = new Object();` | 只要强引用可达，**宁可抛出 OOM 绝不回收** | 日常绝大多数普通对象引用 |
| **软引用（Soft）** | `SoftReference<T>` | 内存充足时不回收；**即将 OOM 前触发二次回收**释放 | 内存敏感型本地缓存（图片/热点模板，注意结合 LRU 避免软引用队列本身堆积） |
| **弱引用（Weak）** | `WeakReference<T>` | **无论内存是否充足，下一次 GC 扫描到必回收** | `ThreadLocalMap` 的 Entry Key、`WeakHashMap`、规范化映射缓存 |
| **虚引用（Phantom）** | `PhantomReference<T>` | 最弱，`get()` 永远返回 `null`，必须绑定 `ReferenceQueue`；仅用于对象被回收前收到通知 | **堆外直接内存（`DirectByteBuffer`）精准释放**、JDK 9+ `java.lang.ref.Cleaner`（替代废弃的 `finalize()`） |

### 4.3 三大经典垃圾回收算法与分代假说

| 算法 | 核心流程 | 优点 | 缺点 | HotSpot 典型应用区域 |
| --- | --- | --- | --- | --- |
| **标记-清除（Mark-Sweep）** | 标记存活/垃圾 → 直接原地清除垃圾 | 实现简单、无需移动对象 | **产生大量不连续内存碎片**，大对象分配易提前触发 Full GC | CMS 老年代（碎片过多时退化整理） |
| **标记-复制（Mark-Copy）** | 内存一分为二，存活对象紧凑复制到空闲区，清空原区 | **无内存碎片、分配极快（指针碰撞）** | 空间利用率低（HotSpot 新生代按 **`8:1:1` 划分为 Eden : S0 : S1**，仅浪费 10% 空间，辅以老年代分配担保） | **新生代（Young Gen）**——因 98% 对象朝生夕死，需复制的对象极少！ |
| **标记-整理（Mark-Compact）** | 标记存活 → 将所有存活对象向内存一端紧凑滑动 → 清理边界外内存 | **无内存碎片、空间利用率 100%** | **移动对象需更新所有引用地址，STW 停顿时间较长** | 老年代（Parallel Old、G1 Region 间整理） |

**跨代引用优化——卡表（Card Table）与记忆集（Remembered Set）**：
新生代 Minor GC 时，可能存在老年代对象引用了新生代对象。难道每次 Minor GC 都要扫描整个几十 GB 的老年代？当然不！JVM 引入了 **Remembered Set（记忆集）**，在 HotSpot 中落地为 **Card Table（卡表，每个字节代表 512 字节内存块）**：每当写屏障捕获到老年代引用指向新生代时，就把对应卡页标记为 **`Dirty`（脏卡）**，Minor GC 只需把脏卡加入 GC Roots 扫描即可，速度提升百倍！

---

## 五、并发标记核心难点：三色标记法与漏标破局

为了把 STW（Stop-The-World）停顿压到最低，现代收集器（CMS、G1、ZGC）都采用**并发标记**——即 GC 线程和用户业务线程同时运行。一旦用户线程在标记中途修改了对象引用图，就会引发极具深度的**三色标记并发一致性问题**。

### 5.1 三色定义与两种并发误差

三色标记法把对象按扫描进度分为三种颜色：
- **白色**：尚未被 GC 访问过。标记开始时所有对象皆为白；**标记结束仍为白色 = 判定为不可达垃圾**；
- **灰色**：对象自身已被 GC 访问，但**它引用的子对象还没有全部扫描完毕**（扫描波前）；
- **黑色**：对象自身及其**所有直接子引用都已扫描完毕**（安全存活，GC 不会再回头重扫它的子引用）。

并发标记期间，用户线程乱改引用会造成两种截然不同的后果：
1. **多标（浮动垃圾 Floating Garbage）**：原本标黑/标灰的对象在标记中途被用户线程断开引用，本应死亡但本次仍按存活保留。**无安全风险**，等到下一次 GC 自然清理掉即可；
2. **漏标（存活对象被误杀！致命 Bug！）**：原本存活的白色对象在标记结束时竟然还是白色，随后被 GC 惨遭回收导致线上数据错乱/空指针崩溃！

#### 漏标发生的两个充要条件（缺一不可！）

Wilson 于 1994 年在理论上严格证明，并发标记只有**同时满足以下两个条件**时才会发生致命漏标：
- **条件 ①（新增黑→白引用）**：赋值器（用户线程）插入了一条或多条**从黑色对象指向白色对象**的新引用；
- **条件 ②（切断灰→白引用）**：赋值器删除了全部**从灰色对象到该白色对象**的直接或间接引用。

### 5.2 两大工业级破局方案：CMS 增量更新 vs G1 原始快照（SATB）

既然漏标必须同时满足条件 ① 和条件 ②，只要利用 **写屏障（Write Barrier，类似 AOP 切面在每次引用赋值前后插入微小代码）** 破坏其中任意一个条件，就能 100% 杜绝漏标！

| 对比维度 | 增量更新（Incremental Update） | 原始快照（SATB, Snapshot-At-The-Beginning） |
| --- | --- | --- |
| **代表收集器** | **CMS** | **G1**、Shenandoah |
| **破坏的漏标条件** | **破坏条件 ①**（盯紧“新建引用”） | **破坏条件 ②**（盯紧“断开旧引用”） |
| **写屏障拦截时机** | **写后屏障（Post-Write Barrier）** | **写前屏障（Pre-Write Barrier）** |
| **核心修复动作** | 当黑色对象新增指向白色对象的引用时，记录该黑色对象；在并发标记结束后的 **重新标记（Remark）** 阶段，把记录的黑色对象重新当作灰色根扫描一遍 | 当灰色对象即将**删除**指向白色对象的旧引用前，先拦截把即将被断开的白色对象压入 SATB 本地队列；最终标记阶段按快照将其标灰/标黑视为存活 |
| **优缺点权衡** | 浮动垃圾少；但 **Remark 阶段需重新顺着黑色对象深扫引用链，停顿可能较长** | **Remark 阶段只需快速扫 SATB 队列，停顿极短且可控**（极契合 G1 低延迟目标）；代价是会多留少量浮动垃圾到下次 GC 回收 |

### 5.3 图解：三色标记并发漏标成因与 CMS / G1 修复机制

```mermaid
flowchart TB
  subgraph Bug["并发标记漏标场景（两条件同时成立）"]
    direction LR
    B1["黑色对象 A<br/>（已扫描完毕）"]
    G1["灰色对象 B<br/>（正准备扫子引用）"]
    W1["白色对象 C<br/>（真实存活！）"]
    B1 -- "条件①：用户线程新建 A → C" --> W1
    G1 -. "条件②：用户线程断开 B → C" .-> W1
  end

  subgraph Fix["写屏障破局（破坏其一即可杜绝漏标）"]
    direction TB
    CMS["CMS · 增量更新（Incremental Update）<br/>写后屏障拦截 A → C 新引用<br/>Remark 阶段将黑色 A 退回灰色重扫 → 发现 C"]
    G1Fix["G1 · 原始快照（SATB）<br/>写前屏障在断开 B → C 前捕获旧目标 C<br/>将 C 压入 SATB 队列 → 最终标记直接判活"]
  end

  Bug --> CMS
  Bug --> G1Fix
```

---

## 六、主流垃圾收集器演进对比与线上排障速查

### 6.1 从吞吐量到亚毫秒低延迟：主流收集器全景表

| 收集器 | 作用区域 | 核心机制与关键词 | 典型 STW 停顿 | 现状与选型建议 |
| --- | --- | --- | --- | --- |
| **Parallel Scavenge / Old** | 新生代 + 老年代 | 多线程并行复制 / 整理，**吞吐量优先** | 数百 ms ~ 秒级 | JDK 8 默认；适合离线批处理、科学计算，不适合低延迟 Web API |
| **CMS** | 老年代（配 ParNew） | 并发标记-清除 + 增量更新；碎片与 `Concurrent Mode Failure` 退化 Serial Old | 数十 ~ 数百 ms | **JDK 9 废弃，JDK 14 已彻底移除**，仅老旧 JDK 8 系统遗留 |
| **G1（Garbage-First）** | 整堆（逻辑分代） | 堆划为等大 **Region（1MB–32MB）** + **Humongous 大对象区** + RSet + SATB + 可预测停顿模型（`-XX:MaxGCPauseMillis=200`），回收价值最高的 Region（Young GC / **Mixed GC**） | 几十 ~ 200 ms | **JDK 9–21 默认收集器**；4GB–64GB 堆通用生产最稳首选 |
| **ZGC** | 整堆 | **染色指针（Colored Pointers，元数据刻在 64 位指针高位）+ 读屏障（Load Barrier）**实现**并发标记与并发转移**，停顿几乎与堆大小无关！ | **亚毫秒（< 1 ms）** | JDK 15 转正；**JDK 21（JEP 439）推出分代 ZGC**（`-XX:+UseZGC -XX:+ZGenerational`，JDK 23 默认分代），对延迟极致敏感或超大堆（数十 GB ~ TB）服务终极利器 |

### 6.2 线上 JVM 排障黄金命令速查表

生产遇到 CPU 100%、接口尖刺、OOM 或死锁时，按以下标准命令链路快速取证：

| 排障目标 | 常用命令（JDK 8–21 通用） | 关键关注点与避坑提示 |
| --- | --- | --- |
| **定位 Java 进程与启动参数** | `jps -lvm` | 快速核对 PID、堆参数、GC 收集器及容器配置 |
| **实时盯防 GC 频率与老年代水位** | `jstat -gcutil <pid> 1000 10` | 重点看 `O`（老年代占比持续逼近 100%）、`FGC`/`FGCT`（Full GC 频次与总耗时）、`M`（Metaspace 占比） |
| **排查死锁与 CPU 100% 热点线程** | `top -Hp <pid>` → `printf '%x\n' <tid>` → `jstack -l <pid>` | 定位高 CPU 线程的 16 进制 `nid`，同时 `jstack` 文末自动标出 `Found one Java-level deadlock` |
| **分析堆对象分布与内存泄漏** | `jmap -histo <pid> \| head -n 30`<br/>`jcmd <pid> GC.heap_dump /tmp/heap.hprof` | **高危避坑**：线上慎直接执行带 `:live` 的 `jmap -histo:live` 或 `jmap -dump:live`，会强行触发 Full GC 造成服务长时间 STW！务必提前配好 `-XX:+HeapDumpOnOutOfMemoryError`，配合 MAT / JProfiler 离线分析 |
| **开启统一 GC 日志（JDK 9+）** | `-Xlog:gc*:file=/var/log/app/gc.log:time,uptime,level,tags:filecount=5,filesize=20M` | 替代老旧的 `-XX:+PrintGCDetails`，支持按文件数和体积自动滚动切割，防止撑爆磁盘 |

---

## 七、随堂小测验

通过两道硬核原理题检验对类加载机制与并发三色标记的理解深度：

<QuizCard
  title="类加载初始化与双亲委派机制自测"
  question="关于 JVM 类加载机制、主动/被动引用及双亲委派模型，以下哪项表述是完全正确的？"
  :options="[
    '通过子类访问父类定义的普通 static 字段（SubClass.parentStaticVal）会同时触发父类和子类的 <clinit>() 初始化',
    '只要自定义一个类叫 java.lang.String 并放在 classpath 最前面，就能利用应用类加载器覆盖掉 JDK 自带的 String 类',
    'JDBC 的 DriverManager 位于核心/平台类库中，借助线程上下文类加载器（TCCL）反向委派给 AppClassLoader 加载厂商驱动，是打破双亲委派的经典案例',
    '两个类只要字节码内容完全一致且全限定名相同，即使由两个不同的自定义 ClassLoader 实例分别加载，在 JVM 中也属于同一个 Class'
  ]"
  :answer="2"
  explanation="选项 C 完全正确：DriverManager 无法通过上层类加载器直接加载位于业务 classpath 下的数据库驱动，因此利用 Thread.currentThread().getContextClassLoader() 反向委派加载实现类，是打破双亲委派的教科书案例。选项 A 错误：通过子类访问父类静态字段属于被动引用，只初始化父类、不初始化子类；选项 B 错误：双亲委派会先委派给 Bootstrap ClassLoader 加载核心库 String，杜绝篡改；选项 D 错误：JVM 中类的唯一性由“全限定名 + 类加载器实例”共同决定，不同类加载器加载的同份字节码互不相等，强转会抛 ClassCastException。"
/>

<QuizCard
  title="三色标记并发漏标与写屏障自测"
  question="在并发垃圾回收的三色标记算法中，CMS 的增量更新（Incremental Update）与 G1 的原始快照（SATB）分别通过破坏哪一个条件来解决并发漏标问题？"
  :options="[
    '两者都只在标记结束后全堆重新扫描所有对象，不使用任何写屏障',
    'CMS 增量更新通过写后屏障记录“黑色对象新增指向白色对象的引用”（破坏条件 ①）；G1 SATB 通过写前屏障记录“灰色对象即将删除指向白色对象的引用”（破坏条件 ②）',
    'CMS 采用写前屏障防止浮动垃圾产生；G1 采用写后屏障确保绝对不产生任何浮动垃圾',
    '三色标记中的“多标（浮动垃圾）”会导致存活对象被错误回收，因此比“漏标”危害更严重'
  ]"
  :answer="1"
  explanation="选项 B 精准命中核心：漏标要求同时满足“黑→白新增引用（条件 ①）”与“灰→白全部断开（条件 ②）”。CMS 的增量更新用写后屏障截获新建的黑→白引用并在 Remark 阶段重扫黑对象（破坏条件 ①）；G1 的 SATB 用写前屏障在灰→白引用被删除前把白色目标记录入队列保活（破坏条件 ②），Remark 极快但可能留存少量浮动垃圾。选项 D 说反了：浮动垃圾本次不回收留待下次 GC，完全安全；漏标误杀存活对象才是致命 Bug。"
/>
