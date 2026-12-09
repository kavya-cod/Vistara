/**
 * Slide model shared by the built-in demo deck and the PPTX reader.
 * All geometry is in points (1 pt = 12 700 EMU); the renderer treats one
 * point as one CSS pixel and scales the whole slide to fit its container.
 */

export interface TextRun {
  text: string
  size?: number
  bold?: boolean
  italic?: boolean
  underline?: boolean
  color?: string
  font?: string
}

export interface Paragraph {
  runs: TextRun[]
  align: 'left' | 'center' | 'right' | 'justify'
  level: number
  bullet: string | null
  /** Font size used for empty paragraphs and bullets. */
  size: number
  color?: string
  lineHeight?: number
}

interface Box {
  x: number
  y: number
  w: number
  h: number
  rotation?: number
}

export interface ShapeElement extends Box {
  kind: 'shape'
  fill?: string
  border?: { color: string; width: number }
  geometry: 'rect' | 'roundRect' | 'ellipse' | 'line'
  backgroundImage?: string
  anchor: 'top' | 'middle' | 'bottom'
  inset: { l: number; t: number; r: number; b: number }
  wrap: boolean
  paragraphs: Paragraph[]
  flipH?: boolean
  flipV?: boolean
}

export interface ImageElement extends Box {
  kind: 'image'
  src: string
  alt: string
}

export interface TableElement extends Box {
  kind: 'table'
  rows: string[][]
  size: number
}

export interface PlaceholderElement extends Box {
  kind: 'unsupported'
  label: string
}

export type SlideElement =
  | ShapeElement
  | ImageElement
  | TableElement
  | PlaceholderElement

export interface Slide {
  id: string
  title: string
  background: string
  elements: SlideElement[]
}

export interface Deck {
  id: string
  name: string
  width: number
  height: number
  slides: Slide[]
  source: 'demo' | 'pptx'
  /** Object URLs created for embedded media; revoked when the deck is replaced. */
  objectUrls: string[]
}
