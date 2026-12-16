---
title: Java 泛型完全详解
description: 系统拆解 Java 泛型的设计动机、定义语法、边界与递归限定、通配符与 PECS 黄金法则、类型擦除与桥方法底层原理、运行时反射 Super Type Token、8 大经典限制与现代 Java 最佳实践。
---

# Java 泛型完全详解

泛型（Generics）自 Java 5（JSR 14）引入以来，已成为整个 Java 集合框架、并发工具、Stream API 以及 Spring / Jackson / MyBatis 等主流框架的基石。然而在工程实践中，很多开发者对泛型的理解仍停留在 `List<String>` 的表层——一遇到 `<? extends T>` 与 `<? super T>` 的选型、类型擦除引发的重载冲突或运行期泛型反序列化便容易踩坑。

本文将从**为什么需要泛型**出发，沿着「**语法体系 → 边界与 PECS → 字节码擦除与桥方法 → 运行期反射保留机制 → 8 大限制避坑 → 现代 Java 实战**」的完整脉络，一次性把 Java 泛型讲透。

---

## 一、为什么需要泛型？

### 1.1 Java 5 之前的痛点：`Object` + 强制类型转换

在没有泛型的时代，要想编写一个“既能存 `String`、又能存 `Integer`”的通用容器，唯一手段是把元素类型声明为顶层父类 `Object`：

```java
// Java 5 之前的原始集合写法（存在严重类型隐患）
List rawList = new ArrayList();
rawList.add("DevCraft");
rawList.add(2026); // 编译器完全不拦截：Integer 也是 Object

for (Object item : rawList) {
    // 必须手动强转；遍历到第 2 个元素时运行期直接抛出 ClassCastException！
    String text = (String) item;
    System.out.println(text.toUpperCase());
}
```

这种设计在大型工程中会埋下三颗定时炸弹：
1. **错误暴露太晚**：写入脏数据时编译器毫无察觉，直到线上运行到读取强转的那一行才抛出 `ClassCastException`；
2. **样板强转泛滥**：每次取值都充斥着 `(Order) map.get(id)`，代码冗长且可读性差；
3. **契约不自明**：方法签名 `List queryOrders()` 无法表达集合里装的是 `Order` 还是 `OrderDTO`，只能靠注释和口口相传。

### 1.2 泛型的两大核心价值

引入泛型（本质是**参数化类型 / Parameterized Types**——把“类型”像方法参数一样传进去）后，上述问题迎刃而解：

```java
// 使用泛型：编译期即锁定元素类型
List<String> tags = new ArrayList<>();
tags.add("Java");
// tags.add(2026); // 编译直接报错：incompatible types: int cannot be converted to String

for (String tag : tags) {
    // 无需显式强转，编译器自动保障类型安全
    System.out.println(tag.toUpperCase());
}
```

| 维度 | 无泛型（`Object` 方案） | 使用泛型（`<T>` 参数化类型） |
| --- | --- | --- |
| **错误发现时机** | 运行期抛出 `ClassCastException` | **编译期**直接拦截非法类型写入 |
| **显式强转** | 每处读取都要手动 `(Type)` 强转 | 消除显式强转，由编译器自动插入安全校验 |
| **代码复用** | 要么丧失类型安全，要么为每种类型复制多份代码 | 一套算法/容器逻辑安全复用于任意引用类型 |
| **API 可读性** | 需查文档或看源码才能知道元素类型 | 方法签名即强契约，IDE 自动补全精准提示 |

---

## 二、泛型的 3 种定义与用法

Java 泛型可以定义在**类、接口、方法（含构造器）**三个层级。在开始前，先记住业界通用的类型参数命名约定：

| 占位符 | 英文含义 | 典型使用场景 |
| --- | --- | --- |
| `T` | Type | 通用类型参数（最常见），多个类型可顺延 `S`、`U`、`V` |
| `E` | Element | 集合元素类型，如 `List<E>`、`Set<E>` |
| `K` / `V` | Key / Value | 键值对映射类型，如 `Map<K, V>`、`Cache<K, V>` |
| `R` | Return / Result | 函数式接口或异步任务的返回值类型，如 `Function<T, R>` |
| `N` | Number | 数值类型，如 `<N extends Number>` |

### 2.1 泛型类与子类继承的 3 种模式

泛型类在类名后声明一个或多个类型参数（如 `Box<T>`、`Pair<K, V>`）：

```java
public class Pair<K, V> {
    private final K key;
    private final V value;

    public Pair(K key, V value) {
        this.key = key;
        this.value = value;
    }

    public K getKey() { return key; }
    public V getValue() { return value; }
}
```

当子类继承泛型父类 `abstract class BaseRepository<T, ID>` 时，有 **3 种典型模式**：

```java
abstract class BaseRepository<T, ID> {
    public abstract T findById(ID id);
}

// 模式 1：子类完全指定具体类型（最常见于业务 DAO）
class UserRepository extends BaseRepository<User, Long> {
    @Override
    public User findById(Long id) {
        return new User(id, "Alice");
    }
}

// 模式 2：子类延续全部或部分类型参数，甚至追加新参数（常见于通用基类）
class CachedRepository<T, ID, C> extends BaseRepository<T, ID> {
    private C cacheClient;

    @Override
    public T findById(ID id) {
        return null;
    }
}

// 模式 3（反例警告）：继承时不写类型参数，父类退化为原始类型（Raw Type），T 和 ID 变为 Object
@SuppressWarnings("rawtypes")
class RawRepository extends BaseRepository {
    @Override
    public Object findById(Object id) {
        return null;
    }
}
```

### 2.2 泛型接口

泛型接口的声明与实现规则与泛型类完全一致：实现类既可以在 `implements` 时**锁定具体类型**，也可以**保留泛型参数**推迟到实例化时再指定。

```java
public interface Converter<S, T> {
    T convert(S source);
}

// 方式 1：实现类直接锁定具体类型
public class StringToIntConverter implements Converter<String, Integer> {
    @Override
    public Integer convert(String source) {
        return Integer.valueOf(source.trim());
    }
}

// 方式 2：实现类继续保持泛型，交给调用方决定具体类型
public class IdentityConverter<T> implements Converter<T, T> {
    @Override
    public T convert(T source) {
        return source;
    }
}
```

