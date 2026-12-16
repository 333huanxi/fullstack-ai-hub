<script setup lang="ts">
import { withBase } from 'vitepress'
import { CURRICULUM } from '../../curriculum'
</script>

<template>
  <section id="explore-columns" class="dc-showcase">
    <div class="dc-sc-head">
      <div>
        <div class="dc-sc-eyebrow">体系化知识矩阵 · 6 大核心专栏</div>
        <h2 class="dc-sc-title">专栏快速导航</h2>
      </div>
      <p class="dc-sc-note">
        每篇均配备架构流程图、生产级代码片段或排障清单，可直接按需检索查阅（支持 <kbd>Ctrl</kbd> + <kbd>K</kbd> 秒搜）。
      </p>
    </div>

    <div class="dc-sc-grid">
      <div v-for="track in CURRICULUM" :key="track.key" class="dc-sc-card">
        <div class="dc-sc-card-head">
          <span class="dc-sc-icon">{{ track.icon }}</span>
          <div>
            <h3 class="dc-sc-card-title">{{ track.title }}</h3>
            <span class="dc-sc-card-count">{{ track.chapters.length }} 篇精选实战</span>
          </div>
        </div>
        <p class="dc-sc-card-desc">{{ track.description }}</p>
        <div class="dc-sc-links">
          <a
            v-for="ch in track.chapters"
            :key="ch.id"
            class="dc-sc-link"
            :href="withBase(ch.link)"
          >
            <span class="dc-sc-tag">{{ ch.level }}</span>
            <span class="dc-sc-link-title">{{ ch.title }}</span>
            <span class="dc-sc-min">{{ ch.minutes }}m</span>
          </a>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.dc-showcase {
  margin: 40px 0 24px;
}

.dc-sc-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 20px;
}

.dc-sc-eyebrow {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--vp-c-brand-1);
  margin-bottom: 4px;
}

.dc-sc-title {
  margin: 0 !important;
  padding: 0 !important;
  border: none !important;
  font-size: 22px !important;
  font-weight: 800 !important;
  color: var(--vp-c-text-1);
}

.dc-sc-note {
  margin: 0 !important;
  font-size: 13.5px;
  color: var(--vp-c-text-2);
  max-width: 480px;
  line-height: 1.6;
}

.dc-sc-note kbd {
  padding: 1px 6px;
  border-radius: 5px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  font-size: 12px;
  font-family: var(--vp-font-family-mono);
}

.dc-sc-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(310px, 1fr));
  gap: 18px;
}

.dc-sc-card {
  padding: 20px;
  border-radius: 16px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  display: flex;
  flex-direction: column;
  gap: 12px;
  transition: transform 0.18s ease, border-color 0.2s ease, box-shadow 0.2s ease;
}

.dc-sc-card:hover {
  transform: translateY(-2px);
  border-color: var(--vp-c-brand-2);
  box-shadow: 0 10px 26px rgba(15, 23, 42, 0.06);
}

.dark .dc-sc-card:hover {
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.32);
}

.dc-sc-card-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.dc-sc-icon {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider);
}

.dc-sc-card-title {
  margin: 0 !important;
  padding: 0 !important;
  border: none !important;
  font-size: 16px !important;
  font-weight: 700 !important;
  line-height: 1.3 !important;
  color: var(--vp-c-text-1);
}

.dc-sc-card-count {
  font-size: 12px;
  color: var(--vp-c-text-3);
}

.dc-sc-card-desc {
  margin: 0 !important;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--vp-c-text-2);
}

.dc-sc-links {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: auto;
}

.dc-sc-link {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider);
  text-decoration: none !important;
  color: var(--vp-c-text-1) !important;
  font-size: 13px;
  transition: border-color 0.16s ease, color 0.16s ease;
}

.dc-sc-link:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1) !important;
}

.dc-sc-tag {
  flex: 0 0 auto;
  font-size: 11px;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: 6px;
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
}

.dc-sc-link-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dc-sc-min {
  flex: 0 0 auto;
  font-size: 11.5px;
  color: var(--vp-c-text-3);
  font-variant-numeric: tabular-nums;
}
</style>
