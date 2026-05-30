import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

type GraphNodeKind = 'root' | 'scope' | 'owner' | 'category' | 'memory'
type GraphScope = 'user' | 'agent'

export type OpenVikingGraphNode = {
  id: string
  label: string
  kind: GraphNodeKind
  depth: number
  scope?: GraphScope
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

export type OpenVikingGraphEdge = {
  source: string
  target: string
  kind: 'contains' | 'related'
  weight?: number
  shared?: Array<string>
}

export type OpenVikingMemoryGraph = {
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
}

type MemoryDocument = {
  node: OpenVikingGraphNode
  keywords: Array<string>
}

const STOPWORDS = new Set([
  'about',
  'agent',
  'alleen',
  'also',
  'altijd',
  'and',
  'application',
  'assistant',
  'been',
  'bij',
  'build',
  'chat',
  'code',
  'config',
  'could',
  'data',
  'dat',
  'deze',
  'direct',
  'door',
  'een',
  'eens',
  'ervoor',
  'eigen',
  'en',
  'ervoor',
  'for',
  'geen',
  'gebruik',
  'gebruikers',
  'have',
  'heeft',
  'hermes',
  'hier',
  'https',
  'http',
  'hun',
  'iedere',
  'iets',
  'into',
  'jouw',
  'kan',
  'kunt',
  'maar',
  'meer',
  'met',
  'moet',
  'niet',
  'note',
  'omdat',
  'onder',
  'ook',
  'only',
  'over',
  'ready',
  'regel',
  'route',
  'scope',
  'setup',
  'that',
  'the',
  'their',
  'them',
  'then',
  'this',
  'through',
  'use',
  'used',
  'user',
  'users',
  'van',
  'via',
  'voor',
  'waar',
  'wat',
  'when',
  'with',
  'wordt',
  'work',
  'you',
  'your',
  'zich',
  'zijn',
])

function safeReadJson(filePath: string): Record<string, unknown> | null {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>
  } catch {
    return null
  }
}

function defaultWorkspaceRoot(): string {
  return path.join(os.homedir(), '.openviking', 'data')
}

export function getOpenVikingWorkspaceRoot(): string {
  const envWorkspace = process.env.OPENVIKING_WORKSPACE?.trim()
  if (envWorkspace) return path.resolve(envWorkspace)

  const configPath = path.join(os.homedir(), '.openviking', 'ov.conf')
  const config = safeReadJson(configPath)
  const storage = config?.storage
  if (storage && typeof storage === 'object' && storage !== null) {
    const workspace = (storage as Record<string, unknown>).workspace
    if (typeof workspace === 'string' && workspace.trim()) {
      return path.resolve(workspace.trim())
    }
  }

  const fallbackCandidates = [
    defaultWorkspaceRoot(),
    '/data/hermes/openviking-data',
  ]

  for (const candidate of fallbackCandidates) {
    if (fs.existsSync(candidate)) return path.resolve(candidate)
  }

  return path.resolve(fallbackCandidates[0])
}

function getOpenVikingAccount(): string {
  return process.env.OPENVIKING_ACCOUNT?.trim() || 'default'
}

function isVisibleDirectory(name: string): boolean {
  return !name.startsWith('.') && name !== 'node_modules' && name !== '.git'
}

function isMemoryMarkdownFile(name: string): boolean {
  return name.toLowerCase().endsWith('.md') && !name.startsWith('.')
}

function titleFromContent(content: string, fallback: string): string {
  const heading = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith('#'))

  if (heading) {
    const title = heading.replace(/^#+\s*/, '').trim()
    if (title) return title
  }

  return fallback.replace(/\.md$/i, '')
}

function excerptFromContent(content: string): string {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !line.startsWith('#'))
    .filter((line) => !line.startsWith('<!--'))

  if (lines.length === 0) return 'No summary available.'
  const excerpt = lines[0] || 'No summary available.'
  return excerpt.length > 220 ? `${excerpt.slice(0, 217)}...` : excerpt
}

function normalizeKeyword(raw: string): string | null {
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')

  if (!cleaned || cleaned.length < 4) return null
  if (/^\d+$/.test(cleaned)) return null
  if (STOPWORDS.has(cleaned)) return null
  return cleaned
}

