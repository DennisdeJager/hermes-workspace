import { HugeiconsIcon } from '@hugeicons/react'
import {
  Brain02Icon,
  DatabaseIcon,
  Link01Icon,
  Search01Icon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Markdown } from '@/components/prompt-kit/markdown'
import { cn } from '@/lib/utils'

type OpenVikingGraphNode = {
  id: string
  label: string
  kind: 'root' | 'scope' | 'owner' | 'category' | 'memory'
  depth: number
  scope?: 'user' | 'agent'
  owner?: string
  category?: string
  uri?: string
  path?: string
  summary?: string
  content?: string
  size?: number
  modified?: string
  keywords?: Array<string>
}

type OpenVikingGraphEdge = {
  source: string
  target: string
  kind: 'contains' | 'related'
  weight?: number
  shared?: Array<string>
}

type OpenVikingMemoryGraphResponse = {
  available: boolean
  workspaceRoot: string
  accountRoot: string
  account: string
  nodes: Array<OpenVikingGraphNode>
  edges: Array<OpenVikingGraphEdge>
  stats: {
    memoryCount: number
    userCount: number
    agentCount: number
    categoryCount: number
    relatedEdgeCount: number
  }
  error?: string
}

type PositionedNode = OpenVikingGraphNode & { x: number; y: number }

const EDGE_STROKE = 'rgba(148, 163, 184, 0.34)'
const RELATED_STROKE = 'rgba(96, 165, 250, 0.38)'

async function readJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status})`)
  }
  return payload
}

function formatBytes(size?: number): string {
  if (!size || size < 1024) return `${size || 0} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(value?: string): string | null {
  if (!value) return null
  const parsed = Date.parse(value)
  if (Number.isNaN(parsed)) return value
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed)
}

