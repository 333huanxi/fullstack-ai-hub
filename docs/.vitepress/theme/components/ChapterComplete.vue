<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'
import { ALL_CHAPTERS, normalizeChapterId } from '../../curriculum'
import { useLearningProgress } from '../composables/useLearningProgress'

const { page, frontmatter } = useData()
const { isCompleted, toggleChapter, trackStats, completedCount, totalCount, overallPercent } =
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
  <section v-if="shouldRender" class="dc-chapter-complete" :class="{ 'is-done': done }">
    <div class="dc-cc-left">
      <div class="dc-cc-status-row">
        <span class="dc-cc-pill" :class="{ 'is-done': done }">
          {{ done ? '已完成打卡' : '待学习打卡' }}
        </span>
        <span v-if="currentTrackStat" class="dc-cc-track-meta">
          {{ currentTrackStat.icon }} {{ currentTrackStat.title }}：{{ currentTrackStat.done }}/{{
            currentTrackStat.total
          }}
        </span>
      </div>
      <h3 class="dc-cc-title">
        {{ done ? '太棒了！本节知识点已计入你的个人学习档案' : '读完这一节了吗？一键打卡记录学习进度' }}
      </h3>
      <p class="dc-cc-desc">
        当前全站总进度 <strong>{{ completedCount }} / {{ totalCount }}</strong>（{{
          overallPercent
        }}%），状态保存在本机浏览器 LocalStorage，零账号零后端即可持久化。
      </p>
    </div>

    <div class="dc-cc-actions">
      <button
        type="button"
        class="dc-cc-btn"
        :class="{ 'is-done': done }"
        data-testid="chapter-complete-btn"
        @click="handleToggle"
      >
        <span class="dc-cc-btn-icon">{{ done ? '✓' : '○' }}</span>
        <span>{{ done ? '已学完 · 点击取消打卡' : '标记本节已学完' }}</span>
      </button>
      <a class="dc-cc-home-link" :href="withBase('/#learning-dashboard')">
        查看全站进度看板 →
      </a>
    </div>
  </section>
</template>

<style scoped>
.dc-chapter-complete {
  margin: 36px 0 12px;
  padding: 20px 22px;
  border-radius: 16px;
  border: 1px solid var(--vp-c-divider);
  background: linear-gradient(135deg, var(--vp-c-bg-soft) 0%, var(--vp-c-bg-alt) 100%);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  transition: border-color 0.25s ease, box-shadow 0.25s ease, background 0.25s ease;
}

.dc-chapter-complete.is-done {
  border-color: rgba(16, 185, 129, 0.45);
  background: linear-gradient(
    135deg,
    rgba(16, 185, 129, 0.08) 0%,
    rgba(37, 99, 235, 0.05) 100%
  );
}

.dc-cc-left {
  flex: 1 1 320px;
  min-width: 0;
}

.dc-cc-status-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 8px;
}

.dc-cc-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.dc-cc-pill.is-done {
  color: #059669;
  background: rgba(16, 185, 129, 0.16);
}

.dark .dc-cc-pill.is-done {
  color: #34d399;
  background: rgba(16, 185, 129, 0.2);
}

.dc-cc-track-meta {
  font-size: 12px;
  color: var(--vp-c-text-2);
  font-weight: 500;
}

.dc-cc-title {
  margin: 0 0 6px !important;
  padding: 0 !important;
  border: none !important;
  font-size: 16px !important;
  font-weight: 700 !important;
  line-height: 1.4 !important;
  color: var(--vp-c-text-1);
}

.dc-cc-desc {
  margin: 0 !important;
  font-size: 13px;
  line-height: 1.6;
  color: var(--vp-c-text-2);
}

.dc-cc-actions {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}

@media (max-width: 640px) {
  .dc-cc-actions {
    width: 100%;
    align-items: stretch;
  }
}

.dc-cc-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 10px 18px;
  border-radius: 10px;
  border: none;
  cursor: pointer;
  font-size: 14px;
  font-weight: 600;
  color: #ffffff;
  background: linear-gradient(135deg, #2563eb 0%, #4f46e5 100%);
  box-shadow: 0 4px 12px rgba(37, 99, 235, 0.25);
  transition: transform 0.16s ease, box-shadow 0.2s ease, opacity 0.2s ease;
}

.dc-cc-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 16px rgba(37, 99, 235, 0.32);
}

.dc-cc-btn.is-done {
  background: linear-gradient(135deg, #059669 0%, #0d9488 100%);
  box-shadow: 0 4px 12px rgba(5, 150, 105, 0.25);
}

.dc-cc-btn-icon {
  font-weight: 800;
  font-size: 15px;
}

.dc-cc-home-link {
  font-size: 12px;
  font-weight: 500;
  color: var(--vp-c-brand-1);
  text-decoration: none !important;
}

.dc-cc-home-link:hover {
  text-decoration: underline !important;
}
</style>

