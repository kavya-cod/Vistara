/**
 * Reads a .pptx file entirely in the browser (it never leaves the device)
 * and converts it into the Deck model. A .pptx is a zip of XML parts; this
 * reader resolves the slide → layout → master inheritance chain for
 * placeholder positions, text styles and backgrounds, and handles text
 * boxes, shapes, pictures, groups, connectors and tables. Charts, SmartArt
 * and embedded objects are shown as labelled placeholders.
 */
import type JSZip from 'jszip'
import type {
  Deck,
  Paragraph,
  ShapeElement,
  Slide,
  SlideElement,
  TextRun,
} from './types'

const EMU_PER_PT = 12700
const REL_NS =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

type El = Element

interface Rel {
  type: string
  target: string
  external: boolean
}

interface Box {
  x: number
  y: number
  w: number
  h: number
  rotation?: number
  flipH?: boolean
  flipV?: boolean
}

type Transform = (b: Box) => Box

interface PhInfo {
  type: string
  idx: string | null
  sp: El
  xfrm: Box | null
}

interface PartCtx {
  zip: JSZip
  rels: Map<string, Rel>
  theme: Record<string, string>
  media: Map<string, string>
  objectUrls: string[]
}

interface MasterInfo {
  path: string
  doc: Document
  ctx: PartCtx
  phs: PhInfo[]
  styles: { title: El | null; body: El | null; other: El | null }
  elements: SlideElement[]
  background: string | null
}

interface LayoutInfo {
  doc: Document
  ctx: PartCtx
  phs: PhInfo[]
  master: MasterInfo | null
  elements: SlideElement[]
  background: string | null
  showMasterSp: boolean
}

interface PlaceholderSources {
  layout: PhInfo[]
  master: PhInfo[]
  styles: MasterInfo['styles'] | null
}

// ---------------------------------------------------------------- XML utils

function kids(el: El | null | undefined, name: string): El[] {
  if (!el) return []
  return Array.from(el.children).filter((c) => c.localName === name)
}

function kid(el: El | null | undefined, name: string): El | null {
  if (!el) return null
  for (const c of Array.from(el.children)) if (c.localName === name) return c
  return null
}

function at(el: El | null | undefined, ...names: string[]): El | null {
  let cur: El | null | undefined = el
  for (const n of names) {
    cur = kid(cur, n)
    if (!cur) return null
  }
  return cur ?? null
}

function deep(el: El | null | undefined, name: string): El | null {
  if (!el) return null
  return el.getElementsByTagNameNS('*', name)[0] ?? null
}

function num(el: El | null | undefined, attr: string): number | undefined {
  const v = el?.getAttribute(attr)
  if (v === null || v === undefined || v === '') return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

function relId(el: El | null, name: string): string | null {
  if (!el) return null
  return el.getAttribute(`r:${name}`) ?? el.getAttributeNS(REL_NS, name)
}

function dirOf(path: string) {
  const i = path.lastIndexOf('/')
  return i === -1 ? '' : path.slice(0, i)
}

function resolvePath(dir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = dir.split('/').filter(Boolean)
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop()
    else if (seg && seg !== '.') parts.push(seg)
  }
  return parts.join('/')
}

async function readXml(zip: JSZip, path: string): Promise<Document | null> {
  const file = zip.file(path)
  if (!file) return null
  const text = await file.async('string')
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length > 0) return null
  return doc
}

async function readRels(zip: JSZip, partPath: string): Promise<Map<string, Rel>> {
  const dir = dirOf(partPath)
  const name = partPath.slice(partPath.lastIndexOf('/') + 1)
  const doc = await readXml(zip, `${dir}/_rels/${name}.rels`)
  const map = new Map<string, Rel>()
  if (!doc) return map
  for (const r of Array.from(doc.documentElement.children)) {
    const id = r.getAttribute('Id')
    const target = r.getAttribute('Target')
    if (!id || !target) continue
    const external = r.getAttribute('TargetMode') === 'External'
    map.set(id, {
      type: r.getAttribute('Type') ?? '',
      target: external ? target : resolvePath(dir, target),
      external,
    })
  }
  return map
}

function relByType(rels: Map<string, Rel>, suffix: string): Rel | undefined {
  for (const r of rels.values()) if (r.type.endsWith(suffix)) return r
  return undefined
}

// ------------------------------------------------------------------ colours

