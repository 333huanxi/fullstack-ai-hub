<script setup lang="ts">
import { computed, ref } from 'vue'
import { withBase } from 'vitepress'
import { useLearningProgress } from '../composables/useLearningProgress'
import TrackIcon from './TrackIcon.vue'

const props = withDefaults(
  defineProps<{
    compact?: boolean
  }>(),
  {
    compact: false
  }
)

const COLLAPSE_THRESHOLD = 3
const PREVIEW_COUNT = 2

const {
  completedCount,
  totalCount,
  overallPercent,
  trackStats,
  isCompleted,
  resetProgress
} = useLearningProgress()

const confirmingReset = ref(false)
const expandedTracks = ref<Record<string, boolean>>({})

const hasAnyExpanded = computed(() =>
  Object.values(expandedTracks.value).some(Boolean)
)

const stageLabel = computed(() => {
  if (overallPercent.value === 0) return '尚未开始'
  if (overallPercent.value < 40) return '夯实底座'
  if (overallPercent.value < 80) return '稳步进阶'
  if (overallPercent.value < 100) return '冲刺收官'
  return '全站已通关'
})

function isTrackCollapsible(chapterCount: number): boolean {
  return chapterCount > COLLAPSE_THRESHOLD
}

function isTrackExpanded(trackKey: string): boolean {
  return Boolean(expandedTracks.value[trackKey])
}

function toggleTrackExpand(trackKey: string) {
  expandedTracks.value = {
    ...expandedTracks.value,
    [trackKey]: !expandedTracks.value[trackKey]
  }
}

function getVisibleChapters<T>(trackKey: string, chapters: T[]): T[] {
  if (!isTrackCollapsible(chapters.length) || isTrackExpanded(trackKey)) {
    return chapters
  }
  return chapters.slice(0, PREVIEW_COUNT)
}

function getHiddenDoneCount(chapters: { id: string }[]): number {
  return chapters.slice(PREVIEW_COUNT).filter((ch) => isCompleted(ch.id)).length
}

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
    <div class="dc-db-top">
      <div class="dc-db-heading">
        <div class="dc-db-title-row">
          <span class="dc-db-title">全站学习进度</span>
          <span class="dc-db-stage">{{ stageLabel }}</span>
        </div>
        <p class="dc-db-subtitle">
          在每篇教程底部完成打卡，进度自动保存在本地浏览器。
        </p>
      </div>

      <div class="dc-db-summary">
        <span class="dc-db-metric" data-testid="dashboard-completed-count">
          <strong>{{ completedCount }}</strong>
          <span class="dc-db-total"> / {{ totalCount }} 篇</span>
        </span>
        <span class="dc-db-sep" aria-hidden="true" />
        <span class="dc-db-percent" data-testid="dashboard-overall-percent">
          {{ overallPercent }}%
        </span>
      </div>
    </div>

    <div class="dc-db-bar-row">
      <div
        class="dc-db-overall-track"
        role="progressbar"
        :aria-valuenow="overallPercent"
        aria-valuemin="0"
        aria-valuemax="100"
      >
        <div class="dc-db-overall-fill" :style="{ width: `${overallPercent}%` }" />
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
          <span class="dc-db-confirm-tip">清空记录？</span>
          <button
            type="button"
            class="dc-db-reset-btn is-danger"
            data-testid="dashboard-reset-confirm"
            @click="handleResetClick"
          >
            确认
          </button>
          <button type="button" class="dc-db-reset-btn" @click="cancelReset">
            取消
          </button>
        </template>
      </div>
    </div>

    <div class="dc-db-grid" :class="{ 'has-expanded': hasAnyExpanded }">
      <article
        v-for="track in trackStats"
        :key="track.key"
        class="dc-track-card"
        :data-track="track.key"
      >
        <div class="dc-track-head">
          <a class="dc-track-name" :href="withBase(track.indexLink)">
            <span class="dc-track-icon">
              <TrackIcon :name="track.key" :size="16" />
            </span>
            <span>{{ track.title }}</span>
          </a>
          <span class="dc-track-stat" :class="{ 'is-complete': track.percent === 100 }">
            {{ track.done }} / {{ track.total }}
          </span>
        </div>

        <div class="dc-track-bar">
          <div
            class="dc-track-bar-fill"
            :class="{ 'is-complete': track.percent === 100 }"
            :style="{ width: `${track.percent}%` }"
          />
        </div>

        <ul class="dc-chapter-list">
          <li
            v-for="(chapter, idx) in getVisibleChapters(track.key, track.chapters)"
            :key="chapter.id"
            class="dc-chapter-item"
          >
            <div
              v-if="
                chapter.group &&
                (idx === 0 ||
                  getVisibleChapters(track.key, track.chapters)[idx - 1]?.group !== chapter.group)
              "
              class="dc-chapter-group-label"
            >
              {{ chapter.group }}
            </div>
            <a
              class="dc-chapter-link"
              :class="{ 'is-done': isCompleted(chapter.id) }"
              :href="withBase(chapter.link)"
            >
              <span
                class="dc-chapter-check"
                :class="{ 'is-done': isCompleted(chapter.id) }"
                aria-hidden="true"
              >
                <svg
                  v-if="isCompleted(chapter.id)"
                  width="10"
                  height="10"
                  viewBox="0 0 12 12"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <polyline points="2.2 6.2 4.8 8.8 9.8 3.2" />
                </svg>
              </span>
              <span class="dc-chapter-text">{{ chapter.title }}</span>
            </a>
          </li>
        </ul>

        <div class="dc-track-foot">
          <button
            v-if="isTrackCollapsible(track.chapters.length)"
            type="button"
            class="dc-track-toggle"
            :data-testid="`track-toggle-${track.key}`"
            @click="toggleTrackExpand(track.key)"
          >
            <template v-if="!isTrackExpanded(track.key)">
              <span>
                展开其余 {{ track.chapters.length - PREVIEW_COUNT }} 篇<template
                  v-if="getHiddenDoneCount(track.chapters) > 0"
                >（已学 {{ getHiddenDoneCount(track.chapters) }} 篇）</template>
              </span>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </template>
            <template v-else>
              <span>收起章节列表</span>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <polyline points="18 15 12 9 6 15" />
              </svg>
            </template>
          </button>

          <a v-else class="dc-track-enter" :href="withBase(track.indexLink)">
            <span>进入专栏</span>
            <span aria-hidden="true">→</span>
          </a>
        </div>
      </article>
    </div>
  </section>
