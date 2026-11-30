import { describe, expect, it } from 'vitest'
import { periodParams, periodQuery, queryString } from './period'

describe('periodQuery', () => {
  it('asks for everything when the period is all time', () => {
    expect(periodQuery('all')).toBe('')
  })

  it('starts at the beginning of a UTC day, so repeated requests are identical', () => {
    const morning = new Date('2026-06-15T01:02:03Z')
    const evening = new Date('2026-06-15T23:59:59Z')
    expect(periodQuery('30', morning)).toBe(periodQuery('30', evening))
    expect(decodeURIComponent(periodQuery('30', morning))).toBe('?closed_from=2026-05-16T00:00:00.000Z')
  })

  it('counts back the right number of days', () => {
    const now = new Date('2026-06-15T12:00:00Z')
    expect(decodeURIComponent(periodQuery('90', now))).toBe('?closed_from=2026-03-17T00:00:00.000Z')
    expect(decodeURIComponent(periodQuery('365', now))).toBe('?closed_from=2025-06-15T00:00:00.000Z')
  })
})

describe('queryString', () => {
  it('builds a query, leaving out what is undefined, and is empty when nothing is left', () => {
    expect(queryString({ a: 1, b: 'x y', c: undefined })).toBe('?a=1&b=x+y')
    expect(queryString({ a: undefined })).toBe('')
    expect(queryString({})).toBe('')
  })

  it('keeps zero and escapes characters that mean something in an address', () => {
    expect(queryString({ offset: 0 })).toBe('?offset=0')
    expect(queryString({ tz: 'America/New_York', q: 'a&b' })).toBe('?tz=America%2FNew_York&q=a%26b')
  })
})

describe('periodParams', () => {
  it('has nothing to say for all time, and a UTC-midnight start otherwise', () => {
    const now = new Date('2026-03-10T15:30:00Z')
    expect(periodParams('all', now)).toEqual({})
    expect(periodParams('30', now)).toEqual({ closed_from: '2026-02-08T00:00:00.000Z' })
    expect(periodQuery('30', now)).toBe('?closed_from=2026-02-08T00%3A00%3A00.000Z')
  })
})