### 2.3 泛型方法（重点拆解）

初学者最容易混淆的概念是：**“方法里用到了 `T`”不等于“泛型方法”**。只有**在修饰符之后、返回值之前显式声明了 `<...>` 类型参数列表**的方法，才是真正的泛型方法。

```java
public class Box<T> {
    private T value;

    public Box(T value) {
        this.value = value;
    }

    // ① 这只是普通实例方法：复用了类上声明的类型参数 T
    public T getValue() {
        return value;
    }

    // ② 这才是真正的泛型方法：在返回值前声明了独立的类型参数 <R>
    public <R> R map(Function<T, R> mapper) {
        return mapper.apply(value);
    }

    // ③ 静态方法无法访问类的 T，必须自己声明为泛型方法
    public static <E> Box<E> of(E element) {
        return new Box<>(element);
    }
}
```

::: warning 两大高频坑点：静态方法与同名遮蔽（Shadowing）
1. **为什么 `static` 方法不能直接用类的类型参数 `T`？**
   类的类型参数 `T` 只有在创建对象（如 `new Box<String>()`）时才会被绑定；而 `static` 方法归属于类本身，在没有实例化对象时即可直接通过 `Box.of(...)` 调用，因此编译期根本无从得知类的 `T` 是什么，必须自己在方法上声明 `<E>`。
2. **避免在泛型方法上声明与类同名的 `<T>`**：
   如果在 `Box<T>` 里写 `public <T> void print(T input)`，方法级的 `<T>` 会**遮蔽（Shadow）**类级的 `T`！此时 `Box<String>` 的实例调用 `box.print(123)` 居然能编译通过，极易误导阅读者。最佳实践是方法级参数换用不同字母（如 `<E>`、`<R>`、`<U>`）。
:::

#### 泛型构造器与类型推断

- **泛型构造器**：哪怕类本身不是泛型类，构造器也可以独立声明类型参数：
  ```java
  public class AuditLog {
      private final String detail;

      public <T extends CharSequence> AuditLog(T message) {
          this.detail = message.toString();
      }
  }
  ```
- **钻石运算符 `<>` 与类型推断**：
  - **Java 7** 引入钻石运算符：`Map<String, List<Integer>> index = new HashMap<>();`，编译器根据左侧目标类型自动推断右侧实参。
  - **Java 8** 大幅增强了目标类型推断（JEP 101），允许把 `Collections.emptyList()` 直接作为方法参数传入而无需显式指定类型；仅当上下文确实无法推断时，才使用显式类型实参语法：
    ```java
    // Java 8+ 可自动推断目标类型为 List<String>
    processTags(Collections.emptyList());

    // 上下文不足时，通过“点号后紧跟 <类型>”显式传参
    List<String> empty = Collections.<String>emptyList();
    ```

---

## 三、类型边界（Bounded Type Parameters）与递归类型限定

默认情况下，无界类型参数 `<T>` 在方法体内只能调用 `Object` 的方法（如 `equals`、`hashCode`、`toString`）。如果需要调用特定父类或接口的能力，就必须使用**类型边界**。

### 3.1 上界与多重边界

使用 `extends` 关键字限定类型参数的上界（Upper Bound）：

```java
// 单上界：T 必须是 Number 或其子类（如 Integer、Double、BigDecimal）
public static <T extends Number> double sum(List<T> numbers) {
    double total = 0.0;
    for (T n : numbers) {
        total += n.doubleValue(); // 因为有 Number 上界，可直接调用 doubleValue()
    }
    return total;
}

// 多重边界：用 & 连接，类最多只能有 1 个且必须排在第 1 位，后面可接任意多个接口
public static <T extends Number & Comparable<T> & Serializable> T clampPositive(T val, T max) {
    if (val.doubleValue() < 0) {
        throw new IllegalArgumentException("Must be non-negative");
    }
    return val.compareTo(max) > 0 ? max : val;
}
```

::: info 为什么限定接口时也写 `extends` 而不是 `implements`？
在 Java 泛型语法中，`extends` 不代表类继承关键字，而是统一表达类型论中的 **子类型约束（Subtype Bound，即 is-a 关系）**——无论上界是普通类、抽象类还是接口，一律使用 `extends`。
:::

### 3.2 递归类型限定（Recursive Type Bound）与进阶版

在编写“可互相比较”的通用算法（如求最大值、排序）时，经典写法是**递归类型限定**：

```java
// 基础递归限定：要求 T 实现了 Comparable<T>，即能和“同类对象”比较
public static <T extends Comparable<T>> T maxBasic(Collection<T> items) {
    Iterator<T> it = items.iterator();
    if (!it.hasNext()) {
        throw new IllegalArgumentException("Collection must not be empty");
    }
    T best = it.next();
    while (it.hasNext()) {
        T current = it.next();
        if (current.compareTo(best) > 0) {
            best = current;
        }
    }
    return best;
}
```

看似完美，但放到真实 JDK 类层次里却会卡壳！思考这样一个真实场景：
- JDK 中的 `ScheduledFuture<V>` 继承了 `Delayed`；
- `Delayed` 继承了 `Comparable<Delayed>`；
- 因此 `ScheduledFuture<V>` 实现的是 `Comparable<Delayed>`，而**不是** `Comparable<ScheduledFuture<V>>`！

如果此时调用 `maxBasic(List<ScheduledFuture<?>>)`，编译器会直接报错，因为 `ScheduledFuture` 不满足 `T extends Comparable<T>`。

#### 终极解法：`<T extends Comparable<? super T>>`

将边界放宽为“只要 `T` **或者 `T` 的某个父类/父接口** 实现了比较器即可”：

```java
// 进阶版：与 JDK Collections.max / Stream.sorted 保持一致的工业级签名
public static <T extends Comparable<? super T>> T max(Collection<? extends T> items) {
    Iterator<? extends T> it = items.iterator();
    if (!it.hasNext()) {
        throw new IllegalArgumentException("Collection must not be empty");
    }
    T best = it.next();
    while (it.hasNext()) {
        T current = it.next();
        if (current.compareTo(best) > 0) {
            best = current;
        }
    }
    return best;
}
```

