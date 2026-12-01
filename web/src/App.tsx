import { Navigate, Route, Routes } from 'react-router-dom'
import { RequireAuth } from './auth/RequireAuth'
import { ChangesOnly } from './components/ChangesOnly'
import { Layout } from './components/Layout'
import { AccountLayout } from './pages/AccountLayout'
import { DataTabs } from './pages/DataTabs'
import { ImportPage } from './pages/ImportPage'
import { AccountOverviewPage } from './pages/AccountOverviewPage'
import { AccountsPage } from './pages/AccountsPage'
import { BreakdownPage } from './pages/BreakdownPage'
import { LoginPage } from './pages/LoginPage'
import { SettingsPage } from './pages/SettingsPage'
import { TradesPage } from './pages/TradesPage'

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route index element={<AccountsPage />} />
          <Route path="accounts/:id" element={<AccountLayout />}>
            <Route element={<DataTabs />}>
              <Route index element={<AccountOverviewPage />} />
              <Route path="trades" element={<TradesPage />} />
              <Route path="breakdown" element={<BreakdownPage />} />
            </Route>
            <Route element={<ChangesOnly />}>
              <Route path="import" element={<ImportPage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default App
