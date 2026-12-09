import { useCallback, useEffect, useRef, useState } from 'react'
import type { HandLandmarker } from '@mediapipe/tasks-vision'
import type { HandPoint } from './finger-utils'
import { HAND_CONNECTIONS, loadHandLandmarker } from './hand-tracker'

export type CameraStatus = 'off' | 'starting' | 'loading-model' | 'running' | 'error'

interface Options {
  /** Called once per processed frame with mirrored landmarks (or null when no hand). */
  onFrame: (hand: HandPoint[] | null, timeMs: number) => void
  showSkeleton: boolean
}

function describeCameraError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Camera access was blocked. Allow camera permission in your browser and try again.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return 'No camera was found. Connect a webcam and try again.'
  if (name === 'NotReadableError')
    return 'The camera is in use by another app. Close it and try again.'
  return 'The camera could not be started. Please try again.'
}

export function useHandTracking({ onFrame, showSkeleton }: Options) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState<CameraStatus>('off')
  const [error, setError] = useState<string | null>(null)
  const [fps, setFps] = useState(0)

  const onFrameRef = useRef(onFrame)
  const skeletonRef = useRef(showSkeleton)
  useEffect(() => {
    onFrameRef.current = onFrame
    skeletonRef.current = showSkeleton
  }, [onFrame, showSkeleton])

  const session = useRef(0)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number | null>(null)

  const teardown = useCallback(() => {
    session.current += 1
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    const video = videoRef.current
    if (video) video.srcObject = null
    const canvas = overlayRef.current
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
    onFrameRef.current(null, performance.now())
  }, [])

  const stop = useCallback(() => {
    teardown()
    setStatus('off')
    setFps(0)
  }, [teardown])

  const runLoop = useCallback((landmarker: HandLandmarker, id: number) => {
    let lastVideoTime = -1
    let lastTs = 0
    let frames = 0
    let fpsWindow = performance.now()

    const tick = () => {
      if (session.current !== id) return
      rafRef.current = requestAnimationFrame(tick)
      const video = videoRef.current
      if (!video || video.readyState < 2 || video.videoWidth === 0) return
      if (video.currentTime === lastVideoTime) return
      lastVideoTime = video.currentTime

      let ts = performance.now()
      if (ts <= lastTs) ts = lastTs + 1
      lastTs = ts

      let raw: HandPoint[] | null = null
      try {
        const result = landmarker.detectForVideo(video, ts)
        raw = result.landmarks[0] ?? null
      } catch (err) {
        console.warn('Hand tracking frame skipped', err)
        return
      }

      drawSkeleton(overlayRef.current, video, raw, skeletonRef.current)
      // The preview is mirrored like a selfie camera, so mirror x for the logic too.
      const mirrored = raw ? raw.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z })) : null
      onFrameRef.current(mirrored, ts)

      frames += 1
      if (ts - fpsWindow >= 1000) {
        setFps(Math.round((frames * 1000) / (ts - fpsWindow)))
        frames = 0
        fpsWindow = ts
      }
    }
    rafRef.current = requestAnimationFrame(tick)
  }, [])

  const start = useCallback(async () => {
    teardown()
    const id = session.current
    setError(null)
    setStatus('starting')

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setStatus('error')
      setError('This browser cannot access a camera here. Open the site over HTTPS in Chrome, Edge, Firefox or Safari.')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: false,
      })
      if (session.current !== id) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      streamRef.current = stream
      const video = videoRef.current
      if (!video) throw new Error('Video element missing')
      video.srcObject = stream
      await video.play().catch(() => undefined)
    } catch (err) {
      if (session.current !== id) return
      teardown()
      setStatus('error')
      setError(describeCameraError(err))
      return
    }

    setStatus('loading-model')
    try {
      const landmarker = await loadHandLandmarker()
      if (session.current !== id) return
      setStatus('running')
      runLoop(landmarker, id)
    } catch (err) {
      console.error('Hand tracking model failed to load', err)
      if (session.current !== id) return
      teardown()
      setStatus('error')
      setError('The hand-tracking model could not be downloaded. Check your internet connection and try again.')
    }
  }, [runLoop, teardown])

  useEffect(() => () => teardown(), [teardown])

  return { videoRef, overlayRef, status, error, fps, start, stop }
}

function drawSkeleton(
  canvas: HTMLCanvasElement | null,
  video: HTMLVideoElement,
  hand: HandPoint[] | null,
  visible: boolean,
) {
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
  }
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (!hand || !visible) return
  const w = canvas.width
  const h = canvas.height
  const unit = Math.max(1, w / 640)

  ctx.lineCap = 'round'
  ctx.strokeStyle = 'rgba(72, 207, 255, 0.9)'
  ctx.lineWidth = 3 * unit
  ctx.beginPath()
  for (const [a, b] of HAND_CONNECTIONS) {
    const pa = hand[a]
    const pb = hand[b]
    if (!pa || !pb) continue
    ctx.moveTo(pa.x * w, pa.y * h)
    ctx.lineTo(pb.x * w, pb.y * h)
  }
  ctx.stroke()

  hand.forEach((p, i) => {
    const tip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20
    ctx.beginPath()
    ctx.fillStyle = i === 8 ? '#39e6a5' : tip ? '#a58aff' : '#8150ff'
    ctx.arc(p.x * w, p.y * h, (i === 8 ? 7 : tip ? 5 : 4) * unit, 0, Math.PI * 2)
    ctx.fill()
  })
}