const PRESET_COLORS: Record<string, string> = {
  black: '000000',
  white: 'FFFFFF',
  red: 'FF0000',
  green: '008000',
  blue: '0000FF',
  yellow: 'FFFF00',
  gray: '808080',
  grey: '808080',
  orange: 'FFA500',
  purple: '800080',
}

const SCHEME_ALIASES: Record<string, string> = {
  bg1: 'lt1',
  tx1: 'dk1',
  bg2: 'lt2',
  tx2: 'dk2',
}

function parseTheme(doc: Document | null): Record<string, string> {
  const theme: Record<string, string> = {
    dk1: '000000',
    lt1: 'FFFFFF',
    dk2: '44546A',
    lt2: 'E7E6E6',
    accent1: '4472C4',
    accent2: 'ED7D31',
    accent3: 'A5A5A5',
    accent4: 'FFC000',
    accent5: '5B9BD5',
    accent6: '70AD47',
    hlink: '0563C1',
    folHlink: '954F72',
  }
  const scheme = doc ? deep(doc.documentElement, 'clrScheme') : null
  for (const entry of Array.from(scheme?.children ?? [])) {
    const c = entry.firstElementChild
    if (!c) continue
    const v =
      c.localName === 'srgbClr'
        ? c.getAttribute('val')
        : c.localName === 'sysClr'
          ? c.getAttribute('lastClr')
          : null
    if (v) theme[entry.localName] = v
  }
  return theme
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '').padEnd(6, '0')
  return [
    parseInt(h.slice(0, 2), 16) || 0,
    parseInt(h.slice(2, 4), 16) || 0,
    parseInt(h.slice(4, 6), 16) || 0,
  ]
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return [h / 6, s, l]
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255]
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255]
}

function applyColorMods(hex: string, el: El): string {
  let [r, g, b] = hexToRgb(hex)
  let alpha = 1
  for (const m of Array.from(el.children)) {
    const v = (num(m, 'val') ?? 100000) / 100000
    switch (m.localName) {
      case 'lumMod':
      case 'lumOff': {
        const [h, s, l] = rgbToHsl(r, g, b)
        const nl = m.localName === 'lumMod' ? l * v : l + v
        ;[r, g, b] = hslToRgb(h, s, Math.min(1, Math.max(0, nl)))
        break
      }
      case 'shade':
        r *= v
        g *= v
        b *= v
        break
      case 'tint':
        r += (255 - r) * (1 - v)
        g += (255 - g) * (1 - v)
        b += (255 - b) * (1 - v)
        break
      case 'alpha':
        alpha = v
        break
    }
  }
  const c = (n: number) => Math.round(Math.min(255, Math.max(0, n)))
  return alpha < 1
    ? `rgba(${c(r)}, ${c(g)}, ${c(b)}, ${alpha.toFixed(3)})`
    : `rgb(${c(r)}, ${c(g)}, ${c(b)})`
}

/** Reads the first colour child (srgbClr, schemeClr, …) of a fill/ref element. */
function readColor(container: El | null, ctx: PartCtx): string | undefined {
  if (!container) return undefined
  for (const c of Array.from(container.children)) {
    let base: string | undefined
    switch (c.localName) {
      case 'srgbClr':
        base = c.getAttribute('val') ?? undefined
        break
      case 'schemeClr': {
        const key = c.getAttribute('val') ?? ''
        base = ctx.theme[SCHEME_ALIASES[key] ?? key] ?? ctx.theme.accent1
        break
      }
      case 'sysClr':
        base =
          c.getAttribute('lastClr') ??
          (c.getAttribute('val') === 'window' ? 'FFFFFF' : '000000')
        break
      case 'prstClr':
        base = PRESET_COLORS[c.getAttribute('val') ?? ''] ?? '000000'
        break
      case 'scrgbClr': {
        const pc = (a: string) =>
          Math.round(((num(c, a) ?? 0) / 100000) * 255)
            .toString(16)
            .padStart(2, '0')
        base = `${pc('r')}${pc('g')}${pc('b')}`
        break
      }
    }
    if (base) return applyColorMods(base, c)
  }
  return undefined
}

// -------------------------------------------------------------------- fills

interface FillResult {
  none?: boolean
  background?: string
  image?: string
}

