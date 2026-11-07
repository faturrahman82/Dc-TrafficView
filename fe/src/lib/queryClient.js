import { QueryClient } from '@tanstack/react-query'

export function shouldRetryQuery(failureCount, error) {
  if (error?.status === 401 || error?.status === 403) return false
  return failureCount < 2
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      gcTime: 5 * 60_000,
      retry: shouldRetryQuery,
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
    },
    mutations: { retry: false },
  },
})

export const queryKeys = {
  overview: ['overview'],
  thresholds: ['settings', 'thresholds'],
  statusThresholds: ['settings', 'status-thresholds'],
  auditLog: ['audit-log', 100],
  racks: ['racks'],
  events: ['events', 100],
  proxmox: ['proxmox', 'overview'],
  history: (sourceId, range) => ['source-history', sourceId, range],
  reportHistory: (sourceId, from, to) => ['report-history', sourceId, from, to],
}
