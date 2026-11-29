import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Copy,
  Check,
  SendHorizontal,
  Calendar,
  MessageSquare,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { currentMonthKey, getBadgeTone, getCustomerSummary } from '../domain/customerHelpers';
import { Badge, ProgressBar } from '../components/ui';
import { callGemini } from '../utils/gemini';
import { sendTelegramMessage } from '../utils/telegram';
import { toast } from '../components/Toast';
import type { Customer } from '../domain/types';

type CarePhase = 'early' | 'mid';

function defaultCareTemplate(customerName: string, isDone: boolean, phase: CarePhase): string {
  const shortName = customerName.split('-')[0].trim();
  if (phase === 'mid') {
    return `Dạ em chào ${shortName} ạ. Giữa tháng rồi, em nhắn hỏi thăm tình hình hệ thống AI bên mình thời gian qua chạy có ổn định và ra đơn tốt không ạ? Nếu cần bên em tối ưu thêm kịch bản hoặc cập nhật kiến thức mới thì cứ nhắn em hỗ trợ ngay nhé.`;
  }
  if (isDone) {
    return `Dạ em chào ${shortName}, chúc bên mình một tháng mới thật nhiều đơn hàng ạ. Đầu tháng em ghé hỏi thăm xem AI đang hoạt động có mượt không, tháng này shop mình có chương trình khuyến mãi hay sản phẩm mới nào cần cập nhật vào AI thì gửi em hỗ trợ luôn nhé.`;
  }
  return `Dạ em chào ${shortName}, chúc bên mình tháng mới nhiều thuận lợi ạ. Đầu tháng em kiểm tra lại tiến độ triển khai hệ thống AI nhà mình — hiện tại mình có cần em hỗ trợ thêm phần nào để đẩy nhanh tiến độ lên vận hành sớm không ạ?`;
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

  const earlyList = enriched;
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
- Đợt chăm sóc: ${phase === 'early' ? 'Đầu tháng (chúc tháng mới và kiểm tra tình hình)' : 'Giữa tháng (nhắn hỏi thăm khách cũ đã hoàn thành triển khai AI)'}.
- Trạng thái khách: ${isDone ? 'Đã hoàn thành triển khai AI (DV – Done)' : 'Đang trong quá trình triển khai AI'}.
- Ghi chú thêm: ${customer.notes || 'Không có'}.
Chỉ trả về nội dung tin nhắn sạch (không Markdown) để copy gửi ngay.`;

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
      toast.error('Bạn chưa cấu hình Telegram Bot trong mục Cài đặt');
      return;
    }
    const pending = activeList.filter((x) => !(phase === 'early' ? x.early?.done : x.mid?.done));
    const phaseLabel = phase === 'early' ? 'Đầu tháng (Đang triển khai + Đã hoàn thành)' : 'Giữa tháng (Khách cũ đã hoàn thành)';
    const msg =
      pending.length === 0
        ? `CHĂM SÓC KHÁCH HÀNG ${monthKey}\nĐợt ${phaseLabel}: Đã chăm sóc đủ ${activeList.length}/${activeList.length} khách.`
        : `NHẮC CHĂM SÓC KHÁCH HÀNG (${monthKey})\nĐợt: ${phaseLabel}\nTiến độ: ${doneCount}/${activeList.length} khách\n\nDanh sách chưa nhắn (${pending.length}):\n` +
          pending.map((x, i) => `${i + 1}. ${x.c.name} (${x.s.status})`).join('\n');

    await sendTelegramMessage(settings.telegramToken, settings.telegramChatId, msg);
    toast.success('Đã gửi danh sách nhắc chăm sóc sang Telegram');
  };

  const earlyDone = earlyList.filter((x) => x.early?.done).length;
  const midDone = midList.filter((x) => x.mid?.done).length;

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Chăm sóc khách hàng</h1>
          <p className="page-sub">Đầu tháng chăm khách đang triển khai và đã hoàn thành · Giữa tháng hỏi thăm khách cũ đã xong</p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-card)] px-3 py-1.5">
            <Calendar size={14} strokeWidth={1.5} className="text-[var(--text-muted)]" />
            <input
              type="month"
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
              className="bg-transparent text-sm font-mono text-[var(--text-primary)] focus:outline-none"
            />
          </div>
          <button onClick={sendReminderToTelegram} className="btn-secondary btn-sm">
            <SendHorizontal size={14} strokeWidth={1.5} /> Nhắc Telegram
          </button>
        </div>
      </div>

      {/* Cycle switcher */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <button
          onClick={() => setPhase('early')}
          className={`card p-5 text-left ${phase === 'early' ? 'border-[var(--accent)]' : ''}`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className={phase === 'early' ? 'font-medium text-[var(--accent)]' : 'text-[var(--text-secondary)]'}>
              Đợt đầu tháng · Ngày 1 – 5
            </span>
            <span className="font-mono text-[var(--text-secondary)]">
              {earlyDone}/{earlyList.length} khách
            </span>
          </div>
          <div className="mt-1.5 text-[15px] font-semibold text-[var(--text-primary)]">
            Khách đang triển khai và đã hoàn thành
          </div>
          <div className="mt-3">
            <ProgressBar percent={earlyList.length ? Math.round((earlyDone / earlyList.length) * 100) : 0} />
          </div>
        </button>

        <button
          onClick={() => setPhase('mid')}
          className={`card p-5 text-left ${phase === 'mid' ? 'border-[var(--accent)]' : ''}`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className={phase === 'mid' ? 'font-medium text-[var(--accent)]' : 'text-[var(--text-secondary)]'}>
              Đợt giữa tháng · Ngày 14 – 18
            </span>
            <span className="font-mono text-[var(--text-secondary)]">
              {midDone}/{midList.length} khách
            </span>
          </div>
          <div className="mt-1.5 text-[15px] font-semibold text-[var(--text-primary)]">
            Hỏi thăm khách cũ đã hoàn thành (DV – Done)
          </div>
          <div className="mt-3">
            <ProgressBar percent={midList.length ? Math.round((midDone / midList.length) * 100) : 0} />
          </div>
        </button>
      </div>

      {/* Message Draft Box */}
      {draftMsg && (
        <div className="card p-4 space-y-3 border-[var(--accent)]">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              Mẫu tin nhắn cho {draftMsg.customerName}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  navigator.clipboard.writeText(draftMsg.text);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="btn-primary btn-sm"
              >
                {copied ? <Check size={14} strokeWidth={1.5} /> : <Copy size={14} strokeWidth={1.5} />}
                {copied ? 'Đã copy' : 'Copy tin nhắn'}
              </button>
              <button onClick={() => setDraftMsg(null)} className="btn-secondary btn-sm">
                Đóng
              </button>
            </div>
          </div>
          <textarea
            className="input text-sm leading-relaxed"
            rows={3}
            value={draftMsg.text}
            onChange={(e) => setDraftMsg({ ...draftMsg, text: e.target.value })}
          />
        </div>
      )}

      {/* Checklist */}
      <div className="card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between">
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            Danh sách {phase === 'early' ? 'đầu tháng' : 'giữa tháng'} <span className="font-mono text-xs text-[var(--text-muted)]">({monthKey})</span>
          </div>
          <div className="text-xs font-mono text-[var(--text-secondary)]">
            {pct}% ({doneCount}/{activeList.length})
          </div>
        </div>

        {activeList.length === 0 ? (
          <div className="p-10 text-center text-sm text-[var(--text-muted)]">
            Chưa có khách hàng trong nhóm này
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {activeList.map(({ c, s, early, mid }) => {
              const item = phase === 'early' ? early : mid;
              const isChecked = !!item?.done;
              return (
                <div key={c.id} className="px-5 py-3 flex flex-wrap md:flex-nowrap items-center gap-3">
                  <button
                    onClick={() => toggleCare(c, phase)}
                    className="shrink-0 text-[var(--text-muted)] hover:text-[#16a34a] transition-colors"
                    title={isChecked ? 'Đánh dấu chưa chăm' : 'Tick đã chăm sóc'}
                  >
                    {isChecked ? <CheckCircle2 size={20} strokeWidth={1.5} className="text-[#16a34a]" /> : <Circle size={20} strokeWidth={1.5} />}
                  </button>

                  <div className="min-w-[200px] flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-sm font-medium ${isChecked ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>
                        {c.name}
                      </span>
                      <Badge tone={getBadgeTone(s.status)}>{s.status}</Badge>
                      {isChecked && item?.at && (
                        <span className="text-xs font-mono text-[var(--text-muted)]">
                          {new Date(item.at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="w-full md:w-64">
                    <input
                      type="text"
                      className="input text-xs py-1.5"
                      placeholder="Ghi chú phản hồi"
                      value={item?.note || ''}
                      onChange={(e) => updateNote(c, phase, e.target.value)}
                    />
                  </div>

                  <button
                    disabled={loadingAI === c.id}
                    onClick={() => handleDraftMessage(c, s.isDone)}
                    className="btn-secondary btn-sm shrink-0"
                  >
                    <MessageSquare size={14} strokeWidth={1.5} />
                    {loadingAI === c.id ? 'Đang soạn' : 'Soạn tin nhắn'}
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