这一行签名凝聚了泛型的全部精髓：`Comparable<? super T>` 允许 `ScheduledFuture` 复用父接口 `Delayed` 定义的 `compareTo(Delayed)`（因为 `Comparable` 消费 `T`，遵循后文的 **Consumer Super**），而入参 `Collection<? extends T>` 允许传入任意子类型集合（生产者用 **Producer Extends**）。

---

## 四、通配符、不变性、协变、逆变与 PECS 黄金法则

这是 Java 泛型中最核心、也最容易产生理解偏差的一章。先建立三个精确的类型论术语：假设 `Integer` 是 `Number` 的子类型（记作 `Integer <: Number`），对于容器类型 `F<T>`：

- **协变（Covariant）**：`F<Integer> <: F<Number>`（方向相同）；
- **逆变（Contravariant）**：`F<Number> <: F<Integer>`（方向相反）；
- **不变（Invariant）**：`F<Integer>` 与 `F<Number>` **不存在任何继承关系**。

### 4.1 数组协变 vs 泛型不变

在 Java 中，**数组是协变的**，而 **泛型是不变的**。看一段经典对比：

```java
// ① 数组是协变的：编译期放行，运行期暴雷！
Integer[] intArr = new Integer[] { 1, 2, 3 };
Number[] numArr = intArr;     // 编译通过：Integer[] 是 Number[] 的子类型
numArr[0] = 3.14;             // 编译通过，但运行期抛出 ArrayStoreException！

// ② 泛型是不变的：在编译期直接堵死漏洞
List<Integer> intList = new ArrayList<>();
// List<Number> numList = intList; // 编译报错！Incompatible types
```

**反证法秒懂为什么 `List<Integer>` 不能是 `List<Number>` 的子类**：
假设 `List<Number> numList = intList;` 合法，那么接下来执行 `numList.add(3.14)` 必然也合法（`Double` 是 `Number` 的子类）。可 `numList` 底层指向的明明是 `intList`，这就把一个 `Double` 塞进了 `List<Integer>`，后续从 `intList.get(0)` 读取 `Integer` 时就会当场崩溃。Java 选择让泛型**默认不变**，正是为了把此类隐患彻底扼杀在编译阶段。

### 4.2 图解：协变、不变与通配符子类型及读写边界

泛型默认不变带来了安全，但也降低了 API 灵活性（比如一个只读求和方法接收 `List<Number>` 却无法传入 `List<Integer>`）。为了在不牺牲类型安全的前提下恢复受控的协变与逆变，Java 引入了**通配符（Wildcards）**：

```mermaid
flowchart TB
  subgraph Arr["数组：协变（运行期校验）"]
    direction TB
    IA["Integer[]"] --> NA["Number[]<br/>可指向 Integer[]<br/>写 Double 运行期抛异常"]
    NA --> OA["Object[]"]
  end

  subgraph Gen["泛型：不变 + 通配符 PECS（编译期保护）"]
    direction TB
    Top["List&lt;?&gt;<br/>参数化 List 共同父类型<br/>读 Object · 禁写非 null"]

    Ext["List&lt;? extends Number&gt;<br/>协变 · Producer<br/>✓ 读出为 Number<br/>✗ 禁写非 null"]
    Sup["List&lt;? super Integer&gt;<br/>逆变 · Consumer<br/>✓ 写入 Integer 及子类<br/>✗ 读出仅 Object"]

    LI["List&lt;Integer&gt;"]
    LD["List&lt;Double&gt;"]
    LN["List&lt;Number&gt;"]
    LO["List&lt;Object&gt;"]

    LI --> Ext
    LD --> Ext
    LN --> Ext

    LI --> Sup
    LN --> Sup
    LO --> Sup

    Ext --> Top
    Sup --> Top

    LI -. "默认不变：无继承" .- LN
  end
```

### 4.3 `List<?>`、`List<Object>` 与原始类型 `List` 三者对比

| 对比维度 | 无界通配符 `List<?>` | 参数化 `List<Object>` | 原始类型 `List`（Raw Type） |
| --- | --- | --- | --- |
| **可接收实参** | 任意参数化列表（`List<String>`、`List<Integer>` 等） | **仅能接收** `List<Object>`（因泛型不变） | 任意列表（兼容遗留代码） |
| **读取元素类型** | `Object` | `Object` | `Object` |
| **写入限制** | **禁止写入任何非 `null` 元素** | 可写入任意 `Object` 子类 | 任意写入（触发 `unchecked` 警告） |
| **类型安全** | **高**（编译期严格保护集合不被污染） | **高** | **无**（极易造成堆污染和运行期崩溃） |
| **适用场景** | 只关心集合大小/遍历打印/不依赖具体类型的方法 | 明确要混合存放多种对象的异构集合 | **新代码严禁使用** |

### 4.4 上界通配符 `<? extends T>` 与下界通配符 `<? super T>` 读写推演

#### 1. 为什么 `List<? extends Number>` 不能 `add(1)` 或 `add(3.14)`？

很多同学会直觉困惑：“`Integer` 和 `Double` 都是 `Number`，为什么往 `List<? extends Number>` 里加都不行？”

关键在于 **`? extends Number` 表示的是“某一个具体但未知的 `Number` 子类”**，而不是“任意 `Number` 的混合集合”：
- 运行时它可能指向 `List<Integer>`，也可能指向 `List<Double>`，甚至可能是 `List<BigDecimal>`；
- 如果编译器允许 `list.add(1)`，而实际对象是 `List<Double>`，就会立刻破坏集合的类型纯洁性；
- 唯一能安全放入任何引用类型集合的值只有 `null`；
- 反过来，**读取时绝对安全**：无论里面实际存的是 `Integer` 还是 `Double`，向上转型为 `Number` 永远成立！

```java
List<Integer> ints = Arrays.asList(1, 2, 3);
List<? extends Number> producer = ints;
Number first = producer.get(0); // ✓ 安全：一定可以当作 Number 读取
// producer.add(4);             // ✗ 编译报错：捕获类型未知，禁止写入
producer.add(null);             // 仅 null 语法合法（Arrays.asList 定长列表运行期会抛 UnsupportedOperationException）
```

#### 2. 为什么 `List<? super Integer>` 可以写入 `Integer`，却只能读出 `Object`？

