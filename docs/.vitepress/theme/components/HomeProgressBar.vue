<script setup lang="ts">
import { withBase } from 'vitepress'
import { useLearningProgress } from '../composables/useLearningProgress'

const { completedCount, totalCount, overallPercent } = useLearningProgress()
</script>

<template>
  <section class="dc-progress-strip" data-testid="home-progress-bar" aria-label="全站学习进度">
    <div class="dc-ps-meta">
      <span class="dc-ps-label">学习进度</span>
      <span class="dc-ps-divider" aria-hidden="true" />
      <span class="dc-ps-value" data-testid="home-progress-text">
        {{ completedCount }} / {{ totalCount }} 篇 ({{ overallPercent }}%)
      </span>
    </div>

    <div
      class="dc-ps-track"
      role="progressbar"
      :aria-valuenow="overallPercent"
      aria-valuemin="0"
      aria-valuemax="100"
    >
      <div class="dc-ps-fill" :style="{ width: `${overallPercent}%` }" />
    </div>

    <a class="dc-ps-link" :href="withBase('/roadmap/')" data-testid="home-progress-link">
      <span>查看完整学习进度</span>
      <span class="dc-ps-arrow" aria-hidden="true">→</span>
    </a>
  </section>
</template>

<style scoped>
.dc-progress-strip {
  margin: 0 0 24px;
  padding: 13px 20px;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  display: flex;
  align-items: center;
  gap: 20px;
}

.dc-ps-meta {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
  white-space: nowrap;
}

.dc-ps-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.dc-ps-divider {
  width: 1px;
  height: 12px;
  background: var(--vp-c-divider);
}

.dc-ps-value {
  font-size: 13px;
  font-weight: 500;
  color: var(--vp-c-text-2);
  font-variant-numeric: tabular-nums;
}

.dc-ps-track {
  flex: 1 1 auto;
  min-width: 120px;
  height: 6px;
  border-radius: 999px;
  background: var(--dc-bar-track);
  overflow: hidden;
}

.dc-ps-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--vp-c-brand-1);
  transition: width 0.35s cubic-bezier(0.22, 1, 0.36, 1);
}

.dc-ps-link {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  font-weight: 500;
  color: var(--vp-c-brand-1) !important;
  text-decoration: none !important;
  white-space: nowrap;
  transition: color 0.16s ease;
}

.dc-ps-link:hover {
  color: var(--vp-c-brand-2) !important;
}

.dc-ps-arrow {
  display: inline-block;
  transition: transform 0.16s ease;
}

.dc-ps-link:hover .dc-ps-arrow {
  transform: translateX(3px);
}

@media (max-width: 720px) {
  .dc-progress-strip {
    flex-wrap: wrap;
    gap: 10px 14px;
    padding: 12px 16px;
  }

  .dc-ps-track {
    order: 3;
    flex-basis: 100%;
  }

  .dc-ps-link {
    margin-left: auto;
  }
}
</style>
