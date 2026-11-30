import { useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PERIODS, type PeriodKey } from './period'

/** The chosen period, kept in the address (?period=90) so it survives switching tabs. */
export function usePeriod(): [PeriodKey, (key: PeriodKey) => void] {
  const [params, setParams] = useSearchParams()
  const raw = params.get('period')
  const period = PERIODS.find((p) => p.key === raw)?.key ?? 'all'

  const setPeriod = useCallback(
    (key: PeriodKey) =>
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous)
          if (key === 'all') next.delete('period')
          else next.set('period', key)
          return next
        },
        { replace: true },
      ),
    [setParams],
  )
  return [period, setPeriod]
}
