/**
 * Lazily loads the MediaPipe Hand Landmarker in the browser. The model and
 * its WebAssembly runtime are fetched from public CDNs on first use, so
 * nothing is downloaded until the presenter starts the camera.
 */
import type { HandLandmarker } from '@mediapipe/tasks-vision'

// Must match the exact version pinned in package.json.
const MEDIAPIPE_VERSION = '1.2.3'
const WASM_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

let pending: Promise<HandLandmarker> | null = null

export function loadHandLandmarker(): Promise<HandLandmarker> {
  if (!pending) {
    pending = (async () => {
      const { FilesetResolver, HandLandmarker } = await import(
        '@mediapipe/tasks-vision'
      )
      const fileset = await FilesetResolver.forVisionTasks(WASM_BASE)
      const options = (delegate: 'GPU' | 'CPU') => ({
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO' as const,
        numHands: 1,
        minHandDetectionConfidence: 0.7,
        minHandPresenceConfidence: 0.6,
        minTrackingConfidence: 0.6,
      })
      try {
        return await HandLandmarker.createFromOptions(fileset, options('GPU'))
      } catch {
        // Some browsers / devices have no usable WebGL; fall back to CPU.
        return await HandLandmarker.createFromOptions(fileset, options('CPU'))
      }
    })().catch((error: unknown) => {
      pending = null
      throw error
    })
  }
  return pending
}

/** Bone pairs used to draw the hand skeleton over the camera feed. */
export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
]
