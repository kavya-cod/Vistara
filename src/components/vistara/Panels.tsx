import type { RefObject } from 'react'
import {
  Camera,
  CameraOff,
  FileUp,
  Hand,
  Keyboard,
  LoaderCircle,
  Lock,
  LockOpen,
  Pause,
  Play,
  RotateCcw,
  X,
} from 'lucide-react'
import type { CameraStatus } from '@/lib/gestures/use-hand-tracking'
import type { GestureMode } from '@/lib/gestures/gesture-engine'
import type { StaticGesture } from '@/lib/gestures/finger-utils'

// ------------------------------------------------------------------ camera

export function CameraPanel({
  videoRef,
  overlayRef,
  status,
  error,
  onToggle,
}: {
  videoRef: RefObject<HTMLVideoElement | null>
  overlayRef: RefObject<HTMLCanvasElement | null>
  status: CameraStatus
  error: string | null
  onToggle: () => void
}) {
  const live = status === 'running' || status === 'loading-model'
  const busy = status === 'starting' || status === 'loading-model'
  const pill =
    status === 'running'
      ? 'Tracking'
      : status === 'loading-model'
        ? 'Loading model'
        : status === 'starting'
          ? 'Starting'
          : status === 'error'
            ? 'Error'
            : 'Inactive'
  return (
    <section className="panel camera-panel" aria-labelledby="camera-heading">
      <div className="panel-heading">
        <h2 id="camera-heading">
          <Camera size={17} /> Live Camera Feed
        </h2>
        <span className={`pill ${status === 'running' ? 'listening' : status === 'error' ? 'danger' : ''}`}>{pill}</span>
      </div>
      <div className={`camera-view ${live ? 'active' : ''}`}>
        <video ref={videoRef} autoPlay playsInline muted />
        <canvas ref={overlayRef} className="camera-overlay" />
        {!live && (
          <div className="camera-placeholder">
            {status === 'error' ? (
              <>
                <CameraOff size={42} className="camera-icon" />
                <strong>Camera unavailable</strong>
                <small>{error}</small>
              </>
            ) : status === 'starting' ? (
              <>
                <LoaderCircle size={42} className="camera-icon spin" />
                <strong>Waiting for permission…</strong>
                <small>Allow camera access in your browser prompt</small>
              </>
            ) : (
              <>
                <Camera size={42} className="camera-icon" />
                <strong>Camera preview</strong>
                <small>Start the camera to control slides with your hand</small>
              </>
            )}
          </div>
        )}
        {status === 'loading-model' && (
          <div className="camera-loading">
            <LoaderCircle size={16} className="spin" /> Loading hand tracking…
          </div>
        )}
        <div className="tracking-frame" aria-hidden="true" />
      </div>
      <button className="btn btn-outline full" onClick={onToggle} disabled={status === 'starting'}>
        {busy ? (
          <>
            <LoaderCircle size={16} className="spin" /> {status === 'starting' ? 'Starting…' : 'Cancel'}
          </>
        ) : live ? (
          <>
            <CameraOff size={16} /> Stop Camera
          </>
        ) : status === 'error' ? (
          <>
            <RotateCcw size={16} /> Try Again
          </>
        ) : (
          <>
            <Camera size={16} /> Start Camera
          </>
        )}
      </button>
      <p className="hint">Video is processed on this device and never uploaded. Keep your hand inside the blue frame — it maps onto the slide.</p>
    </section>
  )
}

// ---------------------------------------------------------------- gesture

export const GESTURE_INFO: Record<StaticGesture, { emoji: string; label: string }> = {
  FIST: { emoji: '✊', label: 'Fist' },
  DRAW: { emoji: '☝️', label: 'One finger · Draw' },
  POINTER: { emoji: '✌️', label: 'Two fingers · Pointer' },
  UNDO: { emoji: '🤟', label: 'Three fingers · Undo' },
  CLEAR: { emoji: '🖐️', label: 'Four fingers · Clear' },
}

export interface LogEntry {
  id: number
  time: string
  text: string
}

