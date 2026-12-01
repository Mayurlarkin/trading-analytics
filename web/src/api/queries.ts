import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../auth/useAuth'
import { request as send } from './http'
import { periodParams, periodQuery, queryString, type PeriodKey } from '../lib/period'
import type {
  Account,
  AccountCreate,
  AccountUpdate,
  ApiKey,
  AuthOptions,
  ApiKeyCreated,
  Breakdown,
  BreakdownBy,
  Direction,
  EquityCurve,
  ImportResult,
  ResultFilter,
  Summary,
  TradeSort,
  TradesPage,
  User,
} from './types'

export function useMe() {
  const { request, token } = useAuth()
  return useQuery({
    queryKey: ['me'],
    queryFn: () => request<User>('/auth/me'),
    enabled: token !== null,
    staleTime: Infinity,
  })
}

/** What the login page may offer. Needs no login; a failure just means "nothing extra". */
export function useAuthOptions() {
  return useQuery({
    queryKey: ['auth-options'],
    queryFn: () => send<AuthOptions>('/auth/options'),
    retry: false,
    staleTime: 60_000,
  })
}

/** True when the signed-in person may look but not change anything (the public demo). */
export function useReadOnly(): boolean {
  return useMe().data?.read_only === true
}

export function useAccounts() {
  const { request, token } = useAuth()
  return useQuery({
    queryKey: ['accounts'],
    queryFn: () => request<Account[]>('/accounts'),
    enabled: token !== null,
  })
}

export function useAccount(id: number) {
  const { request, token } = useAuth()
  return useQuery({
    queryKey: ['accounts', id],
    queryFn: () => request<Account>(`/accounts/${id}`),
    enabled: token !== null && Number.isInteger(id),
  })
}

// While a new period loads, keep showing the previous figures (dimmed by the page)
// instead of blanking the screen.
export function useSummary(id: number, period: PeriodKey) {
  const { request, token } = useAuth()
  const query = periodQuery(period)
  return useQuery({
    queryKey: ['accounts', id, 'summary', query],
    queryFn: () => request<Summary>(`/accounts/${id}/summary${query}`),
    enabled: token !== null && Number.isInteger(id),
    placeholderData: keepPreviousData,
  })
}

export function useEquityCurve(id: number, period: PeriodKey) {
  const { request, token } = useAuth()
  const query = periodQuery(period)
  return useQuery({
    queryKey: ['accounts', id, 'equity-curve', query],
    queryFn: () => request<EquityCurve>(`/accounts/${id}/equity-curve${query}`),
    enabled: token !== null && Number.isInteger(id),
    placeholderData: keepPreviousData,
  })
}

export function useCreateAccount() {
  const { request } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: AccountCreate) =>
      request<Account>('/accounts', { method: 'POST', json: payload }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['accounts'] }),
  })
}

export function useBreakdown(id: number, by: BreakdownBy, period: PeriodKey, timezone: string) {
  const { request, token } = useAuth()
  // The clock only matters for the groupings that depend on the time of day.
  const query = queryString({ by, ...periodParams(period), tz: by === 'instrument' ? undefined : timezone })
  return useQuery({
    queryKey: ['accounts', id, 'breakdown', query],
    queryFn: () => request<Breakdown>(`/accounts/${id}/breakdown${query}`),
    enabled: token !== null && Number.isInteger(id),
    placeholderData: keepPreviousData,
  })
}

export interface TradesQuery {
  period: PeriodKey
  symbol?: string
  direction?: Direction
  result?: ResultFilter
  sort: TradeSort
  order: 'asc' | 'desc'
  limit: number
  offset: number
}

export function useTrades(id: number, q: TradesQuery) {
  const { request, token } = useAuth()
  const query = queryString({
    ...periodParams(q.period),
    symbol: q.symbol,
    direction: q.direction,
    result: q.result,
    sort: q.sort,
    order: q.order,
    limit: q.limit,
    offset: q.offset,
  })
  return useQuery({
    queryKey: ['accounts', id, 'trades', query],
    queryFn: () => request<TradesPage>(`/accounts/${id}/trades${query}`),
    enabled: token !== null && Number.isInteger(id),
    placeholderData: keepPreviousData,
  })
}

export function useUpdateAccount(id: number) {
  const { request } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (changes: AccountUpdate) =>
      request<Account>(`/accounts/${id}`, { method: 'PATCH', json: changes }),
    // A new starting balance or currency changes every figure, so everything is fetched again.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['accounts'] }),
  })
}

export function useApiKeys(id: number) {
  const { request, token } = useAuth()
  return useQuery({
    queryKey: ['accounts', id, 'api-keys'],
    queryFn: () => request<ApiKey[]>(`/accounts/${id}/api-keys`),
    enabled: token !== null && Number.isInteger(id),
  })
}

export function useCreateApiKey(id: number) {
  const { request } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (label: string | null) =>
      request<ApiKeyCreated>(`/accounts/${id}/api-keys`, { method: 'POST', json: { label } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['accounts', id, 'api-keys'] }),
  })
}

export function useRevokeApiKey(id: number) {
  const { request } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (keyId: number) =>
      request<void>(`/accounts/${id}/api-keys/${keyId}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['accounts', id, 'api-keys'] }),
  })
}

export interface ImportRequest {
  file: File
  /** Empty = use the account's stored rule. */
  serverTime: string
  /** true: only check the file and count; nothing is saved. */
  dryRun: boolean
}

export function useImportReport(id: number) {
  const { request } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ file, serverTime, dryRun }: ImportRequest) => {
      const upload = new FormData()
      upload.append('file', file)
      const query = queryString({ server_time: serverTime.trim() || undefined, dry_run: dryRun })
      return request<ImportResult>(`/accounts/${id}/import/mt5-report${query}`, {
        method: 'POST',
        upload,
      })
    },
    // A real import changes the trade count and every figure; a check changes nothing.
    onSuccess: (result) => {
      if (!result.dry_run) return queryClient.invalidateQueries({ queryKey: ['accounts'] })
    },
  })
}
