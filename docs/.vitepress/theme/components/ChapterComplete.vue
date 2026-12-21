<script setup lang="ts">
import { computed } from 'vue'
import { useData } from 'vitepress'
import { ALL_CHAPTERS, normalizeChapterId } from '../../curriculum'
import { useLearningProgress } from '../composables/useLearningProgress'

const { page, frontmatter } = useData()
const { isCompleted, toggleChapter, trackStats, completedCount, totalCount } =
  useLearningProgress()

const chapterId = computed(() => normalizeChapterId(page.value.relativePath || ''))

const currentChapter = computed(() =>
  ALL_CHAPTERS.find((item) => item.id === chapterId.value)
)

const currentTrackStat = computed(() => {
  if (!currentChapter.value) return null
  return trackStats.value.find((t) => t.key === currentChapter.value!.trackKey) || null
})

const shouldRender = computed(() => {
  if (frontmatter.value.layout === 'home') return false
  if (frontmatter.value.hideChapterComplete === true) return false
  return Boolean(chapterId.value) && chapterId.value !== 'index'
})

const done = computed(() => isCompleted(chapterId.value))

function handleToggle() {
  toggleChapter(chapterId.value)
}
</script>

<template>
  <section
    v-if="shouldRender"
    class="dc-chapter-complete"
    :class="{ 'is-done': done }"
    aria-label="本节学习进度打卡"
  >
    <div class="dc-cc-info">
      <span class="dc-cc-dot" :class="{ 'is-done': done }" aria-hidden="true" />
      <span v-if="currentTrackStat" class="dc-cc-text">
        <strong class="dc-cc-track">{{ currentTrackStat.title }}</strong>
        <span class="dc-cc-sep" aria-hidden="true">·</span>
        <span class="dc-cc-count">
          {{ currentTrackStat.done }} / {{ currentTrackStat.total }} 已完成
        </span>
      </span>
      <span v-else class="dc-cc-text">
        <strong class="dc-cc-track">全站学习进度</strong>
        <span class="dc-cc-sep" aria-hidden="true">·</span>
        <span class="dc-cc-count">{{ completedCount }} / {{ totalCount }} 已完成</span>
      </span>
    </div>

    <button
      type="button"
      class="dc-cc-btn"
      :class="{ 'is-done': done }"
      :title="done ? '点击取消本节已完成标记' : '标记本节已学完'"
      data-testid="chapter-complete-btn"
      @click="handleToggle"
    >
      <svg
        v-if="done"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <polyline points="20 6 9 17 4 12" />
      </svg>
      <span>{{ done ? '已学完' : '标记本节已学完' }}</span>
    </button>
  </section>
</template>

<style scoped>
.dc-chapter-complete {
  margin: 32px 0 8px;
  padding: 12px 16px;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  transition: border-color 0.2s ease, background-color 0.2s ease;
}

.dc-chapter-complete.is-done {
  border-color: rgba(16, 185, 129, 0.32);
}

.dc-cc-info {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.dc-cc-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--vp-c-text-3);
  transition: background-color 0.2s ease;
}

.dc-cc-dot.is-done {
  background: #10b981;
}

.dc-cc-text {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 13.5px;
  line-height: 1.4;
  color: var(--vp-c-text-2);
}

.dc-cc-track {
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.dc-cc-sep {
  color: var(--vp-c-text-3);
}

.dc-cc-count {
  font-variant-numeric: tabular-nums;
}

.dc-cc-btn {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 6px 14px;
  border-radius: 8px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.16s ease, color 0.16s ease, background-color 0.16s ease;
}

.dc-cc-btn:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.dc-cc-btn.is-done {
  border-color: rgba(16, 185, 129, 0.35);
  background: rgba(16, 185, 129, 0.1);
  color: #047857;
}

.dc-cc-btn.is-done:hover {
  border-color: rgba(16, 185, 129, 0.55);
  background: rgba(16, 185, 129, 0.14);
  color: #047857;
}

.dark .dc-cc-btn.is-done {
  border-color: rgba(52, 211, 153, 0.32);
  background: rgba(16, 185, 129, 0.14);
  color: #34d399;
}

.dark .dc-cc-btn.is-done:hover {
  border-color: rgba(52, 211, 153, 0.5);
  color: #6ee7b7;
}

@media (max-width: 560px) {
  .dc-chapter-complete {
    flex-wrap: wrap;
    padding: 12px 14px;
  }

  .dc-cc-btn {
    width: 100%;
  }
}
</style>
