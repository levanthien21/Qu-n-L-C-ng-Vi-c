import { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  Check,
  Clock,
  Trash2,
  Undo2,
  BellRing,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import DatePicker, { registerLocale } from 'react-datepicker';
import { vi } from 'date-fns/locale/vi';
import { useStore } from '../store/useStore';
import { sendTelegramMessage } from '../utils/telegram';
import { getCustomerSummary, todayLocalKey } from '../domain/customerHelpers';

registerLocale('vi', vi);

const MEETING_TYPES = [
  { key: 'kickoff', label: 'Kick-off', cls: 'bg-red-100 text-red-700 border-red-200' },
  { key: 'b2', label: 'Buổi 2 (HD)', cls: 'bg-orange-100 text-orange-700 border-orange-200' },
  { key: 'test', label: 'Test AI', cls: 'bg-amber-100 text-amber-700 border-amber-200' },
  { key: 'b3', label: 'Buổi 3 / Nghiệm thu', cls: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
  { key: 'care', label: 'Chăm sóc KH', cls: 'bg-indigo-100 text-indigo-700 border-indigo-200' },
  { key: 'other', label: 'Khác', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
];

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
  if (diff < 0) return { text: `Đã qua ${txt}`, tone: 'text-red-600 font-semibold', overdue: true };
  if (days === 0 && hours < 3) return { text: `Sắp tới · còn ${txt}`, tone: 'text-red-600 font-bold animate-pulse', overdue: false };
  if (days === 0) return { text: `Hôm nay · còn ${txt}`, tone: 'text-orange-600 font-bold', overdue: false };
  return { text: `Còn ${txt}`, tone: 'text-emerald-600 font-semibold', overdue: false };
}

export default function SchedulePage() {
  const customers = useStore((s) => s.customers);
  const settings = useStore((s) => s.settings);
  const updateCustomer = useStore((s) => s.updateCustomer);

  // Tách riêng nhóm Đang triển khai (mặc định) và Đã hoàn thành để không bị rối khi đặt lịch
  const { activeCustomers, doneCustomers } = useMemo(() => {
    const active: typeof customers = [];
    const done: typeof customers = [];
    for (const c of customers) {
      if (getCustomerSummary(c).isDone) done.push(c);
      else active.push(c);
    }
    return { activeCustomers: active, doneCustomers: done };
  }, [customers]);

  const [customerGroup, setCustomerGroup] = useState<'active' | 'done'>('active');
  const selectableCustomers = customerGroup === 'active' ? activeCustomers : doneCustomers;

  const [customerId, setCustomerId] = useState('');
  const [type, setType] = useState('kickoff');
  const [date, setDate] = useState<Date | null>(null);
  const [note, setNote] = useState('');
  const [tab, setTab] = useState<'upcoming' | 'today' | 'overdue' | 'done'>('upcoming');

  useEffect(() => {
    if (!selectableCustomers.some((c) => c.id === customerId)) {
      setCustomerId(selectableCustomers[0]?.id || '');
    }
  }, [selectableCustomers, customerId]);

  const allMeetings = useMemo(() => {
    return customers
      .flatMap((c) =>
        (c.meetingNotes || []).map((m) => ({
          ...m,
          customerId: c.id,
          customerName: c.name,
        })),
      )
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }, [customers]);

  const todayKey = todayLocalKey();
  const nowMs = Date.now();
  const nowHour = new Date().getHours();

  const stats = useMemo(() => {
    const upcoming = allMeetings.filter((m) => !m.done && new Date(m.date).getTime() >= nowMs - 3600000);
    const today = allMeetings.filter((m) => !m.done && m.date.startsWith(todayKey));
    const overdue = allMeetings.filter((m) => !m.done && new Date(m.date).getTime() < nowMs - 3600000);
    const done = allMeetings.filter((m) => m.done).reverse();
    return { upcoming, today, overdue, done };
  }, [allMeetings, nowMs, todayKey]);

  const list = stats[tab];

  const quickPick = (daysAhead: number, hour: number, minute = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    d.setHours(hour, minute, 0, 0);
    if (d.getTime() <= Date.now()) return;
    setDate(d);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = customerId || selectableCustomers[0]?.id;
    const customer = selectableCustomers.find((c) => c.id === targetId);
    if (!customer || !date) return;

    if (date.getTime() < Date.now() - 60000) {
      alert('Không thể đặt lịch ở ngày/giờ trong quá khứ. Vui lòng chọn thời điểm trong tương lai!');
      return;
    }

    const typeLabel = typeOf(type).label;
    const finalNote = note.trim() ? `${typeLabel} — ${note.trim()}` : typeLabel;
    const isoDate = toLocalInput(date);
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
      const timeStr = date.toLocaleString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
      sendTelegramMessage(
        settings.telegramToken,
        settings.telegramChatId,
        `🆕 <b>ĐÃ ĐẶT LỊCH HẸN MỚI</b>\nKhách hàng: <b>${customer.name}</b>\nNội dung: ${finalNote}\nThời gian: ${timeStr}`,
      );
    }

    setDate(null);
    setNote('');
  };

  const toggleDone = (cId: string, mId: string) => {
    const c = customers.find((x) => x.id === cId);
    if (!c) return;
    updateCustomer(cId, {
      meetingNotes: (c.meetingNotes || []).map((m) => (m.id === mId ? { ...m, done: !m.done } : m)),
    });
  };

  const deleteMeeting = (cId: string, mId: string) => {
    if (!window.confirm('Xóa lịch hẹn này?')) return;
    const c = customers.find((x) => x.id === cId);
    if (!c) return;
    updateCustomer(cId, {
      meetingNotes: (c.meetingNotes || []).filter((m) => m.id !== mId),
    });
  };

  const remindNow = async (customerName: string, mDate: string, mNote: string) => {
    if (!settings.telegramToken || !settings.telegramChatId) {
      alert('Bạn chưa cấu hình Telegram Bot trong Cài đặt.');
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
    alert('Đã gửi nhắc lịch sang Telegram!');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <CalendarDays className="text-orange-500" size={22} />
            Trung tâm Lịch họp & Đặt lịch
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Đặt lịch nhanh cho khách đang triển khai (hoặc chọn nhóm khách đã hoàn thành khi cần) — tự động nhắc Telegram trước 30p, 10p và đúng giờ.
          </p>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button onClick={() => setTab('today')} className={`card p-3.5 text-left transition-all ${tab === 'today' ? 'ring-2 ring-orange-400' : ''}`}>
          <div className="text-xs text-slate-500 flex items-center gap-1.5"><Clock size={13} className="text-orange-500" /> Hôm nay</div>
          <div className="text-2xl font-extrabold text-orange-600 mt-1">{stats.today.length}</div>
        </button>
        <button onClick={() => setTab('upcoming')} className={`card p-3.5 text-left transition-all ${tab === 'upcoming' ? 'ring-2 ring-orange-400' : ''}`}>
          <div className="text-xs text-slate-500 flex items-center gap-1.5"><CalendarDays size={13} className="text-indigo-500" /> Sắp tới</div>
          <div className="text-2xl font-extrabold text-indigo-600 mt-1">{stats.upcoming.length}</div>
        </button>
        <button onClick={() => setTab('overdue')} className={`card p-3.5 text-left transition-all ${tab === 'overdue' ? 'ring-2 ring-red-400' : ''}`}>
          <div className="text-xs text-slate-500 flex items-center gap-1.5"><AlertCircle size={13} className="text-red-500" /> Quá hạn chưa tick</div>
          <div className="text-2xl font-extrabold text-red-600 mt-1">{stats.overdue.length}</div>
        </button>
        <button onClick={() => setTab('done')} className={`card p-3.5 text-left transition-all ${tab === 'done' ? 'ring-2 ring-emerald-400' : ''}`}>
          <div className="text-xs text-slate-500 flex items-center gap-1.5"><CheckCircle2 size={13} className="text-emerald-500" /> Đã hoàn thành</div>
          <div className="text-2xl font-extrabold text-emerald-600 mt-1">{stats.done.length}</div>
        </button>
      </div>

      {/* Quick Schedule Form */}
      <form onSubmit={handleAdd} className="card relative z-20 p-4 border-orange-200/80 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-bold text-sm text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <CalendarPlus size={16} className="text-orange-500" /> Đặt lịch hẹn nhanh
            </h2>

            {/* Segmented switch: Active vs Done customers */}
            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200/80 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setCustomerGroup('active')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                  customerGroup === 'active'
                    ? 'bg-white dark:bg-slate-700 text-orange-600 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Đang triển khai ({activeCustomers.length})
              </button>
              <button
                type="button"
                onClick={() => setCustomerGroup('done')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all ${
                  customerGroup === 'done'
                    ? 'bg-white dark:bg-slate-700 text-emerald-600 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                Đã hoàn thành ({doneCustomers.length})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {nowHour < 14 && (
              <button type="button" onClick={() => quickPick(0, 14)} className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-orange-50 text-orange-700 hover:bg-orange-100">Hôm nay 14:00</button>
            )}
            {nowHour < 16 && (
              <button type="button" onClick={() => quickPick(0, 16)} className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-orange-50 text-orange-700 hover:bg-orange-100">Hôm nay 16:00</button>
            )}
            <button type="button" onClick={() => quickPick(1, 9)} className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-orange-50 text-orange-700 hover:bg-orange-100">Ngày mai 09:00</button>
            <button type="button" onClick={() => quickPick(1, 14)} className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-orange-50 text-orange-700 hover:bg-orange-100">Ngày mai 14:00</button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-3">
            <select
              className="input"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              disabled={selectableCustomers.length === 0}
            >
              {selectableCustomers.length === 0 && (
                <option value="">
                  {customerGroup === 'active' ? '(Không có khách đang triển khai)' : '(Chưa có khách đã hoàn thành)'}
                </option>
              )}
              {selectableCustomers.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <select className="input" value={type} onChange={(e) => setType(e.target.value)}>
              {MEETING_TYPES.map((t) => (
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
              placeholderText="Chọn ngày & giờ họp..."
              className="input w-full"
            />
          </div>
          <div className="md:col-span-2">
            <input
              type="text"
              className="input"
              placeholder="Ghi chú / link họp..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <div className="md:col-span-2">
            <button type="submit" disabled={!date || selectableCustomers.length === 0} className="btn-primary w-full h-full">
              Đặt lịch
            </button>
          </div>
        </div>
      </form>

      {/* Meetings List */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm text-slate-700 dark:text-slate-200">
            {tab === 'today' && `Lịch họp hôm nay (${list.length})`}
            {tab === 'upcoming' && `Tất cả lịch sắp tới (${list.length})`}
            {tab === 'overdue' && `Lịch quá hạn chưa hoàn thành (${list.length})`}
            {tab === 'done' && `Lịch sử đã hoàn thành (${list.length})`}
          </h3>
        </div>

        {list.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-400">
            Không có lịch hẹn nào trong mục này.
          </div>
        ) : (
          <div className="space-y-2.5">
            {list.map((m) => {
              const t = typeOf(m.type);
              const cd = countdown(m.date);
              const d = new Date(m.date);
              return (
                <div
                  key={`${m.customerId}-${m.id}`}
                  className={`flex flex-wrap sm:flex-nowrap items-center gap-3 rounded-xl border p-3 bg-white dark:bg-slate-800/80 transition-all hover:shadow-md ${
                    m.done
                      ? 'opacity-70 border-slate-200 dark:border-slate-700'
                      : cd.overdue
                        ? 'border-red-200 bg-red-50/30 dark:border-red-900/50'
                        : 'border-orange-200/70 dark:border-slate-700'
                  }`}
                >
                  <div
                    className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl text-white shadow-sm ${
                      m.done
                        ? 'bg-slate-400'
                        : cd.overdue
                          ? 'bg-gradient-to-br from-red-500 to-rose-600'
                          : 'bg-gradient-to-br from-orange-500 to-red-500'
                    }`}
                  >
                    <span className="text-[10px] font-semibold uppercase leading-none">Th{d.getMonth() + 1}</span>
                    <span className="text-lg font-extrabold leading-tight">{pad(d.getDate())}</span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-800 dark:text-slate-100">{m.customerName}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${t.cls}`}>{t.label}</span>
                      <span className="flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <Clock size={12} /> {pad(d.getHours())}:{pad(d.getMinutes())}
                      </span>
                      {!m.done && <span className={`text-xs ${cd.tone}`}>{cd.text}</span>}
                    </div>
                    <div className={`mt-1 text-sm ${m.done ? 'line-through text-slate-400' : 'text-slate-600 dark:text-slate-300'}`}>
                      {m.note}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!m.done && (
                      <button
                        title="Bắn nhắc lịch qua Telegram ngay"
                        onClick={() => remindNow(m.customerName, m.date, m.note)}
                        className="rounded-lg p-2 text-blue-600 bg-blue-50 hover:bg-blue-100"
                      >
                        <BellRing size={15} />
                      </button>
                    )}
                    <button
                      title={m.done ? 'Đánh dấu chưa xong' : 'Đánh dấu đã họp xong'}
                      onClick={() => toggleDone(m.customerId, m.id)}
                      className="rounded-lg p-2 text-emerald-600 bg-emerald-50 hover:bg-emerald-100"
                    >
                      {m.done ? <Undo2 size={15} /> : <Check size={15} />}
                    </button>
                    <button
                      title="Xóa lịch hẹn"
                      onClick={() => deleteMeeting(m.customerId, m.id)}
                      className="rounded-lg p-2 text-red-500 bg-red-50 hover:bg-red-100"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
