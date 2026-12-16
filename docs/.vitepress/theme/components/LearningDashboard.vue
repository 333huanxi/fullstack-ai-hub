<script setup lang="ts">
import { computed, ref } from 'vue'
import { withBase } from 'vitepress'
import { useLearningProgress } from '../composables/useLearningProgress'

const props = withDefaults(
  defineProps<{
    compact?: boolean
  }>(),
  {
    compact: false
  }
)

const {
  completedCount,
  totalCount,
  overallPercent,
  trackStats,
  isCompleted,
  resetProgress
} = useLearningProgress()

const confirmingReset = ref(false)

const stageLabel = computed(() => {
  if (overallPercent.value === 0) return '准备启航'
  if (overallPercent.value < 40) return '夯实底座'
  if (overallPercent.value < 80) return '稳步进阶'
  if (overallPercent.value < 100) return '冲刺通关'
  return '全栈与 AI 全通关 🎉'
})

function handleResetClick() {
  if (!confirmingReset.value) {
    confirmingReset.value = true
    return
  }
  resetProgress()
  confirmingReset.value = false
}

function cancelReset() {
  confirmingReset.value = false
}
</script>

<template>
  <section
    id="learning-dashboard"
    class="dc-dashboard"
    :class="{ 'is-compact': props.compact }"
    data-testid="learning-dashboard"
  >
    <div class="dc-db-header">
      <div class="dc-db-heading">
        <div class="dc-db-eyebrow">
          <span class="dc-db-dot" />
          <span>零数据库轻互动 · LocalStorage 实时同步</span>
        </div>
        <h2 class="dc-db-title">个人学习进度看板</h2>
        <p class="dc-db-subtitle">
          在每篇实战教程底部点击「标记本节已学完」，即可自动沉淀你的全栈与 AI 学习轨迹。
        </p>
      </div>

      <div class="dc-db-summary">
        <div class="dc-db-metric">
          <span class="dc-db-metric-val" data-testid="dashboard-completed-count">
            {{ completedCount }}<small>/{{ totalCount }}</small>
          </span>
          <span class="dc-db-metric-label">已学完章节</span>
        </div>
        <div class="dc-db-divider" />
        <div class="dc-db-metric">
          <span class="dc-db-metric-val is-accent" data-testid="dashboard-overall-percent">
            {{ overallPercent }}%
          </span>
          <span class="dc-db-metric-label">{{ stageLabel }}</span>
        </div>
      </div>
    </div>

    <div class="dc-db-overall-bar-wrap">
      <div class="dc-db-overall-track">
        <div
          class="dc-db-overall-fill"
          :style="{ width: `${overallPercent}%` }"
        />
      </div>
      <div class="dc-db-reset-wrap">
        <template v-if="!confirmingReset">
          <button
            type="button"
            class="dc-db-reset-btn"
            :disabled="completedCount === 0"
            data-testid="dashboard-reset-btn"
            @click="handleResetClick"
          >
            重置进度
          </button>
        </template>
        <template v-else>
          <span class="dc-db-confirm-tip">清空全部打卡？</span>
          <button
            type="button"
            class="dc-db-reset-btn is-danger"
            data-testid="dashboard-reset-confirm"
            @click="handleResetClick"
          >
            确认重置
          </button>
          <button
            type="button"
            class="dc-db-reset-btn"
            @click="cancelReset"
          >
            取消
          </button>
        </template>
      </div>
    </div>

    <div class="dc-db-grid">
      <article
        v-for="track in trackStats"
        :key="track.key"
        class="dc-track-card"
        :data-track="track.key"
      >
        <div class="dc-track-top">
          <a class="dc-track-name" :href="withBase(track.indexLink)">
            <span class="dc-track-icon">{{ track.icon }}</span>
            <span>{{ track.title }}</span>
          </a>
          <span class="dc-track-stat" :class="{ 'is-complete': track.percent === 100 }">
            {{ track.done }} / {{ track.total }}
          </span>
        </div>

        <div class="dc-track-bar">
          <div
            class="dc-track-bar-fill"
            :style="{ width: `${track.percent}%`, backgroundColor: track.accent }"
          />
        </div>

        <ul class="dc-chapter-list">
          <li v-for="chapter in track.chapters" :key="chapter.id" class="dc-chapter-item">
            <a
              class="dc-chapter-link"
              :class="{ 'is-done': isCompleted(chapter.id) }"
              :href="withBase(chapter.link)"
            >
              <span class="dc-chapter-check" :class="{ 'is-done': isCompleted(chapter.id) }">
                {{ isCompleted(chapter.id) ? '✓' : '' }}
              </span>
              <span class="dc-chapter-text">{{ chapter.title }}</span>
              <span v-if="chapter.hasQuiz" class="dc-chapter-quiz-tag">含自测</span>
            </a>
          </li>
        </ul>
      </article>
    </div>
  </section>
</template>

<style scoped>
.dc-dashboard {
  margin: 28px 0;
  padding: 28px;
  border-radius: 20px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  box-shadow: 0 8px 30px rgba(15, 23, 42, 0.04);
}

.dark .dc-dashboard {
  box-shadow: 0 10px 34px rgba(0, 0, 0, 0.26);
}

.dc-dashboard.is-compact {
  padding: 20px;
}

