import { createFileRoute } from '@tanstack/react-router'
import { VistaraApp } from '@/components/vistara/VistaraApp'

export const Route = createFileRoute('/')({
  component: Home,
})

function Home() {
  return <VistaraApp />
}
