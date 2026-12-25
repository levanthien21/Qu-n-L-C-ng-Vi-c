import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clock, Trash2, Undo2, BellRing, Pencil, X, ChevronLeft, ChevronRight, CalendarDays, Plus } from 'lucide-react';
import DatePicker, { registerLocale } from 'react-datepicker';
import { vi } from 'date-fns/locale/vi';
import { useStore } from '../store/useStore';
import { sendTelegramMessage } from '../utils/telegram';
import { getCustomerSummary, todayLocalKey } from '../domain/customerHelpers';
import { Badge, type Tone } from '../components/ui';
import { toast } from '../components/Toast';

registerLocale('vi', vi);

const MEETING_TYPES: { key: string; label: string; tone: Tone }[] = [
  { key: 'kickoff', label: 'Kick-off', tone: 'red' },
  { key: 'b2', label: 'Buổi 2 (HD)', tone: 'orange' },
  { key: 'test', label: 'Test AI', tone: 'yellow' },
  { key: 'b3', label: 'Buổi 3 / Nghiệm thu', tone: 'green' },
  { key: 'care', label: 'Chăm sóc KH', tone: 'blue' },
  { key: 'other', label: 'Khác', tone: 'slate' },
  { key: 'personal', label: 'Cá nhân', tone: 'purple' },
  { key: 'internal', label: 'Họp nội bộ', tone: 'purple' },
  { key: 'family', label: 'Gia đình / Bạn bè', tone: 'purple' },
  { key: 'health', label: 'Sức khỏe', tone: 'purple' },
];

const CUSTOMER_TYPES = MEETING_TYPES.slice(0, 6);
const PERSONAL_TYPES = MEETING_TYPES.slice(6);
const PERSONAL_ID = '__personal__';

const typeOf = (k?: string) => MEETING_TYPES.find((t) => t.key === k) || MEETING_TYPES[5];
const pad = (n: number) => String(n).padStart(2, '0');
const toLocalInput = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

function countdown(dateStr: string) {
  const diff = new Date(dateStr).getTime() - Date.now();
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60000);
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);
  const txt = days >= 1 ? `${days} ngày` : hours >= 1 ? `${hours}g ${mins % 60}p` : `${mins} phút`;
  if (diff < 0) return { text: `Đã qua ${txt}`, tone: 'text-[#dc2626]', overdue: true };
  if (days === 0 && hours < 3) return { text: `Còn ${txt}`, tone: 'text-[#dc2626] font-medium', overdue: false };
  if (days === 0) return { text: `Hôm nay · còn ${txt}`, tone: 'text-[var(--accent)] font-medium', overdue: false };
  return { text: `Còn ${txt}`, tone: 'text-[var(--text-secondary)]', overdue: false };
}