async function readFill(container: El | null, ctx: PartCtx): Promise<FillResult | null> {
  if (!container) return null
  for (const c of Array.from(container.children)) {
    switch (c.localName) {
      case 'noFill':
        return { none: true }
      case 'solidFill': {
        const color = readColor(c, ctx)
        return color ? { background: color } : null
      }
      case 'gradFill': {
        const stops = kids(kid(c, 'gsLst'), 'gs')
          .map((gs) => {
            const color = readColor(gs, ctx)
            const pos = (num(gs, 'pos') ?? 0) / 1000
            return color ? `${color} ${pos}%` : null
          })
          .filter((s): s is string => s !== null)
        if (stops.length === 0) return null
        if (stops.length === 1) return { background: stops[0].split(' ')[0] }
        const ang = (num(kid(c, 'lin'), 'ang') ?? 0) / 60000
        return { background: `linear-gradient(${ang + 90}deg, ${stops.join(', ')})` }
      }
      case 'blipFill': {
        const url = await mediaUrl(ctx, relId(deep(c, 'blip'), 'embed'))
        return url ? { image: url } : null
      }
    }
  }
  return null
}

function fillToCss(fill: FillResult | null): string | undefined {
  if (!fill || fill.none) return undefined
  if (fill.image) return `center / cover no-repeat url("${fill.image}")`
  return fill.background
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  bmp: 'image/bmp',
  avif: 'image/avif',
}

async function mediaUrl(ctx: PartCtx, id: string | null): Promise<string | null> {
  if (!id) return null
  const rel = ctx.rels.get(id)
  if (!rel || rel.external) return null
  const cached = ctx.media.get(rel.target)
  if (cached) return cached
  const ext = rel.target.split('.').pop()?.toLowerCase() ?? ''
  const mime = MIME[ext]
  const file = ctx.zip.file(rel.target)
  if (!mime || !file) return null // EMF/WMF/TIFF can't be shown in browsers.
  const data = await file.async('arraybuffer')
  const url = URL.createObjectURL(new Blob([data], { type: mime }))
  ctx.media.set(rel.target, url)
  ctx.objectUrls.push(url)
  return url
}

// ---------------------------------------------------------------- geometry

function readXfrm(xfrm: El | null): Box | null {
  const off = kid(xfrm, 'off')
  const ext = kid(xfrm, 'ext')
  if (!xfrm || !off || !ext) return null
  return {
    x: (num(off, 'x') ?? 0) / EMU_PER_PT,
    y: (num(off, 'y') ?? 0) / EMU_PER_PT,
    w: (num(ext, 'cx') ?? 0) / EMU_PER_PT,
    h: (num(ext, 'cy') ?? 0) / EMU_PER_PT,
    rotation: (num(xfrm, 'rot') ?? 0) / 60000 || undefined,
    flipH: xfrm.getAttribute('flipH') === '1' || undefined,
    flipV: xfrm.getAttribute('flipV') === '1' || undefined,
  }
}

const identity: Transform = (b) => b

function groupTransform(grpSp: El, outer: Transform): Transform {
  const xfrm = at(grpSp, 'grpSpPr', 'xfrm')
  const box = readXfrm(xfrm)
  const chOff = kid(xfrm, 'chOff')
  const chExt = kid(xfrm, 'chExt')
  if (!box || !chOff || !chExt) return outer
  const cx = (num(chOff, 'x') ?? 0) / EMU_PER_PT
  const cy = (num(chOff, 'y') ?? 0) / EMU_PER_PT
  const cw = (num(chExt, 'cx') ?? 0) / EMU_PER_PT
  const ch = (num(chExt, 'cy') ?? 0) / EMU_PER_PT
  const sx = cw ? box.w / cw : 1
  const sy = ch ? box.h / ch : 1
  return (b) =>
    outer({
      ...b,
      x: box.x + (b.x - cx) * sx,
      y: box.y + (b.y - cy) * sy,
      w: b.w * sx,
      h: b.h * sy,
    })
}

// ------------------------------------------------------------ placeholders

function normType(type: string | null): string {
  if (!type || type === 'obj' || type === 'body' || type === 'subTitle') return 'body'
  if (type === 'ctrTitle' || type === 'title') return 'title'
  return type
}

function phOf(sp: El): El | null {
  return (
    at(sp, 'nvSpPr', 'nvPr', 'ph') ??
    at(sp, 'nvPicPr', 'nvPr', 'ph') ??
    at(sp, 'nvGraphicFramePr', 'nvPr', 'ph')
  )
}

