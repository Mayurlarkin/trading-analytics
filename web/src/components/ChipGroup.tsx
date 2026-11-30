interface Option<T extends string> {
  value: T
  label: string
}

interface Props<T extends string> {
  /** What the group chooses between, for screen readers ("Period", "Measure"). */
  label: string
  options: readonly Option<T>[]
  value: T
  onChange: (value: T) => void
}

/** A row of mutually exclusive choices (a radio group drawn as pills). */
export function ChipGroup<T extends string>({ label, options, value, onChange }: Props<T>) {
  return (
    <div className="filters" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          className={`chip${value === option.value ? ' is-selected' : ''}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
