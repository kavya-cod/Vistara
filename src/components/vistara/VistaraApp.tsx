import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Info, LayoutDashboard, Settings, Upload } from 'lucide-react'
import { AnnotationStore } from '@/lib/annotations'
import { countFingers, type HandPoint, type StaticGesture } from '@/lib/gestures/finger-utils'
import { GestureEngine, type GestureMode } from '@/lib/gestures/gesture-engine'
import { useHandTracking } from '@/lib/gestures/use-hand-tracking'
import { createDemoDeck } from '@/lib/slides/demo-deck'
import { parsePptx, PptxError } from '@/lib/slides/pptx-parser'
import type { Deck } from '@/lib/slides/types'
import type { LiveInput, ManualTool } from './InkLayer'
import {
  CameraPanel,
  ControlsPanel,
  GestureGuide,
  GesturePanel,
  PEN_COLORS,
  SettingsPanel,
  SystemPanel,
  UploadPanel,
  type GuideAction,
  type LogEntry,
  type UploadStatus,
} from './Panels'
import { PresentationStage } from './PresentationStage'

const PEN_WIDTH = 5
const MAX_FILE_BYTES = 200 * 1024 * 1024
/** The camera region (normalised) that maps onto the full slide. Matches the blue frame. */
const REGION = 0.1

interface GestureUi {
  handPresent: boolean
  fingerCount: number
  rawGesture: StaticGesture | null
  locked: boolean
  mode: GestureMode
}

const INITIAL_GESTURE: GestureUi = {
  handPresent: false,
  fingerCount: 0,
  rawGesture: null,
  locked: true,
  mode: null,
}

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'upload', label: 'Upload Presentation', icon: Upload },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'about', label: 'Gesture Guide', icon: Info },
] as const

function toSlide(tip: { x: number; y: number }) {
  const span = 1 - REGION * 2
  return {
    x: Math.min(1, Math.max(0, (tip.x - REGION) / span)),
    y: Math.min(1, Math.max(0, (tip.y - REGION) / span)),
  }
}

function sameGesture(a: GestureUi, b: GestureUi) {
  return (
    a.handPresent === b.handPresent &&
    a.fingerCount === b.fingerCount &&
    a.rawGesture === b.rawGesture &&
    a.locked === b.locked &&
    a.mode === b.mode
  )
}