`? super Integer` 表示“`Integer` 或它的某一个父类（`Integer`、`Number` 或 `Object`）”：
- **写入安全**：无论底层的真实集合是 `List<Integer>`、`List<Number>` 还是 `List<Object>`，装入一个 `Integer`（以及 `Integer` 的假想子类）都完全合法！
- **读取受限**：因为底层有可能是 `List<Object>`，取出的元素可能是任意对象，编译器唯一能兜底的共同上界就是 `Object`。

```java
List<? super Integer> consumer = new ArrayList<Number>();
consumer.add(42);               // ✓ 安全：Integer 可写入 Integer/Number/Object 任意父容器
// consumer.add(3.14);          // ✗ 编译报错：如果底层是 List<Integer>，装不下 Double
Object item = consumer.get(0);  // 读出只能保证是 Object
```

### 4.5 PECS 黄金法则与 JDK `Collections.copy` 源码拆解

Joshua Bloch 在 *Effective Java* 中总结了这条几乎解决 95% 通配符选型难题的口诀——**PECS（Producer Extends, Consumer Super）**：

> **站在“参数容器”的视角判断**：
> - 如果你的方法只需要**从容器里读取数据**（容器是数据**生产者 Producer**），使用 `<? extends T>`；
> - 如果你的方法需要**往容器里写入数据**（容器是数据**消费者 Consumer**），使用 `<? super T>`；
> - 如果既要读又要写精确类型，就**不要使用通配符**，直接使用精确类型 `<T>`。

JDK 标准库 `java.util.Collections.copy` 是 PECS 最教科书级的示范：

```java
// JDK 源码签名：把 src（生产者）中的元素复制到 dest（消费者）中
public static <T> void copy(List<? super T> dest, List<? extends T> src) {
    int srcSize = src.size();
    if (srcSize > dest.size()) {
        throw new IndexOutOfBoundsException("Source does not fit in dest");
    }
    for (int i = 0; i < srcSize; i++) {
        // src 生产 T，dest 消费 T
        dest.set(i, src.get(i));
    }
}
```

看看这套签名带来的威力：你可以直接把 `List<Integer>`（`? extends Number`）复制到 `List<Number>` 或 `List<Object>`（`? super Number`）中，既最大程度提升了 API 兼容性，又在编译期死死防住了把 `dest` 和 `src` 参数顺序写反的低级事故！

### 4.6 通配符捕获（Wildcard Capture）与 `swapHelper` 技巧

假设我们要写一个交换列表两个位置元素的公开方法，为了对调用方足够友好，签名希望写成无界通配符 `swap(List<?> list, int i, int j)`：

```java
public static void swapBroken(List<?> list, int i, int j) {
    // ✗ 编译报错！list.get(i) 返回的是未知捕获类型 CAP#1，
    // 编译器无法确认 CAP#1 能写回 List<?> 中
    // list.set(i, list.set(j, list.get(i)));
}
```

解决方法是引入一个**私有的泛型辅助方法**，借助类型推断把匿名通配符 `?` **捕获（Capture）** 为具名类型参数 `T`：

```java
public static void swap(List<?> list, int i, int j) {
    swapHelper(list, i, j); // 编译器将 ? 捕获为具体的类型变量 T
}

private static <T> void swapHelper(List<T> list, int i, int j) {
    // 在此作用域内，读写面对的是同一个确切类型 T，完全合法！
    T temp = list.get(i);
    list.set(i, list.get(j));
    list.set(j, temp);
}
```

这套“**对外暴露简洁通配符 API，对内委托私有 `<T>` 辅助方法**”的惯用法在 JDK `Collections.swap` 和 `Collections.reverse` 源码中被广泛采用。

---

## 五、底层实现原理：类型擦除（Type Erasure）与桥方法（Bridge Method）

理解了表层语法后，必须深入 `javac` 与字节码层面——Java 几乎所有反直觉的泛型限制，根源全在于**类型擦除**。

### 5.1 为什么 Java 采用“伪泛型”（擦除）而非 C# 的“真泛型”？

与 C# 在 CLR 虚拟机层面原生保留运行期泛型（Reified Generics，`List<int>` 和 `List<string>` 在运行期是两个不同的类型）不同，Java 5 发布时生态中已有海量基于 Java 1.4 编译好的 `.class` 字节码和第三方库。为了实现**二进制向后兼容（Migration Compatibility）**——让老代码无需重新编译即可与新泛型集合互操作，同时不推翻 JVM 指令集架构——Java 团队选择了**仅在编译期执行泛型检查，生成字节码前擦除类型参数**的方案。

### 5.2 图解：从泛型源码到 `.class` 字节码的全流程

```mermaid
flowchart TD
  Src["泛型源码 (.java)<br/>Node&lt;T&gt; 与 IntegerNode"]
  Src --> Check["javac 编译期校验<br/>类型匹配与边界检查<br/>类型推断与通配符捕获"]

  Check --> Erase["类型擦除（Type Erasure）<br/>&lt;T&gt; / &lt;?&gt; → Object<br/>&lt;T extends A &amp; B&gt; → A"]

  Erase --> Cast["1. 插入 checkcast<br/>调用点自动安全强转"]
  Erase --> Bridge["2. 生成桥方法<br/>bridge setData(Object)<br/>委派 setData(Integer)"]
  Erase --> Sig["3. 写入 Signature<br/>保留类/父类/字段/方法签名"]

  Cast --> ClassFile["标准 .class 字节码<br/>JVM 兼容执行 + 反射可读"]
  Bridge --> ClassFile
  Sig --> ClassFile
```

#### 擦除的 3 条核心规则

1. **无界类型参数与通配符**：`<T>`、`<?>` 擦除为 `Object`；
2. **有界类型参数**：`<T extends Number & Comparable<T>>` 擦除为**第一个上界** `Number`（这就是前面规定多重边界中类必须排第一的底层原因！当代码调用 `Comparable` 的方法时，编译器会在调用点插入向 `Comparable` 的 `checkcast`）；
3. **自动插入强转**：你在源码里省掉的 `(String)` 强转并没有消失，而是由 `javac` 在读取结果的位置自动生成了 `checkcast java/lang/String` 指令。

### 5.3 桥方法（Bridge Method）：类型擦除如何维持多态？

看下面这段极其经典的父子类代码：