function collectPlaceholders(doc: Document): PhInfo[] {
  const out: PhInfo[] = []
  const tree = deep(doc.documentElement, 'spTree')
  for (const sp of Array.from(tree?.getElementsByTagNameNS('*', 'sp') ?? [])) {
    const ph = phOf(sp)
    if (!ph) continue
    out.push({
      type: ph.getAttribute('type') ?? 'obj',
      idx: ph.getAttribute('idx'),
      sp,
      xfrm: readXfrm(at(sp, 'spPr', 'xfrm')),
    })
  }
  return out
}

function findPh(list: PhInfo[], type: string, idx: string | null): PhInfo | null {
  if (idx !== null) {
    const byIdx = list.find((p) => p.idx === idx)
    if (byIdx) return byIdx
  }
  return (
    list.find((p) => p.type === type) ??
    list.find((p) => normType(p.type) === normType(type)) ??
    null
  )
}

// ------------------------------------------------------------------- text

const DEFAULT_SIZES: Record<string, number[]> = {
  title: [44],
  subtitle: [24],
  body: [28, 24, 20, 18, 18],
  other: [18],
}

function firstDefined<T>(sources: Array<El | null>, read: (el: El) => T | undefined): T | undefined {
  for (const el of sources) {
    if (!el) continue
    const v = read(el)
    if (v !== undefined) return v
  }
  return undefined
}

function readBullet(el: El): string | null | undefined {
  if (kid(el, 'buNone')) return null
  const ch = kid(el, 'buChar')
  if (ch) return ch.getAttribute('char') || '•'
  if (kid(el, 'buAutoNum')) return '#'
  return undefined
}

function readAlign(v: string | null): Paragraph['align'] | undefined {
  if (v === 'ctr') return 'center'
  if (v === 'r') return 'right'
  if (v === 'just' || v === 'dist') return 'justify'
  if (v === 'l') return 'left'
  return undefined
}

interface TextContext {
  role: 'title' | 'subtitle' | 'body' | 'other'
  lstStyles: Array<El | null>
  masterStyle: El | null
  fallbackColor: string
  fontScale: number
  lineReduction: number
  ctx: PartCtx
}

function parseParagraphs(txBody: El, t: TextContext): Paragraph[] {
  const paragraphs: Paragraph[] = []
  let autoNum = 0
  for (const p of kids(txBody, 'p')) {
    const pPr = kid(p, 'pPr')
    const level = Math.min(8, Math.max(0, num(pPr, 'lvl') ?? 0))
    const lvlName = `lvl${level + 1}pPr`
    const sources: Array<El | null> = [
      pPr,
      ...t.lstStyles.map((ls) => kid(ls, lvlName)),
      kid(t.masterStyle, lvlName),
    ]
    const defaults = DEFAULT_SIZES[t.role]
    const inheritedSz = firstDefined(sources, (el) => num(kid(el, 'defRPr'), 'sz'))
    const baseSize =
      inheritedSz !== undefined
        ? inheritedSz / 100
        : defaults[Math.min(level, defaults.length - 1)]
    const baseColor =
      firstDefined(sources, (el) => readColor(at(el, 'defRPr', 'solidFill'), t.ctx)) ??
      t.fallbackColor
    const baseBold = firstDefined(sources, (el) => {
      const b = kid(el, 'defRPr')?.getAttribute('b')
      return b === null || b === undefined ? undefined : b === '1' || b === 'true'
    })
    const align =
      firstDefined(sources, (el) => readAlign(el.getAttribute('algn'))) ?? 'left'
    const spcPct = firstDefined(sources, (el) => num(at(el, 'lnSpc', 'spcPct'), 'val'))
    const lineHeight =
      (spcPct !== undefined ? (spcPct / 100000) * 1.2 : 1.2) * (1 - t.lineReduction)

    const runs: TextRun[] = []
    for (const r of Array.from(p.children)) {
      if (r.localName === 'br') {
        runs.push({ text: '\n' })
        continue
      }
      if (r.localName !== 'r' && r.localName !== 'fld') continue
      const value = kid(r, 't')?.textContent ?? ''
      if (!value) continue
      const rPr = kid(r, 'rPr')
      const sz = num(rPr, 'sz')
      const b = rPr?.getAttribute('b')
      const i = rPr?.getAttribute('i')
      const u = rPr?.getAttribute('u')
      const typeface = kid(rPr, 'latin')?.getAttribute('typeface') ?? undefined
      runs.push({
        text: value,
        size: (sz !== undefined ? sz / 100 : baseSize) * t.fontScale,
        bold: b ? b === '1' || b === 'true' : baseBold,
        italic: i ? i === '1' || i === 'true' : undefined,
        underline: u ? u !== 'none' : undefined,
        color: readColor(kid(rPr, 'solidFill'), t.ctx) ?? baseColor,
        font: typeface && !typeface.startsWith('+') ? typeface : undefined,
      })
    }

    const hasText = runs.some((r) => r.text.trim().length > 0)
    let bullet = firstDefined(sources, readBullet)
    if (bullet === undefined) bullet = null
    if (bullet === '#') {
      autoNum += 1
      bullet = hasText ? `${autoNum}.` : null
    } else {
      autoNum = 0
    }
    if (t.role === 'title' || t.role === 'subtitle') bullet = null

    const endSz = num(kid(p, 'endParaRPr'), 'sz')
    paragraphs.push({
      runs,
      align,
      level,
      bullet: hasText ? bullet : null,
      size: (endSz !== undefined && runs.length === 0 ? endSz / 100 : baseSize) * t.fontScale,
      color: baseColor,
      lineHeight,
    })
  }
  return paragraphs
}