function extractKeywords(content: string): Array<string> {
  const matches = content.match(/[A-Za-z0-9_-]{4,}/g) || []
  const counts = new Map<string, number>()

  for (const match of matches) {
    const keyword = normalizeKeyword(match)
    if (!keyword) continue
    counts.set(keyword, (counts.get(keyword) || 0) + 1)
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([keyword]) => keyword)
}

function addNode(
  nodes: Map<string, OpenVikingGraphNode>,
  node: OpenVikingGraphNode,
): OpenVikingGraphNode {
  const existing = nodes.get(node.id)
  if (existing) return existing
  nodes.set(node.id, node)
  return node
}

function addEdge(
  edges: Map<string, OpenVikingGraphEdge>,
  edge: OpenVikingGraphEdge,
): void {
  const key = `${edge.kind}:${edge.source}=>${edge.target}`
  if (!edges.has(key)) edges.set(key, edge)
}

function listDirSafe(dirPath: string): Array<string> {
  try {
    return fs.readdirSync(dirPath)
  } catch {
    return []
  }
}

function buildMemoryUri(
  account: string,
  scope: GraphScope,
  owner: string,
  relativePath: string,
): string {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\//, '')
  return `viking://${scope}/${account === 'default' ? owner : `${owner}`}/memories/${normalized}`
}

function walkMemoryCategory(
  args: {
    account: string
    scope: GraphScope
    owner: string
    ownerDir: string
    currentDir: string
    relativeDir: string
    parentNodeId: string
    nodes: Map<string, OpenVikingGraphNode>
    edges: Map<string, OpenVikingGraphEdge>
    documents: Array<MemoryDocument>
  },
): void {
  const entries = listDirSafe(args.currentDir)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))

  for (const entry of entries) {
    const fullPath = path.join(args.currentDir, entry)
    let stats: fs.Stats
    try {
      stats = fs.statSync(fullPath)
    } catch {
      continue
    }

    if (stats.isDirectory()) {
      if (!isVisibleDirectory(entry)) continue
      const nextRelativeDir = args.relativeDir
        ? `${args.relativeDir}/${entry}`
        : entry
      const categoryId = `category:${args.scope}:${args.owner}:${nextRelativeDir}`
      addNode(args.nodes, {
        id: categoryId,
        label: entry,
        kind: 'category',
        depth: 3,
        scope: args.scope,
        owner: args.owner,
        category: nextRelativeDir,
        path: path.relative(args.ownerDir, fullPath).replace(/\\/g, '/'),
        summary: `${entry} category`,
      })
      addEdge(args.edges, {
        source: args.parentNodeId,
        target: categoryId,
        kind: 'contains',
      })
      walkMemoryCategory({
        ...args,
        currentDir: fullPath,
        relativeDir: nextRelativeDir,
        parentNodeId: categoryId,
      })
      continue
    }

    if (!stats.isFile() || !isMemoryMarkdownFile(entry)) continue

    const relativeFilePath = args.relativeDir ? `${args.relativeDir}/${entry}` : entry
    let content = ''
    try {
      content = fs.readFileSync(fullPath, 'utf-8')
    } catch {
      continue
    }

    const title = titleFromContent(content, entry)
    const summary = excerptFromContent(content)
    const keywords = extractKeywords(content)
    const nodeId = `memory:${args.scope}:${args.owner}:${relativeFilePath}`
    const node = addNode(args.nodes, {
      id: nodeId,
      label: title,
      kind: 'memory',
      depth: 4,
      scope: args.scope,
      owner: args.owner,
      category: args.relativeDir || undefined,
      uri: buildMemoryUri(args.account, args.scope, args.owner, relativeFilePath),
      path: path.relative(args.ownerDir, fullPath).replace(/\\/g, '/'),
      summary,
      content,
      size: stats.size,
      modified: stats.mtime.toISOString(),
      keywords,
    })

    addEdge(args.edges, {
      source: args.parentNodeId,
      target: node.id,
      kind: 'contains',
    })

    args.documents.push({ node, keywords })
  }
}