```java
public class Node<T> {
    public T data;

    public void setData(T data) {
        this.data = data;
    }
}

public class IntegerNode extends Node<Integer> {
    @Override
    public void setData(Integer data) {
        super.setData(data);
    }
}
```

现在把类型参数擦除掉，看看会发生什么冲突：
- 父类 `Node` 擦除后的方法签名是：`public void setData(Object data)`；
- 子类 `IntegerNode` 声明的方法签名是：`public void setData(Integer data)`。

参数列表根本不一样！在 JVM 看来，这压根不是**重写（Override）**，而是**重载（Overload）**！如果不做处理，多态调用 `Node node = new IntegerNode(); node.setData(...)` 就会直接调到父类 `Node.setData(Object)` 而跳过子类覆盖逻辑。

为了保证 Java 的多态语义不崩塌，`javac` 会悄悄在 `IntegerNode` 的字节码中合成一个**桥方法（Bridge Method）**。使用 `javap -c -p IntegerNode` 查看，等效字节码结构如下：

```text
// 1. 开发者手写的重写方法
public void setData(java.lang.Integer);
  Code:
     0: aload_0
     1: aload_1
     2: invokespecial #Method Node.setData:(Ljava/lang/Object;)V
     5: return

// 2. javac 自动生成的桥方法（flags 含 ACC_BRIDGE | ACC_SYNTHETIC）
public void setData(java.lang.Object);
  flags: (0x1041) ACC_PUBLIC, ACC_BRIDGE, ACC_SYNTHETIC
  Code:
     0: aload_0
     1: aload_1
     2: checkcast     #Class java/lang/Integer   // 先做类型强转校验
     5: invokevirtual #Method IntegerNode.setData:(Ljava/lang/Integer;)V // 再委派给真正的子类方法
     8: return
```

::: tip 工程反射避坑：过滤桥方法
如果你编写框架代码，用 `clazz.getDeclaredMethods()` 扫描类上的方法（如解析注解或动态代理），会同时扫出开发者的方法和编译器合成的桥方法！务必配合 `!method.isBridge() && !method.isSynthetic()` 进行过滤。
:::

### 5.4 堆污染（Heap Pollution）与 `@SafeVarargs`

当一个参数化类型的变量指向了不属于该参数化类型的对象时，就发生了**堆污染（Heap Pollution）**。泛型与可变参数（Varargs，`T...`）结合时最容易触发堆污染——因为 `T...` 底层会被编译器翻译为数组 `T[]`（擦除后为 `Object[]`），而数组又是协变的！

```java
// 危险反例：泛型可变参数引发堆污染
static void dangerous(List<String>... stringLists) {
    Object[] array = stringLists;              // 合法！因为数组是协变的（List[] 是 Object[] 子类）
    List<Integer> intList = Arrays.asList(42);
    array[0] = intList;                        // 擦除后数组运行时类型是 List[]，放行写入，堆已被污染！
    String first = stringLists[0].get(0);      // 运行期在此处爆炸：ClassCastException: Integer -> String
}
```

正因为如此，只要方法声明了非具体化类型（Non-reifiable Type）的可变参数，编译器就会发出 `Possible heap pollution from parameterized vararg type` 警告。如果方法体确实**只做安全读取**，可以添加 `@SafeVarargs` 注解消除调用方的警告：

```java
@SafeVarargs
public static <T> List<T> asMutableList(T... elements) {
    // 安全前提 1：不往 elements 数组中写入新元素
    // 安全前提 2：不把 elements 数组引用暴露（return 或传递给不安全方法）给外部
    List<T> result = new ArrayList<>(elements.length);
    Collections.addAll(result, elements);
    return result;
}
```

::: info `@SafeVarargs` 的修饰符限制
- **Java 7–8**：仅允许标注在 `static`、`final` 方法或构造器上（因为不能被子类重写，保证安全承诺不会被子类破坏）；
- **Java 9+**：扩展允许标注在 `private` 实例方法上（`private` 同样不可被重写）。
:::

---

## 六、擦除后到底保留了什么？运行时反射获取泛型真实类型

很多面试题和博客以讹传讹：“Java 类型擦除后，运行时完全拿不到泛型类型。”——**这句话只对了一半！**

### 6.1 字节码 `Signature` 属性：保留清单 vs 擦除清单

JVM 规范（JVMS §4.7.9.1）规定，`.class` 文件的常量池与元数据区存在一个专门的 **`Signature` 属性**。只要泛型信息写在**类/接口定义、父类/父接口声明、成员变量、方法签名**等“声明级别”位置，编译期都会完整写入 `Signature` 属性供反射读取；真正被擦除且无法找回的，是**方法体内部的局部变量**和**运行期普通实例对象**的类型实参。

| 泛型出现位置 | 典型写法 | `Signature` 保留 | 运行期反射获取方式 |
| --- | --- | --- | --- |
| **父类泛型声明** | `class UserDao extends BaseDao<User>` | **保留** | **可以**：`clazz.getGenericSuperclass()` |
| **父接口泛型声明** | `class Impl implements Converter<String, Integer>` | **保留** | **可以**：`clazz.getGenericInterfaces()` |
| **类的成员变量** | `private Map<String, Order> cache;` | **保留** | **可以**：`field.getGenericType()` |
| **方法形参 / 返回值** | `List<User> find(Set<Long> ids)` | **保留** | **可以**：`method.getGenericParameterTypes()` / `getGenericReturnType()` |
| **直接创建实例** | `new ArrayList<String>()` | **不保留** | **不可以**：`list.getClass()` 仅返回 `ArrayList.class` |
| **方法局部变量** | `List<String> local = ...` | **不保留** | **不可以**：字节码仅存原始 `List`（不可依赖反射） |

```java
// 经典验证：两个参数化实例在运行期共享同一个 Class 对象
List<String> sList = new ArrayList<>();
List<Integer> iList = new ArrayList<>();
System.out.println(sList.getClass() == iList.getClass()); // true（均为 java.util.ArrayList）
```

### 6.2 `java.lang.reflect.Type` 5 大子类型全景表

反射读取 `Signature` 属性时，返回的是 `java.lang.reflect.Type` 接口的 5 种具体实现，精准对应 Java 类型系统的全部形态：

