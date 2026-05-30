import { createFileRoute } from '@tanstack/react-router'
import { json } from '@tanstack/react-start'
import { isAuthenticated } from '../../../server/auth-middleware'
import { buildOpenVikingMemoryGraph } from '../../../server/openviking-memory-graph'

export const Route = createFileRoute('/api/memory/openviking-graph')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (!isAuthenticated(request)) {
          return json({ error: 'Unauthorized' }, { status: 401 })
        }

        try {
          return json(buildOpenVikingMemoryGraph())
        } catch (error) {
          return json(
            {
              error:
                error instanceof Error
                  ? error.message
                  : 'Failed to build OpenViking memory graph',
            },
            { status: 500 },
          )
        }
      },
    },
  },
})