function buildRelatedEdges(
  edges: Map<string, OpenVikingGraphEdge>,
  documents: Array<MemoryDocument>,
): void {
  for (let index = 0; index < documents.length; index += 1) {
    for (let inner = index + 1; inner < documents.length; inner += 1) {
      const left = documents[index]
      const right = documents[inner]
      const shared = left.keywords.filter((keyword) => right.keywords.includes(keyword))
      if (shared.length < 2) continue
      addEdge(edges, {
        source: left.node.id,
        target: right.node.id,
        kind: 'related',
        weight: shared.length,
        shared: shared.slice(0, 4),
      })
    }
  }
}

export function buildOpenVikingMemoryGraph(): OpenVikingMemoryGraph {
  const workspaceRoot = getOpenVikingWorkspaceRoot()
  const account = getOpenVikingAccount()
  const accountRoot = path.join(workspaceRoot, 'viking', account)
  const nodes = new Map<string, OpenVikingGraphNode>()
  const edges = new Map<string, OpenVikingGraphEdge>()
  const documents: Array<MemoryDocument> = []

  addNode(nodes, {
    id: 'openviking-memory-root',
    label: 'OpenViking Memory',
    kind: 'root',
    depth: 0,
    path: accountRoot,
    summary: 'Hermes memory graph sourced from the local OpenViking workspace.',
  })

  if (!fs.existsSync(accountRoot)) {
    return {
      available: false,
      workspaceRoot,
      accountRoot,
      account,
      nodes: Array.from(nodes.values()),
      edges: [],
      stats: {
        memoryCount: 0,
        userCount: 0,
        agentCount: 0,
        categoryCount: 0,
        relatedEdgeCount: 0,
      },
    }
  }

  const ownerCounts = { user: 0, agent: 0 }

  ;(['user', 'agent'] as const).forEach((scope) => {
    const scopeDir = path.join(accountRoot, scope)
    if (!fs.existsSync(scopeDir)) return

    const scopeNodeId = `scope:${scope}`
    addNode(nodes, {
      id: scopeNodeId,
      label: scope === 'user' ? 'User memories' : 'Agent memories',
      kind: 'scope',
      depth: 1,
      scope,
      path: scopeDir,
      summary:
        scope === 'user'
          ? 'Long-term memories stored per user.'
          : 'Agent-level memory files and instruction anchors.',
    })
    addEdge(edges, {
      source: 'openviking-memory-root',
      target: scopeNodeId,
      kind: 'contains',
    })

    for (const owner of listDirSafe(scopeDir).filter(isVisibleDirectory).sort()) {
      const ownerDir = path.join(scopeDir, owner)
      const memoriesDir = path.join(ownerDir, 'memories')
      if (!fs.existsSync(memoriesDir)) continue

      ownerCounts[scope] += 1
      const ownerNodeId = `owner:${scope}:${owner}`
      addNode(nodes, {
        id: ownerNodeId,
        label: owner,
        kind: 'owner',
        depth: 2,
        scope,
        owner,
        path: memoriesDir,
        summary:
          scope === 'user'
            ? `Memory namespace for ${owner}.`
            : `Memory namespace for agent ${owner}.`,
      })
      addEdge(edges, {
        source: scopeNodeId,
        target: ownerNodeId,
        kind: 'contains',
      })

      walkMemoryCategory({
        account,
        scope,
        owner,
        ownerDir,
        currentDir: memoriesDir,
        relativeDir: '',
        parentNodeId: ownerNodeId,
        nodes,
        edges,
        documents,
      })
    }
  })

  buildRelatedEdges(edges, documents)

  const graphNodes = Array.from(nodes.values())
  const graphEdges = Array.from(edges.values())

  return {
    available: true,
    workspaceRoot,
    accountRoot,
    account,
    nodes: graphNodes,
    edges: graphEdges,
    stats: {
      memoryCount: graphNodes.filter((node) => node.kind === 'memory').length,
      userCount: ownerCounts.user,
      agentCount: ownerCounts.agent,
      categoryCount: graphNodes.filter((node) => node.kind === 'category').length,
      relatedEdgeCount: graphEdges.filter((edge) => edge.kind === 'related').length,
    },
  }
}
