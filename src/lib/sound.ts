/*
 * Âm thanh tổng hợp bằng Web Audio: không tải file, không vướng CSP hay bản quyền.
 * Trình duyệt chỉ cho phát sau thao tác đầu tiên của người dùng; trước đó mọi lệnh phát bị bỏ qua.
 */
import { useSyncExternalStore } from 'react'

export type SoundName = 'howl' | 'dawn' | 'death' | 'drum' | 'flip' | 'tick' | 'victory' | 'defeat'

const KEY = 'gw.sound'
const listeners = new Set<() => void>()
let on = (() => {
  try {
    return localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
})()

let ctx: AudioContext | null = null
let master: GainNode
let echo: ConvolverNode
let ambience: { stop: () => void } | null = null
let wantAmbience = false

function noise(seconds: number, shape: (t: number) => number): AudioBuffer {
  const length = Math.floor(ctx!.sampleRate * seconds)
  const buffer = ctx!.createBuffer(1, length, ctx!.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * shape(i / length)
  return buffer
}

function unlock() {
  if (!on) return
  if (!ctx) {
    if (typeof AudioContext === 'undefined') return
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = 0.5
    master.connect(ctx.destination)
    echo = ctx.createConvolver()
    echo.buffer = noise(2.2, (t) => (1 - t) ** 3)
    const wet = ctx.createGain()
    wet.gain.value = 0.35
    echo.connect(wet).connect(master)
  }
  // iOS tạm dừng context khi khóa máy hoặc có cuộc gọi: thao tác kế tiếp mở lại.
  if (ctx.state !== 'running') void ctx.resume().then(syncAmbience, () => {})
  else syncAmbience()
}

if (typeof window !== 'undefined')
  for (const type of ['pointerdown', 'keydown'])
    window.addEventListener(type, unlock, { passive: true })

interface Note {
  type?: OscillatorType
  /** [giây, Hz] nối tiếp nhau. */
  pitch: [number, number][]
  at?: number
  length: number
  volume: number
  attack?: number
  cutoff?: number
  vibrato?: number
}

function note({
  type = 'sine',
  pitch,
  at = 0,
  length,
  volume,
  attack = 0.01,
  cutoff,
  vibrato,
}: Note) {
  const start = ctx!.currentTime + at
  const osc = ctx!.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(pitch[0]![1], start)
  for (const [t, hz] of pitch.slice(1)) osc.frequency.exponentialRampToValueAtTime(hz, start + t)
  const gain = ctx!.createGain()
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume, start + attack)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
  if (vibrato) {
    const lfo = ctx!.createOscillator()
    const depth = ctx!.createGain()
    lfo.frequency.value = 5.2
    depth.gain.value = vibrato
    lfo.connect(depth).connect(osc.frequency)
    lfo.start(start)
    lfo.stop(start + length)
  }
  let tail: AudioNode = osc
  if (cutoff) {
    const filter = ctx!.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = cutoff
    tail = osc.connect(filter)
  }
  tail.connect(gain)
  gain.connect(master)
  gain.connect(echo)
  osc.start(start)
  osc.stop(start + length + 0.05)
}

function burst(at: number, length: number, volume: number, from: number, to: number) {
  const start = ctx!.currentTime + at
  const source = ctx!.createBufferSource()
  source.buffer = noise(length, (t) => (1 - t) ** 2)
  const filter = ctx!.createBiquadFilter()
  filter.type = 'bandpass'
  filter.frequency.setValueAtTime(from, start)
  filter.frequency.exponentialRampToValueAtTime(to, start + length)
  const gain = ctx!.createGain()
  gain.gain.value = volume
  source.connect(filter).connect(gain).connect(master)
  source.start(start)
}

const chord = (hz: number[], step: number, length: number, volume: number) =>
  hz.forEach((f, i) =>
    note({ type: 'triangle', pitch: [[0, f]], at: i * step, length, volume, attack: 0.02 }),
  )

const SOUNDS: Record<SoundName, () => void> = {
  howl: () => {
    const wolf = (at: number, k: number, volume: number) =>
      note({
        type: 'sawtooth',
        pitch: [
          [0, 190 * k],
          [0.5, 430 * k],
          [1.5, 400 * k],
          [2.5, 210 * k],
        ],
        at,
        length: 2.6,
        volume,
        attack: 0.35,
        cutoff: 900,
        vibrato: 5,
      })
    wolf(0, 1, 0.22)
    wolf(0.9, 1.26, 0.08)
  },
  dawn: () => chord([392, 523.25, 659.25, 783.99], 0.16, 1.8, 0.16),
  death: () => {
    note({
      pitch: [
        [0, 110],
        [0.9, 38],
      ],
      length: 1.3,
      volume: 0.7,
    })
    note({
      type: 'triangle',
      pitch: [[0, 155.56]],
      at: 0.35,
      length: 2.2,
      volume: 0.14,
      attack: 0.1,
    })
    note({
      type: 'triangle',
      pitch: [[0, 146.83]],
      at: 0.35,
      length: 2.2,
      volume: 0.12,
      attack: 0.1,
    })
  },
  drum: () =>
    [0, 0.22, 0.4, 0.55].forEach((at, i) =>
      note({
        pitch: [
          [0, 130],
          [0.2, 60],
        ],
        at,
        length: 0.35,
        volume: 0.3 + i * 0.1,
      }),
    ),
  flip: () => burst(0, 0.35, 0.5, 700, 3200),
  tick: () =>
    note({ type: 'square', pitch: [[0, 1100]], length: 0.05, volume: 0.05, cutoff: 2400 }),
  victory: () => {
    chord([261.63, 329.63, 392, 523.25], 0.14, 1.2, 0.2)
    ;[523.25, 659.25, 783.99].forEach((f) =>
      note({ type: 'triangle', pitch: [[0, f]], at: 0.7, length: 2.6, volume: 0.13, attack: 0.05 }),
    )
  },
  defeat: () => chord([311.13, 293.66, 233.08, 196], 0.32, 1.9, 0.18),
}

export function play(name: SoundName) {
  if (on && ctx?.state === 'running') SOUNDS[name]()
}

function syncAmbience() {
  const active = on && wantAmbience && ctx?.state === 'running'
  if (active && !ambience) {
    // Gió đêm: tiếng ồn lọc trầm, lên xuống chậm; thỉnh thoảng có tiếng cú.
    const source = ctx!.createBufferSource()
    source.buffer = noise(4, () => 1)
    source.loop = true
    const filter = ctx!.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 320
    const gain = ctx!.createGain()
    gain.gain.setValueAtTime(0, ctx!.currentTime)
    gain.gain.linearRampToValueAtTime(0.05, ctx!.currentTime + 3)
    const lfo = ctx!.createOscillator()
    const depth = ctx!.createGain()
    lfo.frequency.value = 0.12
    depth.gain.value = 0.02
    lfo.connect(depth).connect(gain.gain)
    source.connect(filter).connect(gain).connect(master)
    source.start()
    lfo.start()
    const owl = setInterval(() => {
      if (ctx?.state !== 'running' || document.hidden) return
      for (const at of [0, 0.5])
        note({
          pitch: [
            [0, 340],
            [0.3, 300],
          ],
          at,
          length: 0.4,
          volume: 0.05,
          attack: 0.08,
        })
    }, 14_000)
    ambience = {
      stop: () => {
        clearInterval(owl)
        const end = ctx!.currentTime + 1.5
        gain.gain.cancelScheduledValues(ctx!.currentTime)
        gain.gain.setTargetAtTime(0, ctx!.currentTime, 0.4)
        source.stop(end)
        lfo.stop(end)
      },
    }
  } else if (!active && ambience) {
    ambience.stop()
    ambience = null
  }
}

/** Tiếng đêm nền: bật khi ban đêm, tắt khi trời sáng hoặc rời ván. */
export function setNightAmbience(night: boolean) {
  wantAmbience = night
  syncAmbience()
}

export function toggleSound() {
  on = !on
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
  } catch {
    // bỏ qua: chỉ mất ghi nhớ lựa chọn
  }
  // Tắt là im ngay, kể cả tiếng đang vang.
  if (ctx) master.gain.setValueAtTime(on ? 0.5 : 0, ctx.currentTime)
  unlock()
  syncAmbience()
  listeners.forEach((fn) => fn())
}

export function useSoundOn(): boolean {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => on,
  )
}
