<script setup lang="ts">
import { withBase } from 'vitepress'
import { CURRICULUM } from '../../curriculum'
import TrackIcon from './TrackIcon.vue'
</script>

<template>
  <section class="dc-tracks-section" aria-label="核心专栏导航">
    <div class="dc-track-grid" data-testid="home-track-grid">
      <a
        v-for="track in CURRICULUM"
        :key="track.key"
        class="dc-track-card"
        :href="withBase(track.indexLink)"
        :data-track="track.key"
        data-testid="home-track-card"
      >
        <div class="dc-tc-top">
          <span class="dc-tc-icon-box">
            <TrackIcon :name="track.key" :size="19" />
          </span>
          <span class="dc-tc-count">{{ track.chapters.length }} 篇</span>
        </div>

        <h3 class="dc-tc-title">{{ track.title }}</h3>
        <p class="dc-tc-desc">{{ track.description }}</p>

        <span class="dc-tc-cta">
          <span>进入专栏</span>
          <span class="dc-tc-arrow" aria-hidden="true">→</span>
        </span>
      </a>
    </div>
  </section>
</template>

<style scoped>
.dc-tracks-section {
  margin: 0;
}

.dc-track-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-auto-rows: 1fr;
  gap: 20px;
}

.dc-track-card {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 24px;
  border-radius: 14px;
  border: 1px solid var(--vp-c-divider);
  background: var(--dc-card-bg);
  text-decoration: none !important;
  color: inherit !important;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
  transition: border-color 0.2s ease, box-shadow 0.2s ease, background-color 0.2s ease;
}

.dc-track-card:hover {
  border-color: var(--dc-card-hover-border);
  box-shadow: 0 10px 24px -10px rgba(15, 23, 42, 0.1);
}

.dark .dc-track-card {
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.24);
}

.dark .dc-track-card:hover {
  box-shadow: 0 12px 28px -10px rgba(0, 0, 0, 0.5);
}

.dc-tc-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
}

.dc-tc-icon-box {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  border: 1px solid var(--dc-icon-border);
  background: var(--dc-icon-bg);
  color: var(--dc-icon-color);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: border-color 0.2s ease, background-color 0.2s ease;
}

.dc-track-card:hover .dc-tc-icon-box {
  border-color: var(--dc-card-hover-border);
}

.dc-tc-count {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--vp-c-text-3);
  font-variant-numeric: tabular-nums;
}

.dc-tc-title {
  margin: 0 0 8px !important;
  padding: 0 !important;
  border: none !important;
  font-size: 16.5px !important;
  font-weight: 650 !important;
  line-height: 1.35 !important;
  letter-spacing: -0.01em;
  color: var(--vp-c-text-1);
}

.dc-tc-desc {
  margin: 0 0 20px !important;
  font-size: 13.75px;
  line-height: 1.65;
  color: var(--vp-c-text-2);
  flex: 1 1 auto;
}

.dc-tc-cta {
  margin-top: auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--vp-c-brand-1);
}

.dc-tc-arrow {
  display: inline-block;
  transition: transform 0.16s ease;
}

.dc-track-card:hover .dc-tc-arrow {
  transform: translateX(3px);
}

@media (max-width: 960px) {
  .dc-track-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
  }
}

@media (max-width: 640px) {
  .dc-track-grid {
    grid-template-columns: 1fr;
    gap: 14px;
  }

  .dc-track-card {
    padding: 20px;
  }
}
</style>
