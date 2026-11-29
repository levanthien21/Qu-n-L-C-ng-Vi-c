import { Suspense, lazy, useEffect, useState } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import TodayPage from './pages/TodayPage';
import { Toaster } from './components/Toast';
import { useStore } from './store/useStore';

const SchedulePage = lazy(() => import('./pages/SchedulePage'));
const DutySchedulePage = lazy(() => import('./pages/DutySchedulePage'));
const CustomerCarePage = lazy(() => import('./pages/CustomerCarePage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const AIAssistantPage = lazy(() => import('./pages/AIAssistantPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const TemplatesPage = lazy(() => import('./pages/TemplatesPage'));
const ImportExportPage = lazy(() => import('./pages/ImportExportPage'));

function PageFallback() {
  return (
    <div className="space-y-4 py-2">
      <div className="h-7 w-48 rounded-lg bg-black/5 dark:bg-white/10 animate-pulse" />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="card h-24 animate-pulse" />
        <div className="card h-24 animate-pulse" />
        <div className="card h-24 animate-pulse" />
      </div>
      <div className="card h-64 animate-pulse" />
    </div>
  );
}

function WorkspaceLogin() {
  const [val, setVal] = useState('');
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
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
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="card px-6 py-4 flex items-center gap-3 text-sm font-medium text-[var(--text-secondary)]">
          <span className="h-4 w-4 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
          Đang tải dữ liệu không gian làm việc...
        </div>
      </div>
    );
  }

  return (
    <HashRouter>
      <Toaster />
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<TodayPage />} />
          <Route path="lich-hop" element={<Suspense fallback={<PageFallback />}><SchedulePage /></Suspense>} />
          <Route path="lich-truc" element={<Suspense fallback={<PageFallback />}><DutySchedulePage /></Suspense>} />
          <Route path="cham-soc" element={<Suspense fallback={<PageFallback />}><CustomerCarePage /></Suspense>} />
          <Route path="bao-cao" element={<Suspense fallback={<PageFallback />}><ReportsPage /></Suspense>} />
          <Route path="tro-ly-ai" element={<Suspense fallback={<PageFallback />}><AIAssistantPage /></Suspense>} />
          <Route path="cai-dat" element={<Suspense fallback={<PageFallback />}><SettingsPage /></Suspense>} />
          <Route path="template" element={<Suspense fallback={<PageFallback />}><TemplatesPage /></Suspense>} />
          <Route path="du-lieu" element={<Suspense fallback={<PageFallback />}><ImportExportPage /></Suspense>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
export default App;
