import { useEffect } from 'react';
import { NavLink, Outlet, Link } from 'react-router-dom';
import {
  ListChecks,
  Moon,
  Settings as SettingsIcon,
  Sun,
  Monitor,
  CalendarDays,
  ShieldCheck,
  HeartHandshake,
  FileText,
  Bot,
  Menu,
} from 'lucide-react';
import { customerWaitingDays } from '../domain/status';
import { syncMeetingsFromSheet } from '../domain/meetingSync';
import { slimSheetData } from '../domain/sheetParser';
import { useStore } from '../store/useStore';
import { sendTelegramMessage } from '../utils/telegram';

const MAIN_NAV = [
  { to: '/', label: 'Bảng điều khiển', icon: ListChecks, end: true, badge: 'from-orange-500 to-red-500' },
  { to: '/lich-hop', label: 'Lịch họp', icon: CalendarDays, end: false, badge: 'from-blue-500 to-indigo-600' },
  { to: '/lich-truc', label: 'Lịch trực team', icon: ShieldCheck, end: false, badge: 'from-emerald-500 to-teal-600' },
  { to: '/cham-soc', label: 'Chăm sóc khách', icon: HeartHandshake, end: false, badge: 'from-rose-500 to-pink-600' },
  { to: '/bao-cao', label: 'Báo cáo', icon: FileText, end: false, badge: 'from-amber-500 to-orange-600' },
  { to: '/tro-ly-ai', label: 'Trợ lý AI', icon: Bot, end: false, badge: 'from-violet-500 to-purple-600' },
];

const SECONDARY_NAV = [
  { to: '/cai-dat', label: 'Cài đặt', icon: SettingsIcon, end: false, badge: 'from-slate-600 to-slate-800' },
];

function ThemeToggle() {
  const theme = useStore((s) => s.settings.theme);
  const update = useStore((s) => s.updateSettings);
  const next = theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light';
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  const label = theme === 'light' ? 'Sáng' : theme === 'dark' ? 'Tối' : 'Theo máy';
  return (
    <button
      className="flex h-9 w-full items-center gap-2.5 rounded-[10px] px-3 text-[13px] font-medium text-stone-300 hover:bg-white/10 hover:text-white transition-colors"
      onClick={() => update({ theme: next })}
      title="Đổi giao diện sáng/tối"
    >
      <Icon size={16} strokeWidth={1.6} className="text-orange-400" />
      <span>Giao diện: {label}</span>
    </button>
  );
}

