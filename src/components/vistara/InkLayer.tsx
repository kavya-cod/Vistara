import { useEffect, useRef, type RefObject } from 'react'
import type { AnnotationStore, InkPoint } from '@/lib/annotations'

export interface LiveInput {
  /** Hand position mapped onto the slide (0..1), when a hand tool is active. */
  hand: { x: number; y: number; mode: 'DRAW' | 'POINTER' } | null
  /** Mouse position over the slide (0..1) while the pointer tool is selected. */
  mouse: InkPoint | null
}

export type ManualTool = 'none' | 'pointer' | 'draw'

interface Props {
  store: AnnotationStore
  slideIndex: number
  live: RefObject<LiveInput>
  tool: ManualTool
  penColor: string
  penWidth: number
}

/**
 * Transparent canvas over the slide. Repaints ink and the laser pointer on
 * every animation frame so hand-driven input stays smooth without
 * re-rendering React. Also accepts mouse/touch drawing with the Draw tool.
 */
export function InkLayer({ store, slideIndex, live, tool, penColor, penWidth }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const propsRef = useRef({ slideIndex, penColor, penWidth, tool })
  const drawingWithMouse = useRef(false)

  useEffect(() => {
    propsRef.current = { slideIndex, penColor, penWidth, tool }
  }, [slideIndex, penColor, penWidth, tool])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let raf = 0
    let t = 0

    const paint = () => {
      raf = requestAnimationFrame(paint)
      t += 1
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const dpr = window.devicePixelRatio || 1
      const cw = Math.round(canvas.clientWidth * dpr)
      const ch = Math.round(canvas.clientHeight * dpr)
      if (cw === 0 || ch === 0) return
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw
        canvas.height = ch
      }
      ctx.clearRect(0, 0, cw, ch)
      // Stroke widths are defined against a 960 px wide slide.
      const unit = cw / 960

      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      for (const s of store.strokes(propsRef.current.slideIndex)) {
        ctx.strokeStyle = s.color
        ctx.lineWidth = s.width * unit
        ctx.beginPath()
        s.points.forEach((p, i) => {
          if (i === 0) ctx.moveTo(p.x * cw, p.y * ch)
          else ctx.lineTo(p.x * cw, p.y * ch)
        })
        if (s.points.length === 1) {
          ctx.lineTo(s.points[0].x * cw + 0.1, s.points[0].y * ch)
        }
        ctx.stroke()
      }

      const { hand, mouse } = live.current
      const laser =
        hand?.mode === 'POINTER'
          ? hand
          : !hand && propsRef.current.tool === 'pointer'
            ? mouse
            : null
      if (laser) {
        const pulse = 1 + Math.sin(t / 6) * 0.12
        const x = laser.x * cw
        const y = laser.y * ch
        const r = 9 * unit * pulse
        const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2)
        glow.addColorStop(0, 'rgba(255, 60, 90, 0.55)')
        glow.addColorStop(1, 'rgba(255, 60, 90, 0)')
        ctx.fillStyle = glow
        ctx.beginPath()
        ctx.arc(x, y, r * 3.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#ff3c5a'
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#fff'
        ctx.beginPath()
        ctx.arc(x, y, r * 0.35, 0, Math.PI * 2)
        ctx.fill()
      }
      if (hand?.mode === 'DRAW') {
        ctx.strokeStyle = propsRef.current.penColor
        ctx.lineWidth = 2 * unit
        ctx.beginPath()
        ctx.arc(hand.x * cw, hand.y * ch, 12 * unit, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
    raf = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(raf)
  }, [store, live])

  const toPoint = (e: React.PointerEvent<HTMLCanvasElement>): InkPoint => {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    }
  }

  return (
    <canvas
      ref={canvasRef}
      className={`ink-layer tool-${tool}`}
      aria-label="Slide annotation layer"
      onPointerDown={(e) => {
        if (tool !== 'draw') return
        e.currentTarget.setPointerCapture(e.pointerId)
        drawingWithMouse.current = true
        store.addPoint(slideIndex, toPoint(e), penColor, penWidth)
      }}
      onPointerMove={(e) => {
        if (tool === 'pointer') live.current.mouse = toPoint(e)
        if (tool === 'draw' && drawingWithMouse.current) {
          store.addPoint(slideIndex, toPoint(e), penColor, penWidth)
        }
      }}
      onPointerUp={() => {
        if (drawingWithMouse.current) store.end()
        drawingWithMouse.current = false
      }}
      onPointerCancel={() => {
        if (drawingWithMouse.current) store.end()
        drawingWithMouse.current = false
      }}
      onPointerLeave={() => {
        live.current.mouse = null
      }}
    />
  )
}