| `Type` 子类型 | 代表的 Java 类型 | 典型示例 | 核心反射方法 |
| --- | --- | --- | --- |
| `Class<?>` | 具体类、接口、基本类型、普通数组、原始类型 | `String`、`int`、`String[]`、`List` | `getName()`、`getComponentType()` |
| `ParameterizedType` | **参数化类型**（最常用） | `List<String>`、`Map<String, List<User>>` | `getRawType()`、`getActualTypeArguments()`、`getOwnerType()` |
| `TypeVariable<D>` | 类型变量占位符 | `T`、`K`、`E`（如 `class Box<T>` 中的 `T`） | `getName()`、`getBounds()`、`getGenericDeclaration()` |
| `GenericArrayType` | 泛型数组（元素是参数化类型或类型变量） | `T[]`、`List<String>[]` | `getGenericComponentType()` |
| `WildcardType` | 通配符类型 | `? extends Number`、`? super Integer` | `getUpperBounds()`、`getLowerBounds()` |

### 6.3 Super Type Token 实战原理：手写精简版 `TypeReference<T>`

在使用 Jackson、FastJSON、Gson 或 Spring `RestTemplate` / `WebClient` 反序列化嵌套泛型 JSON（例如 `ApiResult<List<User>>`）时，你一定写过这段代码：

```java
// Jackson 经典用法：为什么后面一定要带一对空花括号 {}？
List<User> users = objectMapper.readValue(json, new TypeReference<List<User>>() {});
```

如果只传 `List.class`，因为类型擦除，反序列化框架根本不知道集合元素是 `User`（通常会默认反序列化成 `LinkedHashMap`）。而加上末尾的 **`{}`** 后，一切豁然开朗——这就是著名的 **Super Type Token 模式**（由 Neal Gafter 提出）：

1. `new TypeReference<List<User>>() {}` 并没有直接实例化 `TypeReference`，而是定义并实例化了它的一个**匿名内部子类**；
2. 匿名子类在编译期会生成一个独立的 `.class` 文件，其字节码 `Signature` 属性中**完整固化了父类泛型**：`LTypeReference<Ljava/util/List<LUser;>;>;`；
3. 在 `TypeReference` 的构造器里调用 `getClass().getGenericSuperclass()`，就能把这份完整的嵌套 `ParameterizedType` 提取出来！

下面是一个**精简、可直接编译运行**的手写版 `TypeReference<T>`，帮你彻底吃透底层机制：

```java
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.util.List;
import java.util.Map;

public abstract class TypeReference<T> {
    private final Type type;

    protected TypeReference() {
        // 1. 获取当前匿名子类声明的带泛型父类
        Type superClass = getClass().getGenericSuperclass();
        if (superClass instanceof Class<?>) {
            throw new IllegalArgumentException(
                "TypeReference 必须指定泛型参数，例如 new TypeReference<List<String>>() {}"
            );
        }
        // 2. 提取父类 <T> 位置的真实嵌套类型
        this.type = ((ParameterizedType) superClass).getActualTypeArguments()[0];
    }

    public Type getType() {
        return this.type;
    }

    public static void main(String[] args) {
        // 末尾的 {} 创建匿名子类，编译期把 Map<String, List<Integer>> 固化进父类 Signature
        TypeReference<Map<String, List<Integer>>> ref =
            new TypeReference<Map<String, List<Integer>>>() {};

        Type captured = ref.getType();
        System.out.println("捕获完整类型: " + captured.getTypeName());
        // 输出: java.util.Map<java.lang.String, java.util.List<java.lang.Integer>>

        if (captured instanceof ParameterizedType) {
            ParameterizedType mapType = (ParameterizedType) captured;
            System.out.println("原始类型: " + mapType.getRawType().getTypeName());
            System.out.println("Key 类型: " + mapType.getActualTypeArguments()[0].getTypeName());
            System.out.println("Val 类型: " + mapType.getActualTypeArguments()[1].getTypeName());
        }
    }
}
```

Jackson 的 `TypeReference<T>`、Gson 的 `TypeToken<T>`、FastJSON 的 `TypeReference<T>` 以及 Spring Framework 的 `ParameterizedTypeReference<T>`，**底层原理与上面这 30 行代码完全如出一辙**！

---

## 七、Java 泛型的 8 大经典限制与工程避坑清单

以下 8 条限制全部是类型擦除机制的必然推论。每一条都整理为「**报错/踩坑写法 → 底层原因 → 工程正确替代方案**」，方便日常开发与面试速查：

### 限制 1：不能使用基本类型作为类型参数

- **报错写法**：`List<int> nums = new ArrayList<>();`
- **底层原因**：类型擦除后类型参数统一变为 `Object`（或引用类型上界），而 `int`、`long`、`double` 等基本类型不是 `Object` 的子类。
- **正确替代**：使用包装类型 `List<Integer>`；在高性能数值计算或海量数据场景下，为避免自动装箱/拆箱的内存与 GC 开销，改用原始数组 `int[]`、JDK `IntStream` / `LongStream`，或专业原始类型集合库（如 Eclipse Collections / fastutil）。

### 限制 2：不能直接实例化类型参数 `new T()`

- **报错写法**：`T instance = new T();`
- **底层原因**：擦除后等价于 `new Object()`，编译器既无法确定 `T` 的真实类，也无法保证 `T` 一定拥有无参构造器。
- **正确替代**：**Java 8+ 首选传入 `Supplier<T>` 构造器引用**（零反射开销、无受检异常、编译期强校验），其次才是传入 `Class<T>` 配合反射创建：

```java
// 推荐（Java 8+）：工厂函数 Supplier<T>
public static <T> T create(Supplier<T> factory) {
    return factory.get();
}
StringBuilder sb = create(StringBuilder::new);

// 传统方式：Class<T> + 反射（适合需要配合注解或无 lambda 场景）
public static <T> T createByClass(Class<T> clazz) throws ReflectiveOperationException {
    return clazz.getDeclaredConstructor().newInstance();
}
```

### 限制 3：不能创建参数化类型数组（`new T[10]` / `new List<String>[10]`）

- **报错写法**：
  ```java
  T[] arr = new T[10];                       // 编译报错
  List<String>[] table = new List<String>[8]; // 编译报错
  ```
