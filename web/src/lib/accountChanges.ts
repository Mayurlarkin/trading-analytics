import type { Account, AccountUpdate } from '../api/types'
import { toNumber } from './format'

/** What differs between the form and the saved account (only these are sent). */
export function changesFor(
  account: Account,
  form: { label: string; broker: string; currency: string; balance: string; serverTime: string; isDemo: boolean },
): AccountUpdate {
  const changes: AccountUpdate = {}
  const label = form.label.trim()
  if (label !== account.label) changes.label = label
  const broker = form.broker.trim()
  if (broker !== (account.broker ?? '')) changes.broker = broker || null
  const currency = form.currency.trim().toUpperCase()
  if (currency !== account.currency) changes.currency = currency
  const balance = form.balance.trim()
  if (balance !== '' && toNumber(balance) !== toNumber(account.starting_balance)) {
    changes.starting_balance = balance
  }
  // The server time can be changed but not removed (the API refuses to clear it).
  const serverTime = form.serverTime.trim()
  if (serverTime !== '' && serverTime !== (account.server_timezone ?? '')) {
    changes.server_timezone = serverTime
  }
  if (form.isDemo !== account.is_demo) changes.is_demo = form.isDemo
  return changes
}