export default function SchedulePage() {
  const customers = useStore((s) => s.customers);
  const settings = useStore((s) => s.settings);
  const updateCustomer = useStore((s) => s.updateCustomer);
  const updateSettings = useStore((s) => s.updateSettings);

  const { activeCustomers, doneCustomers } = useMemo(() => {
    const active: typeof customers = [];
    const done: typeof customers = [];
    for (const c of customers) {
      const s = getCustomerSummary(c);
      if (s.isDone) done.push(c);
      else if (!s.isHeld) active.push(c);
    }
    return { activeCustomers: active, doneCustomers: done };
  }, [customers]);

  const [customerGroup, setCustomerGroup] = useState<'active' | 'done' | 'personal'>('active');
  const selectableCustomers = customerGroup === 'active' ? activeCustomers : doneCustomers;

  const [customerId, setCustomerId] = useState('');
  const [personalTitle, setPersonalTitle] = useState('');
  const [type, setType] = useState('kickoff');
  const [date, setDate] = useState<Date | null>(null);
  const [note, setNote] = useState('');
  const [tab, setTab] = useState<'upcoming' | 'today' | 'overdue' | 'done' | 'sheet'>('upcoming');
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editDate, setEditDate] = useState<Date | null>(null);
  const [editNote, setEditNote] = useState('');
  const [calMonth, setCalMonth] = useState(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });
  const [selectedCalDay, setSelectedCalDay] = useState<string>(() => todayLocalKey());
  const [showSheetInCal, setShowSheetInCal] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!selectableCustomers.some((c) => c.id === customerId)) {
      setCustomerId(selectableCustomers[0]?.id || '');
    }
  }, [selectableCustomers, customerId]);

  const allMeetings = useMemo(() => {
    const fromCustomers = customers.flatMap((c) =>
      (c.meetingNotes || []).map((m) => ({
        ...m,
        customerId: c.id,
        customerName: c.name,
        isPersonal: false,
      })),
    );
    const fromPersonal = (settings.personalMeetings || []).map((m) => ({
      id: m.id,
      date: m.date,
      note: m.note || typeOf(m.type || 'personal').label,
      type: m.type || 'personal',
      done: m.done,
      notified: m.notified,
      notified10: m.notified10,
      notified0: m.notified0,
      autoFromSheet: false,
      userEdited: true,
      customerId: PERSONAL_ID,
      customerName: m.title,
      isPersonal: true,
    }));
    return [...fromCustomers, ...fromPersonal].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
  }, [customers, settings.personalMeetings]);

  const todayKey = todayLocalKey();
  const nowMs = Date.now();
  const nowHour = new Date().getHours();

  const stats = useMemo(() => {
    const manual = allMeetings.filter((m) => !m.autoFromSheet || m.userEdited);
    const sheet = allMeetings.filter((m) => m.autoFromSheet && !m.userEdited && !m.done);
    const upcoming = manual.filter((m) => !m.done && new Date(m.date).getTime() >= nowMs - 3600000);
    const today = manual.filter((m) => !m.done && m.date.startsWith(todayKey));
    const overdue = manual.filter((m) => !m.done && new Date(m.date).getTime() < nowMs - 3600000);
    const done = manual.filter((m) => m.done).reverse();
    return { upcoming, today, overdue, done, sheet };
  }, [allMeetings, nowMs, todayKey]);

  const list = stats[tab];

  // Dữ liệu cho Bảng Lịch Tổng Quan theo tháng
  const calMeetingsByDay = useMemo(() => {
    const map = new Map<string, typeof allMeetings>();
    for (const m of allMeetings) {
      const isSheetOnly = m.autoFromSheet && !m.userEdited;
      if (isSheetOnly && !showSheetInCal) continue;
      const dayKey = String(m.date || '').slice(0, 10);
      if (!dayKey) continue;
      const arr = map.get(dayKey) || [];
      arr.push(m);
      map.set(dayKey, arr);
    }
    return map;
  }, [allMeetings, showSheetInCal]);

  const calendarCells = useMemo(() => {
    const year = calMonth.getFullYear();
    const month = calMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Mon=0 .. Sun=6
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: { key: string; day: number; inMonth: boolean }[] = [];

    const prevMonthLast = new Date(year, month, 0).getDate();
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, prevMonthLast - i);
      cells.push({
        key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
        day: d.getDate(),
        inMonth: false,
      });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      cells.push({
        key: `${year}-${pad(month + 1)}-${pad(day)}`,
        day,
        inMonth: true,
      });
    }
    const remainder = cells.length % 7 === 0 ? 0 : 7 - (cells.length % 7);
    for (let i = 1; i <= remainder; i++) {
      const d = new Date(year, month + 1, i);
      cells.push({
        key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
        day: d.getDate(),
        inMonth: false,
      });
    }
    return cells;
  }, [calMonth]);

  const selectedDayMeetings = calMeetingsByDay.get(selectedCalDay) || [];

  const pickSlotFromCalendar = (dayKey: string, hour: number, minute = 0) => {
    const [y, m, d] = dayKey.split('-').map(Number);
    const chosen = new Date(y, m - 1, d, hour, minute, 0, 0);
    if (chosen.getTime() < Date.now() - 60000) {
      toast.error('Khung giờ này đã qua, vui lòng chọn giờ hoặc ngày khác');
      return;
    }
    setDate(chosen);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast.success(`Đã chọn khung ${pad(hour)}:${pad(minute)} ngày ${pad(d)}/${pad(m)} — bấm "Đặt lịch" để lưu`);
  };

  const quickPick = (daysAhead: number, hour: number, minute = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    d.setHours(hour, minute, 0, 0);
    if (d.getTime() <= Date.now()) return;
    setDate(d);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) return;

    if (date.getTime() < Date.now() - 60000) {
      toast.error('Không thể đặt lịch ở thời điểm trong quá khứ');
      return;
    }

    const isoDate = toLocalInput(date);
    const timeStr = date.toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });

    if (customerGroup === 'personal') {
      const cleanTitle = personalTitle.trim();
      if (!cleanTitle) {
        toast.error('Vui lòng nhập tiêu đề lịch cá nhân');
        return;
      }
      const typeLabel = typeOf(type).label;
      const finalNote = note.trim() ? `${typeLabel} — ${note.trim()}` : typeLabel;
      const nextPersonal = [
        ...(settings.personalMeetings || []),
        {
          id: Date.now().toString(),
          title: cleanTitle,
          date: isoDate,
          note: finalNote,
          type,
        },
      ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
      updateSettings({ personalMeetings: nextPersonal });

      if (settings.telegramToken && settings.telegramChatId) {
        sendTelegramMessage(
          settings.telegramToken,
          settings.telegramChatId,
          `🟣 <b>ĐÃ ĐẶT LỊCH CÁ NHÂN MỚI</b>\nTiêu đề: <b>${cleanTitle}</b>\nNội dung: ${finalNote}\nThời gian: ${timeStr}`,
        );
      }

      setPersonalTitle('');
      setDate(null);
      setNote('');
      toast.success(`Đã đặt lịch cá nhân: ${cleanTitle}`);
      return;
    }

    const targetId = customerId || selectableCustomers[0]?.id;
    const customer = selectableCustomers.find((c) => c.id === targetId);
    if (!customer) return;

    const typeLabel = typeOf(type).label;
    const finalNote = note.trim() ? `${typeLabel} — ${note.trim()}` : typeLabel;
    const newItem = {
      id: Date.now().toString(),
      date: isoDate,
      note: finalNote,
      type,
    };

    const nextList = [...(customer.meetingNotes || []), newItem].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
    updateCustomer(customer.id, { meetingNotes: nextList });

    if (settings.telegramToken && settings.telegramChatId) {
      sendTelegramMessage(
        settings.telegramToken,
        settings.telegramChatId,
        `🆕 <b>ĐÃ ĐẶT LỊCH HẸN MỚI</b>\nKhách hàng: <b>${customer.name}</b>\nNội dung: ${finalNote}\nThời gian: ${timeStr}`,
      );
    }

    setDate(null);
    setNote('');
    toast.success(`Đã đặt lịch hẹn với ${customer.name}`);
  };

  const toggleDone = (cId: string, mId: string) => {
    if (cId === PERSONAL_ID) {
      updateSettings({
        personalMeetings: (settings.personalMeetings || []).map((m) =>
          m.id === mId ? { ...m, done: !m.done } : m,
        ),
      });
      return;
    }
    const c = customers.find((x) => x.id === cId);
    if (!c) return;
    updateCustomer(cId, {
      meetingNotes: (c.meetingNotes || []).map((m) => (m.id === mId ? { ...m, done: !m.done } : m)),
    });
  };

  const startEdit = (cId: string, m: (typeof allMeetings)[number]) => {
    setEditingKey(`${cId}-${m.id}`);
    setEditDate(new Date(m.date));
    setEditNote(m.note || '');
  };

  const saveEdit = (cId: string, mId: string, customerName: string) => {
    if (!editDate) return;
    if (editDate.getTime() < Date.now() - 60000) {
      toast.error('Không thể đổi lịch về thời điểm trong quá khứ');
      return;
    }
    const isoDate = toLocalInput(editDate);
    if (cId === PERSONAL_ID) {
      const nextPersonal = (settings.personalMeetings || [])
        .map((m) =>
          m.id === mId
            ? {
                ...m,
                date: isoDate,
                note: editNote.trim() || m.note,
                notified: false,
                notified10: false,
                notified0: false,
              }
            : m,
        )
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
      updateSettings({ personalMeetings: nextPersonal });
    } else {
      const c = customers.find((x) => x.id === cId);
      if (!c) return;
      const nextList = (c.meetingNotes || [])
        .map((m) =>
          m.id === mId
            ? {
                ...m,
                date: isoDate,
                note: editNote.trim() || m.note,
                notified: false,
                notified10: false,
                notified0: false,
                userEdited: true,
              }
            : m,
        )
        .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
      updateCustomer(cId, { meetingNotes: nextList });
    }

    if (settings.telegramToken && settings.telegramChatId) {
      const timeStr = editDate.toLocaleString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
      sendTelegramMessage(
        settings.telegramToken,
        settings.telegramChatId,
        `🔄 <b>ĐÃ ĐIỀU CHỈNH LỊCH HẸN</b>\n${cId === PERSONAL_ID ? 'Lịch cá nhân' : 'Khách hàng'}: <b>${customerName}</b>\nNội dung: ${editNote.trim()}\nThời gian mới: ${timeStr}`,
      );
    }
    setEditingKey(null);
    toast.success(`Đã cập nhật lịch hẹn: ${customerName}`);
  };

  const deleteMeeting = (cId: string, mId: string) => {
    if (!window.confirm('Xóa lịch hẹn này?')) return;
    if (cId === PERSONAL_ID) {
      updateSettings({
        personalMeetings: (settings.personalMeetings || []).filter((m) => m.id !== mId),
      });
      return;
    }
    const c = customers.find((x) => x.id === cId);
    if (!c) return;
    updateCustomer(cId, {
      meetingNotes: (c.meetingNotes || []).filter((m) => m.id !== mId),
    });
  };

  const remindNow = async (customerName: string, mDate: string, mNote: string) => {
    if (!settings.telegramToken || !settings.telegramChatId) {
      toast.error('Bạn chưa cấu hình Telegram Bot trong Cài đặt');
      return;
    }
    const timeStr = new Date(mDate).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    await sendTelegramMessage(
      settings.telegramToken,
      settings.telegramChatId,
      `🔔 <b>NHẮC LỊCH HỌP</b>\nKhách hàng: <b>${customerName}</b>\nNội dung: ${mNote}\nThời gian: ${timeStr}`,
    );
    toast.success('Đã gửi nhắc lịch sang Telegram');
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="page-title">Lịch họp và đặt lịch</h1>
        <p className="page-sub">Đặt lịch hẹn với khách hàng và tự động nhắc Telegram trước 30 phút, 10 phút và đúng giờ</p>
      </div>

      {/* Clean Stat Strip — separated Manual vs Auto-from-Sheet */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {[
          { key: 'today', label: 'Hôm nay (Tự đặt)', value: stats.today.length, color: 'text-[var(--accent)]' },
          { key: 'upcoming', label: 'Sắp tới (Tự đặt)', value: stats.upcoming.length, color: 'text-[var(--text-primary)]' },
          { key: 'overdue', label: 'Quá hạn chưa tick', value: stats.overdue.length, color: stats.overdue.length ? 'text-[#dc2626]' : 'text-[var(--text-primary)]' },
          { key: 'done', label: 'Đã hoàn thành', value: stats.done.length, color: 'text-[#15803d]' },
          { key: 'sheet', label: 'Tự động từ Sheet', value: stats.sheet.length, color: 'text-[#1d4ed8]' },
        ].map((item) => (
          <button
            key={item.key}
            onClick={() => setTab(item.key as any)}
            className={`card p-4 text-left transition-all ${tab === item.key ? 'border-2 border-[var(--accent)] ring-2 ring-[var(--accent-ring)]' : ''}`}
          >
            <div className="text-xs font-semibold text-[var(--text-secondary)]">{item.label}</div>
            <div className={`mt-1.5 text-2xl font-bold tabular-nums ${item.color}`}>{item.value}</div>
          </button>
        ))}
      </div>

      {/* Quick Schedule Form */}
      <form ref={formRef} onSubmit={handleAdd} className="card relative z-20 p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Đặt lịch hẹn mới</h2>
            <div className="inline-flex rounded-lg bg-[var(--bg-raised)] p-0.5 border border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => {
                  setCustomerGroup('active');
                  if (PERSONAL_TYPES.some((t) => t.key === type)) setType('kickoff');
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  customerGroup === 'active'
                    ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Đang triển khai ({activeCustomers.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomerGroup('done');
                  if (PERSONAL_TYPES.some((t) => t.key === type)) setType('care');
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  customerGroup === 'done'
                    ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Đã hoàn thành ({doneCustomers.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomerGroup('personal');
                  if (!PERSONAL_TYPES.some((t) => t.key === type)) setType('personal');
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  customerGroup === 'personal'
                    ? 'bg-[#7c3aed] text-white shadow-sm'
                    : 'text-[#7c3aed] hover:bg-purple-100/60'
                }`}
              >
                Lịch cá nhân
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {nowHour < 14 && (
              <button type="button" onClick={() => quickPick(0, 14)} className="btn-secondary btn-sm font-mono">Hôm nay 14:00</button>
            )}
            {nowHour < 16 && (
              <button type="button" onClick={() => quickPick(0, 16)} className="btn-secondary btn-sm font-mono">Hôm nay 16:00</button>
            )}
            <button type="button" onClick={() => quickPick(1, 9)} className="btn-secondary btn-sm font-mono">Mai 09:00</button>
            <button type="button" onClick={() => quickPick(1, 14)} className="btn-secondary btn-sm font-mono">Mai 14:00</button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-3">
            {customerGroup === 'personal' ? (
              <input
                type="text"
                className="input"
                placeholder="Tiêu đề lịch cá nhân (VD: Họp nội bộ...)"
                value={personalTitle}
                onChange={(e) => setPersonalTitle(e.target.value)}
              />
            ) : (
              <select
                className="input"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                disabled={selectableCustomers.length === 0}
              >
                {selectableCustomers.length === 0 && (
                  <option value="">
                    {customerGroup === 'active' ? 'Không có khách đang triển khai' : 'Chưa có khách đã hoàn thành'}
                  </option>
                )}
                {selectableCustomers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            )}
          </div>
          <div className="md:col-span-2">
            <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
              {(customerGroup === 'personal' ? PERSONAL_TYPES : CUSTOMER_TYPES).map((t) => (
                <option key={t.key} value={t.key}>{t.label}</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <DatePicker
              selected={date}
              onChange={(d: Date | null) => setDate(d)}
              showTimeSelect
              timeFormat="HH:mm"
              timeIntervals={5}
              timeCaption="Giờ"
              dateFormat="dd/MM/yyyy HH:mm"
              locale="vi"
              minDate={new Date()}
              filterTime={(time) => time.getTime() > Date.now()}
              portalId="root"
              popperClassName="!z-[9999]"
              placeholderText="Chọn ngày và giờ"
              className="input w-full"
            />
          </div>
          <div className="md:col-span-2">
            <input
              type="text"
              className="input"
              placeholder="Ghi chú"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={!date || (customerGroup === 'personal' ? !personalTitle.trim() : selectableCustomers.length === 0)}
              className="btn-primary w-full h-full"
            >
              {customerGroup === 'personal' ? 'Đặt lịch cá nhân' : 'Đặt lịch'}
            </button>
          </div>
        </div>
      </form>

      {/* Interactive Monthly Overview Calendar */}
      <div className="card overflow-hidden">
        <div className="bg-[#1f1a17] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CalendarDays size={18} className="text-orange-400" />
            <h2 className="text-sm font-bold">
              Lịch tổng quan — Tháng {calMonth.getMonth() + 1} / {calMonth.getFullYear()}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-stone-300 cursor-pointer mr-2 select-none">
              <input
                type="checkbox"
                checked={showSheetInCal}
                onChange={(e) => setShowSheetInCal(e.target.checked)}
                className="accent-orange-500"
              />
              Hiện lịch từ Sheet
            </label>
            <button
              type="button"
              onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1))}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
              title="Tháng trước"
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              onClick={() => {
                const n = new Date();
                setCalMonth(new Date(n.getFullYear(), n.getMonth(), 1));
                setSelectedCalDay(todayKey);
              }}
              className="px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold transition-colors"
            >
              Hôm nay
            </button>
            <button
              type="button"
              onClick={() => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1))}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
              title="Tháng sau"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>

        {/* Weekday header */}
        <div className="grid grid-cols-7 bg-[var(--bg-raised)] border-b border-[var(--border-hairline)] text-center text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
          {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((w) => (
            <div key={w} className="py-2">{w}</div>
          ))}
        </div>

        {/* Month Grid */}
        <div className="grid grid-cols-7 divide-x divide-y divide-[var(--border-hairline)] bg-white dark:bg-[#1b1a20]">
          {calendarCells.map((cell) => {
            const items = calMeetingsByDay.get(cell.key) || [];
            const isToday = cell.key === todayKey;
            const isSelected = cell.key === selectedCalDay;
            const isPast = cell.key < todayKey;
            return (
              <button
                key={cell.key}
                type="button"
                onClick={() => setSelectedCalDay(cell.key)}
                className={`min-h-[84px] sm:min-h-[96px] p-1.5 text-left flex flex-col gap-1 transition-colors ${
                  !cell.inMonth ? 'opacity-40 bg-stone-50/70 dark:bg-black/20' : ''
                } ${
                  isSelected
                    ? 'bg-orange-50/90 dark:bg-orange-950/30 ring-2 ring-inset ring-[#f95316]'
                    : 'hover:bg-orange-50/40 dark:hover:bg-white/5'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                      isToday
                        ? 'bg-[#f95316] text-white shadow-sm'
                        : isPast
                          ? 'text-[var(--text-muted)]'
                          : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {cell.day}
                  </span>
                  {items.length > 0 && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-orange-100 text-[#c2410c] dark:bg-orange-500/20 dark:text-orange-300 tabular-nums">
                      {items.length}
                    </span>
                  )}
                </div>

                <div className="space-y-0.5 w-full overflow-hidden">
                  {items.slice(0, 3).map((m) => {
                    const hhmm = String(m.date || '').slice(11, 16);
                    const isSheetOnly = m.autoFromSheet && !m.userEdited;
                    return (
                      <div
                        key={`${m.customerId}-${m.id}`}
                        className={`truncate rounded px-1.5 py-0.5 text-[10px] font-semibold leading-tight ${
                          m.done
                            ? 'bg-emerald-100 text-emerald-800 line-through opacity-75'
                            : m.isPersonal
                              ? 'bg-[#7c3aed] text-white'
                              : isSheetOnly
                                ? 'bg-blue-600 text-white'
                                : 'bg-[#ea580c] text-white'
                        }`}
                        title={`${hhmm} · ${m.customerName} (${m.note})`}
                      >
                        <span className="font-mono">{hhmm}</span> {m.customerName.replace(/^BBH\s*[-_]\s*/i, '')}
                      </div>
                    );
                  })}
                  {items.length > 3 && (
                    <div className="text-[10px] font-bold text-[#c2410c] pl-1">+{items.length - 3} lịch khác</div>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Day Detail & Quick Book Strip */}
        <div className="p-4 bg-[var(--bg-card)] border-t border-[var(--border-hairline)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-2">
              <span>Ngày đang chọn: {selectedCalDay.split('-').reverse().join('/')}</span>
              <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                ({selectedDayMeetings.length === 0 ? 'Đang trống lịch' : `${selectedDayMeetings.length} lịch hẹn`})
              </span>
            </div>
            {selectedDayMeetings.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {selectedDayMeetings.map((m) => (
                  <div
                    key={`${m.customerId}-${m.id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-slate-800 border border-[var(--border-strong)] px-2.5 py-1 text-xs shadow-sm"
                  >
                    <span className="font-mono font-bold text-[#ea580c]">{String(m.date).slice(11, 16)}</span>
                    <span className="font-semibold text-[var(--text-primary)]">{m.customerName}</span>
                    <span className="text-[var(--text-muted)]">· {m.note}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">Chưa có lịch nào trong ngày này — bạn có thể chọn nhanh một khung giờ bên cạnh để hẹn khách.</p>
            )}
          </div>

          {selectedCalDay >= todayKey && (
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <span className="text-xs font-semibold text-[var(--text-secondary)] mr-1 flex items-center gap-1">
                <Plus size={13} /> Hẹn nhanh:
              </span>
              {[
                { h: 9, m: 0 },
                { h: 10, m: 30 },
                { h: 14, m: 0 },
                { h: 15, m: 30 },
                { h: 17, m: 0 },
              ].map((slot) => {
                const label = `${pad(slot.h)}:${pad(slot.m)}`;
                const busy = selectedDayMeetings.some((x) => String(x.date).slice(11, 16) === label);
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => pickSlotFromCalendar(selectedCalDay, slot.h, slot.m)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold transition-all active:scale-[0.97] ${
                      busy
                        ? 'bg-red-100 text-red-700 border border-red-300'
                        : 'bg-white hover:bg-[#f95316] hover:text-white text-[var(--text-primary)] border border-[var(--border-strong)] shadow-sm'
                    }`}
                    title={busy ? 'Khung giờ này đã có lịch' : `Chọn ${label} ngày ${selectedCalDay.split('-').reverse().join('/')}`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Meetings List */}
      <div className="card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            {tab === 'today' && `Lịch tôi tự đặt hôm nay (${list.length})`}
            {tab === 'upcoming' && `Tất cả lịch tôi tự đặt sắp tới (${list.length})`}
            {tab === 'overdue' && `Lịch quá hạn chưa hoàn thành (${list.length})`}
            {tab === 'done' && `Lịch sử đã hoàn thành (${list.length})`}
            {tab === 'sheet' && `Lịch gợi ý tự động từ Timeline Sheet (${list.length})`}
          </h3>
          {tab === 'sheet' && (
            <span className="text-xs text-[var(--text-muted)]">
              Bấm icon bút ✏️ để chốt giờ họp cụ thể — lịch sẽ tự chuyển sang mục Lịch tự đặt
            </span>
          )}
        </div>

        {list.length === 0 ? (
          <div className="py-10 text-center text-sm text-[var(--text-muted)]">
            Không có lịch hẹn trong mục này
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {list.map((m) => {
              const t = typeOf(m.type);
              const cd = countdown(m.date);
              const d = new Date(m.date);
              const key = `${m.customerId}-${m.id}`;
              const isEditing = editingKey === key;
              return (
                <div
                  key={key}
                  className={`py-3 flex flex-col gap-2.5 ${m.done ? 'opacity-65' : ''}`}
                >
                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-lg bg-[var(--bg-raised)] border border-[var(--border-hairline)] font-mono">
                      <span className="text-[10px] text-[var(--text-muted)] leading-none">Th{d.getMonth() + 1}</span>
                      <span className="text-base font-semibold text-[var(--text-primary)] leading-tight">{pad(d.getDate())}</span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(m.customerName);
                            toast.success(`Đã copy: ${m.customerName}`);
                          }}
                          title="Bấm để copy tên khách hàng"
                          className="font-semibold text-sm text-[var(--text-primary)] hover:text-[var(--accent)] transition-colors text-left"
                        >
                          {m.customerName}
                        </button>
                        <Badge tone={t.tone}>{t.label}</Badge>
                        {m.autoFromSheet && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 border border-orange-300/60">
                            Tự động từ Sheet
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-xs font-mono text-[var(--text-secondary)]">
                          <Clock size={12} strokeWidth={1.5} className="text-[var(--text-muted)]" />
                          {pad(d.getHours())}:{pad(d.getMinutes())}
                        </span>
                        {!m.done && <span className={`text-xs ${cd.tone}`}>{cd.text}</span>}
                      </div>
                      <div className={`mt-0.5 text-[13px] ${m.done ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-secondary)]'}`}>
                        {m.note}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!m.done && (
                        <button
                          title="Điều chỉnh ngày / giờ hẹn"
                          onClick={() => (isEditing ? setEditingKey(null) : startEdit(m.customerId, m))}
                          className="btn-ghost btn-sm !p-2 text-orange-600 hover:bg-orange-100/70"
                        >
                          <Pencil size={15} strokeWidth={1.6} />
                        </button>
                      )}
                      {!m.done && (
                        <button
                          title="Nhắc qua Telegram"
                          onClick={() => remindNow(m.customerName, m.date, m.note)}
                          className="btn-ghost btn-sm !p-2"
                        >
                          <BellRing size={15} strokeWidth={1.5} />
                        </button>
                      )}
                      <button
                        title={m.done ? 'Đánh dấu chưa xong' : 'Đánh dấu đã họp'}
                        onClick={() => toggleDone(m.customerId, m.id)}
                        className="btn-ghost btn-sm !p-2"
                      >
                        {m.done ? <Undo2 size={15} strokeWidth={1.5} /> : <Check size={15} strokeWidth={1.5} className="text-[#16a34a]" />}
                      </button>
                      <button
                        title="Xóa lịch hẹn"
                        onClick={() => deleteMeeting(m.customerId, m.id)}
                        className="btn-ghost btn-sm !p-2 hover:text-[#dc2626]"
                      >
                        <Trash2 size={15} strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--bg-raised)] border border-[var(--border-strong)] p-3">
                      <DatePicker
                        selected={editDate}
                        onChange={(nd: Date | null) => setEditDate(nd)}
                        showTimeSelect
                        timeFormat="HH:mm"
                        timeIntervals={5}
                        timeCaption="Giờ"
                        dateFormat="dd/MM/yyyy HH:mm"
                        locale="vi"
                        minDate={new Date()}
                        filterTime={(time) => time.getTime() > Date.now()}
                        portalId="root"
                        popperClassName="!z-[9999]"
                        className="input w-48"
                      />
                      <input
                        type="text"
                        className="input flex-1 min-w-[180px]"
                        value={editNote}
                        onChange={(e) => setEditNote(e.target.value)}
                        placeholder="Nội dung buổi họp"
                      />
                      <button
                        type="button"
                        onClick={() => saveEdit(m.customerId, m.id, m.customerName)}
                        className="btn-primary btn-sm"
                      >
                        <Check size={14} /> Lưu giờ mới
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingKey(null)}
                        className="btn-secondary btn-sm"
                      >
                        <X size={14} /> Hủy
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
