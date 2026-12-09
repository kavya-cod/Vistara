/**
 * Finger counting and fist detection, ported from the original Python
 * controller (src/finger_utils.py). Landmark indices follow MediaPipe Hands:
 * each finger has a TIP and a PIP (middle joint); when the tip sits above the
 * PIP joint in image space (smaller y) the finger is counted as raised.
 */

export interface HandPoint {
  x: number
  y: number
  z?: number
}

export const FINGERTIPS = [8, 12, 16, 20] as const
export const PIP_JOINTS = [6, 10, 14, 18] as const
export const THUMB_TIP = 4
export const THUMB_IP = 3
export const INDEX_TIP = 8

/** Counts raised fingers (index → pinky). The thumb is ignored, as in the original. */
export function countFingers(landmarks: readonly HandPoint[]): number {
  let count = 0
  for (let i = 0; i < FINGERTIPS.length; i++) {
    const tip = landmarks[FINGERTIPS[i]]
    const pip = landmarks[PIP_JOINTS[i]]
    if (tip && pip && tip.y < pip.y) count += 1
  }
  return count
}

/** True when every finger is folded and the thumb is tucked in. */
export function isFist(landmarks: readonly HandPoint[]): boolean {
  for (let i = 0; i < FINGERTIPS.length; i++) {
    const tip = landmarks[FINGERTIPS[i]]
    const pip = landmarks[PIP_JOINTS[i]]
    if (!tip || !pip) return false
    if (tip.y < pip.y - 0.04) return false
  }
  const thumbTip = landmarks[THUMB_TIP]
  const thumbIp = landmarks[THUMB_IP]
  if (!thumbTip || !thumbIp) return false
  return Math.abs(thumbTip.x - thumbIp.x) <= 0.05
}

export type StaticGesture = 'FIST' | 'DRAW' | 'POINTER' | 'UNDO' | 'CLEAR'

export function gestureForFingerCount(n: number): StaticGesture | null {
  switch (n) {
    case 1:
      return 'DRAW'
    case 2:
      return 'POINTER'
    case 3:
      return 'UNDO'
    case 4:
      return 'CLEAR'
    default:
      return null
  }
}