- **底层原因（核心推演）**：数组在运行期是**具体化（Reified）**的，必须记住确切的元素类型以执行 `ArrayStoreException` 校验。如果允许 `List<String>[] table = new List<String>[8]`，擦除后运行期数组实际类型是 `List[]`，此时通过数组协变 `Object[] objArr = table; objArr[0] = Arrays.asList(123);` 写入一个 `List<Integer>`，JVM 看到它是 `List` 就会放行，导致静默堆污染，直到后续读取 `String s = table[0].get(0)` 时才抛出莫名其妙的 `ClassCastException`！
- **正确替代**：
  1. 业务代码**优先使用集合替代泛型数组**：`List<List<String>>` 或 `List<T>`；
  2. 如果仅做类型占位，无界通配符数组 `List<?>[] arr = new List<?>[8]` 是合法的；
  3. 若在底层数据结构中确需数组（如 `ArrayList` 源码），内部用 `Object[]` 存储并在出口安全强转，或者让调用方传入 `Class<T>` / `IntFunction<T[]>`（Java 11+ `Collection.toArray(String[]::new)` 便是此范式）通过 `Array.newInstance(clazz, size)` 创建真实类型数组。

### 限制 4：`static` 字段、静态代码块与静态方法不能引用类的类型参数 `T`

- **报错写法**：
  ```java
  public class Singleton<T> {
      // private static T instance; // 编译报错！
      // public static T get() { return instance; } // 编译报错！
  }
  ```
- **底层原因**：`Singleton<String>` 与 `Singleton<Integer>` 在 JVM 中共享同一份 `Singleton.class` 和同一份静态字段。如果允许 `static T instance`，它既不能同时是 `String` 又是 `Integer`。
- **正确替代**：静态方法独立声明自己的方法级类型参数 `public static <T> T identity(T x)`；静态上下文绝不依赖类级类型参数。

### 限制 5：不能对参数化类型执行 `instanceof` 检查

- **报错写法**：`if (obj instanceof List<String>) { ... }`
- **底层原因**：运行期已擦除 `<String>`，JVM 只能判断 `obj` 是否是 `List`，根本无法检测里面是不是 `String`。
- **正确替代**：使用无界通配符 `instanceof List<?>`；在 Java 16+ 中可结合模式匹配一行完成判断与绑定：
  ```java
  if (obj instanceof List<?> list && !list.isEmpty()) {
      System.out.println("首元素类型: " + list.get(0).getClass().getSimpleName());
  }
  ```

### 限制 6：擦除后签名相同的泛型方法重载冲突

- **报错写法**：
  ```java
  public void handle(List<String> names) { /* ... */ }
  public void handle(List<Integer> ids)  { /* ... */ } // 编译报错：both methods have same erasure
  ```
- **底层原因**：两个方法擦除后字节码描述符完全一致，均为 `handle(Ljava/util/List;)V`，JVM 无法区分派发目标。
- **正确替代**：使用语义更清晰的不同方法名（`handleNames` / `handleIds`），或按 DDD 思想封装成强类型包装类（`record UserNames(List<String> values)`、`record UserIds(List<Integer> values)`）。

### 限制 7：泛型类不能继承 `Throwable`，不能 `catch (T e)`（但 `throws T` 居然合法！）

- **报错写法**：
  ```java
  // class BizException<T> extends Exception {} // 编译报错：泛型类不能继承 Throwable

  public <T extends Exception> void execute() {
      try {
          doWork();
      } /* catch (T e) { } */ // 编译报错：不能在 catch 子句中使用类型变量
  }
  ```
- **底层原因**：异常处理表（Exception Table）在字节码层面依赖具体的异常类做精确匹配；若允许泛型异常，`catch (BizException<String>)` 和 `catch (BizException<Integer>)` 擦除后完全相同，JVM 无法路由。
- **正确替代**：异常类不要定义为泛型；携带上下文负载时用普通字段或 `Map<String, Object>` 保存。
- **高阶冷知识：为什么 `throws T` 反而合法？（Sneaky Throw 原理）**
  在异常声明列表中使用泛型边界 `<T extends Throwable> void sneak(Throwable t) throws T` 是合法的！因为 `throws` 仅在编译期做受检异常检查：
  ```java
  @SuppressWarnings("unchecked")
  public static <T extends Throwable> void sneakyThrow(Throwable t) throws T {
      throw (T) t; // 擦除为 throw t；当外部上下文将 T 推断为 RuntimeException 时，编译器放行受检异常！
  }
  ```
  这就是 Lombok `@SneakyThrows` 的底层原理——它能让受检异常（如 `IOException`）无需声明直接抛出，但生产业务代码中应慎用，以免破坏调用方的异常处理契约。

### 限制 8：避免使用原始类型（Raw Type）破坏类型体系

- **踩坑写法**：`List list = new ArrayList<String>(); list.add(100);`
- **底层原因**：原始类型是 Java 5 为兼容老代码留下的后门，会彻底关闭该引用上的所有泛型编译检查。
- **正确替代**：任何时候想表达“不限定元素类型”，一律用**无界通配符 `List<?>`** 替代原始类型 `List`（仅有两处语法例外必须用原始类型：`List.class` 类字面量，以及兼容旧语法时的 `instanceof List`，推荐后者仍写 `instanceof List<?>`）。

---

## 八、现代 Java（Java 7–21）泛型演进与工程最佳实践

泛型本身虽诞生于 Java 5，但在后续十余年的版本迭代中与新语法深度融合，诞生了不少值得关注的演进和隐藏陷阱。

### 8.1 钻石运算符 `<>` 演进路线

| Java 版本 | 关键演进 | 代码示例与说明 |
| --- | --- | --- |
| **Java 7** | 构造器支持钻石运算符 `<>` | `Map<String, List<User>> m = new HashMap<>();` |
| **Java 8** | 目标类型推断增强（链式与方法实参） | `process(Collections.emptyList())` 无需再写 `Collections.<String>emptyList()` |
| **Java 9** | 匿名内部类支持钻石运算符 `<>` | `Comparator<String> c = new Comparator<>() { ... };`（注意：`TypeReference<T>` 仍必须显式写出具体实参，不可省掉！） |
| **Java 10** | 局部变量类型推断 `var` 引入 | 与 `<>` 混用存在高频翻车陷阱（见下节） |

