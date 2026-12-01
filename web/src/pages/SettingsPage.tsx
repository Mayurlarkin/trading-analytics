import { useOutletContext } from 'react-router-dom'
import { AccountSettingsForm } from './AccountSettingsForm'
import type { AccountContext } from './AccountLayout'
import { ApiKeysCard } from './ApiKeysCard'

export function SettingsPage() {
  const { account } = useOutletContext<AccountContext>()
  return (
    <section aria-label="Settings">
      <AccountSettingsForm account={account} />
      <ApiKeysCard accountId={account.id} />
    </section>
  )
}
