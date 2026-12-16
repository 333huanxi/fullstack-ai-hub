<script setup lang="ts">
import DefaultTheme from 'vitepress/theme'
import ChapterComplete from './components/ChapterComplete.vue'

const { Layout } = DefaultTheme
</script>

<template>
  <Layout>
    <template #doc-footer-before>
      <ChapterComplete />
    </template>
  </Layout>
</template>
