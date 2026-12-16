# 现代 TypeScript + React 前端工程化实践

现代前端早已超越“切图 + 绑事件”的阶段，核心挑战在于**随着页面复杂度与协作人数增长，如何保持类型安全、状态边界清晰与长生命周期可维护性**。本篇梳理 TypeScript + React 生产项目最核心的架构决策。

## 前端状态分层模型

很多前端项目的混乱源于把“所有东西都塞进全局 Store”。按数据归属把状态严格分为四层，复杂度可立降 60%：

```mermaid
flowchart LR
  UI["UI 交互状态<br/>弹窗 / 折叠 / 输入<br/>useState / useReducer"] --- URL["URL 路由状态<br/>分页 / 筛选 / Tab<br/>URLSearchParams"]
  URL --- Server["服务端异步状态<br/>接口缓存 / 轮询 / 失效<br/>TanStack Query"]
  Server --- Client["全局客户端状态<br/>主题 / 用户 / 权限<br/>Zustand / Context"]
```

| 状态层级 | 推荐工具 | 工程最佳实践 |
| --- | --- | --- |
| **服务端状态** | TanStack Query / SWR | 不要手动在 `useEffect` 里写 `loading/error/data` 样板代码；利用 `queryKey` 自动做缓存、去重与变更后精准失效 |
| **URL 状态** | React Router `useSearchParams` | 列表搜索条件、排序、当前页码放进 URL，保证刷新不丢失且链接可直接分享 |
| **局部 UI 状态** | `useState` / `useReducer` | 遵循“状态下沉”原则，尽量贴近消费它的组件，避免顶层重渲染扩散 |
| **全局客户端状态** | Zustand（按 slice 拆分） | 仅保存真正跨页面共享的客户端偏好、认证态与工作区上下文 |

## 一、TypeScript 严格类型契约实战

打开 `tsconfig.json` 中的 `"strict": true` 与 `"noUncheckedIndexedAccess": true` 是防止运行时 `Cannot read properties of undefined` 的第一道防线。

推荐用 **可辨识联合类型（Discriminated Unions）** 表达异步或业务状态机，彻底消除“既 `isLoading=true` 又 `data!=null` 还有 `error`”的非法状态组合：

```ts
export type AsyncState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: T; updatedAt: number }
  | { status: 'error'; message: string; retryable: boolean }

export function renderStatusLabel<T>(state: AsyncState<T>): string {
  switch (state.status) {
    case 'idle':
      return '等待触发'
    case 'loading':
      return '加载中...'
    case 'success':
      return `已加载（更新时间 ${new Date(state.updatedAt).toLocaleTimeString()}）`
    case 'error':
      return state.retryable ? `加载失败，请重试：${state.message}` : `不可恢复错误：${state.message}`
  }
}
```

## 二、React 组件设计四原则

1. **组合优于配置（Composition over Props Explosion）**：
   - 当一个 `<DataTable />` 组件的 Props 超过 15 个布尔开关时，改为提供 `children` / `header` / `empty` 插槽或 Headless Hook，把布局控制权交还调用方。
2. **明确受控与非受控边界**：
   - 表单基础组件清晰区分 `value + onChange`（受控）与 `defaultValue`（非受控），绝不在生命周期中途切换受控模式。
3. **慎用无意义的 `useEffect`**：
   - 能够通过已有 `props`/`state` 在渲染期直接派生计算的值，直接算出来即可，不要额外建一个 `state` 再在 `useEffect` 里 `setState`（那会造成多余的二次渲染和状态撕裂）。
4. **错误边界（ErrorBoundary）与骨架屏隔离**：
   - 按业务模块而非仅在根节点包裹 `ErrorBoundary`，确保某个图表卡片异常不会拖垮整个工作台页面。

## 三、推荐目录结构（按领域 Feature 聚合）

大型项目推荐 **Feature-Sliced** 组织方式，避免按技术类型平铺导致改一个需求要横跨 8 个文件夹：

```text
src/
├── app/                # 路由、全局 Provider、布局壳
├── features/           # 按业务领域内聚（组件 + hooks + api + types）
│   ├── auth/
│   ├── dashboard/
│   └── orders/
├── shared/             # 跨领域复用基础组件、工具函数、HTTP 客户端
│   ├── ui/
│   ├── lib/
│   └── hooks/
└── main.tsx
```

## 下一步阅读

完成架构与类型治理后，继续进入 [Vite / Rsbuild 构建优化与前端性能实战](/frontend/vite-and-performance)，打造秒级启动与高分 Core Web Vitals 体验。
