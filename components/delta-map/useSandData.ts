import { useEffect, useRef, useState } from 'react'
import { mapDataUrl, type DeltaMapData } from '@/lib/delta-sand'

export function useSandData(id: string) {
  const cache = useRef(new Map<string, DeltaMapData>())
  const [result, setResult] = useState<{ id: string; data: DeltaMapData | null } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const measure = async () => {
      try {
        let data = cache.current.get(id)
        if (!data) {
          const response = await fetch(mapDataUrl(id), { signal: controller.signal })
          if (!response.ok) throw new Error(`Map data ${response.status}`)
          const received = (await response.json()) as DeltaMapData
          if (received.id !== id) throw new Error('Mismatched map data')
          data = received
        }
        if (controller.signal.aborted) return
        cache.current.set(id, data)
        setResult({ id, data })
      } catch {
        if (!controller.signal.aborted) setResult({ id, data: null })
      }
    }
    queueMicrotask(() => {
      if (!controller.signal.aborted) void measure()
    })
    return () => controller.abort()
  }, [id, attempt])

  const current = result?.id === id ? result : null
  return {
    data: current?.data ?? null,
    failed: current?.data === null,
    retry() {
      setResult(null)
      setAttempt(value => value + 1)
    },
  }
}
