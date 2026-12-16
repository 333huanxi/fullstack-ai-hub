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
    title: '随堂小测验'
  }
)

const selectedIndex = ref<number | null>(null)
const optionLetters = ['A', 'B', 'C', 'D', 'E', 'F']

const hasAnswered = computed(() => selectedIndex.value !== null)
const isCorrect = computed(() => selectedIndex.value === props.answer)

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
      <span class="dc-quiz-badge">⚡ {{ title }}</span>
      <span class="dc-quiz-hint">单选题 · 即时解析</span>
    </div>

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
        <span v-if="hasAnswered && idx === answer" class="dc-quiz-mark">✓</span>
        <span v-else-if="hasAnswered && idx === selectedIndex && idx !== answer" class="dc-quiz-mark">✗</span>
      </button>
    </div>

    <div
      v-if="hasAnswered"
      class="dc-quiz-feedback"
      :class="{ 'is-correct': isCorrect, 'is-wrong': !isCorrect }"
      data-testid="quiz-feedback"
    >
      <div class="dc-quiz-fb-top">
        <strong>
          {{
            isCorrect
              ? '✓ 回答正确！理解非常到位。'
              : `✗ 回答有偏差，正确答案是 ${optionLetters[answer] || answer + 1}。`
          }}
        </strong>
        <button type="button" class="dc-quiz-retry" @click="resetQuiz">重新作答</button>
      </div>
      <p class="dc-quiz-explanation"><strong>原理解析：</strong>{{ explanation }}</p>
    </div>
  </section>
</template>

<style scoped>
.dc-quiz-card {
  margin: 28px 0;
  padding: 22px 24px;
  border-radius: 16px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-soft);
  box-shadow: 0 6px 22px rgba(79, 70, 229, 0.06);
}

.dark .dc-quiz-card {
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
}

.dc-quiz-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.dc-quiz-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  color: #4f46e5;
  background: rgba(79, 70, 229, 0.12);
}

.dark .dc-quiz-badge {
  color: #a5b4fc;
  background: rgba(99, 102, 241, 0.22);
}

.dc-quiz-hint {
  font-size: 12px;
  color: var(--vp-c-text-3);
}

.dc-quiz-question {
  margin: 0 0 16px !important;
  font-size: 15.5px;
  font-weight: 700;
  line-height: 1.55;
  color: var(--vp-c-text-1);
}

.dc-quiz-options {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dc-quiz-opt {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 11px;
  border: 1.5px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  text-align: left;
  font-size: 14px;
  line-height: 1.5;
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease, transform 0.14s ease;
}

.dc-quiz-opt:hover {
  border-color: var(--vp-c-brand-1);
  transform: translateX(2px);
}

.dc-quiz-opt.is-correct {
  border-color: #10b981;
  background: rgba(16, 185, 129, 0.1);
}

.dc-quiz-opt.is-wrong {
  border-color: #ef4444;
  background: rgba(239, 68, 68, 0.09);
}

.dc-quiz-opt.is-muted {
  opacity: 0.68;
}

.dc-quiz-letter {
  flex: 0 0 26px;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 700;
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-2);
  border: 1px solid var(--vp-c-divider);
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
  font-weight: 800;
  font-size: 15px;
}

.dc-quiz-opt.is-correct .dc-quiz-mark {
  color: #059669;
}

.dc-quiz-opt.is-wrong .dc-quiz-mark {
  color: #dc2626;
}

.dc-quiz-feedback {
  margin-top: 16px;
  padding: 14px 16px;
  border-radius: 12px;
  font-size: 13.5px;
  line-height: 1.65;
}

.dc-quiz-feedback.is-correct {
  background: rgba(16, 185, 129, 0.1);
  border: 1px solid rgba(16, 185, 129, 0.35);
}

.dc-quiz-feedback.is-wrong {
  background: rgba(239, 68, 68, 0.08);
  border: 1px solid rgba(239, 68, 68, 0.35);
}

.dc-quiz-fb-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 6px;
}

.dc-quiz-retry {
  padding: 3px 10px;
  border-radius: 6px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-2);
  font-size: 12px;
  cursor: pointer;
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
