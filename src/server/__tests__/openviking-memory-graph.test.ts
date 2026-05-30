import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  existsSync,
  readFileSync,
  statSync,
  readdirSync,
} = vi.hoisted(() => ({
  existsSync: vi.fn(),
  readFileSync: vi.fn(),
  statSync: vi.fn(),
  readdirSync: vi.fn(),
}))

vi.mock('node:fs', () => ({
  default: { existsSync, readFileSync, statSync, readdirSync },
  existsSync,
  readFileSync,
  statSync,
  readdirSync,
}))

const { homedir } = vi.hoisted(() => ({
  homedir: vi.fn().mockReturnValue('/home/testuser'),
}))

vi.mock('node:os', () => ({
  default: { homedir },
  homedir,
}))

beforeEach(() => {
  vi.clearAllMocks()
  delete process.env.OPENVIKING_WORKSPACE
  delete process.env.OPENVIKING_ACCOUNT
  existsSync.mockImplementation((target: string) =>
    new Set([
      '/data/openviking',
      '/data/openviking/viking/default',
      '/data/openviking/viking/default/user',
      '/data/openviking/viking/default/user/dennis',
      '/data/openviking/viking/default/user/dennis/memories',
      '/data/openviking/viking/default/user/dennis/memories/preferences',
      '/data/openviking/viking/default/user/dennis/memories/patterns',
      '/data/openviking/viking/default/agent',
      '/data/openviking/viking/default/agent/hermes',
      '/data/openviking/viking/default/agent/hermes/memories',
    ]).has(target),
  )
  readFileSync.mockImplementation((target: string) => {
    if (target === '/home/testuser/.openviking/ov.conf') {
      return JSON.stringify({ storage: { workspace: '/data/openviking' } })
    }
    if (
      target ===
      '/data/openviking/viking/default/user/dennis/memories/preferences/pref.md'
    ) {
      return '# Coding preference\nUse Codex CLI for feature work in ALM and Hermes apps.'
    }
    if (
      target ===
      '/data/openviking/viking/default/user/dennis/memories/patterns/pattern.md'
    ) {
      return 'Codex CLI is the preferred path for larger Hermes feature work.'
    }
    if (
      target === '/data/openviking/viking/default/agent/hermes/memories/soul.md'
    ) {
      return '# Soul\nBe helpful, concise, and resourceful.'
    }
    throw new Error(`unexpected read: ${target}`)
  })
  statSync.mockImplementation((target: string) => ({
    isFile: () => target.endsWith('.md'),
    isDirectory: () => !target.endsWith('.md'),
    size: 128,
    mtime: new Date('2026-05-30T10:00:00Z'),
  }))
  readdirSync.mockImplementation((target: string) => {
    switch (target) {
      case '/data/openviking/viking/default/user':
        return ['dennis']
      case '/data/openviking/viking/default/user/dennis/memories':
        return ['patterns', 'preferences']
      case '/data/openviking/viking/default/user/dennis/memories/preferences':
        return ['pref.md']
      case '/data/openviking/viking/default/user/dennis/memories/patterns':
        return ['pattern.md']
      case '/data/openviking/viking/default/agent':
        return ['hermes']
      case '/data/openviking/viking/default/agent/hermes/memories':
        return ['soul.md']
      default:
        return []
    }
  })
})

async function loadMod() {
  vi.resetModules()
  return import('../openviking-memory-graph')
}

describe('openviking-memory-graph', () => {
  it('resolves workspace root from ov.conf when env override is absent', async () => {
    const mod = await loadMod()
    expect(mod.getOpenVikingWorkspaceRoot()).toBe(path.resolve('/data/openviking'))
  })

  it('builds a hierarchical graph with related memory edges', async () => {
    const mod = await loadMod()
    const graph = mod.buildOpenVikingMemoryGraph()

    expect(graph.available).toBe(true)
    expect(graph.stats.memoryCount).toBe(3)
    expect(graph.stats.userCount).toBe(1)
    expect(graph.stats.agentCount).toBe(1)
    expect(graph.nodes.some((node) => node.id === 'scope:user')).toBe(true)
    expect(
      graph.nodes.some(
        (node) =>
          node.id === 'memory:user:dennis:preferences/pref.md' &&
          node.label === 'Coding preference',
      ),
    ).toBe(true)
    expect(
      graph.edges.some(
        (edge) =>
          edge.kind === 'contains' &&
          edge.source === 'owner:user:dennis' &&
          edge.target === 'category:user:dennis:preferences',
      ),
    ).toBe(true)
    expect(
      graph.edges.some(
        (edge) =>
          edge.kind === 'related' &&
          edge.source === 'memory:user:dennis:patterns/pattern.md' &&
          edge.target === 'memory:user:dennis:preferences/pref.md',
      ),
    ).toBe(true)
  })
})