### 8.2 `var`（Java 10+）与泛型搭配的高频踩坑

在 Java 10+ 中，**千万不要把 `var` 和空的钻石运算符 `<>` 同时写在一起**！

```java
// 踩坑写法：左侧用 var、右侧用 <>，双方都没有提供类型信息！
// 编译器只能把 list 推断为 ArrayList<Object>！
var list = new ArrayList<>(); // [!code --]

// 正确写法 A：使用 var 时，右侧必须补全泛型实参
var list = new ArrayList<String>(); // [!code ++]

// 正确写法 B：面向接口编程时，左侧声明接口泛型、右侧用钻石运算符（推荐）
List<String> list = new ArrayList<>(); // [!code ++]
```

::: warning 为什么 `var` + `<>` 很隐蔽？
`var list = new ArrayList<>();` 并不会报编译错误！它悄悄推断出 `ArrayList<Object>`，导致你后续往里 `list.add("ok")`、`list.add(123)` 全部放行，不知不觉退化回了 Java 5 之前的无类型安全时代。
:::

### 8.3 实战范例：用泛型 + `record` + `sealed` 打造类型安全 `ApiResult<T>`（Java 17 / 21+）

把前文讲到的**泛型接口、泛型方法、PECS（`Function<? super T, ? extends R>`）** 与现代 Java 的 **`sealed` 密封类（Java 17）**、**`record`（Java 16）** 以及 **`switch` 模式匹配（Java 21）** 结合起来，可以写出零空指针、编译期完备校验的优雅响应模型：

```java
import java.util.Objects;
import java.util.function.Function;

// Java 17+ sealed interface：编译期穷举所有可能状态
public sealed interface ApiResult<T> permits ApiResult.Success, ApiResult.Failure {

    // Java 16+ 泛型 record：天然不可变、自动生成构造器/equals/hashCode
    record Success<T>(T data) implements ApiResult<T> {}

    record Failure<T>(int code, String message) implements ApiResult<T> {}

    static <T> ApiResult<T> ok(T data) {
        return new Success<>(data);
    }

    static <T> ApiResult<T> fail(int code, String message) {
        return new Failure<>(code, message);
    }

    // 结合 PECS 黄金法则 + Java 21 switch 模式匹配：mapper 消费 T（? super T），生产 R（? extends R）
    default <R> ApiResult<R> map(Function<? super T, ? extends R> mapper) {
        Objects.requireNonNull(mapper, "mapper must not be null");
        return switch (this) {
            case Success<T>(var data) -> ApiResult.ok(mapper.apply(data));
            case Failure<T>(var code, var msg) -> ApiResult.fail(code, msg);
        };
    }

    // Java 21+ switch 模式匹配：编译器确保覆盖所有分支，无需 default 兜底
    static <T> String formatResult(ApiResult<T> result) {
        return switch (result) {
            case Success<T>(var data) -> "成功: " + data;
            case Failure<T>(var code, var msg) -> "失败[" + code + "]: " + msg;
        };
    }
}
```

这套设计同时体现了四条顶级工程准则：
1. **数据契约自明**：`Success<T>` 一定带业务数据，`Failure<T>` 一定带错误码与提示，杜绝传统 `Result<T>` 中 `code == 200` 却忘记检查 `data == null` 的脏状态；
2. **链式转换遵循 PECS**：`Function<? super T, ? extends R>` 让任意父类型入参、子类型出参的函数都能无缝接入；
3. **编译期完备性**：一旦未来新增 `Pending<T>` 分支，所有未处理的 `switch` 表达式都会立刻在编译期高亮报警；
4. **零外部依赖、零反射损耗**：完全基于标准语言特性，编译后简洁高效。

---

## 九、随堂小测验

学完核心原理后，用两道高频工程与面试自测题检验掌握程度：

<QuizCard
  title="PECS 与通配符读写边界自测"
  question="已知 Integer 是 Number 的子类，现有方法 void process(List<? extends Number> src, List<? super Integer> dest)，以下哪项操作能够在编译期安全通过？"
  :options="[
    'src.add(100);',
    'Integer first = dest.get(0);',
    'Number n = src.get(0); dest.add(42);',
    'List<Number> list = new ArrayList<Integer>();'
  ]"
  :answer="2"
  explanation="遵循 PECS（Producer Extends, Consumer Super）原则：src 为 List<? extends Number>（生产者），可安全读取出 Number，但禁止写入非 null 元素（排除 A）；dest 为 List<? super Integer>（消费者），可安全写入 Integer 及子类，但读出仅保证为 Object，无法直接赋给 Integer（排除 B）；泛型具有不变性，List<Integer> 不是 List<Number> 的子类（排除 D）；只有选项 C 同时满足读 src 为 Number、写 Integer 进 dest 的编译期契约。"
/>

<QuizCard
  title="类型擦除与运行时泛型反射自测"
  question="在 Java 泛型存在类型擦除的前提下，为什么 Jackson 的 new TypeReference<List<User>>() {} 能够在运行期准确解析出完整的嵌套泛型 List<User>？"
  :options="[
    'Jackson 在运行期通过 JVM Agent 禁用了 Java 的类型擦除机制',
    '末尾的花括号 {} 创建了 TypeReference<List<User>> 的匿名子类，编译期把父类泛型实参写入该子类字节码的 Signature 属性，运行期通过 getClass().getGenericSuperclass() 反射获取',
    'Java 8 及以上版本已改为真泛型（Reified Generics），任何 List<User> 实例都能直接反射拿到 User.class',
    'TypeReference 内部通过扫描当前线程栈帧的局部变量表强制还原了泛型类型'
  ]"
  :answer="1"
  explanation="Java 至今依然采用编译期类型擦除（排除 C），且 JVM 无法在运行期关闭擦除（排除 A），也无法靠栈帧还原普通实例泛型（排除 D）。Super Type Token 的核心巧思在于：末尾的 {} 会生成一个继承自 TypeReference<List<User>> 的匿名子类，而类的父类泛型声明会被 javac 完整记录在字节码 Signature 属性中，因此在构造器内调用 getClass().getGenericSuperclass() 即可拿到 ParameterizedType 并提取出完整的嵌套泛型 List<User>。"
/>
