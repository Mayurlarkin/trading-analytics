import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { niceTicks } from './scales'

export interface Bar {
  /** Unique within the chart. */
  key: string
  /** Shown in the tooltip, and under the bar unless there is a shortLabel. */
  label: string
  /** A briefer label for the axis ('Mon' for 'Monday'). */
  shortLabel?: string
  /** null = nothing to draw (for example a profit factor with no losses). */
  value: number | null
  /** An extra tooltip line, e.g. "12 trades". */
  detail?: string
}

interface Props {
  title: string
  /** What the value is called in the tooltip ("Net profit"). */
  valueLabel: string
  bars: Bar[]
  /** A CSS color, normally a theme variable such as `var(--series-1)`. */
  color: string
  height?: number
  formatValue: (value: number) => string
  formatTick: (value: number) => string
  /** A hairline across the plot, e.g. a profit factor of 1. */
  reference?: { value: number; label: string }
}

const MARGIN = { top: 12, right: 16, bottom: 30, left: 56 }
const FALLBACK_WIDTH = 720
const MAX_BAR_WIDTH = 56
const LABEL_CHAR_WIDTH = 6.5

function useWidth(ref: React.RefObject<HTMLDivElement | null>): number {
  const [width, setWidth] = useState(FALLBACK_WIDTH)
  useEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.floor(entry.contentRect.width)
      if (next > 0) setWidth(next)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return width
}

/**
 * One series as vertical bars from a zero baseline, with hairline grid, a hover and arrow-key
 * tooltip. It has no table view of its own: the page shows the same numbers in a table.
 */
export function BarChart({ title, valueLabel, bars, color, height = 260, formatValue, formatTick, reference }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const width = useWidth(frame)
  const headingId = useId()
  const [active, setActive] = useState<number | null>(null)

  const plotWidth = Math.max(width - MARGIN.left - MARGIN.right, 10)
  const plotHeight = height - MARGIN.top - MARGIN.bottom

  const layout = useMemo(() => {
    if (bars.length === 0) return null
    const values = bars.flatMap((b) => (b.value === null ? [] : [b.value]))
    values.push(0)
    if (reference) values.push(reference.value)
    const yTicks = niceTicks(Math.min(...values), Math.max(...values), 5)
    const low = yTicks[0]
    const high = yTicks[yTicks.length - 1]
    const y = (v: number) => MARGIN.top + (1 - (v - low) / (high - low)) * plotHeight
    const band = plotWidth / bars.length
    const barWidth = Math.min(Math.max(band - 4, 2), MAX_BAR_WIDTH)
    const centre = (i: number) => MARGIN.left + band * (i + 0.5)
    // Show every n-th label so that neighbours never touch.
    const longest = Math.max(...bars.map((b) => (b.shortLabel ?? b.label).length))
    const labelWidth = longest * LABEL_CHAR_WIDTH + 10
    const every = Math.max(1, Math.ceil(labelWidth / band))
    return { yTicks, y, band, barWidth, centre, every }
  }, [bars, reference, plotWidth, plotHeight])

  if (layout === null) return null
  const { yTicks, y, band, barWidth, centre, every } = layout
  const current = active === null ? null : bars[active]
  const tooltipOnLeft = active !== null && centre(active) > width * 0.6

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const lastIndex = bars.length - 1
    const move: Record<string, (i: number | null) => number> = {
      ArrowRight: (i) => Math.min((i ?? -1) + 1, lastIndex),
      ArrowLeft: (i) => Math.max((i ?? lastIndex + 1) - 1, 0),
      Home: () => 0,
      End: () => lastIndex,
    }
    const next = move[event.key]
    if (next) {
      event.preventDefault()
      setActive(next(active))
    } else if (event.key === 'Escape') {
      setActive(null)
    }
  }

  return (
    <figure className="chart" aria-labelledby={headingId}>
      <figcaption className="chart-head">
        <h3 id={headingId}>{title}</h3>
      </figcaption>
      <div
        ref={frame}
        className="chart-frame"
        tabIndex={0}
        role="group"
        aria-label={`${title}. Use the left and right arrow keys to read values.`}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
      >
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${title}: ${bars.length} bars`}>
          {yTicks.map((tick) => (
            <g key={tick}>
              <line className="grid" x1={MARGIN.left} x2={MARGIN.left + plotWidth} y1={y(tick)} y2={y(tick)} />
              <text className="tick" x={MARGIN.left - 8} y={y(tick)} textAnchor="end" dominantBaseline="middle">
                {formatTick(tick)}
              </text>
            </g>
          ))}
          <line className="axis" x1={MARGIN.left} x2={MARGIN.left + plotWidth} y1={y(0)} y2={y(0)} />
          {reference && (
            <line
              className="reference"
              strokeDasharray="4 3"
              x1={MARGIN.left}
              x2={MARGIN.left + plotWidth}
              y1={y(reference.value)}
              y2={y(reference.value)}
            />
          )}

          {bars.map((bar, i) => {
            const showLabel = i % every === 0
            return (
              <g key={bar.key}>
                {bar.value !== null && (
                  <rect
                    data-testid="bar"
                    x={centre(i) - barWidth / 2}
                    y={Math.min(y(bar.value), y(0))}
                    width={barWidth}
                    height={Math.max(Math.abs(y(bar.value) - y(0)), 1)}
                    rx={2}
                    fill={color}
                    opacity={active === null || active === i ? 1 : 0.55}
                  />
                )}
                {showLabel && (
                  <text className="tick" x={centre(i)} y={height - 10} textAnchor="middle">
                    {bar.shortLabel ?? bar.label}
                  </text>
                )}
                {/* A column the full height of the plot, so thin and tiny bars are easy to hit. */}
                <rect
                  data-testid="bar-hit"
                  x={MARGIN.left + band * i}
                  y={MARGIN.top}
                  width={band}
                  height={plotHeight}
                  fill="transparent"
                  onPointerMove={() => setActive(i)}
                  onPointerDown={() => setActive(i)}
                  onPointerLeave={() => setActive(null)}
                />
              </g>
            )
          })}
        </svg>

        {current && active !== null && (
          <div
            className="tooltip"
            role="status"
            style={{
              top: MARGIN.top,
              [tooltipOnLeft ? 'right' : 'left']: tooltipOnLeft ? width - centre(active) + barWidth / 2 + 8 : centre(active) + barWidth / 2 + 8,
            }}
          >
            <div className="tooltip-time">{current.label}</div>
            <div className="tooltip-row">
              <span className="key" style={{ background: color }} aria-hidden="true" />
              <strong>{current.value === null ? '—' : formatValue(current.value)}</strong>
              <span className="muted">{valueLabel}</span>
            </div>
            {current.detail && <div className="muted small">{current.detail}</div>}
          </div>
        )}
      </div>
      {reference && <p className="muted small chart-note">Dashed line: {reference.label}</p>}
    </figure>
  )
}
