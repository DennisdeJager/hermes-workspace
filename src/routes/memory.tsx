import { Suspense, lazy } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { usePageTitle } from '@/hooks/use-page-title'

const OpenVikingMemoryGraphScreen = lazy(async () => {
  const module = await import('@/screens/memory/openviking-memory-graph-screen')
  return { default: module.OpenVikingMemoryGraphScreen }
})

export const Route = createFileRoute('/memory')({
  ssr: false,
  component: function MemoryRoute() {
    usePageTitle('Memory')

    return (
      <div className="flex h-full min-h-0 flex-col">
        <Suspense fallback={<RouteLoadingState label="Loading OpenViking graph..." />}>
          <OpenVikingMemoryGraphScreen />
        </Suspense>
      </div>
    )
  },
})

function RouteLoadingState({ label }: { label: string }) {
  return (
    <div className="flex h-full min-h-[240px] items-center justify-center px-4 text-sm text-primary-500 dark:text-neutral-400">
      {label}
    </div>
  )
}