function readBodyPr(sources: Array<El | null>) {
  const anchorRaw = firstDefined(sources, (el) => el.getAttribute('anchor') ?? undefined)
  const anchor: ShapeElement['anchor'] =
    anchorRaw === 'ctr' ? 'middle' : anchorRaw === 'b' ? 'bottom' : 'top'
  const ins = (a: string, d: number) =>
    (firstDefined(sources, (el) => num(el, a)) ?? d) / EMU_PER_PT
  const wrap = firstDefined(sources, (el) => el.getAttribute('wrap') ?? undefined) !== 'none'
  return {
    anchor,
    wrap,
    inset: { l: ins('lIns', 91440), t: ins('tIns', 45720), r: ins('rIns', 91440), b: ins('bIns', 45720) },
  }
}

// --------------------------------------------------------------- elements

interface TreeOptions {
  ctx: PartCtx
  /** Master and layout trees contribute only their non-placeholder art. */
  skipPlaceholders: boolean
  sources: PlaceholderSources
}

async function parseTree(tree: El, transform: Transform, o: TreeOptions, out: SlideElement[]) {
  for (const node of Array.from(tree.children)) {
    switch (node.localName) {
      case 'sp':
      case 'cxnSp':
        await parseShape(node, transform, o, out)
        break
      case 'pic':
        await parsePicture(node, transform, o, out)
        break
      case 'grpSp':
        await parseTree(node, groupTransform(node, transform), o, out)
        break
      case 'graphicFrame':
        parseFrame(node, transform, o, out)
        break
      case 'AlternateContent': {
        const fallback = kid(node, 'Fallback')
        if (fallback) await parseTree(fallback, transform, o, out)
        break
      }
    }
  }
}

