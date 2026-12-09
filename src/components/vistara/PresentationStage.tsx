import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  Maximize2,
  Minimize2,
  MousePointer2,
  PenLine,
  Undo2,
} from 'lucide-react'
import type { AnnotationStore } from '@/lib/annotations'
import type { Deck } from '@/lib/slides/types'
import { InkLayer, type LiveInput, type ManualTool } from './InkLayer'
import { SlideSurface } from './SlideSurface'

interface Props {
  deck: Deck
  slideIndex: number
  onSelect: (index: number) => void
  store: AnnotationStore
  annotationCount: number
  live: RefObject<LiveInput>
  tool: ManualTool
  onToolChange: (tool: ManualTool) => void
  penColor: string
  penWidth: number
  onUndo: () => void
  onClear: () => void
  shellRef: RefObject<HTMLDivElement | null>
  isFullscreen: boolean
  onToggleFullscreen: () => void
  hud: { locked: boolean; label: string; flash: string | null }
}

export function PresentationStage({
  deck,
  slideIndex,
  onSelect,
  store,
  annotationCount,
  live,
  tool,
  onToolChange,
  penColor,
  penWidth,
  onUndo,
  onClear,
  shellRef,
  isFullscreen,
  onToggleFullscreen,
  hud,
}: Props) {
  const stageRef = useRef<HTMLDivElement>(null)
  const thumbsRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.5)
  const slide = deck.slides[slideIndex] ?? deck.slides[0]
  const total = deck.slides.length

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const measure = () => {
      const s = Math.min(el.clientWidth / deck.width, el.clientHeight / deck.height)
      if (Number.isFinite(s) && s > 0) setScale(s)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [deck.width, deck.height])

  useEffect(() => {
    const strip = thumbsRef.current
    const active = strip?.querySelector<HTMLElement>(`[data-index="${slideIndex}"]`)
    if (!strip || !active) return
    const left = active.offsetLeft - strip.clientWidth / 2 + active.clientWidth / 2
    strip.scrollTo({ left, behavior: 'smooth' })
  }, [slideIndex])

  const thumbScale = 128 / deck.width

  return (
    <div className="stage-wrap">
      <div className="stage-shell" ref={shellRef}>
        <div
          className="stage"
          ref={stageRef}
          style={{ aspectRatio: `${deck.width} / ${deck.height}` }}
        >
          <div
            className="stage-fit"
            style={{ width: deck.width * scale, height: deck.height * scale }}
          >
            {slide && <SlideSurface deck={deck} slide={slide} scale={scale} />}
            <InkLayer
              store={store}
              slideIndex={slideIndex}
              live={live}
              tool={tool}
              penColor={penColor}
              penWidth={penWidth}
            />
          </div>
          {hud.flash && (
            <div className="swipe-flash" key={hud.flash}>
              {hud.flash}
            </div>
          )}
        </div>

        {isFullscreen && (
          <div className="present-hud">
            <span className={`hud-lock ${hud.locked ? 'locked' : 'unlocked'}`}>
              {hud.locked ? 'Locked' : 'Unlocked'} · {hud.label}
            </span>
            <button className="hud-btn" onClick={() => onSelect(slideIndex - 1)} disabled={slideIndex === 0} aria-label="Previous slide">
              <ChevronLeft size={18} />
            </button>
            <span className="hud-count">
              {slideIndex + 1} / {total}
            </span>
            <button className="hud-btn" onClick={() => onSelect(slideIndex + 1)} disabled={slideIndex >= total - 1} aria-label="Next slide">
              <ChevronRight size={18} />
            </button>
            <button className="hud-btn" onClick={onToggleFullscreen} aria-label="Exit presenter mode">
              <Minimize2 size={16} />
            </button>
          </div>
        )}
      </div>

      <div className="stage-toolbar" role="toolbar" aria-label="Annotation tools">
        <button
          className={`tool-btn ${tool === 'draw' ? 'active' : ''}`}
          onClick={() => onToolChange(tool === 'draw' ? 'none' : 'draw')}
          aria-pressed={tool === 'draw'}
          title="Draw with the mouse (D)"
        >
          <PenLine size={16} /> Draw
        </button>
        <button
          className={`tool-btn ${tool === 'pointer' ? 'active' : ''}`}
          onClick={() => onToolChange(tool === 'pointer' ? 'none' : 'pointer')}
          aria-pressed={tool === 'pointer'}
          title="Laser pointer (P)"
        >
          <MousePointer2 size={16} /> Laser
        </button>
        <button className="tool-btn" onClick={onUndo} disabled={annotationCount === 0} title="Undo last stroke (Z)">
          <Undo2 size={16} /> Undo
        </button>
        <button className="tool-btn" onClick={onClear} disabled={annotationCount === 0} title="Clear this slide (C)">
          <Eraser size={16} /> Clear
        </button>
        <span className="toolbar-spacer" />
        <button className="tool-btn primary" onClick={onToggleFullscreen} title="Presenter mode (F)">
          {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />} Present
        </button>
      </div>

      <div className="thumb-strip" ref={thumbsRef} aria-label="Slides">
        {deck.slides.map((s, i) => (
          <button
            key={s.id}
            data-index={i}
            className={`thumb ${i === slideIndex ? 'active' : ''}`}
            onClick={() => onSelect(i)}
            aria-label={`Go to slide ${i + 1}: ${s.title}`}
            aria-current={i === slideIndex ? 'true' : undefined}
          >
            <span className="thumb-frame" style={{ width: deck.width * thumbScale, height: deck.height * thumbScale }}>
              <SlideSurface deck={deck} slide={s} scale={thumbScale} />
            </span>
            <span className="thumb-num">{i + 1}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
