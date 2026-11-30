import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { io } from 'socket.io-client'
import { api, jsonBody } from '../lib/api'
import { queryKeys } from '../lib/queryClient'
import { DEFAULT_STATUS_THRESHOLDS, effectiveFreshMs } from '../lib/monitoring'

const MonitorCtx = createContext(null)
const EMPTY_THRESHOLDS = { cpu: { warn: 80, crit: 90 }, ram: { warn: 80, crit: 90 }, disk: { warn: 80, crit: 90 } }

function liveStatus(source, now, { freshMs, staleMs }) {
  if (!source.lastReceivedAt) return 'menunggu'
  const age = Math.max(0, now - Date.parse(source.lastReceivedAt))
  if (age <= effectiveFreshMs(source.provider, { freshMs, staleMs })) return source.runtimeState === 'stopped' ? 'berhenti' : source.runtimeState === 'offline' ? 'offline' : 'terbaru'
  if (age <= staleMs) return 'kedaluwarsa'
  return 'terputus'
}

async function patchQuery(queryClient, queryKey, update) {
  const wasFetching = queryClient.getQueryState(queryKey)?.fetchStatus === 'fetching'
  await queryClient.cancelQueries({ queryKey })
  queryClient.setQueryData(queryKey, update)
  if (wasFetching) queryClient.invalidateQueries({ queryKey, refetchType: 'active' })
}

