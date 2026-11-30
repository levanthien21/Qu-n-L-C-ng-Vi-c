import { Link } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { useStore } from '../store/useStore';
import { sendTelegramMessage } from '../utils/telegram';
import { callGemini } from '../utils/gemini';
import { Field } from '../components/ui';
import type { Settings } from '../domain/types';

function Num({ label, k, hint }: { label: string; k: keyof Settings; hint?: string }) {
  const value = useStore((s) => s.settings[k]) as number;
  const update = useStore((s) => s.updateSettings);
  return (
    <Field label={label} hint={hint}>
      <input
        type="number"
        min={1}
        className="input"
        value={value}
        onChange={(e) => update({ [k]: Math.max(1, Number(e.target.value) || 1) } as Partial<Settings>)}
      />
    </Field>
  );
}

export default function SettingsPage() {
  const isGlobal = localStorage.getItem('dvhl_workspace') === 'thienbbh';
  
  const handleDeleteColleague = async (id: string) => {
    if (id === 'thienbbh') return alert('Không thể xóa chính bạn!');
    if (!window.confirm('Bạn có chắc chắn muốn xóa không gian làm việc này? Toàn bộ dữ liệu của họ sẽ bị xóa vĩnh viễn!')) return;
  
    const url = (import.meta as any).env.VITE_SUPABASE_URL + '/rest/v1/app_data?id=eq.' + encodeURIComponent(id);
    const headers = {
      apikey: (import.meta as any).env.VITE_SUPABASE_ANON_KEY,
      Authorization: 'Bearer ' + (import.meta as any).env.VITE_SUPABASE_ANON_KEY
    };
    
    try {
       const res = await fetch(url, { method: 'DELETE', headers });
       if (res.ok) {
         setAdminStats(prev => prev.filter(s => s.id !== id));
         alert('Đã xóa thành công không gian làm việc: ' + id);
       } else {
         alert('Xóa thất bại: ' + res.statusText);
       }
    } catch(e) {
       alert('Lỗi kết nối khi xóa!');
    }
  };
  const [adminStats, setAdminStats] = useState<any[]>([]);
  const [loadingAdminStats, setLoadingAdminStats] = useState(false);

  useEffect(() => {
    if (isGlobal) {
       setLoadingAdminStats(true);
       const url = (import.meta as any).env.VITE_SUPABASE_URL + '/rest/v1/app_data?select=id,data';
       const headers = {
         apikey: (import.meta as any).env.VITE_SUPABASE_ANON_KEY as string,
         Authorization: 'Bearer ' + (import.meta as any).env.VITE_SUPABASE_ANON_KEY
       };
       fetch(url, { headers })
         .then(res => res.json())
         .then(data => {
            if (Array.isArray(data)) {
               const s = data.map(row => {
                  const customers = row.data?.customers || [];
                  // We don't have getCustomerStatus easily available here without importing sheetParser
                  // Let's just do a rough estimate: check completedAt or manualStatus
                  const done = customers.filter((c: any) => c.manualStatus === 'DV – Done' || c.completedAt).length;
                  const active = customers.length - done;
                  return { id: row.id, total: customers.length, active, done };
               });
               setAdminStats(s);
            }
         })
         .catch(e => console.error(e))
         .finally(() => setLoadingAdminStats(false));
    }
  }, [isGlobal]);

  const { settings, updateSettings: update } = useStore();
  const theme = settings.theme;
  const store = useStore.getState();

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="page-title">Cài đặt hệ thống</h1>
        <p className="page-sub">Cấu hình giao diện, ngưỡng cảnh báo, Gemini AI, Google Sheet và Telegram</p>
      </div>

      <section className="card p-4">
        <h2 className="section-title">Giao diện</h2>
        <select className="input !w-auto" value={theme} onChange={(e) => update({ theme: e.target.value as Settings['theme'] })}>
          <option value="system">Theo hệ thống</option>
          <option value="light">Sáng</option>
          <option value="dark">Tối</option>
        </select>
      </section>

      <section className="card p-4">
        <h2 className="section-title">Ngưỡng cảnh báo</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Num label="Nhắc 'chưa liên hệ khách' sau (ngày)" k="contactAlertDays" hint="Mặc định cho mọi khách; có thể chỉnh riêng từng khách." />
          <Num label="Cảnh báo 'lâu không cập nhật' sau (ngày)" k="staleDays" />
          <Num label="Cảnh báo sớm 'Chờ khách' từ (ngày)" k="waitingWarnDays" />
          <Num label="Mốc đề xuất Tạm đóng ticket (ngày chờ khách)" k="waitingCloseDays" />
          <Num label="Nhắc sắp bàn giao khi còn (ngày)" k="handoverAlertDays" />
          <Num label="Khách 'sắp kết thúc' khi còn (ngày)" k="endingSoonDays" />
          <Num label="Việc 'sắp đến hạn' trong (ngày)" k="dueSoonDays" />
          <Num label="Cảnh báo lỗi AI từ (lần)" k="aiErrorThreshold" />
          <Num label="Số hội thoại test tối thiểu" k="minTestConversations" />
        </div>
      </section>

      <section className="card p-5">
        <h2 className="section-title">Cấu hình Trợ lý AI (Gemini API)</h2>
        <div className="space-y-4 max-w-2xl">
          <div>
            <label className="block text-sm font-medium mb-1">Gemini API Key</label>
            <input
              type="password"
              className="input"
              placeholder="AIzaSy..."
              value={settings.geminiApiKey || ''}
              onChange={(e) => update({ geminiApiKey: e.target.value })}
            />
            <p className="text-xs text-slate-500 mt-1">Lưu riêng theo mã không gian làm việc của bạn. Dùng cho Trợ lý AI, soạn tin nhắn chăm sóc và tạo báo cáo theo form mẫu.</p>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Model Gemini</label>
            <select
              className="input !w-auto"
              value={settings.geminiModel || 'gemini-3.8-flash'}
              onChange={(e) => update({ geminiModel: e.target.value })}
            >
              <option value="gemini-3.8-flash">gemini-3.8-flash (Mới nhất & Nhanh - Khuyên dùng)</option>
              <option value="gemini-flash-latest">gemini-flash-latest (Tự động chọn Flash mới nhất)</option>
              <option value="gemini-3.7-flash">gemini-3.7-flash (Ổn định & Nhanh)</option>
              <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (Siêu nhẹ & Tiết kiệm)</option>
            </select>
          </div>
          <div>
            <button
              onClick={async () => {
                if (!settings.geminiApiKey) return alert('Vui lòng nhập Gemini API Key trước!');
                try {
                  const reply = await callGemini({
                    apiKey: settings.geminiApiKey,
                    model: settings.geminiModel || 'gemini-3.8-flash',
                    messages: [{ role: 'user', text: 'Chào bạn, hãy trả lời ngắn gọn 1 câu xác nhận kết nối thành công.' }],
                  });
                  alert('✅ Kết nối Gemini thành công!\n\n' + reply);
                } catch (e: any) {
                  alert('❌ ' + (e?.message || 'Lỗi kết nối Gemini'));
                }
              }}
              className="btn-secondary text-sm bg-orange-50 border-orange-200 text-orange-700 hover:bg-orange-100"
            >
              Kiểm tra kết nối Gemini
            </button>
          </div>
        </div>
      </section>

      <section className="card p-4">
        <h2 className="section-title">Tích hợp Google Sheet</h2>
        <Field label="Google Apps Script Webhook URL">
          <input
            className="input"
            value={useStore((s) => s.settings.googleScriptUrl) || ''}
            onChange={(e) => update({ googleScriptUrl: e.target.value })}
            placeholder="https://script.google.com/macros/s/..."
          />
        </Field>
      </section>

      

      <section className="card p-5">
        <h2 className="section-title">Cấu hình thông báo Telegram</h2>
        <div className="space-y-4 max-w-2xl">
          <div>
            <label className="block text-sm font-medium mb-1">Telegram Bot Token</label>
            <input type="text" className="input" placeholder="Ví dụ: 123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11" value={settings.telegramToken || ''} onChange={(e) => update({ telegramToken: e.target.value })} />
            <p className="text-xs text-slate-500 mt-1">Lấy token từ @BotFather trên Telegram.</p>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Telegram Chat ID</label>
            <input type="text" className="input" placeholder="Ví dụ: 123456789" value={settings.telegramChatId || ''} onChange={(e) => update({ telegramChatId: e.target.value })} />
            <p className="text-xs text-slate-500 mt-1">Lấy ID từ @userinfobot hoặc thêm bot vào nhóm và lấy Group ID.</p>
          </div>
          
          <div className="flex flex-wrap gap-4 pt-2">
            <label className="flex items-center gap-2 cursor-pointer">
               <input type="checkbox" checked={!!settings.telegramNotifyProgress} onChange={(e) => update({ telegramNotifyProgress: e.target.checked })} />
               <span className="text-sm font-medium">Báo cáo khi Tick tiến độ SOP</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
               <input type="checkbox" checked={!!settings.telegramNotifyMeetings} onChange={(e) => update({ telegramNotifyMeetings: e.target.checked })} />
               <span className="text-sm font-medium">Nhắc Lịch Meeting trước giờ họp</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
               <input type="checkbox" checked={settings.telegramNotifyReports !== false} onChange={(e) => update({ telegramNotifyReports: e.target.checked })} />
               <span className="text-sm font-medium">Tự động gửi Báo cáo & Giám sát tiến độ</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
               <input type="checkbox" checked={settings.telegramNotifyCare !== false} onChange={(e) => update({ telegramNotifyCare: e.target.checked })} />
               <span className="text-sm font-medium">Tự động nhắc Chăm sóc KH</span>
            </label>
          </div>

          {/* Thiết lập khung giờ thông báo Telegram */}
          <div className="rounded-xl bg-[var(--bg-raised)]/80 border border-[var(--border-hairline)] p-4 space-y-3.5">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">Khung giờ gửi thông báo tự động (Giờ Việt Nam UTC+7)</h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">Hệ thống tự lưu ngay khi bạn chọn giờ mới và áp dụng trực tiếp cho Agent 24/7.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Báo cáo giám sát sáng</label>
                <input
                  type="time"
                  className="input font-mono"
                  value={settings.tgMorningReportTime || '09:00'}
                  onChange={(e) => update({ tgMorningReportTime: e.target.value || '09:00' })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Báo cáo cuối ngày</label>
                <input
                  type="time"
                  className="input font-mono"
                  value={settings.tgEveningReportTime || '17:30'}
                  onChange={(e) => update({ tgEveningReportTime: e.target.value || '17:30' })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Báo cáo Thứ 7 & cuối tháng</label>
                <input
                  type="time"
                  className="input font-mono"
                  value={settings.tgWeeklyReportTime || '17:00'}
                  onChange={(e) => update({ tgWeeklyReportTime: e.target.value || '17:00' })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Nhắc chăm sóc KH (Đầu/giữa tháng)</label>
                <input
                  type="time"
                  className="input font-mono"
                  value={settings.tgCareReminderTime || '09:00'}
                  onChange={(e) => update({ tgCareReminderTime: e.target.value || '09:00' })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Lịch trực team buổi sáng</label>
                <input
                  type="time"
                  className="input font-mono"
                  value={settings.tgDutyMorningTime || '08:00'}
                  onChange={(e) => update({ tgDutyMorningTime: e.target.value || '08:00' })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Nhắc ca trực tối</label>
                <input
                  type="time"
                  className="input font-mono"
                  value={settings.tgDutyEveningTime || '18:00'}
                  onChange={(e) => update({ tgDutyEveningTime: e.target.value || '18:00' })}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-hairline)]">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Nhắc trước giờ họp lần 1 (phút)</label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  className="input font-mono"
                  value={settings.tgMeetingRemindFirst ?? 30}
                  onChange={(e) => update({ tgMeetingRemindFirst: Math.max(5, Number(e.target.value) || 30) })}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Nhắc trước giờ họp lần 2 (phút)</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  className="input font-mono"
                  value={settings.tgMeetingRemindSecond ?? 10}
                  onChange={(e) => update({ tgMeetingRemindSecond: Math.max(1, Number(e.target.value) || 10) })}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button 
              onClick={() => {
                if(!settings.telegramToken || !settings.telegramChatId) return alert('Vui lòng nhập Token và Chat ID');
                sendTelegramMessage(settings.telegramToken, settings.telegramChatId, '🤖 <b>Kết nối thành công!</b>\nBot Hệ thống Quản lý DVHL AI đã sẵn sàng gửi thông báo theo khung giờ bạn đã cài đặt.');
                alert('Đã gửi tin nhắn test. Vui lòng kiểm tra Telegram!');
              }}
              className="btn-secondary text-sm"
            >
              Gửi tin nhắn Test
            </button>
            <button
              onClick={async () => {
                if(!settings.telegramToken || !settings.telegramChatId) return alert('Vui lòng nhập Token và Chat ID trước!');
                try {
                  const res = await fetch('/api/cron?briefing=1');
                  if (res.ok) alert('✅ Đã kích hoạt Agent gửi bản Báo cáo giám sát tiến độ sang Telegram!');
                  else alert('❌ Không thể gọi /api/cron (' + res.status + ')');
                } catch {
                  alert('❌ Lỗi kết nối tới máy chủ Cron!');
                }
              }}
              className="btn-primary text-sm"
            >
              Gửi thử Báo cáo tiến độ ngay
            </button>
          </div>
        </div>
      </section>

<section className="card p-4">
        <h2 className="section-title">Công cụ khác</h2>
        <div className="flex flex-wrap gap-2">
          <Link to="/template" className="btn-secondary">
            Chỉnh Template (gói 30 / 14 ngày…)
          </Link>
          <Link to="/du-lieu" className="btn-secondary">
            Nhập / Xuất dữ liệu
          </Link>
        </div>
        
      </section>
    

      {isGlobal && (
        <section className="card p-5">
          <h2 className="section-title">Quản trị viên — Thống kê đồng nghiệp</h2>
          <p className="text-xs text-[var(--text-muted)] mb-3">Chỉ hiển thị riêng cho mã "thienbbh" để theo dõi tình hình sử dụng của đồng nghiệp</p>
          
          {loadingAdminStats ? (
             <p className="text-sm text-slate-500 animate-pulse">Đang tải dữ liệu...</p>
          ) : (
             <div className="overflow-x-auto mt-2">
               <table className="w-full text-left text-sm">
                 <thead className="bg-indigo-100/70 text-indigo-800">
                   <tr>
                     <th className="p-2.5 font-semibold rounded-tl-lg">Mã không gian</th>
                     <th className="p-2.5 font-semibold">Tổng Khách hàng</th>
                     <th className="p-2.5 font-semibold text-orange-600">Đang triển khai</th>
                     <th className="p-2.5 font-semibold text-emerald-600">Đã hoàn thành</th>
                     <th className="p-2.5 font-semibold text-red-600 rounded-tr-lg">Hành động</th>
                   </tr>
                 </thead>
                 <tbody className="divide-y divide-indigo-100/50">
                   {adminStats.map(s => (
                     <tr key={s.id} className="hover:bg-white/50 transition-colors">
                       <td className="p-2.5 font-bold text-slate-700">{s.id === 'thienbbh' ? 'Tôi (global)' : s.id}</td>
                       <td className="p-2.5 font-medium text-slate-600">{s.total} KH</td>
                       <td className="p-2.5 font-medium text-orange-600">{s.active} KH</td>
                       <td className="p-2.5 font-medium text-emerald-600">{s.done} KH</td>
                       <td className="p-2.5 text-right">
                         {s.id !== 'thienbbh' && (
                           <button onClick={() => handleDeleteColleague(s.id)} className="text-red-500 hover:text-red-700 bg-red-50 hover:bg-red-100 px-2 py-1 rounded text-xs font-semibold">
                             Xóa bỏ
                           </button>
                         )}
                       </td>
                     </tr>
                   ))}
                   {adminStats.length === 0 && (
                     <tr>
                       <td colSpan={5} className="p-4 text-center text-slate-500">Chưa có dữ liệu.</td>
                     </tr>
                   )}
                 </tbody>
               </table>
             </div>
          )}
        </section>
      )}

      <section className="card p-4 border-red-100 bg-red-50/30">
        <h2 className="section-title text-red-600">Không gian làm việc</h2>
        <div className="flex items-center justify-between">
          <div>
            <p className="font-semibold">Đang đăng nhập mã: <span className="text-indigo-600">{localStorage.getItem('dvhl_workspace')}</span></p>
            <p className="text-xs text-slate-500 mt-1">Đăng xuất để đổi sang mã của nhân viên khác.</p>
          </div>
          <button 
            className="btn-danger"
            onClick={() => {
              if (window.confirm('Đăng xuất khỏi không gian này?')) {
                 localStorage.removeItem('dvhl_workspace');
                 window.location.reload();
              }
            }}
          >
            Đăng xuất
          </button>
        </div>
      </section>
</div>
  );
}