function matchesQuery(node: OpenVikingGraphNode, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  const haystack = [
    node.label,
    node.summary,
    node.owner,
    node.category,
    node.path,
    node.uri,
    ...(node.keywords || []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return haystack.includes(needle)
}

function buildVisibleNodeIds(
  nodes: Array<OpenVikingGraphNode>,
  edges: Array<OpenVikingGraphEdge>,
  query: string,
): Set<string> {
  if (!query.trim()) return new Set(nodes.map((node) => node.id))

  const containsParents = new Map<string, string>()
  const related = new Map<string, Set<string>>()

  for (const edge of edges) {
    if (edge.kind === 'contains') {
      containsParents.set(edge.target, edge.source)
    } else {
      if (!related.has(edge.source)) related.set(edge.source, new Set())
      if (!related.has(edge.target)) related.set(edge.target, new Set())
      related.get(edge.source)?.add(edge.target)
      related.get(edge.target)?.add(edge.source)
    }
  }

  const visible = new Set<string>()
  const matches = nodes.filter((node) => matchesQuery(node, query))

  for (const node of matches) {
    visible.add(node.id)
    let cursor = containsParents.get(node.id)
    while (cursor) {
      visible.add(cursor)
      cursor = containsParents.get(cursor)
    }
    for (const neighbor of related.get(node.id) || []) {
      visible.add(neighbor)
      let parent = containsParents.get(neighbor)
      while (parent) {
        visible.add(parent)
        parent = containsParents.get(parent)
      }
    }
  }

  return visible
}

function buildLayout(
  nodes: Array<OpenVikingGraphNode>,
  edges: Array<OpenVikingGraphEdge>,
  visible: Set<string>,
): Array<PositionedNode> {
  const visibleNodes = nodes.filter((node) => visible.has(node.id))
  const byId = new Map(visibleNodes.map((node) => [node.id, node]))
  const children = new Map<string, Array<OpenVikingGraphNode>>()

  for (const edge of edges) {
    if (edge.kind !== 'contains') continue
    if (!visible.has(edge.source) || !visible.has(edge.target)) continue
    const target = byId.get(edge.target)
    if (!target) continue
    if (!children.has(edge.source)) children.set(edge.source, [])
    children.get(edge.source)?.push(target)
  }

  const positions = new Map<string, { x: number; y: number }>()
  const root = visibleNodes.find((node) => node.kind === 'root')
  if (!root) return []
  positions.set(root.id, { x: 0, y: 0 })

  const scopes = (children.get(root.id) || []).sort((a, b) => a.label.localeCompare(b.label))
  scopes.forEach((scope, index) => {
    const angle = -Math.PI / 2 + (Math.PI * 2 * index) / Math.max(scopes.length, 1)
    positions.set(scope.id, {
      x: Math.cos(angle) * 220,
      y: Math.sin(angle) * 220,
    })

    const owners = (children.get(scope.id) || []).sort((a, b) => a.label.localeCompare(b.label))
    owners.forEach((owner, ownerIndex) => {
      const ownerSpread = Math.max(owners.length - 1, 1)
      const ownerAngle = angle - 0.42 + (0.84 * ownerIndex) / ownerSpread
      positions.set(owner.id, {
        x: Math.cos(ownerAngle) * 420,
        y: Math.sin(ownerAngle) * 420,
      })

      const ownerPosition = positions.get(owner.id) || { x: 0, y: 0 }
      const groups = (children.get(owner.id) || []).sort((a, b) => a.label.localeCompare(b.label))
      groups.forEach((group, groupIndex) => {
        if (group.kind === 'category') {
          const groupSpread = Math.max(groups.length - 1, 1)
          const groupAngle = ownerAngle - 0.4 + (0.8 * groupIndex) / groupSpread
          positions.set(group.id, {
            x: Math.cos(groupAngle) * 620,
            y: Math.sin(groupAngle) * 620,
          })

          const memories = (children.get(group.id) || []).sort((a, b) => a.label.localeCompare(b.label))
          const groupPosition = positions.get(group.id) || { x: 0, y: 0 }
          memories.forEach((memory, memoryIndex) => {
            const memorySpread = Math.max(memories.length - 1, 1)
            const memoryAngle = groupAngle - 0.32 + (0.64 * memoryIndex) / memorySpread
            positions.set(memory.id, {
              x: groupPosition.x + Math.cos(memoryAngle) * 150,
              y: groupPosition.y + Math.sin(memoryAngle) * 150,
            })
          })
        } else {
          const directAngle = ownerAngle - 0.28 + groupIndex * 0.56
          positions.set(group.id, {
            x: ownerPosition.x + Math.cos(directAngle) * 170,
            y: ownerPosition.y + Math.sin(directAngle) * 170,
          })
        }
      })
    })
  })

  return visibleNodes.map((node) => ({
    ...node,
    ...(positions.get(node.id) || { x: 0, y: 0 }),
  }))
}

function nodeRadius(node: OpenVikingGraphNode): number {
  switch (node.kind) {
    case 'root':
      return 28
    case 'scope':
      return 20
    case 'owner':
      return 16
    case 'category':
      return 13
    case 'memory':
      return 10
    default:
      return 10
  }
}

function nodeColors(node: OpenVikingGraphNode): { fill: string; stroke: string } {
  if (node.kind === 'root') {
    return { fill: 'rgba(34, 197, 94, 0.22)', stroke: 'rgba(34, 197, 94, 0.9)' }
  }
  if (node.kind === 'scope') {
    return { fill: 'rgba(59, 130, 246, 0.2)', stroke: 'rgba(96, 165, 250, 0.88)' }
  }
  if (node.kind === 'owner') {
    return { fill: 'rgba(168, 85, 247, 0.2)', stroke: 'rgba(192, 132, 252, 0.88)' }
  }
  if (node.kind === 'category') {
    return { fill: 'rgba(251, 191, 36, 0.18)', stroke: 'rgba(251, 191, 36, 0.85)' }
  }
  return { fill: 'rgba(148, 163, 184, 0.18)', stroke: 'rgba(203, 213, 225, 0.92)' }
}

function GraphView({
  nodes,
  edges,
  selectedId,
  onSelect,
}: {
  nodes: Array<PositionedNode>
  edges: Array<OpenVikingGraphEdge>
  selectedId: string | null
  onSelect: (id: string) => void
}) {
  const [scale, setScale] = useState(0.72)
  const [offset, setOffset] = useState({ x: 680, y: 520 })
  const dragRef = useRef<{ x: number; y: number; active: boolean } | null>(null)
  const byId = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes])

  useEffect(() => {
    if (!selectedId) return
    const node = byId.get(selectedId)
    if (!node) return
    setOffset({ x: 680 - node.x * scale, y: 520 - node.y * scale })
  }, [byId, scale, selectedId])

  function handleWheel(event: React.WheelEvent<SVGSVGElement>) {
    event.preventDefault()
    const next = Math.min(1.6, Math.max(0.35, scale + (event.deltaY < 0 ? 0.08 : -0.08)))
    setScale(Number(next.toFixed(2)))
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-primary-200 bg-primary-50 dark:border-neutral-800 dark:bg-neutral-950">
      <div className="absolute right-3 top-3 z-10 flex items-center gap-2 rounded-full border border-primary-200 bg-primary-50/90 px-2 py-1 text-xs text-primary-600 shadow-sm backdrop-blur dark:border-neutral-700 dark:bg-neutral-950/90 dark:text-neutral-300">
        <button
          type="button"
          className="rounded px-1.5 py-0.5 hover:bg-primary-100 dark:hover:bg-neutral-800"
          onClick={() => setScale((value) => Math.min(1.6, Number((value + 0.1).toFixed(2))))}
        >
          +
        </button>
        <span>{Math.round(scale * 100)}%</span>
        <button
          type="button"
          className="rounded px-1.5 py-0.5 hover:bg-primary-100 dark:hover:bg-neutral-800"
          onClick={() => setScale((value) => Math.max(0.35, Number((value - 0.1).toFixed(2))))}
        >
          -
        </button>
        <button
          type="button"
          className="rounded px-1.5 py-0.5 hover:bg-primary-100 dark:hover:bg-neutral-800"
          onClick={() => {
            setScale(0.72)
            setOffset({ x: 680, y: 520 })
          }}
        >
          reset
        </button>
      </div>

      <svg
        viewBox="0 0 1360 1040"
        className="h-[680px] w-full touch-none"
        onWheel={handleWheel}
        onPointerDown={(event) => {
          dragRef.current = { x: event.clientX, y: event.clientY, active: true }
        }}
        onPointerMove={(event) => {
          if (!dragRef.current?.active) return
          const deltaX = event.clientX - dragRef.current.x
          const deltaY = event.clientY - dragRef.current.y
          dragRef.current = { x: event.clientX, y: event.clientY, active: true }
          setOffset((value) => ({ x: value.x + deltaX, y: value.y + deltaY }))
        }}
        onPointerUp={() => {
          dragRef.current = null
        }}
        onPointerLeave={() => {
          dragRef.current = null
        }}
      >
        <g transform={`translate(${offset.x} ${offset.y}) scale(${scale})`}>
          {edges.map((edge, index) => {
            const source = byId.get(edge.source)
            const target = byId.get(edge.target)
            if (!source || !target) return null
            return (
              <line
                key={`${edge.source}:${edge.target}:${index}`}
                x1={source.x}
                y1={source.y}
                x2={target.x}
                y2={target.y}
                stroke={edge.kind === 'related' ? RELATED_STROKE : EDGE_STROKE}
                strokeDasharray={edge.kind === 'related' ? '8 6' : undefined}
                strokeWidth={edge.kind === 'related' ? 1.8 : 1.2}
              />
            )
          })}

          {nodes.map((node) => {
            const colors = nodeColors(node)
            const selected = node.id === selectedId
            const radius = nodeRadius(node)
            return (
              <g
                key={node.id}
                className="cursor-pointer"
                onClick={() => onSelect(node.id)}
              >
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={selected ? radius + 5 : radius}
                  fill={colors.fill}
                  stroke={colors.stroke}
                  strokeWidth={selected ? 3 : 1.8}
                />
                <text
                  x={node.x}
                  y={node.y + radius + 18}
                  textAnchor="middle"
                  fontSize={selected ? 16 : 13}
                  fill="currentColor"
                >
                  {node.label.length > 28 ? `${node.label.slice(0, 25)}...` : node.label}
                </text>
              </g>
            )
          })}
        </g>
      </svg>
    </div>
  )
}

