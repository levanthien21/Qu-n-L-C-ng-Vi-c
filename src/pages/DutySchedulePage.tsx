import { useEffect, useMemo, useState } from 'react';
import {
  ShieldAlert,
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
      alert('Vui lòng nhập Group Chat ID (và Bot Token nếu dùng bot riêng) ở khung cấu hình bên dưới!');
      return;
    }
    const msg = buildDailyDutyTelegramMessage(parsed);
    await sendTelegramMessage(botToken, groupChatId, msg);
    alert('✅ Đã gửi thông báo Lịch trực hôm nay vào nhóm Telegram!');
  };

  const handleActivateWebhook = async () => {
    if (!botToken) {
      alert('Vui lòng nhập Bot Token trước khi kích hoạt Bot tìm kiếm!');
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
        alert(
          '✅ Kích hoạt Bot tìm kiếm trong nhóm Telegram thành công!\n\nCác thành viên trong nhóm bây giờ có thể gõ:\n• /homnay — Xem ai trực hôm nay\n• /ngaymai — Xem lịch ngày mai\n• /tuan — Xem lịch cả tuần\n• /tim Thiện hoặc /tim 02/12 — Tra cứu theo tên hoặc ngày\n• /sdt — Tra cứu SĐT đồng nghiệp\n• /nghi — Xem lịch nghỉ luân phiên',
        );
      } else {
        alert('❌ Lỗi setWebhook: ' + (json.description || 'Unknown'));
      }
    } catch {
      alert('❌ Lỗi kết nối tới Telegram API!');
    } finally {
      setSettingWebhook(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-red-500 text-white shadow-md shadow-orange-500/30">
              <ShieldAlert size={17} />
            </span>
            Lịch trực Ca Tối & Nhóm Telegram Team
          </h1>
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mt-1">
            {parsed?.shiftInfo || 'Ca tối: 9:00–13:00 & 18:30–22:00 (Từ T2 - CN)'} · Tự động báo nhóm Telegram mỗi ngày & hỗ trợ tra cứu ngay trong nhóm.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a href={sheetUrl} target="_blank" rel="noreferrer" className="btn-secondary btn-sm">
            Mở File Sheet <ExternalLink size={13} />
          </a>
          <button onClick={fetchDuty} disabled={loading} className="btn-secondary btn-sm">
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            {loading ? 'Đang đồng bộ...' : 'Đồng bộ Sheet'}
          </button>
          <button onClick={handleSendGroupNow} disabled={!parsed} className="btn-primary btn-sm">
            <SendHorizontal size={13} /> Gửi lịch hôm nay vào nhóm
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          ⚠️ {error}
        </div>
      )}

      {/* Today & Tomorrow Spotlight */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-gradient-to-br from-orange-500 via-orange-600 to-red-600 p-5 text-white shadow-lg shadow-orange-500/30">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-bold backdrop-blur-sm">
              <Clock size={13} /> TRỰC HÔM NAY · {todayInfo?.duty?.weekday || ''} {todayKey}
            </span>
            {todayInfo?.duty?.week && <span className="text-xs font-semibold text-orange-100">{todayInfo.duty.week}</span>}
          </div>

          <div className="mt-4 space-y-1.5">
            {todayInfo?.duty?.staff?.length ? (
              todayInfo.duty.staff.map((s, i) => (
                <div key={i} className="text-2xl font-extrabold tracking-tight">
                  🔥 {s}
                </div>
              ))
            ) : (
              <div className="text-lg font-semibold text-orange-100">
                {loading ? 'Đang tải lịch trực...' : 'Chưa có lịch trực cho hôm nay'}
              </div>
            )}
          </div>

          {todayContacts.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {todayContacts.map((c) => (
                <span key={c.name} className="inline-flex items-center gap-1.5 rounded-lg bg-black/20 px-2.5 py-1 text-xs font-semibold">
                  <Phone size={12} /> {c.name}: {c.phone}
                </span>
              ))}
            </div>
          )}

          {todayInfo?.dayOff?.staff?.length ? (
            <div className="mt-3 pt-3 border-t border-white/20 text-xs font-semibold text-orange-50 flex items-center gap-1.5">
              <Palmtree size={14} /> Nghỉ luân phiên hôm nay: {todayInfo.dayOff.staff.join(', ')}
            </div>
          ) : null}
        </div>

        <div className="card p-5 border-orange-200 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-100 text-orange-800 px-3 py-1 text-xs font-bold">
                <CalendarDays size={13} /> TRỰC NGÀY MAI · {tomorrowInfo?.duty?.weekday || ''} {tomorrowKey}
              </span>
              {tomorrowInfo?.duty?.week && <span className="text-xs font-semibold text-slate-500">{tomorrowInfo.duty.week}</span>}
            </div>

            <div className="mt-4 space-y-1">
              {tomorrowInfo?.duty?.staff?.length ? (
                tomorrowInfo.duty.staff.map((s, i) => (
                  <div key={i} className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                    👤 {s}
                  </div>
                ))
              ) : (
                <div className="text-sm text-slate-500">Chưa có dữ liệu ngày mai</div>
              )}
            </div>
          </div>

          {tomorrowInfo?.dayOff?.staff?.length ? (
            <div className="mt-4 pt-3 border-t border-orange-100 dark:border-slate-800 text-xs font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
              <Palmtree size={14} /> Nghỉ luân phiên ngày mai: {tomorrowInfo.dayOff.staff.join(', ')}
            </div>
          ) : (
            <div className="mt-4 pt-3 border-t border-orange-100 dark:border-slate-800 text-xs text-slate-500">
              Không có nhân sự nghỉ luân phiên ngày mai.
            </div>
          )}
        </div>
      </div>

      {/* Quick Search */}
      <div className="card p-4 space-y-3">
        <div className="relative">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-orange-500" />
          <input
            type="text"
            className="input pl-10"
            placeholder="Tìm nhanh theo tên thành viên (VD: Văn Thiện, Minh Phát, Huy Bảo...) hoặc ngày (VD: 02/12)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        {searchResults && (
          <div className="rounded-xl bg-orange-50/70 dark:bg-slate-800/70 border border-orange-200 dark:border-slate-700 p-3.5 space-y-3">
            {searchResults.matchingContacts.length > 0 && (
              <div>
                <div className="text-xs font-bold uppercase text-orange-700 dark:text-orange-400 mb-1.5">📞 Liên hệ khớp</div>
                <div className="flex flex-wrap gap-2">
                  {searchResults.matchingContacts.map((c) => (
                    <span key={c.name} className="inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-900 border border-orange-200 px-3 py-1 text-xs font-bold text-slate-800 dark:text-slate-100">
                      {c.name}: {c.phone}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="text-xs font-bold uppercase text-orange-700 dark:text-orange-400 mb-1.5">
                📅 Ca trực tìm thấy ({searchResults.matchingShifts.length})
              </div>
              {searchResults.matchingShifts.length === 0 ? (
                <div className="text-xs text-slate-500">Không tìm thấy ca trực nào khớp.</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {searchResults.matchingShifts.slice(-12).map((s, idx) => (
                    <div key={idx} className="rounded-lg bg-white dark:bg-slate-900 border border-orange-200/80 px-3 py-2 text-xs">
                      <div className="font-bold text-orange-600">{s.weekday} · {s.dateKey} ({s.week})</div>
                      <div className="font-semibold text-slate-800 dark:text-slate-100 mt-0.5">{s.staff.join(' · ')}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {searchResults.matchingOffs.length > 0 && (
              <div>
                <div className="text-xs font-bold uppercase text-emerald-700 dark:text-emerald-400 mb-1.5">
                  🌴 Lịch nghỉ luân phiên ({searchResults.matchingOffs.length})
                </div>
                <div className="flex flex-wrap gap-2">
                  {searchResults.matchingOffs.slice(-8).map((o, idx) => (
                    <span key={idx} className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                      {o.weekday} {o.dateKey}: {o.staff.join(', ')}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Weekly Schedule Table */}
      <div className="card overflow-hidden">
        <div className="p-4 border-b border-orange-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-orange-50/50 dark:bg-slate-800/40">
          <h2 className="font-bold text-sm text-slate-900 dark:text-slate-100">
            📆 Bảng Lịch trực theo tuần ({displayedWeeks.length} tuần)
          </h2>
          <button
            onClick={() => setShowAllWeeks((v) => !v)}
            className="text-xs font-bold text-orange-600 hover:underline"
          >
            {showAllWeeks ? 'Chỉ xem từ tuần này trở đi' : 'Xem toàn bộ các tuần cũ'}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-orange-100/70 dark:bg-slate-800 text-orange-900 dark:text-orange-300 font-bold">
              <tr>
                <th className="p-2.5 border-b border-orange-200 dark:border-slate-700 whitespace-nowrap">Tuần</th>
                {['T7', 'CN', 'T2', 'T3', 'T4', 'T5', 'T6'].map((d) => (
                  <th key={d} className="p-2.5 border-b border-orange-200 dark:border-slate-700 min-w-[115px]">{d}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-orange-100 dark:divide-slate-800">
              {displayedWeeks.map((w) => {
                const isThisWeek = w.days.some((d) => d.dateKey === todayKey);
                return (
                  <tr key={w.week} className={isThisWeek ? 'bg-orange-50/70 dark:bg-orange-950/20' : ''}>
                    <td className="p-2.5 align-top whitespace-nowrap border-r border-orange-100 dark:border-slate-800">
                      <div className={`font-extrabold ${isThisWeek ? 'text-orange-600' : 'text-slate-800 dark:text-slate-200'}`}>
                        {w.week} {isThisWeek && '⭐'}
                      </div>
                      <div className="text-[11px] text-slate-500">{w.weekRange}</div>
                    </td>
                    {w.days.map((d, i) => {
                      const isToday = d.dateKey === todayKey;
                      return (
                        <td
                          key={i}
                          className={`p-2.5 align-top border-r border-orange-100/60 dark:border-slate-800 ${
                            isToday ? 'bg-orange-500 text-white rounded-lg shadow-inner' : ''
                          }`}
                        >
                          {d.dateKey ? (
                            <>
                              <div className={`text-[11px] font-bold ${isToday ? 'text-orange-100' : 'text-orange-600 dark:text-orange-400'}`}>
                                {d.dateKey} {isToday && '(Hôm nay)'}
                              </div>
                              <div className={`mt-1 space-y-0.5 font-semibold ${isToday ? 'text-white' : 'text-slate-800 dark:text-slate-100'}`}>
                                {d.staff.map((st, idx) => (
                                  <div key={idx}>{st}</div>
                                ))}
                              </div>
                            </>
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

      {/* Contacts & Group Telegram Config */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Contacts */}
        <div className="card p-4 space-y-3">
          <h2 className="section-title !mb-0">📞 Danh bạ Team Support</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(parsed?.contacts || []).map((c) => (
              <div
                key={c.name}
                className="flex items-center justify-between rounded-xl border border-orange-200/80 bg-orange-50/40 dark:bg-slate-800 dark:border-slate-700 px-3 py-2"
              >
                <div>
                  <div className="font-bold text-sm text-slate-900 dark:text-slate-100">{c.name}</div>
                  <div className="text-xs font-semibold text-orange-700 dark:text-orange-400">{c.phone}</div>
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(c.phone);
                    setCopiedPhone(c.phone);
                    setTimeout(() => setCopiedPhone(null), 1500);
                  }}
                  className="btn-secondary btn-sm"
                  title="Copy SĐT"
                >
                  {copiedPhone === c.phone ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Telegram Group Setup */}
        <div className="card p-4 space-y-3 border-orange-300">
          <h2 className="section-title !mb-0 flex items-center gap-2">
            <Bot size={16} /> Cài đặt Nhóm Telegram & Bot Tìm kiếm
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Tạo 1 nhóm Telegram, thêm tất cả thành viên và add Bot vào nhóm (cấp quyền đọc tin nhắn / tắt Group Privacy trong @BotFather), sau đó dán Group Chat ID vào đây:
          </p>

          <div className="space-y-2.5">
            <div>
              <label className="label">Group Chat ID (nhóm chung, thường bắt đầu bằng dấu -100...)</label>
              <input
                type="text"
                className="input"
                placeholder="VD: -1001234567890"
                value={settings.dutyTelegramChatId || ''}
                onChange={(e) => updateSettings({ dutyTelegramChatId: e.target.value })}
              />
            </div>

            <div>
              <label className="label">Bot Token riêng cho nhóm (để trống sẽ tự dùng Bot Token ở Cài đặt)</label>
              <input
                type="text"
                className="input"
                placeholder="Tùy chọn — để trống dùng chung Bot hiện tại"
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

            <label className="flex items-center gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={settings.dutyAutoNotify !== false}
                onChange={(e) => updateSettings({ dutyAutoNotify: e.target.checked })}
              />
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Tự động báo lịch trực vào nhóm mỗi ngày (08:00 sáng & 18:00 trước ca tối)
              </span>
            </label>

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                onClick={handleActivateWebhook}
                disabled={settingWebhook}
                className="btn-primary btn-sm"
              >
                <Bot size={14} /> {settingWebhook ? 'Đang kích hoạt...' : 'Kích hoạt Bot Tìm kiếm trong nhóm'}
              </button>
              <button onClick={handleSendGroupNow} className="btn-secondary btn-sm">
                <SendHorizontal size={14} /> Test gửi vào nhóm
              </button>
            </div>

            <div className="rounded-xl bg-orange-50 dark:bg-slate-800 border border-orange-200 dark:border-slate-700 p-2.5 text-[11px] text-slate-700 dark:text-slate-300 space-y-0.5">
              <div className="font-bold text-orange-700 dark:text-orange-400">Các lệnh thành viên có thể gõ trong nhóm Telegram:</div>
              <div>• <b>/homnay</b> hoặc <b>/truc</b> — Xem ai trực & ai nghỉ hôm nay</div>
              <div>• <b>/ngaymai</b> — Xem lịch trực ngày mai</div>
              <div>• <b>/tuan</b> — Xem toàn bộ lịch trực tuần này</div>
              <div>• <b>/tim Thiện</b> hoặc <b>/tim 02/12</b> — Tìm lịch theo tên hoặc ngày</div>
              <div>• <b>/sdt</b> hoặc <b>/sdt Bảo</b> — Tra cứu SĐT đồng nghiệp</div>
              <div>• <b>/nghi</b> — Xem lịch nghỉ luân phiên</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