.dc-db-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
  margin-bottom: 18px;
}

.dc-db-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--vp-c-brand-1);
  margin-bottom: 6px;
}

.dc-db-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: linear-gradient(135deg, #0ea5e9, #6366f1);
  box-shadow: 0 0 0 3px var(--vp-c-brand-soft);
}

.dc-db-title {
  margin: 0 0 6px !important;
  padding: 0 !important;
  border: none !important;
  font-size: 22px !important;
  font-weight: 800 !important;
  line-height: 1.3 !important;
  color: var(--vp-c-text-1);
}

.dc-db-subtitle {
  margin: 0 !important;
  font-size: 14px;
  color: var(--vp-c-text-2);
  line-height: 1.6;
}

.dc-db-summary {
  display: inline-flex;
  align-items: center;
  gap: 18px;
  padding: 12px 18px;
  border-radius: 14px;
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider);
}

.dc-db-metric {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 78px;
}

.dc-db-metric-val {
  font-size: 24px;
  font-weight: 800;
  line-height: 1.1;
  color: var(--vp-c-text-1);
  font-variant-numeric: tabular-nums;
}

.dc-db-metric-val small {
  font-size: 14px;
  font-weight: 600;
  color: var(--vp-c-text-3);
}

.dc-db-metric-val.is-accent {
  background: linear-gradient(120deg, #2563eb 10%, #7c3aed 90%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.dark .dc-db-metric-val.is-accent {
  background: linear-gradient(120deg, #38bdf8 10%, #a78bfa 90%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.dc-db-metric-label {
  margin-top: 4px;
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.dc-db-divider {
  width: 1px;
  height: 34px;
  background: var(--vp-c-divider);
}

.dc-db-overall-bar-wrap {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
  margin-bottom: 22px;
}

.dc-db-overall-track {
  flex: 1 1 260px;
  height: 10px;
  border-radius: 999px;
  background: var(--vp-c-default-soft);
  overflow: hidden;
}

.dc-db-overall-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #0ea5e9 0%, #2563eb 50%, #7c3aed 100%);
  transition: width 0.35s cubic-bezier(0.22, 1, 0.36, 1);
  min-width: 0;
}

.dc-db-reset-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.dc-db-confirm-tip {
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.dc-db-reset-btn {
  padding: 5px 12px;
  border-radius: 8px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-2);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.18s ease;
}

.dc-db-reset-btn:hover:not(:disabled) {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.dc-db-reset-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.dc-db-reset-btn.is-danger {
  border-color: #ef4444;
  background: #ef4444;
  color: #ffffff;
}

.dc-db-reset-btn.is-danger:hover {
  background: #dc2626;
  color: #ffffff;
}

.dc-db-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 16px;
}

.dc-track-card {
  padding: 18px;
  border-radius: 14px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  transition: transform 0.18s ease, border-color 0.2s ease, box-shadow 0.2s ease;
}

.dc-track-card:hover {
  transform: translateY(-2px);
  border-color: var(--vp-c-brand-2);
  box-shadow: 0 8px 22px rgba(37, 99, 235, 0.08);
}

.dark .dc-track-card:hover {
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
}

.dc-track-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

.dc-track-name {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 700;
  color: var(--vp-c-text-1) !important;
  text-decoration: none !important;
}

.dc-track-name:hover {
  color: var(--vp-c-brand-1) !important;
}

.dc-track-icon {
  font-size: 17px;
}

.dc-track-stat {
  font-size: 12px;
  font-weight: 700;
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--vp-c-default-soft);
  color: var(--vp-c-text-2);
  font-variant-numeric: tabular-nums;
}

.dc-track-stat.is-complete {
  background: rgba(16, 185, 129, 0.16);
  color: #059669;
}

.dark .dc-track-stat.is-complete {
  color: #34d399;
}

.dc-track-bar {
  height: 6px;
  border-radius: 999px;
  background: var(--vp-c-default-soft);
  overflow: hidden;
  margin-bottom: 12px;
}

.dc-track-bar-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.35s ease;
}

.dc-chapter-list {
  list-style: none !important;
  margin: 0 !important;
  padding: 0 !important;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dc-chapter-item {
  margin: 0 !important;
  padding: 0 !important;
}

.dc-chapter-link {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.45;
  color: var(--vp-c-text-2) !important;
  text-decoration: none !important;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.dc-chapter-link:hover {
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-brand-1) !important;
}

.dc-chapter-link.is-done {
  color: var(--vp-c-text-1) !important;
}

.dc-chapter-check {
  flex: 0 0 18px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1.5px solid var(--vp-c-divider);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 800;
  color: #ffffff;
  transition: all 0.2s ease;
}

.dc-chapter-check.is-done {
  border-color: #10b981;
  background: #10b981;
}

.dc-chapter-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dc-chapter-quiz-tag {
  flex: 0 0 auto;
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 6px;
  color: #7c3aed;
  background: rgba(124, 58, 237, 0.1);
}

.dark .dc-chapter-quiz-tag {
  color: #c4b5fd;
  background: rgba(139, 92, 246, 0.2);
}

@media (max-width: 640px) {
  .dc-dashboard {
    padding: 18px;
  }
  .dc-db-summary {
    width: 100%;
    justify-content: space-around;
  }
}
</style>
