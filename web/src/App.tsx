import { Navigate, Route, Routes } from 'react-router-dom'
import { RequireAuth } from './auth/RequireAuth'
import { Layout } from './components/Layout'
import { AccountLayout } from './pages/AccountLayout'
import { AccountOverviewPage } from './pages/AccountOverviewPage'
import { AccountsPage } from './pages/AccountsPage'
import { BreakdownPage } from './pages/BreakdownPage'
import { LoginPage } from './pages/LoginPage'
import { TradesPage } from './pages/TradesPage'

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route index element={<AccountsPage />} />
          <Route path="accounts/:id" element={<AccountLayout />}>
            <Route index element={<AccountOverviewPage />} />
            <Route path="trades" element={<TradesPage />} />
            <Route path="breakdown" element={<BreakdownPage />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default App
