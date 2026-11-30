import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BarChart, type Bar } from './BarChart'

const BARS: Bar[] = [
  { key: 'a', label: 'Alpha', value: 100, detail: '3 trades' },
  { key: 'b', label: 'Beta', value: -50, detail: '1 trade' },
  { key: 'c', label: 'Gamma', value: null, detail: '0 trades' },
  { key: 'd', label: 'Delta', value: 200 },
]

function chart(bars = BARS, extra: Partial<React.ComponentProps<typeof BarChart>> = {}) {
  return render(
    <BarChart
      title="Net profit by thing"
      valueLabel="Net profit"
      color="var(--series-1)"
      bars={bars}
      formatValue={(v) => `${v.toFixed(2)} USD`}
      formatTick={(v) => String(v)}
      {...extra}
    />,
  )
}

const num = (element: Element, name: string) => Number(element.getAttribute(name))

describe('BarChart', () => {
  it('draws one bar for each value and none for a missing one', () => {
    chart()
    expect(screen.getAllByTestId('bar')).toHaveLength(3)
    expect(screen.getByRole('img', { name: 'Net profit by thing: 4 bars' })).toBeInTheDocument()
  })

  it('stands positive bars on the zero line and hangs negative ones below it', () => {
    chart()
    const [up, down, tall] = screen.getAllByTestId('bar')
    const zero = num(up, 'y') + num(up, 'height') // the bottom of an upward bar is the baseline
    expect(num(down, 'y')).toBeCloseTo(zero, 1) // a downward bar starts at the baseline
    expect(num(down, 'height')).toBeGreaterThan(0)
    expect(num(tall, 'height')).toBeGreaterThan(num(up, 'height')) // 200 is taller than 100
    expect(num(tall, 'height')).toBeCloseTo(num(up, 'height') * 2, 0)
    expect(num(tall, 'y') + num(tall, 'height')).toBeCloseTo(zero, 1)
  })

  it('starts the bars at zero even when every value is large and positive', () => {
    chart([{ key: 'a', label: 'A', value: 100 }, { key: 'b', label: 'B', value: 200 }])
    const [a, b] = screen.getAllByTestId('bar')
    expect(num(b, 'height')).toBeCloseTo(num(a, 'height') * 2, 0) // 200 is twice 100, not "a bit more"
    expect(screen.getByText('0')).toBeInTheDocument() // the axis reaches zero
  })

  it('keeps the reference line inside the chart even when it is beyond every bar', () => {
    const { container } = chart([{ key: 'a', label: 'A', value: 5 }, { key: 'b', label: 'B', value: 8 }], {
      reference: { value: 40, label: 'far away' },
    })
    const line = container.querySelector('line.reference')!
    expect(num(line, 'y1')).toBeGreaterThanOrEqual(0)
    expect(num(line, 'y1')).toBeLessThanOrEqual(260)
    const [a] = screen.getAllByTestId('bar')
    expect(num(a, 'y')).toBeGreaterThan(num(line, 'y1')) // the bar sits below the line
  })

  it('keeps a bar visible when the value is zero', () => {
    chart([{ key: 'z', label: 'Zero', value: 0 }, { key: 'o', label: 'One', value: 10 }])
    expect(num(screen.getAllByTestId('bar')[0], 'height')).toBeGreaterThan(0)
  })

  it('draws nothing for no bars', () => {
    const { container } = chart([])
    expect(container.querySelector('svg')).toBeNull()
  })

  it('shows the value, label and detail when pointing at a column, even beside a tiny bar', () => {
    chart()
    fireEvent.pointerMove(screen.getAllByTestId('bar-hit')[1])
    const tip = screen.getByRole('status')
    expect(within(tip).getByText('-50.00 USD')).toBeInTheDocument()
    expect(tip).toHaveTextContent('Beta')
    expect(tip).toHaveTextContent('1 trade')
    fireEvent.pointerLeave(screen.getAllByTestId('bar-hit')[1])
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('says there is no value for a column without one', () => {
    chart()
    fireEvent.pointerMove(screen.getAllByTestId('bar-hit')[2])
    expect(screen.getByRole('status')).toHaveTextContent('—')
  })

  it('reads columns with the arrow keys, Home and End, and closes with Escape', () => {
    chart()
    const frame = screen.getByRole('group', { name: /arrow keys/i })
    fireEvent.keyDown(frame, { key: 'ArrowRight' })
    expect(screen.getByRole('status')).toHaveTextContent('Alpha')
    fireEvent.keyDown(frame, { key: 'ArrowRight' })
    expect(screen.getByRole('status')).toHaveTextContent('Beta')
    fireEvent.keyDown(frame, { key: 'End' })
    expect(screen.getByRole('status')).toHaveTextContent('Delta')
    fireEvent.keyDown(frame, { key: 'ArrowRight' })
    expect(screen.getByRole('status')).toHaveTextContent('Delta') // stops at the last one
    fireEvent.keyDown(frame, { key: 'Home' })
    expect(screen.getByRole('status')).toHaveTextContent('Alpha')
    fireEvent.keyDown(frame, { key: 'Escape' })
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('starts from the last column when going left first', () => {
    chart()
    fireEvent.keyDown(screen.getByRole('group', { name: /arrow keys/i }), { key: 'ArrowLeft' })
    expect(screen.getByRole('status')).toHaveTextContent('Delta')
  })

  it('shows every label when there is room, and thins them out when there is not', () => {
    const { container, unmount } = chart()
    expect(container.querySelectorAll('text.tick').length).toBeGreaterThanOrEqual(4)
    expect(screen.getByText('Gamma')).toBeInTheDocument()
    unmount()

    const hours: Bar[] = Array.from({ length: 24 }, (_, i) => ({
      key: String(i),
      label: `${String(i).padStart(2, '0')}:00`,
      value: i,
    }))
    chart(hours)
    // 24 labels of five characters do not fit in 720px, so only some are drawn.
    const drawn = hours.filter((h) => screen.queryByText(h.label) !== null)
    expect(drawn.length).toBeLessThan(24)
    expect(drawn.length).toBeGreaterThan(5)
    expect(screen.getByText('00:00')).toBeInTheDocument()
  })

  it('prefers the short label on the axis but names the full one in the tooltip', () => {
    chart([{ key: 'mon', label: 'Monday', shortLabel: 'Mon', value: 5 }])
    expect(screen.getByText('Mon')).toBeInTheDocument()
    expect(screen.queryByText('Monday')).toBeNull()
    fireEvent.pointerMove(screen.getByTestId('bar-hit'))
    expect(screen.getByRole('status')).toHaveTextContent('Monday')
  })

  it('draws a reference line and explains it', () => {
    const { container } = chart(BARS, { reference: { value: 1, label: 'profit factor 1.00' } })
    expect(container.querySelector('line.reference')).not.toBeNull()
    expect(screen.getByText(/Dashed line: profit factor 1.00/)).toBeInTheDocument()
  })

  it('has no reference line unless asked for one', () => {
    const { container } = chart()
    expect(container.querySelector('line.reference')).toBeNull()
  })
})