export default function Layout() {
  const today = useStore((s) => s.today);

  useEffect(() => {
    const store = useStore.getState();
    const checkWaiting = () => {
      for (const c of store.customers) {
        if (!c.manualStatus) {
          const waitDays = customerWaitingDays(c, store.tasks, store.today);
          if (waitDays >= store.settings.waitingCloseDays) {
            store.setManualStatus(c.id, 'ticket_closed', `Hệ thống tự đóng do quá ${store.settings.waitingCloseDays} ngày Chờ khách`);
          }
        }
      }
    };
    checkWaiting();

    const bgSync = async () => {
      const { settings, customers, updateCustomer } = useStore.getState();
      if (!settings.googleScriptUrl) return;
      const now = Date.now();
      const STALE_MS = 15 * 60 * 1000;
      const active = customers.filter((c) => {
        if (!c.sheetLink) return false;
        if (c.manualStatus && c.manualStatus !== 'paused') return false;
        if (c.lastSheetSync && now - new Date(c.lastSheetSync).getTime() < STALE_MS) return false;
        return true;
      });
      for (const c of active) {
        try {
          const match = c.sheetLink!.match(/\/d\/([a-zA-Z0-9-_]+)/);
          if (!match) continue;
          const res = await fetch(`${settings.googleScriptUrl}?id=${match[1]}`);
          const data = await res.json();
          if (data.success && data.data) {
            const syncedMeetings = syncMeetingsFromSheet(c.meetingNotes, data.data);
            updateCustomer(c.id, {
              sheetData: slimSheetData(data.data),
              lastSheetSync: new Date().toISOString(),
              ...(syncedMeetings.changed ? { meetingNotes: syncedMeetings.meetings } : {}),
            });
          }
        } catch (e) {
          console.error('Lỗi đồng bộ ngầm', c.name, e);
        }
      }
    };
    // Hoãn đồng bộ ngầm 15 giây sau khi mở trang để ưu tiên tốc độ tương tác ban đầu
    const startSyncTimer = setTimeout(bgSync, 15000);
    const iv = setInterval(bgSync, 15 * 60 * 1000);

    const meetingReminderLoop = () => {
      const { settings, customers, updateCustomer } = useStore.getState();
      if (!settings.telegramToken || !settings.telegramChatId || settings.telegramNotifyMeetings === false) return;
      const now = new Date().getTime();
      const firstMins = settings.tgMeetingRemindFirst ?? 30;
      const secondMins = settings.tgMeetingRemindSecond ?? 10;

      for (const c of customers) {
        let updated = false;
        const newNotes = (c.meetingNotes || []).map((m) => {
          if (m.done) return m;
          const mTime = new Date(m.date + '+07:00').getTime();
          const diffMins = (mTime - now) / 60000;
          if (diffMins > 0 && diffMins <= firstMins && !m.notified) {
            sendTelegramMessage(
              settings.telegramToken!,
              settings.telegramChatId!,
              `⏰ [NHẮC LỊCH ${firstMins} PHÚT] Sắp tới lịch hẹn với khách hàng <b>${c.name}</b>\n- Thời gian: ${new Date(m.date).toLocaleString('vi-VN')}\n- Ghi chú: ${m.note || 'Không có'}`,
            );
            updated = true;
            return { ...m, notified: true };
          }
          if (diffMins > 0 && diffMins <= secondMins && !m.notified10) {
            sendTelegramMessage(
              settings.telegramToken!,
              settings.telegramChatId!,
              `🔥 [NHẮC LỊCH ${secondMins} PHÚT] Khách hàng <b>${c.name}</b> đã sắp đến giờ họp\n- Thời gian: ${new Date(m.date).toLocaleString('vi-VN')}`,
            );
            updated = true;
            return { ...m, notified10: true };
          }
          return m;
        });
        if (updated) {
          updateCustomer(c.id, { meetingNotes: newNotes });
        }
      }

      // Nhắc lịch cá nhân
      let personalUpdated = false;
      const nextPersonal = (settings.personalMeetings || []).map((m) => {
        if (m.done) return m;
        const mTime = new Date(m.date + '+07:00').getTime();
        const diffMins = (mTime - now) / 60000;
        if (diffMins > 0 && diffMins <= firstMins && !m.notified) {
          sendTelegramMessage(
            settings.telegramToken!,
            settings.telegramChatId!,
            `🟣 [NHẮC LỊCH CÁ NHÂN ${firstMins} PHÚT] <b>${m.title}</b>\n- Thời gian: ${new Date(m.date).toLocaleString('vi-VN')}\n- Ghi chú: ${m.note || 'Không có'}`,
          );
          personalUpdated = true;
          return { ...m, notified: true };
        }
        if (diffMins > 0 && diffMins <= secondMins && !m.notified10) {
          sendTelegramMessage(
            settings.telegramToken!,
            settings.telegramChatId!,
            `🔥 [LỊCH CÁ NHÂN ${secondMins} PHÚT] Sắp đến giờ: <b>${m.title}</b>\n- Thời gian: ${new Date(m.date).toLocaleString('vi-VN')}`,
          );
          personalUpdated = true;
          return { ...m, notified10: true };
        }
        return m;
      });
      if (personalUpdated) {
        useStore.getState().updateSettings({ personalMeetings: nextPersonal });
      }
    };

    meetingReminderLoop();
    const iv2 = setInterval(meetingReminderLoop, 60 * 1000);

    return () => {
      clearTimeout(startSyncTimer);
      clearInterval(iv);
      clearInterval(iv2);
    };
  }, [today]);

  const NavItem = ({ to, label, icon: Icon, end, badge }: any) => {
    return (
      <NavLink
        to={to}
        end={end}
        className={({ isActive }) =>
          `flex h-11 items-center gap-3 rounded-xl px-2.5 text-[14px] active:scale-[0.98] transition-[background-color,color,transform,box-shadow] duration-150 ${
            isActive
              ? 'bg-gradient-to-r from-[#ff6a13] to-[#ea3c0c] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_4px_14px_rgba(249,83,22,0.45)]'
              : 'font-medium text-stone-300 hover:bg-white/10 hover:text-white'
          }`
        }
        onClick={() => {
          if (window.innerWidth < 1024) document.getElementById('sidebar-toggle')?.click();
        }}
      >
        {({ isActive }) => (
          <>
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg shadow-sm ${
                isActive ? 'bg-white/20 text-white' : `bg-gradient-to-br ${badge} text-white`
              }`}
            >
              <Icon size={15} strokeWidth={2} />
            </span>
            <span className="truncate">{label}</span>
          </>
        )}
      </NavLink>
    );
  };

  return (
    <div className="flex h-screen bg-transparent text-[var(--text-primary)]">
      {/* Mobile Header — Obsidian Dark Bar */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-14 bg-[#181412]/95 backdrop-blur-xl border-b border-white/10 flex items-center justify-between px-4 z-50">
        <Link to="/" className="flex items-center gap-2.5">
          <img src="/logo.png?v=3" alt="Logo" className="h-8 w-8 rounded-[9px] object-contain bg-white p-0.5 shadow-sm" />
          <span className="text-[15px] font-semibold tracking-tight text-white">Thiện Bot Bán Hàng</span>
        </Link>
        <button id="sidebar-toggle" className="p-2 text-stone-300 hover:text-white" onClick={() => document.body.classList.toggle('sidebar-open')}>
          <Menu size={18} strokeWidth={1.6} />
        </button>
      </div>

      {/* High-Contrast Dark Obsidian Sidebar Rail */}
      <aside className="sidebar fixed lg:static inset-y-0 left-0 z-40 w-[252px] -translate-x-full lg:translate-x-0 transition-transform duration-200 bg-gradient-to-b from-[#1a1512] via-[#151210] to-[#110e0d] text-stone-100 border-r border-orange-500/20 shadow-[4px_0_24px_rgba(24,14,8,0.22)] flex flex-col">
        <div className="h-[68px] hidden lg:flex items-center px-4 border-b border-white/10">
          <Link to="/" className="flex items-center gap-3 min-w-0">
            <img
              src="/logo.png?v=3"
              alt="Logo"
              className="h-9 w-9 rounded-[10px] object-contain bg-white p-0.5 shadow-md shadow-orange-500/20 shrink-0"
            />
            <div className="leading-tight min-w-0">
              <div className="text-[14.5px] font-semibold tracking-tight text-white truncate">Thiện Bot Bán Hàng</div>
              <div className="text-[11.5px] text-orange-300/80 font-medium truncate">Support Suite</div>
            </div>
          </Link>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5 pt-20 lg:pt-4">
          <nav className="space-y-1.5">
            {MAIN_NAV.map((n) => (
              <NavItem key={n.to} {...n} />
            ))}
          </nav>

          <nav className="space-y-1.5 pt-4 border-t border-white/10">
            {SECONDARY_NAV.map((n) => (
              <NavItem key={n.to} {...n} />
            ))}
          </nav>
        </div>

        <div className="p-3 border-t border-white/10">
          <ThemeToggle />
        </div>
      </aside>

      <div
        className="fixed inset-0 bg-[#1f1b16]/35 z-30 lg:hidden opacity-0 pointer-events-none transition-opacity overlay"
        onClick={() => document.body.classList.remove('sidebar-open')}
      />

      <main className="flex-1 overflow-y-auto pt-14 lg:pt-0">
        <div className="max-w-[1440px] mx-auto px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </div>
      </main>

      <style>{`
        .sidebar-open .sidebar { transform: translateX(0); }
        .sidebar-open .overlay { opacity: 1; pointer-events: auto; }
      `}</style>
    </div>
  );
}
