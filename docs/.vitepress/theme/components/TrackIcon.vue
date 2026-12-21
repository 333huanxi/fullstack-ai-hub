<script setup lang="ts">
withDefaults(
  defineProps<{
    name: string
    size?: number
  }>(),
  {
    size: 20
  }
)
</script>

<template>
  <svg
    class="dc-track-svg"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <!-- roadmap: minimalist compass -->
    <template v-if="name === 'roadmap'">
      <circle cx="12" cy="12" r="9" />
      <polygon points="15.9 8.1 13.8 13.8 8.1 15.9 10.2 10.2 15.9 8.1" />
    </template>

    <!-- backend: stacked server layers -->
    <template v-else-if="name === 'backend'">
      <rect x="3" y="4" width="18" height="6" rx="2" />
      <rect x="3" y="14" width="18" height="6" rx="2" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
      <line x1="7" y1="17" x2="7.01" y2="17" />
    </template>

    <!-- frontend: clean browser layout frame -->
    <template v-else-if="name === 'frontend'">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <line x1="3" y1="9" x2="21" y2="9" />
      <line x1="9" y1="9" x2="9" y2="20" />
    </template>

    <!-- devops: container / infrastructure cube -->
    <template v-else-if="name === 'devops'">
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path d="m3.3 7 8.7 5 8.7-5" />
      <path d="M12 22V12" />
    </template>

    <!-- ai: neural compute processor -->
    <template v-else-if="name === 'ai'">
      <rect x="6" y="6" width="12" height="12" rx="2" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="0.75" />
      <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
    </template>

    <!-- troubleshooting: diagnostic wrench -->
    <template v-else-if="name === 'troubleshooting'">
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" />
    </template>

    <!-- fallback: layered docs -->
    <template v-else>
      <path d="m12 3 9 4.5-9 4.5-9-4.5Z" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </template>
  </svg>
</template>

<style scoped>
.dc-track-svg {
  display: block;
  flex-shrink: 0;
}
</style>
