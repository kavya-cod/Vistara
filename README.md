# VISTARA — Smart Presentation Control

A web app for controlling presentations with hand gestures. The webcam and MediaPipe track your hand in the browser. You can upload .pptx decks, swipe to change slides, and draw, point, undo or clear with your fingers.

**Tech:** TanStack Start, React 19, Vite, TypeScript, `@mediapipe/tasks-vision`, JSZip, deployed on Netlify.

## Run locally
```bash
pnpm install
pnpm dev   # http://localhost:3000 (the camera needs localhost or HTTPS)
```

## Roadmap
- Render charts and SmartArt from .pptx files
- Save annotations and export them as PDF
- Let users customise which gesture does what
- Add tests for the gesture engine and the .pptx reader
