import { BrowserRouter, Route, Routes } from 'react-router-dom'
import AppShell from './components/layout/AppShell'
import { EmptyState } from './components/layout/ui'
import { SettingsProvider } from './hooks/useSettings'
import BillPage from './pages/BillPage'
import DashboardPage from './pages/DashboardPage'
import JobDetailPage from './pages/JobDetailPage'
import JobsPage from './pages/JobsPage'
import SettingsPage from './pages/SettingsPage'
import VocabularyPage from './pages/VocabularyPage'
import VehicleHistoryPage from './pages/VehicleHistoryPage'
import VoicePage from './pages/VoicePage'

export default function App() {
  return (
    <SettingsProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<DashboardPage />} />
            <Route path="speak" element={<VoicePage />} />
            <Route path="jobs" element={<JobsPage />} />
            <Route path="jobs/:id" element={<JobDetailPage />} />
            <Route path="jobs/:id/bill" element={<BillPage />} />
            <Route path="vehicles/:registration" element={<VehicleHistoryPage />} />
            <Route path="vocabulary" element={<VocabularyPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<EmptyState icon={<span className="text-4xl">?</span>} title="Page not found">Use the menu to go back.</EmptyState>} />
          </Route>
        </Routes>
      </BrowserRouter>
    </SettingsProvider>
  )
}
