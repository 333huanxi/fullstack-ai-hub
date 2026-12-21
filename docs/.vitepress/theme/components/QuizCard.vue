<script setup lang="ts">
import { computed, ref } from 'vue'

const props = withDefaults(
  defineProps<{
    title?: string
    question: string
    options: string[]
    answer: number
    explanation: string
  }>(),
  {
    title: '随堂自测'
  }
)

const selectedIndex = ref<number | null>(null)
const optionLetters = ['A', 'B', 'C', 'D', 'E', 'F']

const hasAnswered = computed(() => selectedIndex.value !== null)
const isCorrect = computed(() => selectedIndex.value === props.answer)

const subtitle = computed(() => {
  const clean = (props.title || '').trim()
  if (!clean || clean === '随堂自测' || clean === '随堂小测验') {
    return '即时解析'
  }
  return clean
})

function selectOption(index: number) {
  selectedIndex.value = index
}

function resetQuiz() {
  selectedIndex.value = null
}

function getOptionState(index: number) {
  if (!hasAnswered.value) return 'idle'
  if (index === props.answer) return 'correct'
  if (index === selectedIndex.value) return 'wrong'
  return 'muted'
}
</script>

<template>
  <section class="dc-quiz-card" data-testid="quiz-card">
    <div class="dc-quiz-header">
      <span class="dc-quiz-label">随堂自测 · 单选</span>
      <span class="dc-quiz-subtitle">{{ subtitle }}</span>
    </div>

    <div class="dc-quiz-body">
      <p class="dc-quiz-question">{{ question }}</p>

      <div class="dc-quiz-options" role="radiogroup" :aria-label="question">
        <button
          v-for="(opt, idx) in options"
          :key="idx"
          type="button"
          class="dc-quiz-opt"
          :class="`is-${getOptionState(idx)}`"
          :data-testid="`quiz-option-${idx}`"
          @click="selectOption(idx)"
        >
          <span class="dc-quiz-letter">{{ optionLetters[idx] || idx + 1 }}</span>
          <span class="dc-quiz-opt-text">{{ opt }}</span>
          <span v-if="hasAnswered && idx === answer" class="dc-quiz-mark" aria-hidden="true">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </span>
          <span
            v-else-if="hasAnswered && idx === selectedIndex && idx !== answer"
            class="dc-quiz-mark"
            aria-hidden="true"
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </span>
        </button>
      </div>

      <div
        v-if="hasAnswered"
        class="dc-quiz-feedback"
        :class="{ 'is-correct': isCorrect, 'is-wrong': !isCorrect }"
        data-testid="quiz-feedback"
      >
        <div class="dc-quiz-fb-top">
          <strong class="dc-quiz-fb-status">
            {{
              isCorrect
                ? '回答正确'
                : `回答有偏差，正确选项为 ${optionLetters[answer] || answer + 1}`
            }}
          </strong>
          <button type="button" class="dc-quiz-retry" @click="resetQuiz">重新作答</button>
        </div>
        <p class="dc-quiz-explanation"><strong>解析：</strong>{{ explanation }}</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.dc-quiz-card {
  margin: 24px 0;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--dc-card-bg);
  overflow: hidden;
}

.dc-quiz-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 18px;
  border-bottom: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
}

.dc-quiz-label {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--vp-c-text-2);
}

.dc-quiz-subtitle {
  font-size: 12px;
  color: var(--vp-c-text-3);
  text-align: right;
}

.dc-quiz-body {
  padding: 18px 20px 20px;
}

.dc-quiz-question {
  margin: 0 0 14px !important;
  font-size: 15px;
  font-weight: 650;
  line-height: 1.6;
  color: var(--vp-c-text-1);
}

.dc-quiz-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dc-quiz-opt {
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 11px;
  padding: 11px 14px;
  border-radius: 9px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  text-align: left;
  font-size: 13.75px;
  line-height: 1.55;
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease;
}

.dc-quiz-opt:hover {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-bg-soft);
}

.dc-quiz-opt.is-correct {
  border-color: rgba(16, 185, 129, 0.55);
  background: rgba(16, 185, 129, 0.06);
}

.dc-quiz-opt.is-wrong {
  border-color: rgba(239, 68, 68, 0.5);
  background: rgba(239, 68, 68, 0.05);
}

.dc-quiz-opt.is-muted {
  opacity: 0.62;
}

.dc-quiz-letter {
  flex: 0 0 24px;
  width: 24px;
  height: 24px;
  margin-top: 1px;
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 600;
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-2);
  border: 1px solid var(--vp-c-divider);
  transition: border-color 0.16s ease, background-color 0.16s ease, color 0.16s ease;
}

.dc-quiz-opt:hover .dc-quiz-letter {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.dc-quiz-opt.is-correct .dc-quiz-letter {
  background: #10b981;
  border-color: #10b981;
  color: #ffffff;
}

.dc-quiz-opt.is-wrong .dc-quiz-letter {
  background: #ef4444;
  border-color: #ef4444;
  color: #ffffff;
}

.dc-quiz-opt-text {
  flex: 1 1 auto;
}

.dc-quiz-mark {
  flex-shrink: 0;
  margin-top: 3px;
  display: inline-flex;
  align-items: center;
}

.dc-quiz-opt.is-correct .dc-quiz-mark {
  color: #059669;
}

.dark .dc-quiz-opt.is-correct .dc-quiz-mark {
  color: #34d399;
}

.dc-quiz-opt.is-wrong .dc-quiz-mark {
  color: #dc2626;
}

.dark .dc-quiz-opt.is-wrong .dc-quiz-mark {
  color: #f87171;
}

.dc-quiz-feedback {
  margin-top: 14px;
  padding: 12px 15px;
  border-radius: 9px;
  font-size: 13.5px;
  line-height: 1.65;
}

.dc-quiz-feedback.is-correct {
  background: rgba(16, 185, 129, 0.06);
  border: 1px solid rgba(16, 185, 129, 0.3);
}

.dc-quiz-feedback.is-wrong {
  background: rgba(239, 68, 68, 0.06);
  border: 1px solid rgba(239, 68, 68, 0.3);
}

.dc-quiz-fb-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 6px;
}

.dc-quiz-fb-status {
  font-size: 13.5px;
  font-weight: 650;
}

.dc-quiz-feedback.is-correct .dc-quiz-fb-status {
  color: #047857;
}

.dark .dc-quiz-feedback.is-correct .dc-quiz-fb-status {
  color: #34d399;
}

.dc-quiz-feedback.is-wrong .dc-quiz-fb-status {
  color: #b91c1c;
}

.dark .dc-quiz-feedback.is-wrong .dc-quiz-fb-status {
  color: #f87171;
}

.dc-quiz-retry {
  padding: 3px 10px;
  border-radius: 6px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-2);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: color 0.15s ease, border-color 0.15s ease;
}

.dc-quiz-retry:hover {
  color: var(--vp-c-brand-1);
  border-color: var(--vp-c-brand-1);
}

.dc-quiz-explanation {
  margin: 0 !important;
  color: var(--vp-c-text-1);
}
</style>