</template>

<style scoped>
.dc-dashboard {
  margin: 24px 0;
  padding: 20px;
  border-radius: 14px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
}

.dc-db-top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px 16px;
  margin-bottom: 14px;
}

.dc-db-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.dc-db-title {
  font-size: 15.5px;
  font-weight: 650;
  color: var(--vp-c-text-1);
  line-height: 1.3;
}

.dc-db-stage {
  font-size: 12px;
  font-weight: 500;
  color: var(--vp-c-text-3);
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
}

.dc-db-subtitle {
  margin: 0 !important;
  font-size: 13px;
  line-height: 1.55;
  color: var(--vp-c-text-2);
}

.dc-db-summary {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px;
  border-radius: 10px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  font-variant-numeric: tabular-nums;
}

.dc-db-metric {
  font-size: 13.5px;
  color: var(--vp-c-text-1);
}

.dc-db-metric strong {
  font-size: 16px;
  font-weight: 700;
}

.dc-db-total {
  margin-left: 2px;
  font-size: 12.5px;
  color: var(--vp-c-text-3);
}

.dc-db-sep {
  width: 1px;
  height: 14px;
  background: var(--vp-c-divider);
}

.dc-db-percent {
  font-size: 14px;
  font-weight: 700;
  color: var(--vp-c-brand-1);
}

.dc-db-bar-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 18px;
}

.dc-db-overall-track {
  flex: 1 1 auto;
  height: 6px;
  border-radius: 999px;
  background: var(--dc-bar-track);
  overflow: hidden;
}

.dc-db-overall-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--vp-c-brand-1);
  transition: width 0.35s cubic-bezier(0.22, 1, 0.36, 1);
}

.dc-db-reset-wrap {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.dc-db-confirm-tip {
  font-size: 12px;
  color: var(--vp-c-text-2);
}

.dc-db-reset-btn {
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-2);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.16s ease, color 0.16s ease;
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
  border-color: #dc2626;
  background: #dc2626;
  color: #ffffff;
}

.dc-db-reset-btn.is-danger:hover {
  background: #b91c1c;
  color: #ffffff;
}

.dc-db-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  align-items: stretch;
}

.dc-db-grid.has-expanded {
  align-items: start;
}

.dc-track-card {
  display: flex;
  flex-direction: column;
  padding: 15px 16px 13px;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--dc-card-bg);
  transition: border-color 0.18s ease;
}

.dc-track-card:hover {
  border-color: var(--dc-card-hover-border);
}

.dc-track-head {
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
  font-size: 14px;
  font-weight: 650;
  color: var(--vp-c-text-1) !important;
  text-decoration: none !important;
  min-width: 0;
}

.dc-track-name:hover {
  color: var(--vp-c-brand-1) !important;
}

.dc-track-icon {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  border: 1px solid var(--dc-icon-border);
  background: var(--dc-icon-bg);
  color: var(--dc-icon-color);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.dc-track-stat {
  font-size: 12px;
  font-weight: 600;
  color: var(--vp-c-text-3);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.dc-track-stat.is-complete {
  color: #059669;
}

.dark .dc-track-stat.is-complete {
  color: #34d399;
}

.dc-track-bar {
  height: 4px;
  border-radius: 999px;
  background: var(--dc-bar-track);
  overflow: hidden;
  margin-bottom: 12px;
}

.dc-track-bar-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--vp-c-brand-1);
  transition: width 0.35s ease;
}

.dc-track-bar-fill.is-complete {
  background: #10b981;
}

.dc-chapter-list {
  list-style: none !important;
  margin: 0 !important;
  padding: 0 !important;
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 auto;
}

.dc-chapter-item {
  margin: 0 !important;
  padding: 0 !important;
}

.dc-chapter-group-label {
  margin: 8px 0 4px;
  padding: 6px 6px 0;
  border-top: 1px dashed var(--vp-c-divider);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--vp-c-text-3);
  letter-spacing: 0.02em;
}

.dc-chapter-link {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 5px 6px;
  border-radius: 7px;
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
  flex: 0 0 16px;
  width: 16px;
  height: 16px;
  margin-top: 2px;
  border-radius: 50%;
  border: 1.5px solid var(--vp-c-divider);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  transition: border-color 0.2s ease, background-color 0.2s ease;
}

.dc-chapter-check.is-done {
  border-color: #10b981;
  background: #10b981;
}

.dc-chapter-text {
  flex: 1 1 auto;
  min-width: 0;
}

.dc-track-foot {
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid var(--vp-c-divider);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.dc-track-toggle,
.dc-track-enter {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--vp-c-text-2) !important;
  background: transparent;
  border: none;
  padding: 0;
  cursor: pointer;
  text-decoration: none !important;
  transition: color 0.15s ease;
}

.dc-track-toggle:hover,
.dc-track-enter:hover {
  color: var(--vp-c-brand-1) !important;
}

@media (max-width: 680px) {
  .dc-dashboard {
    padding: 16px;
  }

  .dc-db-grid {
    grid-template-columns: 1fr;
  }
}
</style>
