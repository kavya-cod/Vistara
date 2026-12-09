/**
 * Gesture state machine, ported from the main loop of the original Python
 * controller (main.py). It is framework-free: feed it one hand (or null) per
 * camera frame and it returns the resulting state plus any discrete events.
 *
 * Behaviour kept from the original:
 *  - Starts LOCKED. Holding a fist toggles lock / unlock.
 *  - Swipes change slides whether locked or not (left = next, right = previous).
 *  - When unlocked: 1 finger = draw, 2 = pointer, 3 = undo (1.5 s cooldown), 4 = clear.
 *  - Static gestures must be held briefly (debounced) before they take effect.
 *
 * Small fixes over the original: the fist debouncer resets once the fist is
 * released (otherwise the next fist toggled instantly), clear fires once per
 * gesture instead of every frame, and the finger count is smoothed over the
 * last 7 frames (the original computed this but never used it).
 */
import {
  countFingers,
  gestureForFingerCount,
  INDEX_TIP,
  isFist,
  type HandPoint,
  type StaticGesture,
} from './finger-utils'
import { SwipeDetector } from './swipe-detector'

export type GestureMode = 'DRAW' | 'POINTER' | 'UNDO' | 'CLEAR' | null

export type GestureEvent =
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'lock' }
  | { type: 'unlock' }
  | { type: 'undo' }
  | { type: 'clear' }

export interface GestureFrame {
  handPresent: boolean
  fingerCount: number
  rawGesture: StaticGesture | null
  locked: boolean
  mode: GestureMode
  /** True on frames where ink should be laid down. */
  drawing: boolean
  /** Smoothed index fingertip in mirrored, normalised camera space (0..1). */
  tip: { x: number; y: number } | null
  events: GestureEvent[]
}

class StaticDebouncer {
  private current: StaticGesture | null = null
  private start = 0

  constructor(public holdTime: number) {}

  check(gesture: StaticGesture | null, now: number): StaticGesture | null {
    if (gesture !== this.current) {
      this.current = gesture
      this.start = now
      return null
    }
    if (gesture === null) return null
    return now - this.start >= this.holdTime ? gesture : null
  }

  reset() {
    this.current = null
    this.start = 0
  }
}

const TOGGLE_COOLDOWN = 0.8
const UNDO_COOLDOWN = 1.5
const HISTORY_SIZE = 7
const SMOOTHING = 0.5

/** Maps the 10–100 sensitivity slider to a swipe distance (70 % ≈ original 0.18). */
export function swipeThresholdForSensitivity(sensitivity: number): number {
  const clamped = Math.min(100, Math.max(10, sensitivity))
  return 0.32 - clamped * 0.002
}

export class GestureEngine {
  locked = true
  mode: GestureMode = null

  private readonly swiper = new SwipeDetector(12, 0.18, 1.2)
  private readonly debounce = new StaticDebouncer(0.3)
  private readonly fistDebounce = new StaticDebouncer(0.3)
  private fistConfirmed = false
  private lastToggle = 0
  private lastUndo = 0
  private history: number[] = []
  private smoothTip: { x: number; y: number } | null = null

  setSensitivity(sensitivity: number) {
    this.swiper.threshold = swipeThresholdForSensitivity(sensitivity)
  }

  /** Force a lock state (used by the on-screen lock button). */
  setLocked(locked: boolean, nowSeconds: number) {
    this.locked = locked
    this.mode = null
    this.lastToggle = nowSeconds
    this.debounce.reset()
  }

  /**
   * @param hand Landmarks already mirrored horizontally (selfie view), or null.
   * @param now Time in seconds.
   */
  process(hand: readonly HandPoint[] | null, now: number): GestureFrame {
    const events: GestureEvent[] = []

    if (!hand || hand.length < 21) {
      this.smoothTip = null
      return {
        handPresent: false,
        fingerCount: 0,
        rawGesture: null,
        locked: this.locked,
        mode: this.mode,
        drawing: false,
        tip: null,
        events,
      }
    }

    // ---- swipe (palm centre = midpoint of wrist and middle-finger MCP)
    const palmX = (hand[0].x + hand[9].x) / 2
    const palmY = (hand[0].y + hand[9].y) / 2
    const swipe = this.swiper.update(palmX, palmY, now)
    if (swipe === 'swipe_left') events.push({ type: 'next' })
    else if (swipe === 'swipe_right') events.push({ type: 'prev' })
    if (swipe) this.debounce.reset()

    // ---- finger smoothing
    const n = countFingers(hand)
    this.history.push(n)
    if (this.history.length > HISTORY_SIZE) this.history.shift()
    const stableN = mostFrequent(this.history)

    const fistHeld = isFist(hand)
    const rawGesture: StaticGesture | null = fistHeld
      ? 'FIST'
      : gestureForFingerCount(stableN)

    // ---- fist lock / unlock
    if (fistHeld && !this.fistConfirmed) {
      if (now - this.lastToggle > TOGGLE_COOLDOWN) {
        if (this.fistDebounce.check('FIST', now) === 'FIST') {
          this.locked = !this.locked
          this.fistConfirmed = true
          this.lastToggle = now
          this.mode = null
          this.debounce.reset()
          events.push({ type: this.locked ? 'lock' : 'unlock' })
        }
      }
    } else if (!fistHeld) {
      this.fistConfirmed = false
      this.fistDebounce.reset()
    }

    // ---- fingertip (smoothed)
    const rawTip = hand[INDEX_TIP]
    this.smoothTip = this.smoothTip
      ? {
          x: this.smoothTip.x + (rawTip.x - this.smoothTip.x) * SMOOTHING,
          y: this.smoothTip.y + (rawTip.y - this.smoothTip.y) * SMOOTHING,
        }
      : { x: rawTip.x, y: rawTip.y }

    // ---- static gestures, only while unlocked
    let drawing = false
    if (!this.locked) {
      const confirmed =
        rawGesture === 'UNDO'
          ? 'UNDO'
          : this.debounce.check(rawGesture === 'FIST' ? null : rawGesture, now)

      if (confirmed === 'DRAW') {
        this.mode = 'DRAW'
        drawing = true
      } else if (confirmed === 'POINTER') {
        this.mode = 'POINTER'
      } else if (confirmed === 'UNDO') {
        if (now - this.lastUndo > UNDO_COOLDOWN) {
          this.mode = 'UNDO'
          this.lastUndo = now
          events.push({ type: 'undo' })
        }
      } else if (confirmed === 'CLEAR') {
        if (this.mode !== 'CLEAR') events.push({ type: 'clear' })
        this.mode = 'CLEAR'
      }
    }

    return {
      handPresent: true,
      fingerCount: stableN,
      rawGesture,
      locked: this.locked,
      mode: this.mode,
      drawing,
      tip: this.smoothTip,
      events,
    }
  }
}

function mostFrequent(values: number[]): number {
  const counts = new Map<number, number>()
  let best = values[values.length - 1] ?? 0
  let bestCount = 0
  for (const v of values) {
    const c = (counts.get(v) ?? 0) + 1
    counts.set(v, c)
    if (c > bestCount) {
      best = v
      bestCount = c
    }
  }
  return best
}
