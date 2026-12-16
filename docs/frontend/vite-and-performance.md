# Vite / Rsbuild 构建优化与前端性能实战

随着前端项目模块数量突破数千个，构建耗时与首屏加载体验直接决定了研发效率与用户留存。本篇从**开发期/打包期工具链优化**与**浏览器 Core Web Vitals 实战治理**两条主线展开。

## 一、Vite 与 Rsbuild 选型对比

| 维度 | Vite（ESM + Rollup/Rolldown） | Rsbuild（基于 Rspack / Rust） |
| --- | --- | --- |
| **开发期启动原理** | 基于浏览器原生 ESM 按需编译，冷启动极快 | Rust 原生并行编译，模块极多时无大量小请求瀑布流 |
| **生产构建速度** | 中小型项目快；超大型单体仓库受 JS 打包瓶颈影响 | 全链路 Rust 实现，大型仓库生产构建通常提速 3–8 倍 |
| **生态与兼容性** | Rollup / Vite 插件生态最丰富，框架支持最完善 | 高度兼容 Webpack Loader/Plugin，老项目迁移成本极低 |
| **推荐场景** | 新建现代 React/Vue/文档站、组件库与中大型 SPA | 超大型存量 Webpack 升级、多页面微前端（Module Federation） |

## 二、Vite 生产拆包与体积治理配置

合理的 `manualChunks` 拆分能让基础框架长期命中浏览器强缓存，业务发版只更新很小的业务 Chunk：

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    target: 'es2020',
    sourcemap: 'hidden', // 生产上传监控平台，但不直接暴露给浏览器源码查看
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (id.includes('react') || id.includes('scheduler')) return 'vendor-react'
          if (id.includes('echarts') || id.includes('mermaid')) return 'vendor-charts'
          if (id.includes('@tanstack')) return 'vendor-query'
          return 'vendor-common'
        }
      }
    }
  }
})
```

::: warning 拆包常见误区
不要把所有 `node_modules` 拆成几十个零碎小包，也不要把循环依赖的库强行分到不同 Chunk；每次优化后务必用 `rollup-plugin-visualizer` 检查 Treemap 确认真实体积变化。
:::

## 三、Core Web Vitals 性能优化清单

| 核心指标 | 优秀阈值 | 常见劣化原因 | 立即可落地的优化手段 |
| --- | --- | --- | --- |
| **LCP（最大内容绘制）** | `<= 2.5s` | 首屏 JS 过大阻塞渲染、Hero 大图未预加载或未压缩 | 路由级 `React.lazy` 懒加载；首屏图片转 WebP/AVIF 并加 `fetchpriority="high"`；开启 Brotli 压缩 |
| **INP（交互到下一次绘制）** | `<= 200ms` | 点击/输入触发超长同步 JS 任务（Long Task > 50ms） | 大列表使用虚拟滚动（`@tanstack/react-virtual`）；非紧急筛选使用 `useTransition` 降级优先级 |
| **CLS（累积布局偏移）** | `<= 0.1` | 图片/图表未指定宽高、异步横幅把下方正文顶下去 | 所有图片与图表容器预设 `aspect-ratio` 或固定骨架高度；字体配置 `font-display: swap` |

## 四、HTTP 缓存策略黄金组合

静态站点部署到 CDN 或 Nginx 时，严格区分 **HTML 入口** 与 **带内容哈希的静态资源**：

```nginx
# HTML 入口协商缓存：发版后用户立即拿到最新索引
location = /index.html {
    add_header Cache-Control "no-cache, must-revalidate";
}

# 带 hash 的 JS/CSS/图片长期不可变强缓存
location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
}
```

## 延伸阅读

- [现代 TypeScript + React 前端工程化实践](/frontend/)
- [Docker 与 Docker Compose 生产落地清单](/devops/)
