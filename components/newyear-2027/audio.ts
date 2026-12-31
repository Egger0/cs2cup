import type { Newyear2027Tier } from '@/lib/newyear-2027/types'
import { NEWYEAR_ASSETS } from './assets'

type SfxKey = keyof typeof NEWYEAR_ASSETS.sfx

interface ActiveTickVoice {
  source: AudioBufferSourceNode
  gain: GainNode
  startedAtSec: number
}

const MUTE_STORAGE_KEY = 'cs2cup_newyear_2027_muted'
const MIN_TICK_INTERVAL_MS = 54
const TICK_HOLD_SEC = 0.115
const TICK_RELEASE_SEC = 0.165
const TICK_OVERLAP_FADE_SEC = 0.024
const TICK_STALE_AGE_SEC = 0.095
const MAX_CONCURRENT_TICKS = 2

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
  private activeTicks: ActiveTickVoice[] = []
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
    this.playKey('open', 0.85)
  }

  public playTick(speedRatio: number): void {
    if (this.muted) return
    const nowMs = performance.now()
    if (nowMs - this.lastTickAt < MIN_TICK_INTERVAL_MS) return
    this.lastTickAt = nowMs
    const clampedSpeed = Math.max(0, Math.min(1, speedRatio))
    const gainValue = 0.48 + (1 - clampedSpeed) * 0.1
    this.playTickEnvelope(gainValue)
  }

  public playReveal(tier: Newyear2027Tier): void {
    if (this.muted) return
    if (tier === 'gold') {
      this.playKey('revealGold', 0.95)
      return
    }
    if (tier === 'red' || tier === 'pink') {
      this.playKey('revealRare', 0.9)
      return
    }
    this.playKey('revealCommon', 0.85)
  }

  public dispose(): void {
    this.activeTicks = []
    if (this.context && this.context.state !== 'closed') {
      void this.context.close().catch(() => undefined)
    }
    this.context = null
    this.buffers.clear()
    this.loading.clear()
  }

  private playTickEnvelope(gainValue: number): void {
    const ctx = this.context
    if (!ctx) return
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined)
    }
    const cached = this.buffers.get('tick')
    if (cached) {
      this.startTickBuffer(ctx, cached, gainValue)
      return
    }
    void this.ensureBuffer('tick').then(buffer => {
      if (!buffer || this.muted || !this.context || this.context.state === 'closed') return
      this.startTickBuffer(this.context, buffer, gainValue)
    })
  }

  private startTickBuffer(ctx: AudioContext, buffer: AudioBuffer, gainValue: number): void {
    try {
      const now = ctx.currentTime
      const surviving: ActiveTickVoice[] = []
      for (const voice of this.activeTicks) {
        if (now - voice.startedAtSec >= TICK_RELEASE_SEC + 0.02) continue
        if (now - voice.startedAtSec >= TICK_STALE_AGE_SEC) {
          this.fadeOutVoice(voice, now)
          continue
        }
        surviving.push(voice)
      }
      while (surviving.length >= MAX_CONCURRENT_TICKS) {
        const oldest = surviving.shift()
        if (oldest) this.fadeOutVoice(oldest, now)
      }

      const source = ctx.createBufferSource()
      const gain = ctx.createGain()
      source.buffer = buffer
      source.playbackRate.value = 1
      const clipEnd = Math.min(buffer.duration, TICK_RELEASE_SEC)
      const holdUntil = Math.min(clipEnd * 0.72, TICK_HOLD_SEC)
      gain.gain.setValueAtTime(gainValue, now)
      gain.gain.setValueAtTime(gainValue, now + holdUntil)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(holdUntil + 0.02, clipEnd))

      source.connect(gain)
      gain.connect(ctx.destination)
      source.start(now)
      source.stop(now + clipEnd + 0.015)

      const entry: ActiveTickVoice = { source, gain, startedAtSec: now }
      surviving.push(entry)
      this.activeTicks = surviving
    } catch {
      return
    }
  }

  private fadeOutVoice(voice: ActiveTickVoice, now: number): void {
    try {
      voice.gain.gain.cancelScheduledValues(now)
      voice.gain.gain.setValueAtTime(Math.max(0.0001, voice.gain.gain.value), now)
      voice.gain.gain.exponentialRampToValueAtTime(0.0001, now + TICK_OVERLAP_FADE_SEC)
      voice.source.stop(now + TICK_OVERLAP_FADE_SEC + 0.01)
    } catch {
      return
    }
  }

  private playKey(key: SfxKey, gainValue: number): void {
    const ctx = this.context
    if (!ctx) return
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined)
    }
    const cached = this.buffers.get(key)
    if (cached) {
      this.startBuffer(ctx, cached, gainValue)
      return
    }
    void this.ensureBuffer(key).then(buffer => {
      if (!buffer || this.muted || !this.context || this.context.state === 'closed') return
      this.startBuffer(this.context, buffer, gainValue)
    })
  }

  private startBuffer(ctx: AudioContext, buffer: AudioBuffer, gainValue: number): void {
    try {
      const source = ctx.createBufferSource()
      const gain = ctx.createGain()
      source.buffer = buffer
      source.playbackRate.value = 1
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