export function GesturePanel({
  cameraOn,
  handPresent,
  fingerCount,
  rawGesture,
  locked,
  mode,
  inactiveReason,
  log,
  onToggleLock,
}: {
  cameraOn: boolean
  handPresent: boolean
  fingerCount: number
  rawGesture: StaticGesture | null
  locked: boolean
  mode: GestureMode
  inactiveReason: string | null
  log: LogEntry[]
  onToggleLock: () => void
}) {
  const info = rawGesture ? GESTURE_INFO[rawGesture] : null
  const visual = !cameraOn ? '✋' : !handPresent ? '🫥' : (info?.emoji ?? '✋')
  const name = !cameraOn
    ? 'Waiting for camera'
    : !handPresent
      ? 'No hand detected'
      : (info?.label ?? `${fingerCount} finger${fingerCount === 1 ? '' : 's'}`)
  const pill = inactiveReason
    ? inactiveReason
    : !cameraOn
      ? 'Standby'
      : handPresent
        ? 'Hand found'
        : 'Searching'

  return (
    <section className="panel gesture-panel" aria-labelledby="gesture-heading">
      <div className="panel-heading">
        <h2 id="gesture-heading">
          <Hand size={17} /> Gesture Recognition
        </h2>
        <span className={`pill ${cameraOn && handPresent && !inactiveReason ? 'listening' : ''}`}>{pill}</span>
      </div>

      <button
        className={`lock-banner ${locked ? 'locked' : 'unlocked'}`}
        onClick={onToggleLock}
        title="Toggle lock (L) — or hold a fist"
      >
        {locked ? <Lock size={16} /> : <LockOpen size={16} />}
        <span>
          {locked ? 'LOCKED' : 'UNLOCKED'}
          <small>{locked ? 'Hold a fist to unlock drawing' : `Mode: ${mode ?? 'Idle'}`}</small>
        </span>
      </button>

      <div className={`gesture-visual ${handPresent ? 'live' : ''}`} aria-hidden="true">
        {visual}
      </div>

      <div className="finger-meter" aria-label={`${handPresent ? fingerCount : 0} fingers raised`}>
        {[1, 2, 3, 4].map((n) => (
          <span key={n} className={handPresent && fingerCount >= n ? 'on' : ''} />
        ))}
      </div>

      <div className="recognized" aria-live="polite">
        <strong>{name}</strong>
        <small>Recognized gesture</small>
      </div>

      <ul className="activity-log" aria-label="Recent gesture activity">
        {log.length === 0 ? (
          <li className="empty">Gesture activity appears here</li>
        ) : (
          log.map((entry) => (
            <li key={entry.id}>
              <time>{entry.time}</time>
              {entry.text}
            </li>
          ))
        )}
      </ul>
    </section>
  )
}

// ----------------------------------------------------------------- upload

