import { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  RefreshCw,
  Search,
  Phone,
  Copy,
  Check,
  SendHorizontal,
  ExternalLink,
  Bot,
  CalendarDays,
  Palmtree,
  Clock,
  Settings2,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import {
  buildDailyDutyTelegramMessage,
  dateToDDMM,
  DEFAULT_DUTY_SHEET_URL,
  findContactsForStaff,
  findDutyByDateKey,
  normalizeVN,
  parseDutySheet,
  type ParsedDutyData,
} from '../domain/dutyParser';
import { sendTelegramMessage } from '../utils/telegram';

function extractSheetId(url: string): string | null {
  const m = (url || '').match(/\/d\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : null;
}

const MEMBER_PALETTE = [
  { bg: 'bg-orange-50 text-orange-700 border-orange-200/80', dot: 'bg-orange-500' },
  { bg: 'bg-indigo-50 text-indigo-700 border-indigo-200/80', dot: 'bg-indigo-500' },
  { bg: 'bg-emerald-50 text-emerald-700 border-emerald-200/80', dot: 'bg-emerald-500' },
  { bg: 'bg-sky-50 text-sky-700 border-sky-200/80', dot: 'bg-sky-500' },
  { bg: 'bg-violet-50 text-violet-700 border-violet-200/80', dot: 'bg-violet-500' },
  { bg: 'bg-rose-50 text-rose-700 border-rose-200/80', dot: 'bg-rose-500' },
  { bg: 'bg-amber-50 text-amber-800 border-amber-200/80', dot: 'bg-amber-500' },
];

function memberStyle(name: string) {
  const base = normalizeVN(name.split(':')[0]);
  let hash = 0;
  for (let i = 0; i < base.length; i++) hash = (hash * 31 + base.charCodeAt(i)) % MEMBER_PALETTE.length;
  return MEMBER_PALETTE[Math.abs(hash) % MEMBER_PALETTE.length];
}

function initials(name: string) {
  const parts = name.split(':')[0].trim().split(/\s+/);
  return parts.length >= 2 ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase() : name.slice(0, 2).toUpperCase();
}

export default function DutySchedulePage() {
  const settings = useStore((s) => s.settings);
  const updateSettings = useStore((s) => s.updateSettings);

  const sheetUrl = settings.dutySheetUrl || DEFAULT_DUTY_SHEET_URL;
  const gasUrl = settings.googleScriptUrl || '';
  const botToken = settings.dutyTelegramToken || settings.telegramToken || '';
  const groupChatId = settings.dutyTelegramChatId || '';

  const [parsed, setParsed] = useState<ParsedDutyData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [showAllWeeks, setShowAllWeeks] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);
  const [settingWebhook, setSettingWebhook] = useState(false);

  const fetchDuty = async () => {
    const id = extractSheetId(sheetUrl);
    if (!id || !gasUrl) {
      setError('Thiếu link Google Sheet Lịch trực hoặc Webhook URL trong Cài đặt.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${gasUrl}?id=${id}`);
      const json = await res.json();
      if (!json.success || !json.data) {
        throw new Error(json.error || 'Không đọc được dữ liệu từ Google Sheet.');
      }
      setParsed(parseDutySheet(json.data));
    } catch (e: any) {
      setError(e?.message || 'Lỗi kết nối khi tải lịch trực.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchDuty();
  }, [sheetUrl, gasUrl]);

  const now = new Date();
  const todayKey = dateToDDMM(now);
  const tomorrowKey = dateToDDMM(new Date(now.getTime() + 86400000));

  const todayInfo = useMemo(() => (parsed ? findDutyByDateKey(parsed, todayKey) : null), [parsed, todayKey]);
  const tomorrowInfo = useMemo(() => (parsed ? findDutyByDateKey(parsed, tomorrowKey) : null), [parsed, tomorrowKey]);
  const todayContacts = useMemo(
    () => (parsed && todayInfo?.duty ? findContactsForStaff(parsed, todayInfo.duty.staff) : []),
    [parsed, todayInfo],
  );
  const tomorrowContacts = useMemo(
    () => (parsed && tomorrowInfo?.duty ? findContactsForStaff(parsed, tomorrowInfo.duty.staff) : []),
    [parsed, tomorrowInfo],
  );

  const currentWeekIdx = useMemo(() => {
    if (!parsed) return -1;
    return parsed.weeks.findIndex((w) => w.days.some((d) => d.dateKey === todayKey));
  }, [parsed, todayKey]);

  const displayedWeeks = useMemo(() => {
    if (!parsed) return [];
    if (showAllWeeks || currentWeekIdx < 0) return parsed.weeks;
    return parsed.weeks.slice(Math.max(0, currentWeekIdx));
  }, [parsed, showAllWeeks, currentWeekIdx]);

  const searchResults = useMemo(() => {
    if (!parsed || !query.trim()) return null;
    const q = normalizeVN(query);
    const matchingShifts = parsed.entries.filter(
      (e) =>
        normalizeVN(e.dateKey).includes(q) ||
        normalizeVN(e.week).includes(q) ||
        e.staff.some((s) => normalizeVN(s).includes(q)),
    );
    const matchingOffs = parsed.dayOffs.filter(
      (o) => normalizeVN(o.dateKey).includes(q) || o.staff.some((s) => normalizeVN(s).includes(q)),
    );
    const matchingContacts = parsed.contacts.filter(
      (c) => normalizeVN(c.name).includes(q) || c.phone.includes(q),
    );
    return { matchingShifts, matchingOffs, matchingContacts };
  }, [parsed, query]);

  const handleSendGroupNow = async () => {
    if (!parsed) return;
    if (!botToken || !groupChatId) {
      setShowConfig(true);
      alert('Vui lòng nhập Group Chat ID trong mục Cài đặt Nhóm Telegram bên dưới!');
      return;
    }
    const msg = buildDailyDutyTelegramMessage(parsed);
    await sendTelegramMessage(botToken, groupChatId, msg);
    alert('Đã gửi thông báo Lịch trực hôm nay vào nhóm Telegram!');
  };

  const handleActivateWebhook = async () => {
    if (!botToken) {
      alert('Vui lòng nhập Bot Token trước khi kích hoạt!');
      return;
    }
    const sheetId = extractSheetId(sheetUrl) || '1PRvzKQO3BLEkF6zJCwdRbnbOoWUW-P8da11Bo1sjwxE';
    const webhookUrl = `${window.location.origin}/api/telegram-webhook?token=${encodeURIComponent(botToken)}&sheetId=${encodeURIComponent(sheetId)}`;
    setSettingWebhook(true);
    try {
      const res = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: webhookUrl }),
      });
      const json = await res.json();
      if (json.ok) {
        alert('Kích hoạt Bot & Menu tìm kiếm trong nhóm Telegram thành công!');
      } else {
        alert('Lỗi setWebhook: ' + (json.description || 'Unknown'));
      }
    } catch {
      alert('Lỗi kết nối tới Telegram API!');
    } finally {
      setSettingWebhook(false);
    }
  };

  return (
    <div className="space-y-5 pb-14">
      {/* Clean Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-orange-50 text-orange-600 border border-orange-200/80">
              <ShieldCheck size={19} />
            </span>
            Lịch trực Team Support
          </h1>
          <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
            <Clock size={12} className="text-slate-400" />
            {parsed?.shiftInfo || 'Ca tối: 9:00–13:00 & 18:30–22:00 (Từ T2 - CN)'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a href={sheetUrl} target="_blank" rel="noreferrer" className="btn-secondary btn-sm">
            Mở Sheet <ExternalLink size={13} />
          </a>
          <button onClick={fetchDuty} disabled={loading} className="btn-secondary btn-sm">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            {loading ? 'Đang tải...' : 'Đồng bộ'}
          </button>
          <button onClick={() => setShowConfig((v) => !v)} className="btn-secondary btn-sm">
            <Settings2 size={13} /> Cấu hình Nhóm Tele
          </button>
          <button onClick={handleSendGroupNow} disabled={!parsed} className="btn-primary btn-sm">
            <SendHorizontal size={13} /> Báo nhóm hôm nay
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {error}
        </div>
      )}

      {/* Collapsible Telegram Group Config */}
      {showConfig && (
        <div className="card p-5 border-orange-200/80 space-y-4">
          <div className="flex items-center justify-between">
            <div className="font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Bot size={16} className="text-orange-600" /> Cài đặt Nhóm Telegram & Bot Menu Tìm kiếm
            </div>
            <button onClick={() => setShowConfig(false)} className="text-xs font-semibold text-slate-500 hover:text-slate-800">
              Thu gọn
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="label">Group Chat ID</label>
              <input
                type="text"
                className="input"
                placeholder="-100..."
                value={settings.dutyTelegramChatId || ''}
                onChange={(e) => updateSettings({ dutyTelegramChatId: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Bot Token nhóm</label>
              <input
                type="text"
                className="input"
                placeholder="Để trống dùng chung Bot ở Cài đặt"
                value={settings.dutyTelegramToken || ''}
                onChange={(e) => updateSettings({ dutyTelegramToken: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Link Google Sheet Lịch trực</label>
              <input
                type="text"
                className="input"
                value={sheetUrl}
                onChange={(e) => updateSettings({ dutySheetUrl: e.target.value })}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.dutyAutoNotify !== false}
                onChange={(e) => updateSettings({ dutyAutoNotify: e.target.checked })}
              />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Tự động báo lịch trực vào nhóm mỗi ngày (08:00 sáng & 18:00 trước ca tối)
              </span>
            </label>
            <div className="flex items-center gap-2">
              <button onClick={handleActivateWebhook} disabled={settingWebhook} className="btn-primary btn-sm">
                <Bot size={14} /> {settingWebhook ? 'Đang kích hoạt...' : 'Kích hoạt Bot & Menu'}
              </button>
              <button onClick={handleSendGroupNow} className="btn-secondary btn-sm">
                <SendHorizontal size={14} /> Gửi test
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Balanced, Refined Today & Tomorrow Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Today Card */}
        <div className="card p-5 border-l-4 border-l-orange-500 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-orange-500" />
              </span>
              <span className="text-xs font-bold uppercase tracking-wider text-orange-600">
                Trực hôm nay · {todayInfo?.duty?.weekday || ''} {todayKey}
              </span>
            </div>
            {todayInfo?.duty?.week && (
              <span className="text-xs font-semibold text-slate-500 bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 rounded-full">
                {todayInfo.duty.week}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2.5">
            {todayInfo?.duty?.staff?.length ? (
              todayInfo.duty.staff.map((s, i) => {
                const st = memberStyle(s);
                return (
                  <div
                    key={i}
                    className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 px-3.5 py-2"
                  >
                    <span className={`h-8 w-8 rounded-lg flex items-center justify-center text-xs font-bold border ${st.bg}`}>
                      {initials(s)}
                    </span>
                    <span className="text-base font-bold text-slate-900 dark:text-slate-100">{s}</span>
                  </div>
                );
              })
            ) : (
              <div className="text-sm text-slate-400">{loading ? 'Đang đồng bộ...' : 'Chưa có dữ liệu hôm nay'}</div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-400">
              {todayContacts.map((c) => (
                <span key={c.name} className="inline-flex items-center gap-1 font-medium">
                  <Phone size={12} className="text-slate-400" />
                  <span className="text-slate-800 dark:text-slate-200 font-semibold">{c.name}:</span> {c.phone}
                </span>
              ))}
            </div>
            {todayInfo?.dayOff?.staff?.length ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 px-2.5 py-0.5 font-semibold">
                <Palmtree size={12} /> Nghỉ: {todayInfo.dayOff.staff.join(', ')}
              </span>
            ) : null}
          </div>
        </div>

        {/* Tomorrow Card */}
        <div className="card p-5 border-l-4 border-l-indigo-500 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-600 flex items-center gap-1.5">
              <CalendarDays size={14} /> Trực ngày mai · {tomorrowInfo?.duty?.weekday || ''} {tomorrowKey}
            </span>
            {tomorrowInfo?.duty?.week && (
              <span className="text-xs font-semibold text-slate-500 bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 rounded-full">
                {tomorrowInfo.duty.week}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2.5">
            {tomorrowInfo?.duty?.staff?.length ? (
              tomorrowInfo.duty.staff.map((s, i) => {
                const st = memberStyle(s);
                return (
                  <div
                    key={i}
                    className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 px-3.5 py-2"
                  >
                    <span className={`h-8 w-8 rounded-lg flex items-center justify-center text-xs font-bold border ${st.bg}`}>
                      {initials(s)}
                    </span>
                    <span className="text-base font-bold text-slate-900 dark:text-slate-100">{s}</span>
                  </div>
                );
              })
            ) : (
              <div className="text-sm text-slate-400">Chưa có dữ liệu ngày mai</div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-400">
              {tomorrowContacts.map((c) => (
                <span key={c.name} className="inline-flex items-center gap-1 font-medium">
                  <Phone size={12} className="text-slate-400" />
                  <span className="text-slate-800 dark:text-slate-200 font-semibold">{c.name}:</span> {c.phone}
                </span>
              ))}
            </div>
            {tomorrowInfo?.dayOff?.staff?.length ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200/80 px-2.5 py-0.5 font-semibold">
                <Palmtree size={12} /> Nghỉ: {tomorrowInfo.dayOff.staff.join(', ')}
              </span>
            ) : (
              <span className="text-slate-400">Không có lịch nghỉ</span>
            )}
          </div>
        </div>
      </div>

      {/* Search & Weekly Schedule Combined */}
      <div className="card overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[260px] max-w-md">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              className="input pl-9 py-1.5 text-sm"
              placeholder="Tìm theo tên thành viên hoặc ngày (VD: Văn Thiện, 02/12)..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-slate-500">Hiển thị {displayedWeeks.length} tuần</span>
            <button
              onClick={() => setShowAllWeeks((v) => !v)}
              className="text-xs font-semibold text-orange-600 hover:text-orange-700 hover:underline"
            >
              {showAllWeeks ? 'Chỉ xem từ tuần này' : 'Xem tất cả các tuần'}
            </button>
          </div>
        </div>

        {/* Live Search Result Strip */}
        {searchResults && (
          <div className="p-4 bg-slate-50/90 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-700 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Kết quả tìm kiếm: "{query}" ({searchResults.matchingShifts.length} ca trực)
              </span>
              {searchResults.matchingContacts.map((c) => (
                <span key={c.name} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 px-2.5 py-1 rounded-lg">
                  <Phone size={12} className="text-orange-500" /> {c.name}: {c.phone}
                </span>
              ))}
            </div>

            {searchResults.matchingShifts.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {searchResults.matchingShifts.slice(-12).map((s, idx) => (
                  <div key={idx} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 px-3 py-2 text-xs">
                    <div className="font-bold text-slate-900 dark:text-slate-100">{s.weekday} · {s.dateKey}</div>
                    <div className="text-[11px] text-slate-500 mb-1">{s.week}</div>
                    <div className="font-semibold text-orange-600">{s.staff.join(', ')}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-500">Không tìm thấy ca trực nào khớp.</div>
            )}

            {searchResults.matchingOffs.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] font-bold text-emerald-700">Lịch nghỉ:</span>
                {searchResults.matchingOffs.slice(-6).map((o, i) => (
                  <span key={i} className="text-[11px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-md">
                    {o.weekday} {o.dateKey}: {o.staff.join(', ')}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Crisp Modern Weekly Grid */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-3 px-4 border-b border-slate-200/80 dark:border-slate-700 whitespace-nowrap">Tuần</th>
                {['Thứ 7', 'Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6'].map((d) => (
                  <th key={d} className="py-3 px-3 border-b border-slate-200/80 dark:border-slate-700 min-w-[125px]">{d}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {displayedWeeks.map((w) => {
                const isThisWeek = w.days.some((d) => d.dateKey === todayKey);
                return (
                  <tr key={w.week} className={isThisWeek ? 'bg-orange-50/30 dark:bg-orange-950/10' : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'}>
                    <td className="py-3 px-4 align-top whitespace-nowrap border-r border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-1.5">
                        <span className={`font-bold text-[13px] ${isThisWeek ? 'text-orange-600' : 'text-slate-800 dark:text-slate-200'}`}>
                          {w.week}
                        </span>
                        {isThisWeek && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700">Hiện tại</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{w.weekRange}</div>
                    </td>
                    {w.days.map((d, i) => {
                      const isToday = d.dateKey === todayKey;
                      return (
                        <td
                          key={i}
                          className={`p-2.5 align-top border-r border-slate-100/80 dark:border-slate-800/80 ${
                            isToday ? 'bg-orange-50/90 dark:bg-orange-950/30 ring-2 ring-inset ring-orange-400/80' : ''
                          }`}
                        >
                          {d.dateKey ? (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <span className={`text-[11px] font-bold ${isToday ? 'text-orange-600' : 'text-slate-400'}`}>
                                  {d.dateKey}
                                </span>
                                {isToday && (
                                  <span className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-orange-600 text-white">
                                    Hôm nay
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-col gap-1">
                                {d.staff.map((st, idx) => {
                                  const sty = memberStyle(st);
                                  return (
                                    <span
                                      key={idx}
                                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11.5px] font-semibold ${sty.bg}`}
                                    >
                                      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${sty.dot}`} />
                                      <span className="truncate">{st}</span>
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Compact Team Contacts Strip */}
      <div className="card p-4">
        <div className="section-title">Danh bạ Team Support</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {(parsed?.contacts || []).map((c) => {
            const st = memberStyle(c.name);
            return (
              <div
                key={c.name}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/50 dark:bg-slate-800/50 dark:border-slate-700 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className={`h-2 w-2 rounded-full shrink-0 ${st.dot}`} />
                    <span className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">{c.name}</span>
                  </div>
                  <div className="text-[11px] font-medium text-slate-500 mt-0.5 pl-3.5">{c.phone}</div>
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(c.phone);
                    setCopiedPhone(c.phone);
                    setTimeout(() => setCopiedPhone(null), 1500);
                  }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-orange-600 hover:bg-white transition-colors shrink-0"
                  title="Copy SĐT"
                >
                  {copiedPhone === c.phone ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
