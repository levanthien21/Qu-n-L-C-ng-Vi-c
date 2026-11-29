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
import { useStore } from './store/useStore';

function WorkspaceLogin() {
  const [val, setVal] = useState('');
  return (
    <div className="min-h-screen bg-gradient-to-br from-orange-50 via-white to-slate-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl shadow-orange-500/10 max-w-md w-full p-8 text-center border border-orange-100">
        <img
          src="/logo.png?v=2"
          alt="Logo"
          className="w-20 h-20 rounded-2xl object-contain bg-white p-2 shadow-lg shadow-orange-500/20 ring-2 ring-orange-100 mx-auto mb-5"
        />
        <h1 className="text-2xl font-extrabold text-slate-800 mb-2">Đăng nhập Không Gian</h1>
        <p className="text-sm text-slate-500 mb-6">Mỗi nhân viên có một mã không gian làm việc riêng biệt. Hãy nhập mã của bạn để tiếp tục.</p>
        <form onSubmit={(e) => {
          e.preventDefault();
          if (val.trim()) {
            localStorage.setItem('dvhl_workspace', val.trim().toLowerCase());
            window.location.reload();
          }
        }}>
          <input
            type="text"
            autoFocus
            placeholder="Nhập mã nhân viên (ví dụ: thienbbh)"
            className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-transparent transition-all mb-4"
            value={val}
            onChange={e => setVal(e.target.value)}
          />
          <button type="submit" className="w-full bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-red-500 text-white font-semibold py-3 px-4 rounded-xl shadow-md shadow-orange-500/30 transition-all">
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
    return <div className="flex min-h-screen items-center justify-center text-slate-500">Đang tải dữ liệu...</div>;
  }

  return (
    <HashRouter>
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
