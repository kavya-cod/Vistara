/**
 * Per-slide ink storage. Strokes are kept in normalised slide coordinates
 * (0..1) so they stay aligned at any display size, including fullscreen.
 * Undo removes the most recent stroke, matching the original's
 * one-snapshot-per-stroke history.
 */

export interface InkPoint {
  x: number
  y: number
}

export interface Stroke {
  color: string
  width: number
  points: InkPoint[]
}

const MAX_HISTORY = 60

export class AnnotationStore {
  private slides = new Map<number, Stroke[]>()
  private active: { slide: number; stroke: Stroke } | null = null
  /** Increments on every change so canvases know when to repaint. */
  version = 0

  constructor(private readonly onCommit: () => void) {}

  strokes(slide: number): readonly Stroke[] {
    return this.slides.get(slide) ?? []
  }

  count(slide: number): number {
    return this.slides.get(slide)?.length ?? 0
  }

  get isDrawing() {
    return this.active !== null
  }

  addPoint(slide: number, point: InkPoint, color: string, width: number) {
    if (!this.active || this.active.slide !== slide) {
      this.end()
      const stroke: Stroke = { color, width, points: [point] }
      const list = this.slides.get(slide) ?? []
      list.push(stroke)
      if (list.length > MAX_HISTORY) list.shift()
      this.slides.set(slide, list)
      this.active = { slide, stroke }
    } else {
      const pts = this.active.stroke.points
      const last = pts[pts.length - 1]
      // Skip sub-pixel jitter.
      if (Math.hypot(point.x - last.x, point.y - last.y) < 0.0015) return
      pts.push(point)
    }
    this.version++
  }

  end() {
    if (!this.active) return
    this.active = null
    this.version++
    this.onCommit()
  }

  undo(slide: number): boolean {
    this.end()
    const list = this.slides.get(slide)
    if (!list || list.length === 0) return false
    list.pop()
    this.version++
    this.onCommit()
    return true
  }

  clear(slide: number): boolean {
    this.end()
    const had = this.count(slide) > 0
    this.slides.delete(slide)
    this.version++
    this.onCommit()
    return had
  }

  reset() {
    this.active = null
    this.slides.clear()
    this.version++
    this.onCommit()
  }
}
