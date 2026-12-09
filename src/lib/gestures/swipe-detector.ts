/**
 * Horizontal swipe detection, ported from src/swipe_detector.py.
 * Keeps a short window of palm-centre positions and fires when the hand
 * travels further than `threshold` (normalised frame width) across it.
 * Times are in seconds.
 */
export type SwipeDirection = 'swipe_left' | 'swipe_right'

export class SwipeDetector {
  private buf: Array<{ x: number; y: number }> = []
  private lastFired = 0
  private armed = true

  constructor(
    private readonly windowSize = 12,
    public threshold = 0.18,
    private readonly cooldown = 1.2,
  ) {}

  update(x: number, y: number, now: number): SwipeDirection | null {
    this.buf.push({ x, y })
    if (this.buf.length > this.windowSize) this.buf.shift()

    // Need a full window before measuring movement.
    if (this.buf.length < this.windowSize) return null
    // Prevents one swipe from firing many times.
    if (now - this.lastFired < this.cooldown) return null

    const dx = this.buf[this.buf.length - 1].x - this.buf[0].x

    if (this.armed && dx < -this.threshold) {
      this.fire(now)
      return 'swipe_left'
    }
    if (this.armed && dx > this.threshold) {
      this.fire(now)
      return 'swipe_right'
    }
    // Re-arm only once the hand has settled again.
    if (Math.abs(dx) < 0.03) this.armed = true
    return null
  }

  /** Clears stored positions so a return motion can't register as the opposite swipe. */
  reset(now: number) {
    this.buf = []
    this.lastFired = now
  }

  private fire(now: number) {
    this.lastFired = now
    this.buf = []
    this.armed = false
  }
}