async function parseShape(sp: El, transform: Transform, o: TreeOptions, out: SlideElement[]) {
  const ph = phOf(sp)
  if (ph && o.skipPlaceholders) return
  const type = ph ? (ph.getAttribute('type') ?? 'obj') : null
  const idx = ph?.getAttribute('idx') ?? null
  const layoutPh = type ? findPh(o.sources.layout, type, idx) : null
  const masterPh = type ? findPh(o.sources.master, layoutPh?.type ?? type, null) : null

  const spPr = kid(sp, 'spPr')
  const box = readXfrm(kid(spPr, 'xfrm')) ?? layoutPh?.xfrm ?? masterPh?.xfrm
  if (!box) return
  const placed = transform(box)

  const prst = kid(spPr, 'prstGeom')?.getAttribute('prst') ?? 'rect'
  const isLine = sp.localName === 'cxnSp' || prst === 'line' || prst.includes('Connector')
  const geometry: ShapeElement['geometry'] = isLine
    ? 'line'
    : prst === 'ellipse'
      ? 'ellipse'
      : prst === 'roundRect'
        ? 'roundRect'
        : 'rect'

  const style = kid(sp, 'style')
  const fill = await readFill(spPr, o.ctx)
  let background = fillToCss(fill)
  if (!fill && !isLine) {
    const fillRef = kid(style, 'fillRef')
    if (fillRef && (num(fillRef, 'idx') ?? 0) > 0) background = readColor(fillRef, o.ctx)
  }

  let border: ShapeElement['border']
  const ln = kid(spPr, 'ln')
  if (ln && !kid(ln, 'noFill')) {
    const color = readColor(kid(ln, 'solidFill'), o.ctx)
    const width = Math.max(0.75, (num(ln, 'w') ?? 9525) / EMU_PER_PT)
    if (color) border = { color, width }
  }
  if (!border && !(ln && kid(ln, 'noFill'))) {
    const lnRef = kid(style, 'lnRef')
    if (lnRef && (num(lnRef, 'idx') ?? 0) > 0) {
      const color = readColor(lnRef, o.ctx)
      if (color) border = { color, width: 0.75 }
    }
  }

  const role: TextContext['role'] =
    type === null
      ? 'other'
      : normType(type) === 'title'
        ? 'title'
        : type === 'subTitle'
          ? 'subtitle'
          : normType(type) === 'body'
            ? 'body'
            : 'other'

  const txBody = kid(sp, 'txBody')
  let paragraphs: Paragraph[] = []
  let body = readBodyPr([kid(txBody, 'bodyPr')])
  if (txBody) {
    const layoutBody = kid(layoutPh?.sp, 'txBody')
    const masterBody = kid(masterPh?.sp, 'txBody')
    body = readBodyPr([kid(txBody, 'bodyPr'), kid(layoutBody, 'bodyPr'), kid(masterBody, 'bodyPr')])
    if (role === 'title' && !kid(txBody, 'bodyPr')?.getAttribute('anchor') && !layoutBody && !masterBody) {
      body.anchor = 'middle'
    }
    const autofit = deep(kid(txBody, 'bodyPr'), 'normAutofit')
    const styles = o.sources.styles
    const masterStyle =
      role === 'title'
        ? (styles?.title ?? null)
        : role === 'body' || role === 'subtitle'
          ? (styles?.body ?? null)
          : (styles?.other ?? null)
    const fontRefColor = readColor(kid(style, 'fontRef'), o.ctx)
    paragraphs = parseParagraphs(txBody, {
      role,
      lstStyles: [kid(txBody, 'lstStyle'), kid(layoutBody, 'lstStyle'), kid(masterBody, 'lstStyle')],
      masterStyle,
      fallbackColor: fontRefColor ?? `#${o.ctx.theme.dk1}`,
      fontScale: (num(autofit, 'fontScale') ?? 100000) / 100000,
      lineReduction: (num(autofit, 'lnSpcReduction') ?? 0) / 100000,
      ctx: o.ctx,
    })
  }

  const hasText = paragraphs.some((p) => p.runs.some((r) => r.text.trim()))
  if (!hasText && !background && !border) return

  const isImage = fill?.image !== undefined
  out.push({
    kind: 'shape',
    ...placed,
    geometry,
    fill: isImage ? undefined : background,
    backgroundImage: isImage ? fill?.image : undefined,
    border,
    anchor: body.anchor,
    inset: body.inset,
    wrap: body.wrap,
    paragraphs: hasText ? paragraphs : [],
  })
}

async function parsePicture(pic: El, transform: Transform, o: TreeOptions, out: SlideElement[]) {
  const ph = phOf(pic)
  if (ph && o.skipPlaceholders) return
  let box = readXfrm(at(pic, 'spPr', 'xfrm'))
  if (!box && ph) {
    const lp = findPh(o.sources.layout, ph.getAttribute('type') ?? 'obj', ph.getAttribute('idx'))
    box = lp?.xfrm ?? null
  }
  if (!box) return
  const url = await mediaUrl(o.ctx, relId(deep(kid(pic, 'blipFill'), 'blip'), 'embed'))
  const alt = at(pic, 'nvPicPr', 'cNvPr')?.getAttribute('descr') ?? ''
  if (!url) {
    out.push({ kind: 'unsupported', ...transform(box), label: 'Image format not supported' })
    return
  }
  out.push({ kind: 'image', ...transform(box), src: url, alt })
}