function clock() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function VistaraApp() {
  const [deck, setDeck] = useState<Deck>(() => createDemoDeck())
  const [slideIndex, setSlideIndex] = useState(0)
  const [tool, setTool] = useState<ManualTool>('none')
  const [paused, setPaused] = useState(false)
  const [method, setMethod] = useState<'gesture' | 'keyboard'>('gesture')
  const [sensitivity, setSensitivity] = useState(70)
  const [penColor, setPenColor] = useState(PEN_COLORS[0])
  const [showSkeleton, setShowSkeleton] = useState(true)
  const [gesture, setGesture] = useState<GestureUi>(INITIAL_GESTURE)
  const [log, setLog] = useState<LogEntry[]>([])
  const [flash, setFlash] = useState<string | null>(null)
  const [annotationVersion, setAnnotationVersion] = useState(0)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [activeNav, setActiveNav] = useState<string>('dashboard')

  const [file, setFile] = useState<File | null>(null)
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>('idle')
  const [uploadMessage, setUploadMessage] = useState('Choose a PPTX file to continue.')
  const [uploadProgress, setUploadProgress] = useState(0)
  const [dragging, setDragging] = useState(false)

  const [engine] = useState(() => new GestureEngine())
  const [store] = useState(() => new AnnotationStore(() => setAnnotationVersion((v) => v + 1)))
  const live = useRef<LiveInput>({ hand: null, mouse: null })
  const shellRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const handStroke = useRef(false)
  const flashTimer = useRef<number | null>(null)
  const logId = useRef(0)

  // Latest values for callbacks that run outside React's render cycle.
  const current = useRef({ slideIndex, deck, paused, method, penColor, tool })
  useEffect(() => {
    current.current = { ...current.current, deck, paused, method, penColor, tool }
  }, [deck, paused, method, penColor, tool])

  useEffect(() => {
    engine.setSensitivity(sensitivity)
  }, [engine, sensitivity])

  const pushLog = useCallback((text: string) => {
    logId.current += 1
    const entry = { id: logId.current, time: clock(), text }
    setLog((prev) => [entry, ...prev].slice(0, 5))
  }, [])

  const showFlash = useCallback((text: string) => {
    setFlash(text)
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setFlash(null), 1500)
  }, [])

  useEffect(
    () => () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current)
    },
    [],
  )

  const goTo = useCallback(
    (index: number) => {
      const total = current.current.deck.slides.length
      const next = Math.min(total - 1, Math.max(0, index))
      if (next === current.current.slideIndex) return false
      store.end()
      handStroke.current = false
      current.current.slideIndex = next
      setSlideIndex(next)
      return true
    },
    [store],
  )

  const step = useCallback((delta: number) => goTo(current.current.slideIndex + delta), [goTo])

  const undo = useCallback(
    (source: string) => {
      if (store.undo(current.current.slideIndex)) pushLog(`${source} → undo`)
      else pushLog(`${source} → nothing to undo`)
    },
    [store, pushLog],
  )

  const clear = useCallback(
    (source: string) => {
      store.clear(current.current.slideIndex)
      pushLog(`${source} → slide cleared`)
    },
    [store, pushLog],
  )

  const updateGesture = useCallback((next: GestureUi) => {
    setGesture((prev) => (sameGesture(prev, next) ? prev : next))
  }, [])

  const endHandStroke = useCallback(() => {
    if (handStroke.current) {
      store.end()
      handStroke.current = false
    }
  }, [store])

  // ------------------------------------------------ per-frame gesture logic
  const handleFrame = useCallback(
    (hand: HandPoint[] | null, timeMs: number) => {
      const s = current.current
      const active = s.method === 'gesture' && !s.paused
      if (!active || !hand) {
        if (!hand) engine.process(null, timeMs / 1000)
        live.current.hand = null
        endHandStroke()
        updateGesture({
          handPresent: hand !== null,
          fingerCount: hand ? countFingers(hand) : 0,
          rawGesture: null,
          locked: engine.locked,
          mode: engine.mode,
        })
        return
      }

      const f = engine.process(hand, timeMs / 1000)
      for (const ev of f.events) {
        switch (ev.type) {
          case 'next':
            if (step(1)) {
              showFlash('Next slide ▶')
              pushLog('Swipe left → next slide')
            } else pushLog('Swipe left → already on the last slide')
            break
          case 'prev':
            if (step(-1)) {
              showFlash('◀ Previous slide')
              pushLog('Swipe right → previous slide')
            } else pushLog('Swipe right → already on the first slide')
            break
          case 'lock':
            showFlash('🔒 Locked')
            pushLog('Fist → locked')
            break
          case 'unlock':
            showFlash('🔓 Unlocked')
            pushLog('Fist → unlocked')
            break
          case 'undo':
            undo('Three fingers')
            break
          case 'clear':
            clear('Four fingers')
            break
        }
      }

      const tip = f.tip ? toSlide(f.tip) : null
      if (f.drawing && tip) {
        store.addPoint(current.current.slideIndex, tip, s.penColor, PEN_WIDTH)
        handStroke.current = true
      } else {
        endHandStroke()
      }
      live.current.hand =
        tip && !f.locked && (f.mode === 'DRAW' || f.mode === 'POINTER')
          ? { ...tip, mode: f.mode }
          : null

      updateGesture({
        handPresent: true,
        fingerCount: f.fingerCount,
        rawGesture: f.rawGesture,
        locked: f.locked,
        mode: f.mode,
      })
    },
    [engine, store, step, showFlash, pushLog, undo, clear, endHandStroke, updateGesture],
  )

  const camera = useHandTracking({ onFrame: handleFrame, showSkeleton })
  const cameraOn = camera.status === 'running'

  const toggleCamera = useCallback(() => {
    if (camera.status === 'running' || camera.status === 'loading-model') {
      camera.stop()
      pushLog('Camera stopped')
    } else {
      void camera.start()
    }
  }, [camera, pushLog])

  useEffect(() => {
    if (camera.status === 'running') {
      toast.success('Hand tracking is live', { description: 'Show a fist to unlock annotation gestures.' })
    } else if (camera.status === 'error' && camera.error) {
      toast.error(camera.error)
    }
  }, [camera.status, camera.error])

  const toggleLock = useCallback(() => {
    const next = !engine.locked
    engine.setLocked(next, performance.now() / 1000)
    live.current.hand = null
    endHandStroke()
    setGesture((g) => ({ ...g, locked: next, mode: null }))
    pushLog(next ? 'Lock button → locked' : 'Lock button → unlocked')
  }, [engine, endHandStroke, pushLog])

  const toggleTool = useCallback((t: ManualTool) => {
    setTool((prev) => (prev === t ? 'none' : t))
    live.current.mouse = null
  }, [])

  // ------------------------------------------------------------ fullscreen
  const toggleFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined)
      return
    }
    const el = shellRef.current
    if (!el?.requestFullscreen) {
      toast.error('Presenter mode is not supported in this browser.')
      return
    }
    el.requestFullscreen().catch(() => toast.error('Presenter mode could not be opened.'))
  }, [])

  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  // -------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.metaKey || e.altKey) return
      const key = e.key.toLowerCase()
      if (e.ctrlKey) {
        if (key === 'z') {
          e.preventDefault()
          undo('Ctrl+Z')
        }
        return
      }
      const onButton = Boolean(target?.closest('button'))
      switch (e.key) {
        case 'ArrowRight':
        case 'PageDown':
          e.preventDefault()
          step(1)
          return
        case ' ':
          if (onButton) return
          e.preventDefault()
          step(1)
          return
        case 'ArrowLeft':
        case 'PageUp':
          e.preventDefault()
          step(-1)
          return
        case 'Home':
          e.preventDefault()
          goTo(0)
          return
        case 'End':
          e.preventDefault()
          goTo(current.current.deck.slides.length - 1)
          return
        case 'Escape':
          setTool('none')
          return
      }
      switch (key) {
        case 'd':
          toggleTool('draw')
          break
        case 'p':
          toggleTool('pointer')
          break
        case 'z':
          undo('Z key')
          break
        case 'c':
          clear('C key')
          break
        case 'f':
          toggleFullscreen()
          break
        case 'l':
          toggleLock()
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [step, goTo, undo, clear, toggleTool, toggleFullscreen, toggleLock])

  // ---------------------------------------------------------------- upload
  const replaceDeck = useCallback(
    (next: Deck) => {
      const old = current.current.deck
      store.reset()
      handStroke.current = false
      current.current = { ...current.current, deck: next, slideIndex: 0 }
      setDeck(next)
      setSlideIndex(0)
      if (old.objectUrls.length > 0) {
        window.setTimeout(() => old.objectUrls.forEach((u) => URL.revokeObjectURL(u)), 1000)
      }
    },
    [store],
  )

  const chooseFile = useCallback((picked: File | undefined) => {
    if (!picked) return
    const ext = picked.name.split('.').pop()?.toLowerCase() ?? ''
    if (ext !== 'ppt' && ext !== 'pptx') {
      setUploadStatus('error')
      setUploadMessage('Please choose a .pptx file.')
      return
    }
    if (picked.size > MAX_FILE_BYTES) {
      setUploadStatus('error')
      setUploadMessage('This file is larger than 200 MB. Please choose a smaller presentation.')
      return
    }
    setFile(picked)
    if (ext === 'ppt') {
      setUploadStatus('error')
      setUploadMessage('Older .ppt files can’t be opened in the browser. Save it as .pptx in PowerPoint, Keynote or Google Slides, then upload it again.')
      return
    }
    setUploadStatus('ready')
    setUploadMessage('File selected. Click Upload Presentation.')
  }, [])

  const uploadFile = useCallback(async () => {
    if (!file || file.name.toLowerCase().endsWith('.ppt')) return
    setUploadStatus('loading')
    setUploadProgress(0)
    setUploadMessage('Reading slides on this device…')
    try {
      const next = await parsePptx(file, (done, total) => setUploadProgress(total ? done / total : 0))
      replaceDeck(next)
      setUploadStatus('loaded')
      setUploadMessage(`Loaded ${next.slides.length} slide${next.slides.length === 1 ? '' : 's'}. Swipe or use the arrow keys to present.`)
      toast.success(`“${next.name}” is ready`, { description: `${next.slides.length} slides loaded` })
      pushLog(`Loaded ${next.name}`)
    } catch (error) {
      console.error(error)
      setUploadStatus('error')
      setUploadMessage(
        error instanceof PptxError ? error.message : 'Something went wrong while reading this presentation. Try re-saving it as .pptx.',
      )
    }
  }, [file, replaceDeck, pushLog])

  const removeFile = useCallback(() => {
    setFile(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
    setUploadStatus('idle')
    setUploadMessage('Choose a PPTX file to continue.')
    if (current.current.deck.source === 'pptx') {
      replaceDeck(createDemoDeck())
      pushLog('Returned to the demo deck')
    }
  }, [replaceDeck, pushLog])

  // ---------------------------------------------------------------- guide
  const tryAction = useCallback(
    (action: GuideAction) => {
      switch (action) {
        case 'draw':
          setTool('draw')
          toast('Draw tool on', { description: 'Draw on the slide with your mouse, or raise one finger when unlocked.' })
          break
        case 'pointer':
          setTool('pointer')
          toast('Laser pointer on', { description: 'Move over the slide, or raise two fingers when unlocked.' })
          break
        case 'undo':
          undo('Guide')
          break
        case 'clear':
          clear('Guide')
          break
        case 'lock':
          toggleLock()
          break
        case 'next':
          if (step(1)) showFlash('Next slide ▶')
          break
        case 'prev':
          if (step(-1)) showFlash('◀ Previous slide')
          break
      }
    },
    [undo, clear, toggleLock, step, showFlash],
  )

  const scrollToSection = (id: string) => {
    setActiveNav(id)
    const el = document.getElementById(id === 'dashboard' ? 'top' : id)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // ----------------------------------------------------------------- derived
  void annotationVersion
  const annotationCount = store.count(slideIndex)
  const total = deck.slides.length
  const inactiveReason = paused ? 'Paused' : method === 'keyboard' ? 'Keyboard mode' : null
  const modeLabel = gesture.mode
    ? gesture.mode.charAt(0) + gesture.mode.slice(1).toLowerCase()
    : 'Idle'
  const cameraLabel =
    camera.status === 'running'
      ? 'Active'
      : camera.status === 'loading-model'
        ? 'Loading'
        : camera.status === 'starting'
          ? 'Starting'
          : camera.status === 'error'
            ? 'Error'
            : 'Inactive'
  const gestureLabel = inactiveReason ?? (!cameraOn ? 'Standby' : gesture.locked ? 'Locked' : modeLabel)

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">V</div>
          <p className="brand-name">VISTARA</p>
          <p>
            Smart Presentation
            <br />
            Control System
          </p>
        </div>
        <nav aria-label="Sections">
          {NAV.map(({ id, label, icon: Icon }) => (
            <a
              key={id}
              className={`nav-link ${activeNav === id ? 'active' : ''}`}
              href={`#${id}`}
              onClick={(e) => {
                e.preventDefault()
                scrollToSection(id)
              }}
            >
              <Icon size={19} /> <span>{label}</span>
            </a>
          ))}
        </nav>
        <p className="tagline">
          Your hands.
          <br />
          Your presentation.
          <br />
          Your control.
        </p>
      </aside>

      <main className="main-content" id="top">
        <header className="topbar">
          <div>
            <h1 className="top-title">
              VISTARA <span>✦</span>
            </h1>
            <p>Smart Presentation Control System</p>
          </div>
          <div className="top-status">
            <span className="status-dot" /> System Online
            <span className="status-divider" />
            <span className={`camera-indicator ${cameraOn ? 'on' : ''}`}>
              ◉ Camera <b>{cameraLabel}</b>
            </span>
          </div>
        </header>

        <div className="dashboard-grid" id="dashboard">
          <CameraPanel
            videoRef={camera.videoRef}
            overlayRef={camera.overlayRef}
            status={camera.status}
            error={camera.error}
            onToggle={toggleCamera}
          />

          <GesturePanel
            cameraOn={cameraOn}
            handPresent={gesture.handPresent}
            fingerCount={gesture.fingerCount}
            rawGesture={gesture.rawGesture}
            locked={gesture.locked}
            mode={gesture.mode}
            inactiveReason={inactiveReason}
            log={log}
            onToggleLock={toggleLock}
          />

          <section className="panel preview-panel" aria-labelledby="preview-heading">
            <div className="panel-heading">
              <h2 id="preview-heading">▣ Presentation Preview</h2>
              <span className="pill blue">
                Slide {slideIndex + 1} / {total}
              </span>
            </div>
            <PresentationStage
              deck={deck}
              slideIndex={slideIndex}
              onSelect={goTo}
              store={store}
              annotationCount={annotationCount}
              live={live}
              tool={tool}
              onToolChange={(t) => {
                setTool(t)
                live.current.mouse = null
              }}
              penColor={penColor}
              penWidth={PEN_WIDTH}
              onUndo={() => undo('Undo button')}
              onClear={() => clear('Clear button')}
              shellRef={shellRef}
              isFullscreen={isFullscreen}
              onToggleFullscreen={toggleFullscreen}
              hud={{ locked: gesture.locked, label: gestureLabel, flash }}
            />
            <div className="slide-meta">
              <span title={deck.name}>{deck.source === 'demo' ? 'Demo deck · ' : ''}{deck.name}</span>
              <span>{deck.slides[slideIndex]?.title}</span>
            </div>
          </section>

          <UploadPanel
            file={file}
            status={uploadStatus}
            message={uploadMessage}
            progress={uploadProgress}
            dragging={dragging}
            inputRef={fileInputRef}
            onChoose={chooseFile}
            onDragState={setDragging}
            onUpload={() => void uploadFile()}
            onRemove={removeFile}
          />

          <ControlsPanel
            canPrev={slideIndex > 0}
            canNext={slideIndex < total - 1}
            pointerOn={tool === 'pointer'}
            paused={paused}
            onPrev={() => step(-1)}
            onNext={() => step(1)}
            onPointer={() => toggleTool('pointer')}
            onPause={() => {
              const next = !paused
              setPaused(next)
              pushLog(next ? 'Gesture control paused' : 'Gesture control resumed')
              live.current.hand = null
              endHandStroke()
            }}
          />

          <SettingsPanel
            method={method}
            onMethod={(m) => {
              setMethod(m)
              live.current.hand = null
              pushLog(m === 'gesture' ? 'Switched to hand gestures' : 'Switched to keyboard control')
            }}
            sensitivity={sensitivity}
            onSensitivity={setSensitivity}
            penColor={penColor}
            onPenColor={setPenColor}
            showSkeleton={showSkeleton}
            onShowSkeleton={setShowSkeleton}
          />

          <SystemPanel
            camera={cameraLabel}
            gesture={gestureLabel}
            presentation={deck.source === 'demo' ? 'Demo deck' : 'Loaded'}
            mode={method === 'gesture' ? 'Gesture' : 'Keyboard'}
            fps={camera.fps}
          />

          <GestureGuide onTry={tryAction} />
        </div>
        <footer>VISTARA © 2026 · Smart · Simple · Touchless</footer>
      </main>
    </div>
  )
}
