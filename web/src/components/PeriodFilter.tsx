import { PERIODS, type PeriodKey } from '../lib/period'
import { ChipGroup } from './ChipGroup'

interface Props {
  value: PeriodKey
  onChange: (key: PeriodKey) => void
}

export function PeriodFilter({ value, onChange }: Props) {
  const options = PERIODS.map(({ key, label }) => ({ value: key, label }))
  return <ChipGroup label="Period" options={options} value={value} onChange={onChange} />
}