export type UploadStatus = 'idle' | 'ready' | 'loading' | 'loaded' | 'error'

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function UploadPanel({
  file,
  status,
  message,
  progress,
  dragging,
  inputRef,
  onChoose,
  onDragState,
  onUpload,
  onRemove,
}: {
  file: File | null
  status: UploadStatus
  message: string
  progress: number
  dragging: boolean
  inputRef: RefObject<HTMLInputElement | null>
  onChoose: (file: File | undefined) => void
  onDragState: (dragging: boolean) => void
  onUpload: () => void
  onRemove: () => void
}) {
  return (
    <section className="panel upload-panel" id="upload" aria-labelledby="upload-heading">
      <div className="panel-heading">
        <h2 id="upload-heading">
          <FileUp size={17} /> Upload Presentation
        </h2>
        <span className="pill">PPTX</span>
      </div>
      <label
        className={`drop-zone ${dragging ? 'dragover' : ''}`}
        htmlFor="pptFile"
        onDragEnter={(e) => {
          e.preventDefault()
          onDragState(true)
        }}
        onDragOver={(e) => {
          e.preventDefault()
          onDragState(true)
        }}
        onDragLeave={(e) => {
          e.preventDefault()
          onDragState(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          onDragState(false)
          onChoose(e.dataTransfer.files[0])
        }}
      >
        <div className="upload-symbol">⇧</div>
        <strong>Drag & drop your presentation</strong>
        <span>
          or <u>browse files</u>
        </span>
        <small>Supported format: .pptx (save older .ppt files as .pptx first)</small>
        <input
          ref={inputRef}
          id="pptFile"
          type="file"
          accept=".pptx,.ppt,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint"
          onChange={(e) => onChoose(e.target.files?.[0])}
        />
      </label>

      {file && (
        <div className="file-info">
          <div className="file-icon">P</div>
          <div className="file-meta">
            <strong>{file.name}</strong>
            <small>{formatBytes(file.size)}</small>
          </div>
          <button className="icon-btn" onClick={onRemove} aria-label="Remove file">
            <X size={18} />
          </button>
        </div>
      )}

      {status === 'loading' && (
        <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
          <span style={{ width: `${Math.max(6, progress * 100)}%` }} />
        </div>
      )}

      <div className="upload-actions">
        <button className="btn btn-primary" onClick={onUpload} disabled={!file || status === 'loading' || status === 'loaded'}>
          {status === 'loading' ? (
            <>
              <LoaderCircle size={16} className="spin" /> Reading slides…
            </>
          ) : (
            'Upload Presentation'
          )}
        </button>
        <span className={`upload-message ${status}`} aria-live="polite">
          {message}
        </span>
      </div>
    </section>
  )
}

// --------------------------------------------------------------- controls

export function ControlsPanel({
  canPrev,
  canNext,
  pointerOn,
  paused,
  onPrev,
  onNext,
  onPointer,
  onPause,
}: {
  canPrev: boolean
  canNext: boolean
  pointerOn: boolean
  paused: boolean
  onPrev: () => void
  onNext: () => void
  onPointer: () => void
  onPause: () => void
}) {
  return (
    <section className="panel controls-panel" aria-labelledby="controls-heading">
      <div className="panel-heading">
        <h2 id="controls-heading">▶ Presentation Controls</h2>
        <span className="pill subtle">← → keys work too</span>
      </div>
      <div className="control-buttons">
        <button className="control-btn" onClick={onPrev} disabled={!canPrev}>
          <span>◀◀</span>Previous
        </button>
        <button className="control-btn selected" onClick={onNext} disabled={!canNext}>
          <span>▶▶</span>Next
        </button>
        <button className={`control-btn ${pointerOn ? 'selected' : ''}`} onClick={onPointer} aria-pressed={pointerOn}>
          <span>➤</span>Pointer
        </button>
        <button className={`control-btn ${paused ? 'selected' : ''}`} onClick={onPause} aria-pressed={paused}>
          <span>{paused ? <Play size={22} /> : <Pause size={22} />}</span>
          {paused ? 'Resume' : 'Pause'}
        </button>
      </div>
    </section>
  )
}

// --------------------------------------------------------------- settings

export const PEN_COLORS = ['#00ffb4', '#ff3c5a', '#ffd05d', '#25c9f4', '#8150ff', '#151735']

export function SettingsPanel({
  method,
  onMethod,
  sensitivity,
  onSensitivity,
  penColor,
  onPenColor,
  showSkeleton,
  onShowSkeleton,
}: {
  method: 'gesture' | 'keyboard'
  onMethod: (m: 'gesture' | 'keyboard') => void
  sensitivity: number
  onSensitivity: (v: number) => void
  penColor: string
  onPenColor: (c: string) => void
  showSkeleton: boolean
  onShowSkeleton: (v: boolean) => void
}) {
  return (
    <section className="panel settings-panel" id="settings" aria-labelledby="settings-heading">
      <div className="panel-heading">
        <h2 id="settings-heading">⚙ Control Settings</h2>
      </div>
      <div className="setting-row">
        <span>Control Method</span>
        <div className="segmented" role="radiogroup" aria-label="Control method">
          <button className={`segment ${method === 'gesture' ? 'active' : ''}`} role="radio" aria-checked={method === 'gesture'} onClick={() => onMethod('gesture')}>
            <Hand size={15} /> Hand Gestures
          </button>
          <button className={`segment ${method === 'keyboard' ? 'active' : ''}`} role="radio" aria-checked={method === 'keyboard'} onClick={() => onMethod('keyboard')}>
            <Keyboard size={15} /> Keyboard
          </button>
        </div>
      </div>
      <div className="setting-row">
        <label htmlFor="sensitivity">Swipe Sensitivity</label>
        <input id="sensitivity" type="range" min={10} max={100} value={sensitivity} onChange={(e) => onSensitivity(Number(e.target.value))} />
        <b>{sensitivity}%</b>
      </div>
      <div className="setting-row">
        <span>Pen Colour</span>
        <div className="swatches" role="radiogroup" aria-label="Pen colour">
          {PEN_COLORS.map((c) => (
            <button
              key={c}
              className={`swatch ${penColor === c ? 'active' : ''}`}
              style={{ background: c }}
              role="radio"
              aria-checked={penColor === c}
              aria-label={`Pen colour ${c}`}
              onClick={() => onPenColor(c)}
            />
          ))}
        </div>
      </div>
      <div className="setting-row">
        <label htmlFor="skeleton">Show Hand Skeleton</label>
        <button
          id="skeleton"
          role="switch"
          aria-checked={showSkeleton}
          className={`toggle ${showSkeleton ? 'on' : ''}`}
          onClick={() => onShowSkeleton(!showSkeleton)}
        >
          <span />
        </button>
      </div>
    </section>
  )
}

// ----------------------------------------------------------------- system

export function SystemPanel({
  camera,
  gesture,
  presentation,
  mode,
  fps,
}: {
  camera: string
  gesture: string
  presentation: string
  mode: string
  fps: number
}) {
  return (
    <section className="panel system-panel" aria-labelledby="system-heading">
      <div className="panel-heading">
        <h2 id="system-heading">▮ System Status</h2>
        <span className="pill subtle">{fps > 0 ? `${fps} fps` : 'idle'}</span>
      </div>
      <div className="system-stats">
        <div>
          <span className="stat-icon green">◉</span>
          <strong>Camera</strong>
          <small>{camera}</small>
        </div>
        <div>
          <span className="stat-icon purple">✋</span>
          <strong>Gesture</strong>
          <small>{gesture}</small>
        </div>
        <div>
          <span className="stat-icon green">✓</span>
          <strong>Presentation</strong>
          <small title={presentation}>{presentation}</small>
        </div>
        <div>
          <span className="stat-icon yellow">ϟ</span>
          <strong>Mode</strong>
          <small>{mode}</small>
        </div>
      </div>
    </section>
  )
}

// ------------------------------------------------------------------ guide

export type GuideAction = 'draw' | 'pointer' | 'undo' | 'clear' | 'lock' | 'next' | 'prev'

const GUIDE: Array<{ emoji: string; gesture: string; action: string; id: GuideAction; key: string }> = [
  { emoji: '☝️', gesture: '1 finger', action: 'Draw', id: 'draw', key: 'D' },
  { emoji: '✌️', gesture: '2 fingers', action: 'Pointer', id: 'pointer', key: 'P' },
  { emoji: '🤟', gesture: '3 fingers', action: 'Undo', id: 'undo', key: 'Z' },
  { emoji: '🖐️', gesture: '4 fingers', action: 'Clear', id: 'clear', key: 'C' },
  { emoji: '✊', gesture: 'Fist', action: 'Lock / Unlock', id: 'lock', key: 'L' },
  { emoji: '👈', gesture: 'Swipe left', action: 'Next slide', id: 'next', key: '→' },
  { emoji: '👉', gesture: 'Swipe right', action: 'Previous slide', id: 'prev', key: '←' },
]

export function GestureGuide({ onTry }: { onTry: (action: GuideAction) => void }) {
  return (
    <section className="panel guide-panel" id="about" aria-labelledby="guide-heading">
      <div className="panel-heading">
        <h2 id="guide-heading">ⓘ Gesture Guide</h2>
        <span className="pill subtle">Click a card to try the action</span>
      </div>
      <div className="guide-grid">
        {GUIDE.map((g) => (
          <button key={g.id} className="guide-card" onClick={() => onTry(g.id)}>
            <span className="guide-emoji" aria-hidden="true">
              {g.emoji}
            </span>
            <strong>{g.action}</strong>
            <small>{g.gesture}</small>
            <kbd>{g.key}</kbd>
          </button>
        ))}
      </div>
      <p className="hint">
        Annotation gestures only work while unlocked, and each must be held for a moment so passing hand movements don't trigger them. Swipes change slides at any time. Undo has a short cooldown so one gesture removes one stroke.
      </p>
    </section>
  )
}