function parseFrame(frame: El, transform: Transform, o: TreeOptions, out: SlideElement[]) {
  if (phOf(frame) && o.skipPlaceholders) return
  const box = readXfrm(kid(frame, 'xfrm'))
  if (!box) return
  const placed = transform(box)
  const tbl = deep(frame, 'tbl')
  if (tbl) {
    const rows = kids(tbl, 'tr').map((tr) =>
      kids(tr, 'tc').map((tc) =>
        Array.from(tc.getElementsByTagNameNS('*', 't'))
          .map((t) => t.textContent ?? '')
          .join(''),
      ),
    )
    const sz = num(deep(tbl, 'rPr'), 'sz')
    out.push({ kind: 'table', ...placed, rows, size: sz ? sz / 100 : 14 })
    return
  }
  const uri = deep(frame, 'graphicData')?.getAttribute('uri') ?? ''
  const label = uri.includes('chart')
    ? 'Chart'
    : uri.includes('diagram')
      ? 'SmartArt graphic'
      : 'Embedded object'
  out.push({ kind: 'unsupported', ...placed, label })
}

async function readBackground(doc: Document, ctx: PartCtx): Promise<string | null> {
  const bg = at(doc.documentElement, 'cSld', 'bg')
  if (!bg) return null
  const bgPr = kid(bg, 'bgPr')
  if (bgPr) return fillToCss(await readFill(bgPr, ctx)) ?? null
  const bgRef = kid(bg, 'bgRef')
  return readColor(bgRef, ctx) ?? null
}

function readTextStyles(doc: Document): MasterInfo['styles'] {
  const tx = kid(doc.documentElement, 'txStyles')
  return {
    title: kid(tx, 'titleStyle'),
    body: kid(tx, 'bodyStyle'),
    other: kid(tx, 'otherStyle'),
  }
}

function slideTitle(elements: SlideElement[], n: number): string {
  for (const el of elements) {
    if (el.kind !== 'shape') continue
    const text = el.paragraphs
      .map((p) => p.runs.map((r) => r.text).join(''))
      .join(' ')
      .trim()
    if (text) return text.length > 60 ? `${text.slice(0, 57)}…` : text
  }
  return `Slide ${n}`
}

// ------------------------------------------------------------------ entry

export class PptxError extends Error {}

