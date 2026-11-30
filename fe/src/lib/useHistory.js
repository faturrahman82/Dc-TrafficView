import { useMemo } from 'react'
import { useQueries } from '@tanstack/react-query'
import { api } from './api'
import { RANGES } from './monitoring'
import { queryKeys, shouldRetryQuery } from './queryClient'

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000

async function fetchSourceHistory(sourceId, range, signal) {
  const duration = RANGES.find((item) => item.value === range)?.ms ?? RANGES[1].ms
  const to = Date.now()
  const from = to - duration + (duration >= THIRTY_DAYS_MS ? 10_000 : 0)
  const url = '/api/sources/' + encodeURIComponent(sourceId) + '/history?from=' + encodeURIComponent(new Date(from).toISOString()) + '&to=' + encodeURIComponent(new Date(to).toISOString())
  const result = await api(url, { signal })
  return result.rows
}

export function useHistory(sources, range, { paused = false } = {}) {
  const queries = useQueries({ queries: sources.map((source) => ({
    queryKey: queryKeys.history(source.id, range),
    queryFn: ({ signal }) => fetchSourceHistory(source.id, range, signal),
    staleTime: 2_000,
    refetchInterval: paused ? false : 5_000,
    refetchOnWindowFocus: !paused,
    retry: shouldRetryQuery,
  })) })

  const history = useMemo(() => Object.fromEntries(sources.map((source, index) => [source.id, queries[index]?.data || []])), [sources, queries])
  const loading = queries.some((query) => query.isPending)
  const error = queries.find((query) => query.error)?.error?.message || ''
  return { history, loading, error }
}
