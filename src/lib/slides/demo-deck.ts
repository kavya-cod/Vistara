/**
 * The deck shown before anything is uploaded. It doubles as a gesture
 * tutorial so presenters can rehearse every control straight away.
 */
import type { Deck, Paragraph, ShapeElement, Slide } from './types'

const W = 960
const H = 540
const INK = '#151735'
const MUTED = '#555779'
const VIOLET = '#7554e9'

function p(
  text: string,
  size: number,
  opts: Partial<Omit<Paragraph, 'runs'>> & {
    bold?: boolean
    color?: string
  } = {},
): Paragraph {
  return {
    runs: [{ text, size, bold: opts.bold, color: opts.color }],
    align: opts.align ?? 'left',
    level: 0,
    bullet: opts.bullet ?? null,
    size,
    color: opts.color,
    lineHeight: opts.lineHeight,
  }
}

function text(
  x: number,
  y: number,
  w: number,
  h: number,
  paragraphs: Paragraph[],
  extra: Partial<ShapeElement> = {},
): ShapeElement {
  return {
    kind: 'shape',
    x,
    y,
    w,
    h,
    geometry: 'rect',
    anchor: 'top',
    inset: { l: 0, t: 0, r: 0, b: 0 },
    wrap: true,
    paragraphs,
    ...extra,
  }
}

function card(
  x: number,
  y: number,
  w: number,
  h: number,
  icon: string,
  title: string,
  body: string,
): ShapeElement[] {
  return [
    text(x, y, w, h, [], {
      geometry: 'roundRect',
      fill: '#ffffff',
      border: { color: '#ddd6ff', width: 1.5 },
    }),
    text(x + 20, y + 18, w - 40, h - 36, [
      p(icon, 34),
      p(title, 20, { bold: true, color: INK }),
      p(body, 14, { color: MUTED, lineHeight: 1.45 }),
    ]),
  ]
}

function label(textValue: string): ShapeElement {
  return text(64, 52, 600, 24, [p(textValue, 13, { bold: true, color: VIOLET })])
}

function footer(n: number): ShapeElement[] {
  return [
    text(64, 500, 400, 18, [p('VISTARA PRESENTATION', 10, { color: '#6d61a6' })]),
    text(796, 500, 100, 18, [
      p(String(n).padStart(2, '0'), 10, { color: '#777797', align: 'right' }),
    ]),
  ]
}

const decoration: ShapeElement = text(700, -90, 360, 360, [], {
  geometry: 'ellipse',
  fill: '#e7e0ff',
})

const slides: Slide[] = [
  {
    id: 'demo-1',
    title: 'Your hands. Your presentation.',
    background: '#f2f2ff',
    elements: [
      decoration,
      text(760, 40, 160, 160, [p('✦', 120, { color: '#cbbcff', align: 'center' })]),
      label('WELCOME'),
      text(64, 150, 700, 150, [
        p('Your hands.', 54, { bold: true, color: INK, lineHeight: 1.05 }),
        p('Your presentation.', 54, { bold: true, color: VIOLET, lineHeight: 1.05 }),
      ]),
      text(64, 310, 620, 80, [
        p(
          'Start the camera, show a fist to unlock, then swipe your hand to move through these slides. Upload your own .pptx any time.',
          18,
          { color: MUTED, lineHeight: 1.5 },
        ),
      ]),
      ...footer(1),
    ],
  },
  {
    id: 'demo-2',
    title: 'Swipe to navigate',
    background: '#f2f2ff',
    elements: [
      label('NAVIGATION'),
      text(64, 90, 820, 70, [p('Swipe to move between slides', 40, { bold: true, color: INK })]),
      ...card(64, 190, 400, 230, '👈', 'Swipe left → Next', 'Move an open hand quickly from right to left across the camera frame to advance one slide.'),
      ...card(496, 190, 400, 230, '👉', 'Swipe right → Previous', 'Move your hand left to right to go back. Swipes work even while annotation is locked.'),
      ...footer(2),
    ],
  },
  {
    id: 'demo-3',
    title: 'Lock and unlock',
    background: '#f2f2ff',
    elements: [
      label('SAFETY'),
      text(64, 90, 820, 70, [p('A fist keeps you in control', 40, { bold: true, color: INK })]),
      text(64, 170, 520, 260, [
        p('VISTARA starts locked so that talking with your hands never scribbles on a slide.', 20, { color: MUTED, lineHeight: 1.5 }),
        p(' ', 10),
        p('Hold a fist for a moment to unlock annotation gestures.', 18, { bullet: '•', color: INK, lineHeight: 1.6 }),
        p('Hold a fist again to lock them.', 18, { bullet: '•', color: INK, lineHeight: 1.6 }),
        p('Use the Lock button if you prefer the mouse.', 18, { bullet: '•', color: INK, lineHeight: 1.6 }),
      ]),
      text(640, 170, 256, 256, [], { geometry: 'ellipse', fill: '#ece6ff' }),
      text(640, 170, 256, 256, [p('✊', 120, { align: 'center' })], { anchor: 'middle' }),
      ...footer(3),
    ],
  },
  {
    id: 'demo-4',
    title: 'Annotate with your fingers',
    background: '#f2f2ff',
    elements: [
      label('ANNOTATION'),
      text(64, 90, 820, 70, [p('Draw, point, undo, clear', 40, { bold: true, color: INK })]),
      ...card(64, 180, 196, 250, '☝️', 'Draw', 'One finger draws on the slide.'),
      ...card(276, 180, 196, 250, '✌️', 'Pointer', 'Two fingers show a laser pointer.'),
      ...card(488, 180, 196, 250, '🤟', 'Undo', 'Three fingers remove the last stroke.'),
      ...card(700, 180, 196, 250, '🖐️', 'Clear', 'Four fingers wipe this slide clean.'),
      ...footer(4),
    ],
  },
  {
    id: 'demo-5',
    title: 'Try it here',
    background: '#151735',
    elements: [
      text(-120, 300, 420, 420, [], { geometry: 'ellipse', fill: '#231f55' }),
      text(64, 52, 600, 24, [p('PRACTICE', 13, { bold: true, color: '#a58aff' })]),
      text(64, 120, 820, 140, [
        p('This slide is your canvas.', 46, { bold: true, color: '#ffffff' }),
        p('Unlock, raise one finger and write something.', 22, { color: '#c7c5e5', lineHeight: 1.5 }),
      ]),
      text(64, 300, 820, 120, [
        p('Tip: keep your hand inside the blue frame on the camera feed. The frame maps directly onto the slide.', 16, { color: '#a9a9c9', lineHeight: 1.5 }),
      ]),
      text(64, 500, 400, 18, [p('VISTARA PRESENTATION', 10, { color: '#8a82c9' })]),
      text(796, 500, 100, 18, [p('05', 10, { color: '#8a82c9', align: 'right' })]),
    ],
  },
]

export function createDemoDeck(): Deck {
  return {
    id: 'demo',
    name: 'VISTARA Gesture Tour',
    width: W,
    height: H,
    slides,
    source: 'demo',
    objectUrls: [],
  }
}
