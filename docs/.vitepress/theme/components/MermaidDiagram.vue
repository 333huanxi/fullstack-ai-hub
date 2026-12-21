<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useData } from 'vitepress'

const props = defineProps<{
  encoded: string
}>()

const { isDark } = useData()
const svgContent = ref('')
const errorMessage = ref('')
const isLoading = ref(true)

let renderSeq = 0
let mermaidPromise: Promise<typeof import('mermaid')> | null = null

function decodeUtf8Base64(b64: string): string {
  const binary = window.atob(b64)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  return new TextDecoder('utf-8').decode(bytes)
}

async function getMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid')
  }
  const mod = await mermaidPromise
  return mod.default
}

async function renderDiagram() {
  if (typeof window === 'undefined') return
  isLoading.value = true
  errorMessage.value = ''

  try {
    const source = decodeUtf8Base64(props.encoded)
    const mermaid = await getMermaid()
    const dark = isDark.value

    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'loose',
      theme: 'base',
      fontFamily: "'Inter', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif",
      flowchart: {
        useMaxWidth: true,
        htmlLabels: true,
        curve: 'basis',
        padding: 14
      },
      sequence: {
        useMaxWidth: true,
        mirrorActors: false
      },
      themeVariables: dark
        ? {
            darkMode: true,
            background: '#0f172a',
            primaryColor: '#1e293b',
            primaryTextColor: '#f1f5f9',
            primaryBorderColor: '#60a5fa',
            secondaryColor: '#172554',
            secondaryTextColor: '#e2e8f0',
            secondaryBorderColor: '#3b82f6',
            tertiaryColor: '#1e293b',
            tertiaryTextColor: '#cbd5e1',
            tertiaryBorderColor: '#475569',
            lineColor: '#94a3b8',
            textColor: '#e2e8f0',
            mainBkg: '#1e293b',
            nodeBorder: '#60a5fa',
            clusterBkg: '#0f172a',
            clusterBorder: '#334155',
            edgeLabelBackground: '#0f172a',
            actorBkg: '#1e293b',
            actorBorder: '#60a5fa',
            actorTextColor: '#f8fafc',
            signalColor: '#94a3b8',
            signalTextColor: '#f8fafc',
            labelBoxBkgColor: '#1e293b',
            labelBoxBorderColor: '#475569',
            labelTextColor: '#f1f5f9'
          }
        : {
            darkMode: false,
            background: '#ffffff',
            primaryColor: '#f8fafc',
            primaryTextColor: '#0f172a',
            primaryBorderColor: '#2563eb',
            secondaryColor: '#eff6ff',
            secondaryTextColor: '#1e3a8a',
            secondaryBorderColor: '#3b82f6',
            tertiaryColor: '#f1f5f9',
            tertiaryTextColor: '#334155',
            tertiaryBorderColor: '#94a3b8',
            lineColor: '#64748b',
            textColor: '#1e293b',
            mainBkg: '#f8fafc',
            nodeBorder: '#2563eb',
            clusterBkg: '#f8fafc',
            clusterBorder: '#cbd5e1',
            edgeLabelBackground: '#ffffff',
            actorBkg: '#f8fafc',
            actorBorder: '#2563eb',
            actorTextColor: '#0f172a',
            signalColor: '#64748b',
            signalTextColor: '#0f172a',
            labelBoxBkgColor: '#f8fafc',
            labelBoxBorderColor: '#cbd5e1',
            labelTextColor: '#0f172a'
          }
    })

    const uniqueId = `dc-mermaid-${Date.now()}-${++renderSeq}-${Math.random().toString(36).slice(2, 7)}`
    const { svg } = await mermaid.render(uniqueId, source)
    svgContent.value = svg
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : 'Mermaid 图表渲染失败'
  } finally {
    isLoading.value = false
  }
}

onMounted(() => {
  renderDiagram()
})

watch(isDark, () => {
  renderDiagram()
})
</script>

<template>
  <figure class="dc-mermaid-card" data-mermaid-rendered="true">
    <div class="dc-mermaid-header">
      <span class="dc-mermaid-badge">架构图解 · Mermaid</span>
    </div>
    <div v-if="isLoading && !svgContent" class="dc-mermaid-loading">
      正在渲染矢量架构图...
    </div>
    <div v-else-if="errorMessage" class="dc-mermaid-error">
      图表渲染异常：{{ errorMessage }}
    </div>
    <div v-else class="dc-mermaid-canvas" v-html="svgContent" />
  </figure>
</template>

<style scoped>
.dc-mermaid-card {
  margin: 24px 0;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--dc-card-bg);
  overflow: hidden;
}

.dc-mermaid-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px;
  border-bottom: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
}

.dc-mermaid-badge {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--vp-c-text-2);
}

.dc-mermaid-canvas {
  padding: 20px 16px;
  overflow-x: auto;
  display: flex;
  justify-content: center;
  background: var(--vp-c-bg);
}

.dc-mermaid-canvas :deep(svg) {
  max-width: 100%;
  height: auto;
  display: block;
}

.dc-mermaid-canvas :deep(svg p) {
  line-height: 1.5;
  margin: 0;
}

.dc-mermaid-loading {
  padding: 32px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.dc-mermaid-error {
  padding: 16px;
  font-size: 13px;
  color: #dc2626;
  background: rgba(239, 68, 68, 0.08);
}
</style>
