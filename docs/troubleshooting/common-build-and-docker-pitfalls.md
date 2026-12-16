# 常见构建、依赖源与容器排障速查

日常开发与 CI/CD 流水线中，超过一半的时间浪费并非来自复杂算法，而是**包管理器锁文件冲突、依赖源认证/镜像异常、跨平台换行符以及容器网络权限问题**。本篇汇总 8 类高频通用排障配方，即查即用。

## 一、Node.js / npm / pnpm 构建与依赖源排障

### 1. 本地能构建，CI 执行 `npm ci` 却报错不同步
- **典型报错**：`npm error 'package.json' and 'package-lock.json' are out of sync`
- **根因**：有人手动改了 `package.json` 版本号但没提交更新后的 `package-lock.json`，或本地与 CI 的 npm 大版本存在锁文件格式差异。
- **解法**：统一通过 `.nvmrc` 或 `packageManager` 字段锁定 Node/包管理器版本，在本地执行 `npm install` 重新对齐锁文件并提交；CI 中始终坚持使用 `npm ci` 保证确定性构建。

### 2. 临时切换公网官方源且不污染本机全局配置
当你需要验证某个包是否来自公网源、或排查代理/镜像同步延迟时，**不要直接修改全局 `~/.npmrc`**，使用命令行参数单次覆盖即可：

```bash
# 查看当前生效的配置来源
npm config list

# 单次指定官方公网源安装，不影响本机其他项目
npm install --registry=https://registry.npmjs.org
```

### 3. `EPERM` / 原生二进制包（如 `esbuild`、`sharp`）安装或架构不匹配
- **典型场景**：在 Windows/macOS 宿主机安装好的 `node_modules` 被直接挂载进 Linux 容器运行，导致平台专属原生二进制报错。
- **解法**：使用 Docker Compose 开发挂载时，通过匿名卷屏蔽宿主机的 `node_modules`：

```yaml
volumes:
  - .:/app
  - /app/node_modules   # 隔离容器内 Linux 原生依赖
```

## 二、Java / Maven 构建排障

| 常见现象 | 根因分析 | 快速修复方案 |
| --- | --- | --- |
| 依赖明明已发布，Maven 却一直报 `Could not find artifact` | 本地仓库缓存了之前的失败标记文件 `*.lastUpdated` | 执行 `mvn clean package -U` 强制刷新快照与元数据，或清理对应目录的 `.lastUpdated` |
| 传递依赖版本冲突导致 `NoSuchMethodError` | 两个上游库引入了不同版本的同一组件 | 运行 `mvn dependency:tree -Dincludes=groupId:artifactId` 定位来源，通过 `<dependencyManagement>` 统一锁定版本 |
| 编译通过但打包后主类找不到 | Spring Boot 缺失 `repackage` 插件或非可执行 JAR | 确认 `spring-boot-maven-plugin` 配置完整，检查 `META-INF/MANIFEST.MF` 中 `Main-Class` |

## 三、Docker 与容器高频坑位速查

### 1. 容器内执行脚本报 `exec ./entrypoint.sh: no such file or directory`
- **根因**：文件真实存在，但在 Windows 编辑器下被保存成了 `CRLF (\r\n)` 换行符，Linux 内核把 `#!/bin/sh\r` 当成了不存在的解释器路径！
- **解法**：在仓库根目录添加 `.gitattributes` 强制 shell 脚本使用 `LF`：

```ini
*.sh text eol=lf
Dockerfile text eol=lf
```

### 2. 容器里访问宿主机或其他容器 `Connection refused`
- **排障思路**：
  1. **服务绑定地址**：确认容器内应用监听的是 `0.0.0.0` 而非 `127.0.0.1`（监听 `127.0.0.1` 会导致外部映射端口全部被拒）。
  2. **容器间互访**：同一 Docker Compose 网络下直接用 **服务名**（如 `postgres:5432`、`redis:6379`）互通，不要写死容器内动态 IP。
  3. **跨网段 DNS**：自定义 `bridge` 网络才支持内置服务名 DNS 解析，默认 `bridge` 网络不支持。

### 3. 挂载宿主机目录后容器内写入报 `Permission denied`
- **根因**：容器内使用非 root 用户（如 `UID 1000`），而宿主机绑定目录的属主是 `root:root` 且权限为 `755`。
- **解法**：优先使用 Docker 命名卷（Named Volume），或在宿主机部署初始化阶段将挂载数据目录授权给容器对应的 `UID:GID`（如 `chown -R 1000:1000 ./data`）。

### 4. 容器莫名被杀，退出码为 `137`
- **根因**：`128 + 9 (SIGKILL)`，绝大多数情况下是容器内存突破 `limits` 触发内核 OOM Killer。
- **验证命令**：

```bash
docker inspect <container-name> --format='OOMKilled={{.State.OOMKilled}} ExitCode={{.State.ExitCode}}'
```

- **解法**：Java 应用显式配置 `-XX:MaxRAMPercentage=70.0`；Node.js 服务按需设置 `--max-old-space-size`；排查内存泄漏后再按实际 P99 水位合理调整配额。

## 延伸阅读

- 回到系统化排障思维：[线上问题系统化排查方法论](/troubleshooting/)
- 查看容器生产级规范：[Docker 与 Docker Compose 生产落地清单](/devops/)
