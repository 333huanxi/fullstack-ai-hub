import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import Layout from './Layout.vue'
import MermaidDiagram from './components/MermaidDiagram.vue'
import LearningDashboard from './components/LearningDashboard.vue'
import ChapterComplete from './components/ChapterComplete.vue'
import QuizCard from './components/QuizCard.vue'
import ColumnShowcase from './components/ColumnShowcase.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    app.component('MermaidDiagram', MermaidDiagram)
    app.component('LearningDashboard', LearningDashboard)
    app.component('ChapterComplete', ChapterComplete)
    app.component('QuizCard', QuizCard)
    app.component('ColumnShowcase', ColumnShowcase)
  }
} satisfies Theme
