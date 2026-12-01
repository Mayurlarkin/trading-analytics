import { describe, expect, it } from 'vitest'
import { ACCOUNT } from '../test/fixtures'
import { changesFor } from './accountChanges'

const SAME = {
  label: ACCOUNT.label,
  broker: ACCOUNT.broker ?? '',
  currency: ACCOUNT.currency,
  balance: String(ACCOUNT.starting_balance),
  serverTime: ACCOUNT.server_timezone ?? '',
  isDemo: ACCOUNT.is_demo,
}

describe('changesFor', () => {
  it('has nothing to send when nothing changed', () => {
    expect(changesFor(ACCOUNT, SAME)).toEqual({})
  })

  it('sends only what changed, tidied up', () => {
    expect(changesFor(ACCOUNT, { ...SAME, label: '  Renamed  ' })).toEqual({ label: 'Renamed' })
    expect(changesFor(ACCOUNT, { ...SAME, isDemo: !ACCOUNT.is_demo })).toEqual({ is_demo: !ACCOUNT.is_demo })
    expect(changesFor(ACCOUNT, { ...SAME, serverTime: ' UTC ' })).toEqual({ server_timezone: 'UTC' })
  })

  it('treats the same number written differently as unchanged, and a different one as changed', () => {
    expect(changesFor(ACCOUNT, { ...SAME, balance: '10000' })).toEqual({})
    expect(changesFor(ACCOUNT, { ...SAME, balance: '10000.0' })).toEqual({})
    expect(changesFor(ACCOUNT, { ...SAME, balance: '12500.50' })).toEqual({ starting_balance: '12500.50' })
  })

  it('compares the currency ignoring capitals and sends it in capitals', () => {
    expect(changesFor(ACCOUNT, { ...SAME, currency: 'zar' })).toEqual({})
    expect(changesFor(ACCOUNT, { ...SAME, currency: 'usd' })).toEqual({ currency: 'USD' })
  })

  it('clears the broker with null, and sets one when there was none', () => {
    expect(changesFor(ACCOUNT, { ...SAME, broker: '  ' })).toEqual({ broker: null })
    const noBroker = { ...ACCOUNT, broker: null }
    expect(changesFor(noBroker, { ...SAME, broker: '' })).toEqual({})
    expect(changesFor(noBroker, { ...SAME, broker: 'New Broker' })).toEqual({ broker: 'New Broker' })
  })

  it('never tries to remove the server time, which the API does not allow', () => {
    expect(changesFor(ACCOUNT, { ...SAME, serverTime: '' })).toEqual({})
    expect(changesFor({ ...ACCOUNT, server_timezone: null }, { ...SAME, serverTime: '' })).toEqual({})
  })

  it('does not send an empty balance', () => {
    expect(changesFor(ACCOUNT, { ...SAME, balance: ' ' })).toEqual({})
  })
})
