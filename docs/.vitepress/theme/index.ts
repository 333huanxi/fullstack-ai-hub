import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import Layout from './Layout.vue'
import MermaidDiagram from './components/MermaidDiagram.vue'
import LearningDashboard from './components/LearningDashboard.vue'
import ChapterComplete from './components/ChapterComplete.vue'
import QuizCard from './components/QuizCard.vue'
import TrackIcon from './components/TrackIcon.vue'
import HomeProgressBar from './components/HomeProgressBar.vue'
import TrackGrid from './components/TrackGrid.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    app.component('MermaidDiagram', MermaidDiagram)
    app.component('LearningDashboard', LearningDashboard)
    app.component('ChapterComplete', ChapterComplete)
    app.component('QuizCard', QuizCard)
    app.component('TrackIcon', TrackIcon)
    app.component('HomeProgressBar', HomeProgressBar)
    app.component('TrackGrid', TrackGrid)
  }
} satisfies Theme