export async function parsePptx(
  file: File,
  onProgress?: (done: number, total: number) => void,
): Promise<Deck> {
  const { default: JSZipCtor } = await import('jszip')
  let zip: JSZip
  try {
    zip = await JSZipCtor.loadAsync(await file.arrayBuffer())
  } catch {
    throw new PptxError('This file could not be opened. Make sure it is a valid .pptx presentation.')
  }

  const presentationPath = 'ppt/presentation.xml'
  const presentation = await readXml(zip, presentationPath)
  if (!presentation) {
    throw new PptxError('This file is not a PowerPoint (.pptx) presentation.')
  }

  const sldSz = deep(presentation.documentElement, 'sldSz')
  const width = (num(sldSz, 'cx') ?? 9144000) / EMU_PER_PT
  const height = (num(sldSz, 'cy') ?? 6858000) / EMU_PER_PT

  const presRels = await readRels(zip, presentationPath)
  const slidePaths = kids(deep(presentation.documentElement, 'sldIdLst'), 'sldId')
    .map((s) => presRels.get(relId(s, 'id') ?? '')?.target)
    .filter((p): p is string => typeof p === 'string')

  if (slidePaths.length === 0) throw new PptxError('This presentation has no slides.')

  const media = new Map<string, string>()
  const objectUrls: string[] = []
  const themeCache = new Map<string, Record<string, string>>()
  const masterCache = new Map<string, Promise<MasterInfo | null>>()
  const layoutCache = new Map<string, Promise<LayoutInfo | null>>()

  const loadTheme = async (rels: Map<string, Rel>) => {
    const rel = relByType(rels, '/theme')
    const path = rel?.target ?? 'ppt/theme/theme1.xml'
    if (!themeCache.has(path)) themeCache.set(path, parseTheme(await readXml(zip, path)))
    return themeCache.get(path) as Record<string, string>
  }

  const loadMaster = (path: string) => {
    if (!masterCache.has(path)) {
      masterCache.set(
        path,
        (async () => {
          const doc = await readXml(zip, path)
          if (!doc) return null
          const rels = await readRels(zip, path)
          const ctx: PartCtx = { zip, rels, theme: await loadTheme(rels), media, objectUrls }
          const phs = collectPlaceholders(doc)
          const elements: SlideElement[] = []
          const tree = deep(doc.documentElement, 'spTree')
          const sources = { layout: [], master: phs, styles: readTextStyles(doc) }
          if (tree) await parseTree(tree, identity, { ctx, skipPlaceholders: true, sources }, elements)
          return {
            path,
            doc,
            ctx,
            phs,
            styles: sources.styles,
            elements,
            background: await readBackground(doc, ctx),
          }
        })(),
      )
    }
    return masterCache.get(path) as Promise<MasterInfo | null>
  }

  const loadLayout = (path: string) => {
    if (!layoutCache.has(path)) {
      layoutCache.set(
        path,
        (async () => {
          const doc = await readXml(zip, path)
          if (!doc) return null
          const rels = await readRels(zip, path)
          const masterRel = relByType(rels, '/slideMaster')
          const master = masterRel ? await loadMaster(masterRel.target) : null
          const ctx: PartCtx = {
            zip,
            rels,
            theme: master?.ctx.theme ?? (await loadTheme(new Map())),
            media,
            objectUrls,
          }
          const phs = collectPlaceholders(doc)
          const elements: SlideElement[] = []
          const tree = deep(doc.documentElement, 'spTree')
          const sources = { layout: phs, master: master?.phs ?? [], styles: master?.styles ?? null }
          if (tree) await parseTree(tree, identity, { ctx, skipPlaceholders: true, sources }, elements)
          return {
            doc,
            ctx,
            phs,
            master,
            elements,
            background: await readBackground(doc, ctx),
            showMasterSp: doc.documentElement.getAttribute('showMasterSp') !== '0',
          }
        })(),
      )
    }
    return layoutCache.get(path) as Promise<LayoutInfo | null>
  }

  const slides: Slide[] = []
  for (let i = 0; i < slidePaths.length; i++) {
    const path = slidePaths[i]
    onProgress?.(i, slidePaths.length)
    try {
      const doc = await readXml(zip, path)
      if (!doc) continue
      if (doc.documentElement.getAttribute('show') === '0') continue // hidden slide
      const rels = await readRels(zip, path)
      const layoutRel = relByType(rels, '/slideLayout')
      const layout = layoutRel ? await loadLayout(layoutRel.target) : null
      const master = layout?.master ?? null
      const ctx: PartCtx = {
        zip,
        rels,
        theme: master?.ctx.theme ?? (await loadTheme(new Map())),
        media,
        objectUrls,
      }
      const showMaster = doc.documentElement.getAttribute('showMasterSp') !== '0'

      const own: SlideElement[] = []
      const tree = deep(doc.documentElement, 'spTree')
      if (tree) {
        await parseTree(
          tree,
          identity,
          {
            ctx,
            skipPlaceholders: false,
            sources: {
              layout: layout?.phs ?? [],
              master: master?.phs ?? [],
              styles: master?.styles ?? null,
            },
          },
          own,
        )
      }

      const elements: SlideElement[] = [
        ...(showMaster && layout?.showMasterSp && master ? master.elements : []),
        ...(showMaster && layout ? layout.elements : []),
        ...own,
      ]
      const background =
        (await readBackground(doc, ctx)) ??
        layout?.background ??
        master?.background ??
        '#ffffff'

      slides.push({
        id: `${file.name}-${i}`,
        title: slideTitle(own, slides.length + 1),
        background,
        elements,
      })
    } catch (error) {
      console.warn(`Could not read ${path}`, error)
      slides.push({
        id: `${file.name}-${i}`,
        title: `Slide ${slides.length + 1}`,
        background: '#ffffff',
        elements: [
          { kind: 'unsupported', x: width * 0.1, y: height * 0.35, w: width * 0.8, h: height * 0.3, label: 'This slide could not be displayed' },
        ],
      })
    }
  }
  onProgress?.(slidePaths.length, slidePaths.length)

  if (slides.length === 0) throw new PptxError('Every slide in this presentation is hidden or empty.')

  return {
    id: `${file.name}-${file.size}-${file.lastModified}`,
    name: file.name.replace(/\.pptx$/i, ''),
    width,
    height,
    slides,
    source: 'pptx',
    objectUrls,
  }
}
