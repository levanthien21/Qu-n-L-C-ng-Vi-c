import { useEffect, useState } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import TodayPage from './pages/TodayPage';
import SchedulePage from './pages/SchedulePage';
import DutySchedulePage from './pages/DutySchedulePage';
import CustomerCarePage from './pages/CustomerCarePage';
import ReportsPage from './pages/ReportsPage';
import AIAssistantPage from './pages/AIAssistantPage';
import SettingsPage from './pages/SettingsPage';
import TemplatesPage from './pages/TemplatesPage';
import ImportExportPage from './pages/ImportExportPage';
import { Toaster } from './components/Toast';
import { useStore } from './store/useStore';

function WorkspaceLogin() {
  const [val, setVal] = useState('');
  return (
    <div className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center p-4">
      <div className="card max-w-sm w-full p-6 text-center">
        <img
          src="/logo.png?v=2"
          alt="Logo"
          className="w-14 h-14 rounded-xl object-contain bg-white border border-[var(--border-hairline)] p-1 mx-auto mb-4"
        />
        <h1 className="text-lg font-semibold text-[var(--text-primary)] mb-1">Đăng nhập không gian làm việc</h1>
        <p className="text-[13px] text-[var(--text-secondary)] mb-5">
          Nhập mã nhân viên của bạn để mở dữ liệu riêng
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (val.trim()) {
              localStorage.setItem('dvhl_workspace', val.trim().toLowerCase());
              window.location.reload();
            }
          }}
          className="space-y-3"
        >
          <input
            type="text"
            autoFocus
            placeholder="Mã nhân viên (VD: thienbbh)"
            className="input"
            value={val}
            onChange={(e) => setVal(e.target.value)}
          />
          <button type="submit" className="btn-primary w-full">
            Vào làm việc
          </button>
        </form>
      </div>
    </div>
  );
}

function App() {
  const ready = useStore((s) => s.ready);
  const init = useStore((s) => s.init);
  const hasWorkspace = !!localStorage.getItem('dvhl_workspace');

  useEffect(() => {
    if (hasWorkspace) void init();
  }, [init, hasWorkspace]);

  if (!hasWorkspace) {
    return <WorkspaceLogin />;
  }

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-[var(--text-muted)]">
        Đang tải dữ liệu
      </div>
    );
  }

  return (
    <HashRouter>
      <Toaster />
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<TodayPage />} />
          <Route path="lich-hop" element={<SchedulePage />} />
          <Route path="lich-truc" element={<DutySchedulePage />} />
          <Route path="cham-soc" element={<CustomerCarePage />} />
          <Route path="bao-cao" element={<ReportsPage />} />
          <Route path="tro-ly-ai" element={<AIAssistantPage />} />
          <Route path="cai-dat" element={<SettingsPage />} />
          <Route path="template" element={<TemplatesPage />} />
          <Route path="du-lieu" element={<ImportExportPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
export default App;
