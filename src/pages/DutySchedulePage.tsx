import { useEffect, useMemo, useState } from 'react';
import {
  RefreshCw,
  Phone,
  Copy,
  Check,
  SendHorizontal,
  ExternalLink,
  Bot,
  Settings2,
  ChevronLeft,
  ChevronRight,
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
import { toast } from '../components/Toast';

function extractSheetId(url: string): string | null {
  const m = (url || '').match(/\/d\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : null;
}

const WEEKDAY_FULL: Record<string, string> = {
  T7: 'Thứ 7',
  CN: 'Chủ nhật',
  T2: 'Thứ 2',
  T3: 'Thứ 3',
  T4: 'Thứ 4',
  T5: 'Thứ 5',
  T6: 'Thứ 6',
};

const MEMBER_DOTS = [
  'bg-[#d9531e]',
  'bg-[#2563eb]',
  'bg-[#16a34a]',
  'bg-[#0284c7]',
  'bg-[#7c3aed]',
  'bg-[#ca8a04]',
  'bg-[#be123c]',
];

function memberDot(name: string) {
  const base = normalizeVN(name.split(':')[0]);
  let h = 0;
  for (let i = 0; i < base.length; i++) h = (h * 31 + base.charCodeAt(i)) % MEMBER_DOTS.length;
  return MEMBER_DOTS[Math.abs(h) % MEMBER_DOTS.length];
}

/** Kiểm tra ngày DD/MM đã qua so với hôm nay chưa (xử lý chuẩn giao thừa tháng 12 -> tháng 1) */
function isDateKeyPast(dateKey: string, now: Date): boolean {
  const m = String(dateKey || '').match(/^(\d{2})\/(\d{2})$/);
  if (!m) return false;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const curMonth = now.getMonth() + 1;
  let year = now.getFullYear();
  if (curMonth >= 11 && month <= 2) year += 1;
  else if (curMonth <= 2 && month >= 11) year -= 1;

  const target = new Date(year, month - 1, day, 0, 0, 0, 0);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  return target.getTime() < today.getTime();
}

export default function DutySchedulePage() {
  const settings = useStore((s) => s.settings);
  const updateSettings = useStore((s) => s.updateSettings);

  const sheetUrl = settings.dutySheetUrl || DEFAULT_DUTY_SHEET_URL;
  const gasUrl = settings.googleScriptUrl || '';
  const botToken = settings.dutyTelegramToken || settings.telegramToken || '';
  const groupChatId = settings.dutyTelegramChatId || '';

  const [parsed, setParsed] = useState<ParsedDutyData | null>(() => {
    try {
      const raw = sessionStorage.getItem('dvhl_duty_cache_v2');
      return raw ? (JSON.parse(raw) as ParsedDutyData) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedWeekIdx, setSelectedWeekIdx] = useState<number | null>(null);
  const [selectedMember, setSelectedMember] = useState<string>('ALL');
  const [showPast, setShowPast] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);
  const [settingWebhook, setSettingWebhook] = useState(false);

  const fetchDuty = async () => {
    const id = extractSheetId(sheetUrl);
    if (!id || !gasUrl) {
      setError('Thiếu link Google Sheet lịch trực hoặc Webhook URL trong Cài đặt');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${gasUrl}?id=${id}`);
      const json = await res.json();
      if (!json.success || !json.data) {
        throw new Error(json.error || 'Không đọc được dữ liệu từ Google Sheet');
      }
      const next = parseDutySheet(json.data);
      setParsed(next);
      try {
        sessionStorage.setItem('dvhl_duty_cache_v2', JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
    } catch (e: any) {
      setError(e?.message || 'Lỗi kết nối khi tải lịch trực');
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
    if (!parsed) return 0;
    const idx = parsed.weeks.findIndex((w) => w.days.some((d) => d.dateKey === todayKey));
    return idx >= 0 ? idx : Math.max(0, parsed.weeks.length - 1);
  }, [parsed, todayKey]);

  const minWeekIdx = showPast ? 0 : currentWeekIdx;
  const activeWeekIdx = selectedWeekIdx !== null ? Math.max(minWeekIdx, selectedWeekIdx) : currentWeekIdx;
  const activeWeek = parsed?.weeks[activeWeekIdx] || null;
  const visibleWeekDays = useMemo(() => {
    if (!activeWeek) return [];
    if (showPast) return activeWeek.days;
    return activeWeek.days.filter((d) => d.dateKey && !isDateKeyPast(d.dateKey, now));
  }, [activeWeek, showPast, todayKey]);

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

  const memberSchedule = useMemo(() => {
    if (!parsed || selectedMember === 'ALL') return null;
    const q = normalizeVN(selectedMember);
    const weeksPool = showPast ? parsed.weeks : parsed.weeks.slice(Math.max(0, currentWeekIdx));
    const shifts = weeksPool.flatMap((w) =>
      w.days
        .filter(
          (d) =>
            d.staff.some((s) => normalizeVN(s).includes(q)) &&
            (showPast || !isDateKeyPast(d.dateKey, now)),
        )
        .map((d) => ({ week: w.week, ...d })),
    );
    const offs = parsed.dayOffs.filter(
      (o) =>
        o.staff.some((s) => normalizeVN(s).includes(q)) &&
        (showPast || !isDateKeyPast(o.dateKey, now)),
    );
    const contact = parsed.contacts.find((c) => normalizeVN(c.name).includes(q));
    return { shifts, offs, contact };
  }, [parsed, selectedMember, currentWeekIdx, showPast, todayKey]);

  const handleSendGroupNow = async () => {
    if (!parsed) return;
    if (!botToken || !groupChatId) {
      setShowConfig(true);
      toast.error('Vui lòng nhập Group Chat ID trong mục Nhóm Telegram');
      return;
    }
    const msg = buildDailyDutyTelegramMessage(parsed);
    await sendTelegramMessage(botToken, groupChatId, msg);
    toast.success('Đã gửi thông báo lịch trực hôm nay vào nhóm Telegram');
  };

  const handleActivateWebhook = async () => {
    if (!botToken) return toast.error('Vui lòng nhập Bot Token trước');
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
      if (json.ok) toast.success('Đã kích hoạt Bot và Menu tìm kiếm trong nhóm Telegram');
      else toast.error('Lỗi setWebhook: ' + (json.description || 'Unknown'));
    } catch {
      toast.error('Lỗi kết nối tới Telegram API');
    } finally {
      setSettingWebhook(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Lịch trực team</h1>
          <p className="page-sub">{parsed?.shiftInfo || 'Ca tối: 9:00–13:00 & 18:30–22:00 (Từ T2 - CN)'}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a href={sheetUrl} target="_blank" rel="noreferrer" className="btn-secondary btn-sm">
            Mở Sheet <ExternalLink size={14} strokeWidth={1.5} />
          </a>
          <button onClick={fetchDuty} disabled={loading} className="btn-secondary btn-sm">
            <RefreshCw size={14} strokeWidth={1.5} className={loading ? 'animate-spin' : ''} />
            {loading ? 'Đang tải' : 'Đồng bộ'}
          </button>
          <button onClick={() => setShowConfig((v) => !v)} className="btn-secondary btn-sm">
            <Settings2 size={14} strokeWidth={1.5} /> Nhóm Telegram
          </button>
          <button onClick={handleSendGroupNow} disabled={!parsed} className="btn-primary btn-sm">
            <SendHorizontal size={14} strokeWidth={1.5} /> Báo nhóm hôm nay
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#dc2626]/25 bg-[#fef2f2] px-4 py-3 text-sm text-[#b91c1c]">
          {error}
        </div>
      )}

      {/* Collapsible Telegram Group Config */}
      {showConfig && (
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Bot size={16} strokeWidth={1.5} className="text-[var(--text-muted)]" />
              Cài đặt nhóm Telegram và bot tìm kiếm
            </div>
            <button onClick={() => setShowConfig(false)} className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]">
              Đóng
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="label">Group Chat ID</label>
              <input type="text" className="input font-mono" placeholder="-100..." value={settings.dutyTelegramChatId || ''} onChange={(e) => updateSettings({ dutyTelegramChatId: e.target.value })} />
            </div>
            <div>
              <label className="label">Bot Token nhóm</label>
              <input type="text" className="input font-mono" placeholder="Để trống dùng bot ở Cài đặt" value={settings.dutyTelegramToken || ''} onChange={(e) => updateSettings({ dutyTelegramToken: e.target.value })} />
            </div>
            <div>
              <label className="label">Link Google Sheet</label>
              <input type="text" className="input" value={sheetUrl} onChange={(e) => updateSettings({ dutySheetUrl: e.target.value })} />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 cursor-pointer text-[13px] text-[var(--text-secondary)]">
              <input type="checkbox" checked={settings.dutyAutoNotify !== false} onChange={(e) => updateSettings({ dutyAutoNotify: e.target.checked })} />
              Tự động báo lịch trực vào nhóm mỗi ngày lúc 08:00 và 18:00
            </label>
            <div className="flex gap-2">
              <button onClick={handleActivateWebhook} disabled={settingWebhook} className="btn-primary btn-sm">
                {settingWebhook ? 'Đang kích hoạt' : 'Kích hoạt Bot và Menu'}
              </button>
              <button onClick={handleSendGroupNow} className="btn-secondary btn-sm">Gửi thử</button>
            </div>
          </div>
        </div>
      )}

      {/* Today & Tomorrow Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-secondary)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
              Hôm nay · {WEEKDAY_FULL[todayInfo?.duty?.weekday || ''] || todayInfo?.duty?.weekday || ''} <span className="font-mono">{todayKey}</span>
            </div>
            {todayInfo?.duty?.week && <span className="text-xs font-mono text-[var(--text-muted)]">{todayInfo.duty.week}</span>}
          </div>

          <div className="flex flex-wrap gap-2">
            {todayInfo?.duty?.staff?.length ? (
              todayInfo.duty.staff.map((s, i) => (
                <span key={i} className="inline-flex items-center gap-2 rounded-lg bg-[var(--bg-raised)] px-3 py-1.5 text-[15px] font-medium text-[var(--text-primary)]">
                  <span className={`h-2 w-2 rounded-full ${memberDot(s)}`} />
                  {s}
                </span>
              ))
            ) : (
              <span className="text-sm text-[var(--text-muted)]">{loading ? 'Đang tải' : 'Chưa có lịch trực'}</span>
            )}
          </div>

          <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <div className="flex flex-wrap gap-3">
              {todayContacts.map((c) => (
                <span key={c.name} className="inline-flex items-center gap-1.5">
                  <Phone size={12} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                  <span>{c.name}</span>
                  <span className="font-mono text-[var(--text-muted)]">{c.phone}</span>
                </span>
              ))}
            </div>
            {todayInfo?.dayOff?.staff?.length ? (
              <span className="text-[#15803d] font-medium">Nghỉ: {todayInfo.dayOff.staff.join(', ')}</span>
            ) : null}
          </div>
        </div>

        <div className="card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-secondary)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-muted)]" />
              Ngày mai · {WEEKDAY_FULL[tomorrowInfo?.duty?.weekday || ''] || tomorrowInfo?.duty?.weekday || ''} <span className="font-mono">{tomorrowKey}</span>
            </div>
            {tomorrowInfo?.duty?.week && <span className="text-xs font-mono text-[var(--text-muted)]">{tomorrowInfo.duty.week}</span>}
          </div>

          <div className="flex flex-wrap gap-2">
            {tomorrowInfo?.duty?.staff?.length ? (
              tomorrowInfo.duty.staff.map((s, i) => (
                <span key={i} className="inline-flex items-center gap-2 rounded-lg bg-[var(--bg-raised)] px-3 py-1.5 text-[15px] font-medium text-[var(--text-primary)]">
                  <span className={`h-2 w-2 rounded-full ${memberDot(s)}`} />
                  {s}
                </span>
              ))
            ) : (
              <span className="text-sm text-[var(--text-muted)]">Chưa có lịch trực</span>
            )}
          </div>

          <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <div className="flex flex-wrap gap-3">
              {tomorrowContacts.map((c) => (
                <span key={c.name} className="inline-flex items-center gap-1.5">
                  <Phone size={12} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                  <span>{c.name}</span>
                  <span className="font-mono text-[var(--text-muted)]">{c.phone}</span>
                </span>
              ))}
            </div>
            {tomorrowInfo?.dayOff?.staff?.length ? (
              <span className="text-[#a16207] font-medium">Nghỉ: {tomorrowInfo.dayOff.staff.join(', ')}</span>
            ) : (
              <span className="text-[var(--text-muted)]">Không có lịch nghỉ</span>
            )}
          </div>
        </div>
      </div>

      {/* Member Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-[var(--text-muted)] mr-1">Thành viên:</span>
        <button
          onClick={() => setSelectedMember('ALL')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
            selectedMember === 'ALL'
              ? 'bg-[var(--text-primary)] text-[var(--bg-card)] border-transparent'
              : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:bg-[var(--bg-raised)]'
          }`}
        >
          Tất cả
        </button>
        {memberList.map((name) => {
          const active = selectedMember === name;
          return (
            <button
              key={name}
              onClick={() => setSelectedMember(active ? 'ALL' : name)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                active
                  ? 'bg-[var(--text-primary)] text-[var(--bg-card)] border-transparent'
                  : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:bg-[var(--bg-raised)]'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-[var(--accent)]' : memberDot(name)}`} />
              {name}
            </button>
          );
        })}
      </div>

      {/* Filtered Member View OR 7-Day Week Cards */}
      {selectedMember !== 'ALL' && memberSchedule ? (
        <div className="card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-hairline)]">
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                Lịch trực sắp tới của {selectedMember} <span className="font-mono text-xs text-[var(--text-muted)]">({memberSchedule.shifts.length} ca)</span>
              </h2>
              {memberSchedule.contact && (
                <p className="text-xs text-[var(--text-muted)] mt-0.5 font-mono">{memberSchedule.contact.phone}</p>
              )}
            </div>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showPast}
                  onChange={(e) => setShowPast(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Hiện lịch đã qua
              </label>
              <button onClick={() => setSelectedMember('ALL')} className="btn-secondary btn-sm">
                Xem theo tuần
              </button>
            </div>
          </div>

          {memberSchedule.shifts.length === 0 ? (
            <div className="py-8 text-center text-sm text-[var(--text-muted)]">Không có ca trực từ tuần này trở đi</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {memberSchedule.shifts.map((s, idx) => {
                const isToday = s.dateKey === todayKey;
                return (
                  <div
                    key={idx}
                    className={`rounded-lg border p-3.5 ${
                      isToday ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border-hairline)] bg-[var(--bg-page)]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-sm text-[var(--text-primary)]">
                        {WEEKDAY_FULL[s.weekday] || s.weekday} · <span className="font-mono">{s.dateKey}</span>
                      </span>
                      <span className="text-xs font-mono text-[var(--text-muted)]">{isToday ? 'Hôm nay' : s.week}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {s.staff.map((st, i) => (
                        <span key={i} className="inline-flex items-center gap-1.5 text-xs font-medium bg-[var(--bg-card)] border border-[var(--border-hairline)] px-2 py-1 rounded-md">
                          <span className={`h-1.5 w-1.5 rounded-full ${memberDot(st)}`} />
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
            <div className="pt-3 border-t border-[var(--border-hairline)]">
              <div className="text-xs font-medium text-[var(--text-secondary)] mb-2">Lịch nghỉ luân phiên gần nhất</div>
              <div className="flex flex-wrap gap-2">
                {memberSchedule.offs.map((o, i) => (
                  <span key={i} className="text-xs font-mono bg-[var(--bg-raised)] text-[var(--text-primary)] px-2.5 py-1 rounded-md">
                    {WEEKDAY_FULL[o.weekday] || o.weekday} {o.dateKey} ({o.week})
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                disabled={!parsed || activeWeekIdx <= minWeekIdx}
                onClick={() => setSelectedWeekIdx(Math.max(minWeekIdx, activeWeekIdx - 1))}
                className="btn-secondary btn-sm"
              >
                <ChevronLeft size={15} strokeWidth={1.5} /> Tuần trước
              </button>
              <div className="px-3 py-1.5 rounded-lg bg-[var(--bg-raised)] text-sm font-medium text-[var(--text-primary)]">
                {activeWeek?.week || 'Đang tải'}
                {activeWeek?.weekRange && (
                  <span className="font-mono text-xs text-[var(--text-secondary)] ml-2">{activeWeek.weekRange}</span>
                )}
              </div>
              <button
                disabled={!parsed || activeWeekIdx >= parsed.weeks.length - 1}
                onClick={() => parsed && setSelectedWeekIdx(Math.min(parsed.weeks.length - 1, activeWeekIdx + 1))}
                className="btn-secondary btn-sm"
              >
                Tuần sau <ChevronRight size={15} strokeWidth={1.5} />
              </button>
            </div>

            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showPast}
                  onChange={(e) => setShowPast(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                Hiện lịch đã qua
              </label>
              {activeWeekIdx !== currentWeekIdx && (
                <button onClick={() => setSelectedWeekIdx(currentWeekIdx)} className="text-xs font-medium text-[var(--accent)] hover:underline">
                  Về tuần hiện tại
                </button>
              )}
            </div>
          </div>

          {activeWeek ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
              {visibleWeekDays.map((d, idx) => {
                const isToday = d.dateKey === todayKey;
                const dayOff = parsed?.dayOffs.find((o) => o.dateKey === d.dateKey);
                return (
                  <div
                    key={idx}
                    className={`rounded-lg border p-3.5 flex flex-col justify-between gap-3 ${
                      isToday
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-page)]/50'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-3">
                        <div>
                          <div className={`text-xs font-medium ${isToday ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`}>
                            {WEEKDAY_FULL[d.weekday] || d.weekday}
                          </div>
                          <div className="text-base font-semibold font-mono text-[var(--text-primary)] mt-0.5">
                            {d.dateKey || '—'}
                          </div>
                        </div>
                        {isToday && <span className="h-2 w-2 rounded-full bg-[var(--accent)]" title="Hôm nay" />}
                      </div>

                      <div className="space-y-1.5">
                        {d.staff.length > 0 ? (
                          d.staff.map((st, i) => (
                            <div
                              key={i}
                              className="rounded-md bg-[var(--bg-card)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-[13px] font-medium text-[var(--text-primary)] flex items-center gap-2"
                            >
                              <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${memberDot(st)}`} />
                              <span>{st}</span>
                            </div>
                          ))
                        ) : (
                          <div className="text-xs text-[var(--text-muted)]">Trống</div>
                        )}
                      </div>
                    </div>

                    {dayOff && dayOff.staff.length > 0 && (
                      <div className="pt-2 border-t border-[var(--border-hairline)] text-xs font-semibold text-[#15803d]">
                        Nghỉ bù: {dayOff.staff.join(', ')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-10 text-center text-sm text-[var(--text-muted)]">
              {loading ? 'Đang tải lịch trực' : 'Chưa có dữ liệu'}
            </div>
          )}
        </div>
      )}

      {/* Team Directory */}
      <div className="card p-5">
        <div className="section-title">Danh bạ team support</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {(parsed?.contacts || []).map((c) => (
            <div
              key={c.name}
              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-page)]/50 px-3 py-2"
            >
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">{c.name}</div>
                <div className="text-xs font-mono text-[var(--text-muted)] mt-0.5">{c.phone}</div>
              </div>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(c.phone);
                  setCopiedPhone(c.phone);
                  setTimeout(() => setCopiedPhone(null), 1500);
                }}
                className="btn-ghost btn-sm !p-1.5 shrink-0"
                title="Copy SĐT"
              >
                {copiedPhone === c.phone ? <Check size={14} strokeWidth={1.5} className="text-[#16a34a]" /> : <Copy size={14} strokeWidth={1.5} />}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
