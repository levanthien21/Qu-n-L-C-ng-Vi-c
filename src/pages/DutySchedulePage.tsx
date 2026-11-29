import { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  RefreshCw,
  Phone,
  Copy,
  Check,
  SendHorizontal,
  ExternalLink,
  Bot,
  Palmtree,
  Clock,
  Settings2,
  ChevronLeft,
  ChevronRight,
  Users,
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

const WEEKDAY_FULL: Record<string, string> = {
  T7: 'Thứ 7',
  CN: 'Chủ Nhật',
  T2: 'Thứ 2',
  T3: 'Thứ 3',
  T4: 'Thứ 4',
  T5: 'Thứ 5',
  T6: 'Thứ 6',
};

const MEMBER_COLORS = [
  { pill: 'bg-orange-100 text-orange-800 border-orange-300', dot: 'bg-orange-500' },
  { pill: 'bg-indigo-100 text-indigo-800 border-indigo-300', dot: 'bg-indigo-500' },
  { pill: 'bg-emerald-100 text-emerald-800 border-emerald-300', dot: 'bg-emerald-500' },
  { pill: 'bg-sky-100 text-sky-800 border-sky-300', dot: 'bg-sky-500' },
  { pill: 'bg-violet-100 text-violet-800 border-violet-300', dot: 'bg-violet-500' },
  { pill: 'bg-rose-100 text-rose-800 border-rose-300', dot: 'bg-rose-500' },
  { pill: 'bg-amber-100 text-amber-900 border-amber-300', dot: 'bg-amber-500' },
];

function memberColor(name: string) {
  const base = normalizeVN(name.split(':')[0]);
  let h = 0;
  for (let i = 0; i < base.length; i++) h = (h * 31 + base.charCodeAt(i)) % MEMBER_COLORS.length;
  return MEMBER_COLORS[Math.abs(h) % MEMBER_COLORS.length];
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
  const [selectedWeekIdx, setSelectedWeekIdx] = useState<number | null>(null);
  const [selectedMember, setSelectedMember] = useState<string>('ALL');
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

  const currentWeekIdx = useMemo(() => {
    if (!parsed) return 0;
    const idx = parsed.weeks.findIndex((w) => w.days.some((d) => d.dateKey === todayKey));
    return idx >= 0 ? idx : Math.max(0, parsed.weeks.length - 1);
  }, [parsed, todayKey]);

  const activeWeekIdx = selectedWeekIdx !== null ? selectedWeekIdx : currentWeekIdx;
  const activeWeek = parsed?.weeks[activeWeekIdx] || null;

  // All team members for 1-click filter pills
  const memberList = useMemo(() => {
    if (!parsed) return [];
    const set = new Set<string>();
    parsed.contacts.forEach((c) => set.add(c.name));
    parsed.entries.slice(-42).forEach((e) => {
      e.staff.forEach((s) => {
        const clean = s.split(':')[0].trim();
        if (clean && clean.length <= 22) set.add(clean);
      });
    });
    return Array.from(set);
  }, [parsed]);

  // Shifts for selected member (from current week onward)
  const memberSchedule = useMemo(() => {
    if (!parsed || selectedMember === 'ALL') return null;
    const q = normalizeVN(selectedMember);
    const futureWeeks = parsed.weeks.slice(Math.max(0, currentWeekIdx));
    const shifts = futureWeeks.flatMap((w) =>
      w.days
        .filter((d) => d.staff.some((s) => normalizeVN(s).includes(q)))
        .map((d) => ({ week: w.week, ...d })),
    );
    const offs = parsed.dayOffs.filter((o) => o.staff.some((s) => normalizeVN(s).includes(q))).slice(-6);
    const contact = parsed.contacts.find((c) => normalizeVN(c.name).includes(q));
    return { shifts, offs, contact };
  }, [parsed, selectedMember, currentWeekIdx]);

  const handleSendGroupNow = async () => {
    if (!parsed) return;
    if (!botToken || !groupChatId) {
      setShowConfig(true);
      alert('Vui lòng nhập Group Chat ID trong mục Cấu hình Nhóm Tele!');
      return;
    }
    const msg = buildDailyDutyTelegramMessage(parsed);
    await sendTelegramMessage(botToken, groupChatId, msg);
    alert('Đã gửi thông báo Lịch trực hôm nay vào nhóm Telegram!');
  };

  const handleActivateWebhook = async () => {
    if (!botToken) return alert('Vui lòng nhập Bot Token trước!');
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
      if (json.ok) alert('Kích hoạt Bot & Menu tìm kiếm trong nhóm Telegram thành công!');
      else alert('Lỗi setWebhook: ' + (json.description || 'Unknown'));
    } catch {
      alert('Lỗi kết nối tới Telegram API!');
    } finally {
      setSettingWebhook(false);
    }
  };

  return (
    <div className="space-y-5 pb-14">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ShieldCheck className="text-orange-500" size={22} />
            Lịch trực Team Support
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
            <Clock size={12} /> {parsed?.shiftInfo || 'Ca tối: 9:00–13:00 & 18:30–22:00 (Từ T2 - CN)'}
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
            <Settings2 size={13} /> Nhóm Tele
          </button>
          <button onClick={handleSendGroupNow} disabled={!parsed} className="btn-primary btn-sm">
            <SendHorizontal size={13} /> Báo nhóm hôm nay
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</div>
      )}

      {/* Collapsible Telegram Group Config */}
      {showConfig && (
        <div className="card p-4 space-y-3 border-orange-200">
          <div className="flex items-center justify-between">
            <div className="font-bold text-sm text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <Bot size={16} className="text-orange-500" /> Cấu hình Nhóm Telegram & Bot Menu
            </div>
            <button onClick={() => setShowConfig(false)} className="text-xs text-slate-500 hover:text-slate-800">Đóng</button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="label">Group Chat ID</label>
              <input type="text" className="input" placeholder="-100..." value={settings.dutyTelegramChatId || ''} onChange={(e) => updateSettings({ dutyTelegramChatId: e.target.value })} />
            </div>
            <div>
              <label className="label">Bot Token nhóm</label>
              <input type="text" className="input" placeholder="Để trống dùng Bot ở Cài đặt" value={settings.dutyTelegramToken || ''} onChange={(e) => updateSettings({ dutyTelegramToken: e.target.value })} />
            </div>
            <div>
              <label className="label">Link Google Sheet</label>
              <input type="text" className="input" value={sheetUrl} onChange={(e) => updateSettings({ dutySheetUrl: e.target.value })} />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
              <input type="checkbox" checked={settings.dutyAutoNotify !== false} onChange={(e) => updateSettings({ dutyAutoNotify: e.target.checked })} />
              Tự động báo lịch trực vào nhóm mỗi ngày (08:00 sáng & 18:00 trước ca tối)
            </label>
            <div className="flex gap-2">
              <button onClick={handleActivateWebhook} disabled={settingWebhook} className="btn-primary btn-sm">
                <Bot size={13} /> {settingWebhook ? 'Đang kích hoạt...' : 'Kích hoạt Bot & Menu'}
              </button>
              <button onClick={handleSendGroupNow} className="btn-secondary btn-sm">Gửi test</button>
            </div>
          </div>
        </div>
      )}

      {/* Compact Today & Tomorrow Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div className="card p-4 border-l-4 border-l-orange-500 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-orange-600">
              Hôm nay · {WEEKDAY_FULL[todayInfo?.duty?.weekday || ''] || todayInfo?.duty?.weekday || ''} ({todayKey})
            </span>
            {todayInfo?.duty?.week && <span className="text-xs font-semibold text-slate-500">{todayInfo.duty.week}</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {todayInfo?.duty?.staff?.length ? (
              todayInfo.duty.staff.map((s, i) => (
                <span key={i} className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-bold ${memberColor(s).pill}`}>
                  <span className={`h-2 w-2 rounded-full ${memberColor(s).dot}`} /> {s}
                </span>
              ))
            ) : (
              <span className="text-sm text-slate-400">{loading ? 'Đang tải...' : 'Chưa có lịch'}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-1 border-t border-orange-100/80 dark:border-slate-800">
            <div className="flex flex-wrap gap-3">
              {todayContacts.map((c) => (
                <span key={c.name} className="inline-flex items-center gap-1">
                  <Phone size={11} className="text-orange-500" /> <b>{c.name}:</b> {c.phone}
                </span>
              ))}
            </div>
            {todayInfo?.dayOff?.staff?.length ? (
              <span className="text-emerald-700 font-semibold flex items-center gap-1">
                <Palmtree size={12} /> Nghỉ: {todayInfo.dayOff.staff.join(', ')}
              </span>
            ) : null}
          </div>
        </div>

        <div className="card p-4 border-l-4 border-l-indigo-500 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-indigo-600">
              Ngày mai · {WEEKDAY_FULL[tomorrowInfo?.duty?.weekday || ''] || tomorrowInfo?.duty?.weekday || ''} ({tomorrowKey})
            </span>
            {tomorrowInfo?.duty?.week && <span className="text-xs font-semibold text-slate-500">{tomorrowInfo.duty.week}</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {tomorrowInfo?.duty?.staff?.length ? (
              tomorrowInfo.duty.staff.map((s, i) => (
                <span key={i} className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-bold ${memberColor(s).pill}`}>
                  <span className={`h-2 w-2 rounded-full ${memberColor(s).dot}`} /> {s}
                </span>
              ))
            ) : (
              <span className="text-sm text-slate-400">Chưa có lịch</span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-1 border-t border-orange-100/80 dark:border-slate-800">
            <span className="text-slate-500">Chuẩn bị ca trực ngày mai</span>
            {tomorrowInfo?.dayOff?.staff?.length ? (
              <span className="text-amber-700 font-semibold flex items-center gap-1">
                <Palmtree size={12} /> Nghỉ: {tomorrowInfo.dayOff.staff.join(', ')}
              </span>
            ) : (
              <span className="text-slate-400">Không có lịch nghỉ</span>
            )}
          </div>
        </div>
      </div>

      {/* 1-Click Member Filter Pills */}
      <div className="card p-3.5 flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5 mr-1">
          <Users size={14} className="text-orange-500" /> Lọc theo thành viên:
        </span>
        <button
          onClick={() => setSelectedMember('ALL')}
          className={`px-3 py-1 rounded-full text-xs font-bold border transition-all ${
            selectedMember === 'ALL'
              ? 'bg-orange-500 text-white border-orange-500 shadow-sm'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-orange-200 hover:bg-orange-50'
          }`}
        >
          Tất cả (Xem theo tuần)
        </button>
        {memberList.map((name) => {
          const active = selectedMember === name;
          return (
            <button
              key={name}
              onClick={() => setSelectedMember(active ? 'ALL' : name)}
              className={`px-3 py-1 rounded-full text-xs font-bold border transition-all ${
                active
                  ? 'bg-orange-500 text-white border-orange-500 shadow-sm'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 hover:border-orange-300 hover:bg-orange-50'
              }`}
            >
              {name}
            </button>
          );
        })}
      </div>

      {/* Mode 1: Filtered Member Upcoming Shifts */}
      {selectedMember !== 'ALL' && memberSchedule ? (
        <div className="card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-orange-100 dark:border-slate-800">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Lịch trực sắp tới của {selectedMember} ({memberSchedule.shifts.length} ca)
              </h2>
              {memberSchedule.contact && (
                <p className="text-xs text-slate-500 mt-0.5">SĐT liên hệ: <b>{memberSchedule.contact.phone}</b></p>
              )}
            </div>
            <button onClick={() => setSelectedMember('ALL')} className="btn-secondary btn-sm">
              Quay lại xem cả tuần
            </button>
          </div>

          {memberSchedule.shifts.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-400">Không có ca trực nào từ tuần này trở đi.</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {memberSchedule.shifts.map((s, idx) => {
                const isToday = s.dateKey === todayKey;
                return (
                  <div
                    key={idx}
                    className={`rounded-xl border p-3.5 ${
                      isToday ? 'border-orange-400 bg-orange-50/70' : 'border-slate-200 bg-white dark:bg-slate-800/60 dark:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                        {WEEKDAY_FULL[s.weekday] || s.weekday} · {s.dateKey}
                      </span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${isToday ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-600'}`}>
                        {isToday ? 'Hôm nay' : s.week}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {s.staff.map((st, i) => (
                        <span key={i} className={`text-xs font-bold px-2.5 py-1 rounded-lg border ${memberColor(st).pill}`}>
                          {st}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {memberSchedule.offs.length > 0 && (
            <div className="pt-3 border-t border-orange-100 dark:border-slate-800">
              <div className="text-xs font-bold text-emerald-700 mb-2 flex items-center gap-1.5">
                <Palmtree size={14} /> Lịch nghỉ luân phiên gần nhất của {selectedMember}:
              </div>
              <div className="flex flex-wrap gap-2">
                {memberSchedule.offs.map((o, i) => (
                  <span key={i} className="text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-1 rounded-lg">
                    {WEEKDAY_FULL[o.weekday] || o.weekday} {o.dateKey} ({o.week})
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Mode 2: Easy-to-read 7-Day Card Grid with Week Switcher */
        <div className="card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                disabled={!parsed || activeWeekIdx <= 0}
                onClick={() => setSelectedWeekIdx(Math.max(0, activeWeekIdx - 1))}
                className="btn-secondary btn-sm"
              >
                <ChevronLeft size={15} /> Tuần trước
              </button>
              <div className="px-3 py-1 rounded-xl bg-orange-50 border border-orange-200 text-center">
                <span className="font-bold text-sm text-orange-700">{activeWeek?.week || '...'}</span>
                {activeWeek?.weekRange && (
                  <span className="text-xs font-medium text-slate-600 ml-2">({activeWeek.weekRange})</span>
                )}
              </div>
              <button
                disabled={!parsed || activeWeekIdx >= parsed.weeks.length - 1}
                onClick={() => parsed && setSelectedWeekIdx(Math.min(parsed.weeks.length - 1, activeWeekIdx + 1))}
                className="btn-secondary btn-sm"
              >
                Tuần sau <ChevronRight size={15} />
              </button>
            </div>

            {activeWeekIdx !== currentWeekIdx && (
              <button onClick={() => setSelectedWeekIdx(currentWeekIdx)} className="text-xs font-bold text-orange-600 hover:underline">
                Quay về tuần hiện tại
              </button>
            )}
          </div>

          {activeWeek ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
              {activeWeek.days.map((d, idx) => {
                const isToday = d.dateKey === todayKey;
                const dayOff = parsed?.dayOffs.find((o) => o.dateKey === d.dateKey);
                return (
                  <div
                    key={idx}
                    className={`rounded-2xl border p-3.5 flex flex-col justify-between gap-3 transition-all ${
                      isToday
                        ? 'border-orange-500 bg-orange-50/80 ring-2 ring-orange-400/40 shadow-md shadow-orange-500/10'
                        : 'border-slate-200/90 bg-white dark:bg-slate-800/70 dark:border-slate-700 hover:border-orange-300'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-2.5">
                        <div>
                          <div className={`text-xs font-bold uppercase ${isToday ? 'text-orange-600' : 'text-slate-500'}`}>
                            {WEEKDAY_FULL[d.weekday] || d.weekday}
                          </div>
                          <div className="text-lg font-extrabold text-slate-900 dark:text-slate-100 leading-tight">
                            {d.dateKey || '—'}
                          </div>
                        </div>
                        {isToday && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-500 text-white">
                            Hôm nay
                          </span>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        {d.staff.length > 0 ? (
                          d.staff.map((st, i) => (
                            <div
                              key={i}
                              className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold flex items-center gap-1.5 ${memberColor(st).pill}`}
                            >
                              <span className={`h-2 w-2 rounded-full shrink-0 ${memberColor(st).dot}`} />
                              <span>{st}</span>
                            </div>
                          ))
                        ) : (
                          <div className="text-xs text-slate-400 italic">Trống</div>
                        )}
                      </div>
                    </div>

                    {dayOff && dayOff.staff.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-700 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-start gap-1">
                        <Palmtree size={12} className="shrink-0 mt-0.5" />
                        <span>Nghỉ: {dayOff.staff.join(', ')}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-10 text-center text-sm text-slate-400">
              {loading ? 'Đang đồng bộ lịch trực...' : 'Chưa có dữ liệu lịch trực.'}
            </div>
          )}
        </div>
      )}

      {/* Team Phone Directory */}
      <div className="card p-4">
        <div className="section-title">Danh bạ Team Support</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {(parsed?.contacts || []).map((c) => (
            <div
              key={c.name}
              className="flex items-center justify-between gap-2 rounded-xl border border-orange-100 bg-white dark:bg-slate-800/60 dark:border-slate-700 px-3 py-2 shadow-sm"
            >
              <div className="min-w-0">
                <div className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">{c.name}</div>
                <div className="text-[11px] font-semibold text-orange-600 mt-0.5">{c.phone}</div>
              </div>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(c.phone);
                  setCopiedPhone(c.phone);
                  setTimeout(() => setCopiedPhone(null), 1500);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-orange-600 hover:bg-orange-50 transition-colors shrink-0"
                title="Copy SĐT"
              >
                {copiedPhone === c.phone ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
