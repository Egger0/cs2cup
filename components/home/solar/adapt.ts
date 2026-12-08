const PIXELS = 2.8e6
const MIN_SCALE = 0.5
const SLOW_WINDOWS_BEFORE_FALLBACK = 2

const budget = (width: number, height: number) =>
  Math.max(1, Math.min(devicePixelRatio, 2, Math.sqrt(PIXELS / Math.max(1, width * height))))

export function createAdaptation(setPixelRatio: (ratio: number) => void, fail: () => void) {
  let scale = 1
  let ratio = 0
  let slowWindows = 0
  let failed = false
  let samples: number[] = []
  let steady = 0

  const apply = (width: number, height: number) => {
    const next = Math.max(0.6, budget(width, height) * scale)
    if (Math.abs(next - ratio) < 0.01) return
    ratio = next
    setPixelRatio(ratio)
  }

  return {
    apply,
    settle() {
      steady = performance.now() + 1000
      samples = []
      slowWindows = 0
    },
    sample(elapsed: number, width: number, height: number) {
      if (failed) return true
      if (performance.now() < steady) return false
      samples.push(elapsed)
      if (samples.length < 24) return false
      const sorted = [...samples].sort((a, b) => a - b)
      const floor = sorted[Math.floor(sorted.length * 0.1)]!
      const middle = sorted[Math.floor(sorted.length * 0.5)]!
      const misses = samples.filter(value => value > floor * 1.6).length / samples.length
      samples = []
      if ((misses > 0.15 || middle > 20) && scale > MIN_SCALE) {
        scale = Math.max(MIN_SCALE, scale - 0.15)
        apply(width, height)
      } else {
        slowWindows = middle > 50 ? slowWindows + 1 : 0
        if (slowWindows >= SLOW_WINDOWS_BEFORE_FALLBACK) {
          failed = true
          fail()
        }
      }
      return failed
    },
  }
}