function StatCard({
  icon,
  label,
  value,
}: {
  icon: any
  label: string
  value: string
}) {
  return (
    <div className="rounded-2xl border border-primary-200 bg-primary-50 px-3 py-3 dark:border-neutral-800 dark:bg-neutral-950">
      <div className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-primary-500 dark:text-neutral-500">
        <HugeiconsIcon icon={icon} size={14} strokeWidth={1.7} />
        {label}
      </div>
      <div className="mt-2 text-xl font-semibold text-primary-900 dark:text-neutral-100">
        {value}
      </div>
    </div>
  )
}

export function OpenVikingMemoryGraphScreen() {
  const [searchInput, setSearchInput] = useState('')
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)

  const graphQuery = useQuery({
    queryKey: ['memory', 'openviking-graph'],
    queryFn: () =>
      readJson<OpenVikingMemoryGraphResponse>('/api/memory/openviking-graph'),
  })

  const graph = graphQuery.data
  const nodes = graph?.nodes || []
  const edges = graph?.edges || []
  const visibleNodeIds = useMemo(
    () => buildVisibleNodeIds(nodes, edges, searchInput),
    [edges, nodes, searchInput],
  )
  const positionedNodes = useMemo(
    () => buildLayout(nodes, edges, visibleNodeIds),
    [edges, nodes, visibleNodeIds],
  )
  const visibleEdges = useMemo(
    () =>
      edges.filter(
        (edge) => visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target),
      ),
    [edges, visibleNodeIds],
  )
  const selectedNode = useMemo(
    () => nodes.find((node) => node.id === selectedNodeId) || null,
    [nodes, selectedNodeId],
  )

  useEffect(() => {
    if (selectedNodeId) return
    const firstMemory = nodes.find((node) => node.kind === 'memory')
    if (firstMemory) setSelectedNodeId(firstMemory.id)
  }, [nodes, selectedNodeId])

  if (graphQuery.isLoading) {
    return (
      <div className="flex h-full min-h-[320px] items-center justify-center px-4 text-sm text-primary-500 dark:text-neutral-400">
        Loading OpenViking graph...
      </div>
    )
  }

  if (graphQuery.isError) {
    return (
      <div className="flex h-full min-h-[320px] items-center justify-center px-4 text-sm text-rose-500 dark:text-rose-300">
        {graphQuery.error instanceof Error
          ? graphQuery.error.message
          : 'Failed to load OpenViking graph'}
      </div>
    )
  }

  if (!graph?.available) {
    return (
      <div className="mx-auto flex h-full max-w-3xl items-center justify-center px-4">
        <div className="rounded-3xl border border-primary-200 bg-primary-50 p-6 text-sm text-primary-600 shadow-sm dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300">
          OpenViking workspace not found at {graph?.accountRoot || 'unknown path'}.
        </div>
      </div>
    )
  }

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      style={{ backgroundColor: 'var(--theme-bg)', color: 'var(--theme-text)' }}
    >
      <div
        className="border-b px-3 py-3 md:px-4"
        style={{
          borderColor: 'var(--theme-border)',
          backgroundColor: 'var(--theme-bg)',
        }}
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-primary-500 dark:text-neutral-400">
              <HugeiconsIcon icon={Brain02Icon} size={16} strokeWidth={1.7} />
              OpenViking memory graph
            </div>
            <h2 className="mt-1 text-xl font-semibold text-primary-900 dark:text-neutral-100">
              Interactief Obsidian-overzicht van Hermes memory
            </h2>
            <p className="mt-1 text-sm text-primary-500 dark:text-neutral-400">
              Account {graph.account} • {graph.workspaceRoot}
            </p>
          </div>
          <div className="relative w-full lg:max-w-sm">
            <HugeiconsIcon
              icon={Search01Icon}
              size={16}
              strokeWidth={1.7}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: 'var(--theme-muted)' }}
            />
            <input
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Zoek op label, categorie, keyword of pad"
              className="w-full rounded-xl py-2 pl-9 pr-3 text-sm outline-none transition-colors focus:border-accent-500"
              style={{
                border: '1px solid var(--theme-border)',
                backgroundColor: 'var(--theme-card)',
                color: 'var(--theme-text)',
              }}
            />
          </div>
        </div>
      </div>

      <div className="grid gap-3 px-3 py-3 md:grid-cols-2 xl:grid-cols-5 xl:px-4">
        <StatCard icon={Brain02Icon} label="Memory files" value={String(graph.stats.memoryCount)} />
        <StatCard icon={UserGroupIcon} label="Users" value={String(graph.stats.userCount)} />
        <StatCard icon={DatabaseIcon} label="Agents" value={String(graph.stats.agentCount)} />
        <StatCard icon={DatabaseIcon} label="Categories" value={String(graph.stats.categoryCount)} />
        <StatCard icon={Link01Icon} label="Related links" value={String(graph.stats.relatedEdgeCount)} />
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 px-3 pb-3 md:px-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-h-0 overflow-hidden rounded-3xl border border-primary-200 bg-primary-50 shadow-sm dark:border-neutral-800 dark:bg-neutral-950">
          <GraphView
            nodes={positionedNodes}
            edges={visibleEdges}
            selectedId={selectedNodeId}
            onSelect={setSelectedNodeId}
          />
        </div>

        <aside className="flex min-h-0 flex-col rounded-3xl border border-primary-200 bg-primary-50 shadow-sm dark:border-neutral-800 dark:bg-neutral-950">
          <div className="border-b border-primary-200 px-4 py-3 dark:border-neutral-800">
            <div className="text-xs uppercase tracking-[0.18em] text-primary-500 dark:text-neutral-500">
              Node details
            </div>
            <div className="mt-1 text-lg font-semibold text-primary-900 dark:text-neutral-100">
              {selectedNode?.label || 'Selecteer een node'}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 text-sm text-primary-700 dark:text-neutral-200">
            {selectedNode ? (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <span className="rounded-full border border-primary-200 px-2 py-1 text-xs dark:border-neutral-700">
                    {selectedNode.kind}
                  </span>
                  {selectedNode.scope ? (
                    <span className="rounded-full border border-primary-200 px-2 py-1 text-xs dark:border-neutral-700">
                      {selectedNode.scope}
                    </span>
                  ) : null}
                  {selectedNode.owner ? (
                    <span className="rounded-full border border-primary-200 px-2 py-1 text-xs dark:border-neutral-700">
                      {selectedNode.owner}
                    </span>
                  ) : null}
                </div>

                {selectedNode.summary ? (
                  <div className="rounded-2xl border border-primary-200 bg-primary-100/60 px-3 py-3 text-sm dark:border-neutral-800 dark:bg-neutral-900/70">
                    {selectedNode.summary}
                  </div>
                ) : null}

                <dl className="grid gap-3 text-sm">
                  {selectedNode.uri ? (
                    <div>
                      <dt className="text-xs uppercase tracking-[0.18em] text-primary-500 dark:text-neutral-500">
                        URI
                      </dt>
                      <dd className="mt-1 break-all font-mono text-xs text-primary-800 dark:text-neutral-200">
                        {selectedNode.uri}
                      </dd>
                    </div>
                  ) : null}
                  {selectedNode.path ? (
                    <div>
                      <dt className="text-xs uppercase tracking-[0.18em] text-primary-500 dark:text-neutral-500">
                        Path
                      </dt>
                      <dd className="mt-1 break-all font-mono text-xs text-primary-800 dark:text-neutral-200">
                        {selectedNode.path}
                      </dd>
                    </div>
                  ) : null}
                  {selectedNode.modified ? (
                    <div>
                      <dt className="text-xs uppercase tracking-[0.18em] text-primary-500 dark:text-neutral-500">
                        Modified
                      </dt>
                      <dd className="mt-1">{formatDate(selectedNode.modified)}</dd>
                    </div>
                  ) : null}
                  {typeof selectedNode.size === 'number' ? (
                    <div>
                      <dt className="text-xs uppercase tracking-[0.18em] text-primary-500 dark:text-neutral-500">
                        Size
                      </dt>
                      <dd className="mt-1">{formatBytes(selectedNode.size)}</dd>
                    </div>
                  ) : null}
                </dl>

                {selectedNode.keywords?.length ? (
                  <div>
                    <div className="text-xs uppercase tracking-[0.18em] text-primary-500 dark:text-neutral-500">
                      Keywords
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {selectedNode.keywords.map((keyword) => (
                        <button
                          key={keyword}
                          type="button"
                          className={cn(
                            'rounded-full border px-2 py-1 text-xs transition-colors',
                            searchInput.trim().toLowerCase() === keyword
                              ? 'border-accent-500 bg-accent-500/10 text-accent-600'
                              : 'border-primary-200 text-primary-600 hover:border-accent-400 dark:border-neutral-700 dark:text-neutral-300',
                          )}
                          onClick={() => setSearchInput(keyword)}
                        >
                          {keyword}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {selectedNode.content ? (
                  <div>
                    <div className="mb-2 text-xs uppercase tracking-[0.18em] text-primary-500 dark:text-neutral-500">
                      Content preview
                    </div>
                    <div className="rounded-2xl border border-primary-200 bg-primary-100/60 px-3 py-3 dark:border-neutral-800 dark:bg-neutral-900/70">
                      <Markdown>{selectedNode.content}</Markdown>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="text-sm text-primary-500 dark:text-neutral-400">
                Klik op een node in de graph om de details te bekijken.
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
