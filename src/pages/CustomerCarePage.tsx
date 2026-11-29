import { useMemo, useState } from 'react';
import {
  HeartHandshake,
  CheckCircle2,
  Circle,
  Sparkles,
  Copy,
  Check,
  SendHorizontal,
  Calendar,
  MessageSquareHeart,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { currentMonthKey, getBadgeTone, getCustomerSummary } from '../domain/customerHelpers';
import { Badge, ProgressBar } from '../components/ui';
import { callGemini } from '../utils/gemini';
import { sendTelegramMessage } from '../utils/telegram';
import type { Customer } from '../domain/types';

type CarePhase = 'early' | 'mid';

function defaultCareTemplate(customerName: string, isDone: boolean, phase: CarePhase): string {
  const shortName = customerName.split('-')[0].trim();
  if (phase === 'mid') {
    return `Dạ em chào ${shortName} ạ! Giữa tháng rồi, em nhắn hỏi thăm tình hình hệ thống AI bên mình thời gian qua chạy có ổn định và ra đơn tốt không ạ? Nếu cần bên em tối ưu thêm kịch bản hoặc cập nhật kiến thức mới thì cứ nhắn em hỗ trợ ngay nhé!`;
  }
  if (isDone) {
    return `Dạ em chào ${shortName}, chúc bên mình một tháng mới thật nhiều đơn hàng và bùng nổ doanh số ạ! Đầu tháng em ghé hỏi thăm xem AI đang hoạt động có mượt không, tháng này shop mình có chương trình khuyến mãi hay sản phẩm mới nào cần cập nhật vào AI thì gửi em hỗ trợ luôn nhé!`;
  }
  return `Dạ em chào ${shortName}, chúc bên mình tháng mới thật nhiều thuận lợi ạ! Đầu tháng em kiểm tra lại tiến độ triển khai hệ thống AI nhà mình — hiện tại mình có cần em hỗ trợ thêm phần nào để đẩy nhanh tiến độ lên vận hành sớm không ạ?`;
}

export default function CustomerCarePage() {
  const customers = useStore((s) => s.customers);
  const settings = useStore((s) => s.settings);
  const updateCustomer = useStore((s) => s.updateCustomer);

  const now = new Date();
  const [monthKey, setMonthKey] = useState(currentMonthKey(now));
  const [phase, setPhase] = useState<CarePhase>(now.getDate() >= 14 ? 'mid' : 'early');
  const [draftMsg, setDraftMsg] = useState<{ customerName: string; text: string } | null>(null);
  const [loadingAI, setLoadingAI] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const enriched = useMemo(() => {
    return customers.map((c) => {
      const s = getCustomerSummary(c);
      const cycle = c.careCycles?.[monthKey] || {};
      return { c, s, early: cycle.early, mid: cycle.mid };
    });
  }, [customers, monthKey]);

  // Đợt đầu tháng: Tất cả khách (Đang triển khai + Đã hoàn thành)
  const earlyList = enriched;
  // Đợt giữa tháng: Khách cũ đã hoàn thành (DV – Done)
  const midList = enriched.filter((x) => x.s.isDone);

  const activeList = phase === 'early' ? earlyList : midList;
  const doneCount = activeList.filter((x) => (phase === 'early' ? x.early?.done : x.mid?.done)).length;
  const pct = activeList.length > 0 ? Math.round((doneCount / activeList.length) * 100) : 0;

  const toggleCare = (customer: Customer, p: CarePhase) => {
    const prevCycles = customer.careCycles || {};
    const prevMonth = prevCycles[monthKey] || {};
    const prevPhase = prevMonth[p];
    const nextDone = !prevPhase?.done;

    updateCustomer(customer.id, {
      careCycles: {
        ...prevCycles,
        [monthKey]: {
          ...prevMonth,
          [p]: {
            ...prevPhase,
            done: nextDone,
            at: nextDone ? new Date().toISOString() : undefined,
          },
        },
      },
    });
  };

  const updateNote = (customer: Customer, p: CarePhase, note: string) => {
    const prevCycles = customer.careCycles || {};
    const prevMonth = prevCycles[monthKey] || {};
    const prevPhase = prevMonth[p] || { done: false };

    updateCustomer(customer.id, {
      careCycles: {
        ...prevCycles,
        [monthKey]: {
          ...prevMonth,
          [p]: { ...prevPhase, note },
        },
      },
    });
  };

  const handleDraftMessage = async (customer: Customer, isDone: boolean) => {
    if (!settings.geminiApiKey) {
      setDraftMsg({
        customerName: customer.name,
        text: defaultCareTemplate(customer.name, isDone, phase),
      });
      return;
    }

    setLoadingAI(customer.id);
    try {
      const prompt = `Viết 1 tin nhắn Zalo ngắn gọn (3-4 câu), tự nhiên, thân thiện và chuyên nghiệp để chăm sóc khách hàng "${customer.name}".
Bối cảnh:
- Đợt chăm sóc: ${phase === 'early' ? 'Đầu tháng (chúc tháng mới & kiểm tra tình hình)' : 'Giữa tháng (nhắn hỏi thăm khách cũ đã hoàn thành triển khai AI)'}.
- Trạng thái khách: ${isDone ? 'Đã hoàn thành triển khai AI (DV – Done)' : 'Đang trong quá trình triển khai AI'}.
- Ghi chú thêm: ${customer.notes || 'Không có'}.
Chỉ trả về nội dung tin nhắn để copy gửi ngay, không thêm lời giải thích.`;

      const text = await callGemini({
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel || 'gemini-3.8-flash',
        messages: [{ role: 'user', text: prompt }],
      });
      setDraftMsg({ customerName: customer.name, text });
    } catch {
      setDraftMsg({
        customerName: customer.name,
        text: defaultCareTemplate(customer.name, isDone, phase),
      });
    } finally {
      setLoadingAI(null);
    }
  };

  const sendReminderToTelegram = async () => {
    if (!settings.telegramToken || !settings.telegramChatId) {
      alert('Bạn chưa cấu hình Telegram Bot trong mục Cài đặt.');
      return;
    }
    const pending = activeList.filter((x) => !(phase === 'early' ? x.early?.done : x.mid?.done));
    const phaseLabel = phase === 'early' ? 'ĐẦU THÁNG (Đang triển khai + Đã hoàn thành)' : 'GIỮA THÁNG (Khách cũ đã hoàn thành)';
    const msg =
      pending.length === 0
        ? `🎉 <b>CHĂM SÓC KHÁCH HÀNG ${monthKey}</b>\nĐợt ${phaseLabel}: Bạn đã chăm sóc đủ 100% (${activeList.length}/${activeList.length} khách)!`
        : `💌 <b>NHẮC CHĂM SÓC KHÁCH HÀNG (${monthKey})</b>\nĐợt: <b>${phaseLabel}</b>\nTiến độ: ${doneCount}/${activeList.length} khách\n\n<b>Danh sách chưa nhắn hỏi thăm (${pending.length}):</b>\n` +
          pending.map((x, i) => `${i + 1}. ${x.c.name} (${x.s.status})`).join('\n');

    await sendTelegramMessage(settings.telegramToken, settings.telegramChatId, msg);
    alert('Đã gửi danh sách nhắc chăm sóc sang Telegram!');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <HeartHandshake className="text-orange-500" size={22} />
            Chăm sóc Khách hàng Định kỳ
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Đầu tháng chăm khách đang triển khai & đã hoàn thành · Giữa tháng hỏi thăm khách cũ đã hoàn thành. Tự động nhắc Telegram để không miss lịch.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5">
            <Calendar size={14} className="text-orange-500" />
            <input
              type="month"
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
              className="bg-transparent text-sm font-semibold text-slate-700 dark:text-slate-200 focus:outline-none"
            />
          </div>
          <button onClick={sendReminderToTelegram} className="btn-secondary btn-sm flex items-center gap-1.5">
            <SendHorizontal size={14} /> Nhắc Telegram
          </button>
        </div>
      </div>

      {/* Cycle switcher cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <button
          onClick={() => setPhase('early')}
          className={`card p-4 text-left transition-all ${
            phase === 'early' ? 'ring-2 ring-orange-500 bg-orange-50/40 dark:bg-orange-950/20' : 'hover:border-orange-200'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-orange-600">Đợt 1 · Đầu tháng (Ngày 1 – 5)</span>
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
              {earlyList.filter((x) => x.early?.done).length}/{earlyList.length} khách
            </span>
          </div>
          <div className="font-bold text-slate-800 dark:text-slate-100 mt-1">
            Chăm khách Đang triển khai & Đã hoàn thành
          </div>
          <div className="mt-2.5">
            <ProgressBar
              percent={earlyList.length ? Math.round((earlyList.filter((x) => x.early?.done).length / earlyList.length) * 100) : 0}
            />
          </div>
        </button>

        <button
          onClick={() => setPhase('mid')}
          className={`card p-4 text-left transition-all ${
            phase === 'mid' ? 'ring-2 ring-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/20' : 'hover:border-indigo-200'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-indigo-600">Đợt 2 · Giữa tháng (Ngày 14 – 18)</span>
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
              {midList.filter((x) => x.mid?.done).length}/{midList.length} khách
            </span>
          </div>
          <div className="font-bold text-slate-800 dark:text-slate-100 mt-1">
            Nhắn hỏi thăm Khách cũ đã hoàn thành (DV – Done)
          </div>
          <div className="mt-2.5">
            <ProgressBar
              percent={midList.length ? Math.round((midList.filter((x) => x.mid?.done).length / midList.length) * 100) : 0}
            />
          </div>
        </button>
      </div>

      {/* AI / Template Message Drawer */}
      {draftMsg && (
        <div className="card p-4 border-orange-200 bg-orange-50/40 dark:bg-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="font-bold text-sm text-orange-700 dark:text-orange-400 flex items-center gap-1.5">
              <MessageSquareHeart size={16} /> Mẫu tin nhắn hỏi thăm — {draftMsg.customerName}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  navigator.clipboard.writeText(draftMsg.text);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="btn-primary btn-sm flex items-center gap-1"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Đã copy' : 'Copy tin nhắn'}
              </button>
              <button onClick={() => setDraftMsg(null)} className="btn-secondary btn-sm">
                Đóng
              </button>
            </div>
          </div>
          <textarea
            className="input bg-white dark:bg-slate-900 text-sm"
            rows={3}
            value={draftMsg.text}
            onChange={(e) => setDraftMsg({ ...draftMsg, text: e.target.value })}
          />
        </div>
      )}

      {/* Checklist table */}
      <div className="card overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="font-bold text-sm text-slate-800 dark:text-slate-100">
            Danh sách {phase === 'early' ? 'Đầu tháng' : 'Giữa tháng'} ({monthKey}) — Hoàn thành {pct}% ({doneCount}/{activeList.length})
          </div>
        </div>

        {activeList.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            Chưa có khách hàng nào thuộc nhóm này.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {activeList.map(({ c, s, early, mid }) => {
              const item = phase === 'early' ? early : mid;
              const isChecked = !!item?.done;
              return (
                <div
                  key={c.id}
                  className={`p-3.5 flex flex-wrap md:flex-nowrap items-center gap-3 transition-colors ${
                    isChecked ? 'bg-emerald-50/30 dark:bg-emerald-950/10' : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                  }`}
                >
                  <button
                    onClick={() => toggleCare(c, phase)}
                    className="shrink-0 text-slate-400 hover:text-emerald-600 transition-colors"
                    title={isChecked ? 'Đánh dấu chưa chăm' : 'Tick đã chăm sóc'}
                  >
                    {isChecked ? <CheckCircle2 size={22} className="text-emerald-500" /> : <Circle size={22} />}
                  </button>

                  <div className="min-w-[200px] flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`font-bold text-sm ${isChecked ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-100'}`}>
                        {c.name}
                      </span>
                      <Badge tone={getBadgeTone(s.status)}>{s.status}</Badge>
                      {isChecked && item?.at && (
                        <span className="text-[11px] text-emerald-600 font-medium">
                          Đã chăm lúc {new Date(item.at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="w-full md:w-64">
                    <input
                      type="text"
                      className="input text-xs py-1.5"
                      placeholder="Ghi chú phản hồi của khách..."
                      value={item?.note || ''}
                      onChange={(e) => updateNote(c, phase, e.target.value)}
                    />
                  </div>

                  <button
                    disabled={loadingAI === c.id}
                    onClick={() => handleDraftMessage(c, s.isDone)}
                    className="btn-secondary btn-sm flex items-center gap-1.5 shrink-0"
                  >
                    <Sparkles size={13} className="text-orange-500" />
                    {loadingAI === c.id ? 'Đang soạn...' : 'Soạn tin nhắn'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
