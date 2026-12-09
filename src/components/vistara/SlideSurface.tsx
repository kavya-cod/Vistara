import type { CSSProperties } from 'react'
import type { Deck, Paragraph, ShapeElement, Slide, SlideElement } from '@/lib/slides/types'

/** Renders one slide at its native point size; the parent scales it with `scale`. */
export function SlideSurface({
  deck,
  slide,
  scale,
}: {
  deck: Deck
  slide: Slide
  scale: number
}) {
  return (
    <div
      className={`slide-surface ${deck.source === 'demo' ? 'is-demo' : ''}`}
      style={{
        width: deck.width,
        height: deck.height,
        background: slide.background,
        transform: `scale(${scale})`,
      }}
    >
      {slide.elements.map((el, i) => (
        <ElementView key={i} el={el} />
      ))}
    </div>
  )
}

function boxStyle(el: SlideElement): CSSProperties {
  return {
    left: el.x,
    top: el.y,
    width: Math.max(el.w, 0),
    height: Math.max(el.h, 0),
    transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
  }
}

function ElementView({ el }: { el: SlideElement }) {
  switch (el.kind) {
    case 'image':
      return (
        <img
          className="slide-el"
          src={el.src}
          alt={el.alt}
          draggable={false}
          style={{ ...boxStyle(el), objectFit: 'fill' }}
        />
      )
    case 'table':
      return (
        <div className="slide-el slide-table" style={{ ...boxStyle(el), fontSize: el.size }}>
          <table>
            <tbody>
              {el.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'unsupported':
      return (
        <div className="slide-el slide-unsupported" style={boxStyle(el)}>
          <span>{el.label}</span>
        </div>
      )
    case 'shape':
      return el.geometry === 'line' ? <LineView el={el} /> : <ShapeView el={el} />
  }
}

function LineView({ el }: { el: ShapeElement }) {
  const w = Math.max(el.w, 1)
  const h = Math.max(el.h, 1)
  const x1 = el.flipH ? w : 0
  const x2 = el.flipH ? 0 : w
  const y1 = el.flipV ? h : 0
  const y2 = el.flipV ? 0 : h
  return (
    <svg className="slide-el" style={{ ...boxStyle(el), overflow: 'visible' }} width={w} height={h}>
      <line
        x1={x1}
        y1={el.h < 1 ? 0 : y1}
        x2={x2}
        y2={el.h < 1 ? 0 : y2}
        stroke={el.border?.color ?? '#555'}
        strokeWidth={el.border?.width ?? 1}
      />
    </svg>
  )
}

const ANCHOR = { top: 'flex-start', middle: 'center', bottom: 'flex-end' } as const

function ShapeView({ el }: { el: ShapeElement }) {
  const radius =
    el.geometry === 'ellipse'
      ? '50%'
      : el.geometry === 'roundRect'
        ? Math.min(el.w, el.h) * 0.16
        : undefined
  return (
    <div
      className="slide-el slide-shape"
      style={{
        ...boxStyle(el),
        background: el.backgroundImage
          ? `center / cover no-repeat url("${el.backgroundImage}")`
          : el.fill,
        border: el.border ? `${el.border.width}px solid ${el.border.color}` : undefined,
        borderRadius: radius,
        justifyContent: ANCHOR[el.anchor],
        padding: `${el.inset.t}px ${el.inset.r}px ${el.inset.b}px ${el.inset.l}px`,
        whiteSpace: el.wrap ? 'pre-wrap' : 'pre',
      }}
    >
      {el.paragraphs.map((p, i) => (
        <ParagraphView key={i} p={p} />
      ))}
    </div>
  )
}

function ParagraphView({ p }: { p: Paragraph }) {
  const indent = p.level * 28 + (p.bullet ? 26 : 0)
  const empty = p.runs.length === 0
  return (
    <div
      className="slide-p"
      style={{
        textAlign: p.align,
        fontSize: p.size,
        lineHeight: p.lineHeight ?? 1.2,
        color: p.color,
        paddingLeft: indent,
      }}
    >
      {p.bullet && (
        <span className="slide-bullet" style={{ left: p.level * 28 }}>
          {p.bullet}
        </span>
      )}
      {empty
        ? ' '
        : p.runs.map((r, i) =>
            r.text === '\n' ? (
              <br key={i} />
            ) : (
              <span
                key={i}
                style={{
                  fontSize: r.size,
                  fontWeight: r.bold ? 700 : undefined,
                  fontStyle: r.italic ? 'italic' : undefined,
                  textDecoration: r.underline ? 'underline' : undefined,
                  color: r.color,
                  fontFamily: r.font ? `"${r.font}", var(--slide-font)` : undefined,
                }}
              >
                {r.text}
              </span>
            ),
          )}
    </div>
  )
}
