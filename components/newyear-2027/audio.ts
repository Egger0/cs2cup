import type { Newyear2027Tier } from '@/lib/newyear-2027/types'
import { NEWYEAR_ASSETS } from './assets'

type SfxKey = keyof typeof NEWYEAR_ASSETS.sfx

const MUTE_STORAGE_KEY = 'cs2cup_newyear_2027_muted'
const MIN_TICK_INTERVAL_MS = 22

function readAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null
  const scoped = window as Window & { webkitAudioContext?: typeof AudioContext }
  return window.AudioContext ?? scoped.webkitAudioContext ?? null
}

export function readStoredMuted(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function writeStoredMuted(muted: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0')
  } catch {
    return
  }
}

export class NewyearSoundEngine {
  private context: AudioContext | null = null
  private buffers = new Map<SfxKey, AudioBuffer>()
  private loading = new Map<SfxKey, Promise<AudioBuffer | null>>()
  private muted = false
  private lastTickAt = 0

  constructor(initialMuted = false) {
    this.muted = initialMuted
  }

  public setMuted(muted: boolean): void {
    this.muted = muted
    writeStoredMuted(muted)
  }

  public unlock(): void {
    const AudioCtx = readAudioContextCtor()
    if (!AudioCtx) return
    if (!this.context) {
      this.context = new AudioCtx()
    }
    if (this.context.state === 'suspended') {
      void this.context.resume().catch(() => undefined)
    }
    this.preloadAll()
  }

  public preloadAll(): void {
    if (!this.context) return
    const keys: SfxKey[] = ['open', 'tick', 'revealCommon', 'revealRare', 'revealGold']
    for (const key of keys) {
      void this.ensureBuffer(key)
    }
  }

  public playOpen(): void {
    if (this.muted) return
    this.playKey('open', 0.85, 1)
  }

  public playTick(speedRatio: number): void {
    if (this.muted) return
    const now = performance.now()
    if (now - this.lastTickAt < MIN_TICK_INTERVAL_MS) return
    this.lastTickAt = now
    const clampedSpeed = Math.max(0, Math.min(1, speedRatio))
    const gain = 0.36 + (1 - clampedSpeed) * 0.28
    const rate = 0.96 + clampedSpeed * 0.1
    this.playKey('tick', gain, rate)
  }

  public playReveal(tier: Newyear2027Tier): void {
    if (this.muted) return
    if (tier === 'gold') {
      this.playKey('revealGold', 0.95, 1)
      return
    }
    if (tier === 'red' || tier === 'pink') {
      this.playKey('revealRare', 0.88, 1)
      return
    }
    this.playKey('revealCommon', 0.82, 1)
  }

  public dispose(): void {
    if (this.context && this.context.state !== 'closed') {
      void this.context.close().catch(() => undefined)
    }
    this.context = null
    this.buffers.clear()
    this.loading.clear()
  }

  private playKey(key: SfxKey, gainValue: number, playbackRate: number): void {
    const ctx = this.context
    if (!ctx) return
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined)
    }
    const cached = this.buffers.get(key)
    if (cached) {
      this.startBuffer(ctx, cached, gainValue, playbackRate)
      return
    }
    void this.ensureBuffer(key).then(buffer => {
      if (!buffer || this.muted || !this.context || this.context.state === 'closed') return
      this.startBuffer(this.context, buffer, gainValue, playbackRate)
    })
  }

  private startBuffer(
    ctx: AudioContext,
    buffer: AudioBuffer,
    gainValue: number,
    playbackRate: number,
  ): void {
    try {
      const source = ctx.createBufferSource()
      const gain = ctx.createGain()
      source.buffer = buffer
      source.playbackRate.value = playbackRate
      gain.gain.value = gainValue
      source.connect(gain)
      gain.connect(ctx.destination)
      source.start(0)
    } catch {
      return
    }
  }

  private ensureBuffer(key: SfxKey): Promise<AudioBuffer | null> {
    const existing = this.buffers.get(key)
    if (existing) return Promise.resolve(existing)
    const inflight = this.loading.get(key)
    if (inflight) return inflight
    const ctx = this.context
    if (!ctx) return Promise.resolve(null)

    const url = NEWYEAR_ASSETS.sfx[key]
    const task = fetch(url)
      .then(response => {
        if (!response.ok) return null
        return response.arrayBuffer()
      })
      .then(bytes => {
        if (!bytes || bytes.byteLength === 0 || ctx.state === 'closed') return null
        return ctx.decodeAudioData(bytes.slice(0))
      })
      .then(decoded => {
        if (decoded) this.buffers.set(key, decoded)
        return decoded
      })
      .catch(() => null)
      .finally(() => {
        this.loading.delete(key)
      })

    this.loading.set(key, task)
    return task
  }
}
