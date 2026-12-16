import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ALL_CHAPTERS, CURRICULUM } from '../../curriculum'

const STORAGE_KEY = 'devcraft:learning-progress:v1'

const completedIds = ref<string[]>([])
const hydrated = ref(false)

function readFromStorage(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return Array.from(new Set(parsed.filter((item): item is string => typeof item === 'string')))
    }
    return []
  } catch {
    return []
  }
}

function writeToStorage(ids: string[]) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids))
  } catch {
    // Ignore storage quota or private mode restrictions
  }
}

function syncFromStorage() {
  completedIds.value = readFromStorage()
  hydrated.value = true
}

export function useLearningProgress() {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      syncFromStorage()
    }
  }

  onMounted(() => {
    syncFromStorage()
    window.addEventListener('storage', handleStorage)
  })

  onUnmounted(() => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage)
    }
  })

  const completedSet = computed(() => new Set(completedIds.value))

  const knownChapterIds = new Set(ALL_CHAPTERS.map((c) => c.id))

  const totalCount = ALL_CHAPTERS.length

  const completedCount = computed(
    () => completedIds.value.filter((id) => knownChapterIds.has(id)).length
  )

  const overallPercent = computed(() =>
    totalCount === 0 ? 0 : Math.round((completedCount.value / totalCount) * 100)
  )

  const trackStats = computed(() =>
    CURRICULUM.map((track) => {
      const done = track.chapters.filter((ch) => completedSet.value.has(ch.id)).length
      const total = track.chapters.length
      const percent = total === 0 ? 0 : Math.round((done / total) * 100)
      return {
        ...track,
        done,
        total,
        percent
      }
    })
  )

  function isCompleted(id: string): boolean {
    return completedSet.value.has(id)
  }

  function toggleChapter(id: string): boolean {
    const next = new Set(completedIds.value)
    let nowDone = false
    if (next.has(id)) {
      next.delete(id)
      nowDone = false
    } else {
      next.add(id)
      nowDone = true
    }
    const list = Array.from(next)
    completedIds.value = list
    writeToStorage(list)
    return nowDone
  }

  function resetProgress() {
    completedIds.value = []
    writeToStorage([])
  }

  return {
    hydrated,
    completedIds,
    completedCount,
    totalCount,
    overallPercent,
    trackStats,
    isCompleted,
    toggleChapter,
    resetProgress
  }
}