export function MonitorProvider({ children }) {
  const queryClient = useQueryClient()
  const [tick, setTick] = useState(Date.now())
  const [socketConnected, setSocketConnected] = useState(false)
  const [socketError, setSocketError] = useState('')

  const overviewQuery = useQuery({ queryKey: queryKeys.overview, queryFn: ({ signal }) => api('/api/overview', { signal }) })
  const thresholdsQuery = useQuery({ queryKey: queryKeys.thresholds, queryFn: ({ signal }) => api('/api/settings/thresholds', { signal }) })
  const racksQuery = useQuery({ queryKey: queryKeys.racks, queryFn: ({ signal }) => api('/api/racks', { signal }) })
  const eventsQuery = useQuery({ queryKey: queryKeys.events, queryFn: ({ signal }) => api('/api/events?limit=100', { signal }) })

  const statusThresholdsQuery = useQuery({ queryKey: queryKeys.statusThresholds, queryFn: ({ signal }) => api('/api/settings/status-thresholds', { signal }) })
  const saveStatusThresholds = useMutation({
    mutationFn: (statusThresholds) => api('/api/settings/status-thresholds', { method: 'PUT', body: jsonBody({ statusThresholds }) }),
    onSuccess: ({ statusThresholds }) => queryClient.setQueryData(queryKeys.statusThresholds, { statusThresholds }),
  })
  const registerSource = useMutation({
    mutationFn: (source) => api('/api/sources', { method: 'POST', body: jsonBody(source) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.overview })
      queryClient.invalidateQueries({ queryKey: queryKeys.racks })
    },
  })
  const saveThresholds = useMutation({
    mutationFn: (thresholds) => api('/api/settings/thresholds', { method: 'PUT', body: jsonBody({ thresholds }) }),
    onSuccess: ({ thresholds }) => queryClient.setQueryData(queryKeys.thresholds, { thresholds }),
  })
  const saveRack = useMutation({
    mutationFn: ({ sourceId, metadata }) => api(`/api/racks/${encodeURIComponent(sourceId)}`, { method: 'PUT', body: jsonBody(metadata) }),
    onSuccess: (updated, { sourceId }) => queryClient.setQueryData(queryKeys.racks, (current) => ({
      racks: (current?.racks || []).map((rack) => rack.sourceId === sourceId ? { ...rack, ...updated } : rack),
    })),
  })

  useEffect(() => {
    const socket = io({ path: '/socket.io', withCredentials: true, reconnection: true })
    socket.on('connect', () => {
      setSocketConnected(true)
      setSocketError('')
      queryClient.invalidateQueries({ queryKey: queryKeys.overview })
      queryClient.invalidateQueries({ queryKey: queryKeys.thresholds })
      queryClient.invalidateQueries({ queryKey: queryKeys.racks })
      queryClient.invalidateQueries({ queryKey: queryKeys.events })
    })
    socket.on('disconnect', () => setSocketConnected(false))
    socket.on('connect_error', (error) => {
      setSocketConnected(false)
      if (error.message === 'unauthorized') setSocketError('Sesi berakhir. Silakan masuk kembali.')
    })
    socket.on('metrics:update', (updated) => {
      patchQuery(queryClient, queryKeys.overview, (current) => {
        const sources = current?.sources || []
        return {
          ...(current || { alerts: [] }),
          sources: sources.some((item) => item.id === updated.id)
            ? sources.map((item) => item.id === updated.id ? updated : item)
            : [...sources, updated],
        }
      })
    })
    socket.on('alert:update', (updated) => {
      patchQuery(queryClient, queryKeys.overview, (current) => {
        if (!current) return current
        const alerts = current.alerts || []
        return { ...current, alerts: updated.state === 'resolved'
          ? alerts.filter((item) => item.id !== updated.id)
          : [updated, ...alerts.filter((item) => item.id !== updated.id)] }
      })
    })
    socket.on('event:new', (event) => {
      patchQuery(queryClient, queryKeys.events, (current) => ({
        events: [event, ...(current?.events || []).filter((item) => item.id !== event.id)].slice(0, 100),
      }))
    })
    socket.on('security:update', (update) => {
      patchQuery(queryClient, queryKeys.racks, (current) => ({
        racks: (current?.racks || []).map((rack) => rack.sourceId === update.sourceId
          ? { ...rack, security: { checkedAt: update.checkedAt, checks: update.checks } }
          : rack),
      }))
    })
    socket.on('source:status', (status) => {
      patchQuery(queryClient, queryKeys.overview, (current) => current ? ({
        ...current,
        sources: (current.sources || []).map((item) => item.id === status.id
          ? { ...item, ...status }
          : item),
      }) : current)
    })

    const clock = setInterval(() => setTick(Date.now()), 1000)
    return () => { clearInterval(clock); socket.disconnect() }
  }, [queryClient])

  const sources = overviewQuery.data?.sources || []
  const statusThresholds = statusThresholdsQuery.data?.statusThresholds || DEFAULT_STATUS_THRESHOLDS
  const currentSources = useMemo(() => sources.map((source) => ({ ...source, status: liveStatus(source, tick, statusThresholds) })), [sources, tick, statusThresholds])
  const thresholds = thresholdsQuery.data?.thresholds || EMPTY_THRESHOLDS
  const level = (metric, value) => {
    if (value == null) return 'normal'
    const threshold = thresholds[metric]
    if (!threshold) return 'normal'
    return value >= threshold.crit ? 'crit' : value >= threshold.warn ? 'warn' : 'normal'
  }
  const loading = overviewQuery.isPending || thresholdsQuery.isPending || racksQuery.isPending || eventsQuery.isPending
  const error = socketError || [overviewQuery, thresholdsQuery, racksQuery, eventsQuery].find((query) => query.error)?.error?.message || ''

  const value = useMemo(() => ({
    sources: currentSources,
    racks: racksQuery.data?.racks || [],
    updateRack: (sourceId, metadata) => saveRack.mutateAsync({ sourceId, metadata }),
    thresholds,
    updateThresholds: (next) => saveThresholds.mutateAsync(next),
    statusThresholds,
    updateStatusThresholds: (next) => saveStatusThresholds.mutateAsync(next),
    registerSource: (source) => registerSource.mutateAsync(source),
    level,
    alerts: overviewQuery.data?.alerts || [],
    events: eventsQuery.data?.events || [],
    loading,
    error,
    socketConnected,
  }), [currentSources, racksQuery.data, saveRack.mutateAsync, thresholds, saveThresholds.mutateAsync, statusThresholds, saveStatusThresholds.mutateAsync, registerSource.mutateAsync,overviewQuery.data, eventsQuery.data, loading, error, socketConnected])
  return <MonitorCtx.Provider value={value}>{children}</MonitorCtx.Provider>
}

export const useMonitor = () => useContext(MonitorCtx)
