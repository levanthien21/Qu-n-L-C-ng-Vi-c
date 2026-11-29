import { useMemo, useRef, useState, useEffect } from 'react';
import {
  Bot,
  Send,
  Sparkles,
  KeyRound,
  Copy,
  Check,
  AlertTriangle,
  CalendarClock,
  HeartHandshake,
  Trash2,
  SendHorizontal,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { ASSISTANT_SYSTEM_PROMPT, buildWorkspaceContext, callGemini, type GeminiMessage } from '../utils/gemini';
import { currentMonthKey, getCustomerSummary, todayLocalKey } from '../domain/customerHelpers';
import { sendTelegramMessage } from '../utils/telegram';

const QUICK_PROMPTS = [
  { label: '🎯 Việc ưu tiên hôm nay', prompt: 'Dựa vào dữ liệu hiện tại, hôm nay tôi cần ưu tiên xử lý những khách hàng và công việc nào trước? Hãy liệt kê theo thứ tự khẩn cấp.' },
  { label: '⚠️ Khách nguy cơ trễ hạn', prompt: 'Rà soát toàn bộ khách đang triển khai: khách nào sắp hết hạn, đang chậm tiến độ SOP hoặc chưa có lịch họp tiếp theo?' },
  { label: '📅 Tóm tắt lịch họp', prompt: 'Tổng hợp tất cả lịch họp hôm nay và những ngày sắp tới, kèm gợi ý nội dung cần chuẩn bị cho từng buổi.' },
  { label: '💌 Chăm sóc khách đợt này', prompt: 'Kiểm tra lịch chăm sóc khách hàng tháng này (đợt đầu tháng & giữa tháng). Tôi còn sót những khách nào chưa nhắn hỏi thăm?' },
  { label: '📊 Nháp báo cáo cuối ngày', prompt: 'Hãy soạn giúp tôi bản nháp báo cáo tiến độ công việc cuối ngày 17h30 ngắn gọn, chuyên nghiệp để gửi nhóm.' },
];

export default function AIAssistantPage() {
  const customers = useStore((s) => s.customers);
  const settings = useStore((s) => s.settings);
  const updateSettings = useStore((s) => s.updateSettings);

  const [messages, setMessages] = useState<GeminiMessage[]>([
    {
      role: 'model',
      text: 'Chào bạn! Tôi là **Trợ lý AI DVHL** của riêng bạn. Tôi đã kết nối trực tiếp với toàn bộ danh sách khách hàng, tiến độ SOP, lịch họp và lịch chăm sóc của bạn.\n\nBạn có thể bấm nhanh một gợi ý bên dưới hoặc hỏi tôi bất kỳ điều gì về công việc hôm nay!',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [keyDraft, setKeyDraft] = useState(settings.geminiApiKey || '');
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const briefing = useMemo(() => {
    const todayKey = todayLocalKey();
    const monthKey = currentMonthKey();
    const day = new Date().getDate();
    const isMidCycle = day >= 14;

    const summaries = customers.map((c) => ({ c, s: getCustomerSummary(c) }));
    const active = summaries.filter((x) => !x.s.isDone);
    const done = summaries.filter((x) => x.s.isDone);
    const urgent = active.filter((x) => x.s.remainingDays !== null && x.s.remainingDays <= 5);

    const todayMeetings = customers.flatMap((c) =>
      (c.meetingNotes || [])
        .filter((m) => !m.done && m.date.startsWith(todayKey))
        .map((m) => ({ customer: c.name, ...m })),
    );

    const unCaredCount = isMidCycle
      ? done.filter((x) => !x.c.careCycles?.[monthKey]?.mid?.done).length
      : summaries.filter((x) => !x.c.careCycles?.[monthKey]?.early?.done).length;

    return {
      activeCount: active.length,
      urgentCount: urgent.length,
      todayMeetingsCount: todayMeetings.length,
      unCaredCount,
      careCycleLabel: isMidCycle ? 'Đợt giữa tháng' : 'Đợt đầu tháng',
    };
  }, [customers]);

  const sendMessage = async (textToSend?: string) => {
    const text = (textToSend ?? input).trim();
    if (!text || loading) return;

    if (!settings.geminiApiKey) {
      setError('Vui lòng nhập Gemini API Key ở khung phía trên để kích hoạt Trợ lý AI.');
      return;
    }

    setError('');
    const nextMessages: GeminiMessage[] = [...messages, { role: 'user', text }];
    setMessages(nextMessages);
    if (!textToSend) setInput('');
    setLoading(true);

    try {
      const ctx = buildWorkspaceContext(customers, settings);
      const systemInstruction = `${ASSISTANT_SYSTEM_PROMPT}\n\nDỮ LIỆU THỜI GIAN THỰC CỦA KHÔNG GIAN LÀM VIỆC:\n${ctx}`;
      // Skip the initial greeting message from history sent to API so first turn is always 'user'
      const apiMessages = nextMessages.slice(1);
      const reply = await callGemini({
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel || 'gemini-3.8-flash',
        systemInstruction,
        messages: apiMessages,
      });
      setMessages((prev) => [...prev, { role: 'model', text: reply }]);
    } catch (err: any) {
      setError(err?.message || 'Không thể kết nối Gemini AI.');
    } finally {
      setLoading(false);
    }
  };

  const copyText = (idx: number, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1800);
  };

  const pushToTelegram = async (text: string) => {
    if (!settings.telegramToken || !settings.telegramChatId) {
      alert('Bạn chưa cấu hình Bot Telegram trong mục Cài đặt.');
      return;
    }
    await sendTelegramMessage(settings.telegramToken, settings.telegramChatId, `🤖 <b>TRỢ LÝ AI TỔNG HỢP</b>\n\n${text}`);
    alert('Đã gửi nội dung sang Telegram!');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-red-500 text-white shadow-md shadow-orange-500/30">
              <Sparkles size={16} />
            </span>
            Trợ lý AI Quản lý Công việc
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Đọc trực tiếp dữ liệu khách hàng, tiến độ SOP, lịch họp và lịch chăm sóc theo thời gian thực.
          </p>
        </div>
        <button
          onClick={() =>
            setMessages([
              {
                role: 'model',
                text: 'Đã làm mới cuộc trò chuyện! Tôi sẵn sàng hỗ trợ bạn kiểm tra tiến độ khách hàng hoặc soạn báo cáo.',
              },
            ])
          }
          className="btn-secondary btn-sm flex items-center gap-1.5"
        >
          <Trash2 size={14} /> Làm mới chat
        </button>
      </div>

      {/* Live proactive briefing strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="card p-3.5 flex items-center gap-3 border-orange-100">
          <div className="h-10 w-10 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
            <AlertTriangle size={20} />
          </div>
          <div>
            <div className="text-xs text-slate-500">Khách gấp / sắp hạn</div>
            <div className="text-lg font-bold text-slate-800 dark:text-slate-100">
              {briefing.urgentCount} <span className="text-xs font-normal text-slate-400">/ {briefing.activeCount} đang chạy</span>
            </div>
          </div>
        </div>
        <div className="card p-3.5 flex items-center gap-3 border-orange-100">
          <div className="h-10 w-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <CalendarClock size={20} />
          </div>
          <div>
            <div className="text-xs text-slate-500">Lịch họp hôm nay</div>
            <div className="text-lg font-bold text-slate-800 dark:text-slate-100">{briefing.todayMeetingsCount} buổi</div>
          </div>
        </div>
        <div className="card p-3.5 flex items-center gap-3 border-orange-100">
          <div className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <HeartHandshake size={20} />
          </div>
          <div>
            <div className="text-xs text-slate-500">Chăm sóc ({briefing.careCycleLabel})</div>
            <div className="text-lg font-bold text-slate-800 dark:text-slate-100">{briefing.unCaredCount} khách chưa nhắn</div>
          </div>
        </div>
      </div>

      {/* Quick API Key setup if missing */}
      {!settings.geminiApiKey && (
        <div className="card p-4 border-amber-200 bg-amber-50/70 dark:bg-amber-900/10">
          <div className="flex items-start gap-3">
            <KeyRound className="text-amber-600 shrink-0 mt-0.5" size={20} />
            <div className="flex-1 space-y-2">
              <div className="font-semibold text-sm text-amber-900 dark:text-amber-300">
                Nhập Gemini API Key để kích hoạt Trợ lý AI
              </div>
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Key được lưu riêng trong không gian làm việc của bạn. Bạn có thể đổi model hoặc chỉnh key bất cứ lúc nào trong mục Cài đặt.
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="password"
                  className="input max-w-md bg-white"
                  placeholder="Dán Gemini API Key (AIza...)"
                  value={keyDraft}
                  onChange={(e) => setKeyDraft(e.target.value)}
                />
                <button
                  className="btn-primary"
                  onClick={() => {
                    if (!keyDraft.trim()) return;
                    updateSettings({ geminiApiKey: keyDraft.trim() });
                    setError('');
                  }}
                >
                  Lưu & Kích hoạt
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Chat container */}
      <div className="card flex flex-col h-[560px] overflow-hidden">
        {/* Quick prompt chips */}
        <div className="p-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q.label}
              disabled={loading}
              onClick={() => sendMessage(q.prompt)}
              className="text-xs font-medium px-2.5 py-1.5 rounded-full bg-white dark:bg-slate-800 border border-orange-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-orange-50 hover:text-orange-700 hover:border-orange-300 transition-colors disabled:opacity-50"
            >
              {q.label}
            </button>
          ))}
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {m.role === 'model' && (
                <div className="h-8 w-8 rounded-xl bg-gradient-to-br from-orange-500 to-red-500 text-white flex items-center justify-center shrink-0 shadow-sm mt-0.5">
                  <Bot size={16} />
                </div>
              )}
              <div
                className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200/70 dark:border-slate-700'
                }`}
              >
                <div>{m.text}</div>
                {m.role === 'model' && idx > 0 && (
                  <div className="mt-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-700 flex items-center gap-2">
                    <button
                      onClick={() => copyText(idx, m.text)}
                      className="text-[11px] font-medium text-slate-500 hover:text-orange-600 flex items-center gap-1"
                    >
                      {copiedIdx === idx ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                      {copiedIdx === idx ? 'Đã copy' : 'Copy'}
                    </button>
                    <button
                      onClick={() => pushToTelegram(m.text)}
                      className="text-[11px] font-medium text-slate-500 hover:text-blue-600 flex items-center gap-1"
                    >
                      <SendHorizontal size={12} /> Gửi Telegram
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex gap-3 items-center text-sm text-slate-500">
              <div className="h-8 w-8 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center animate-pulse">
                <Sparkles size={16} />
              </div>
              <span className="animate-pulse">Trợ lý AI đang đọc dữ liệu khách hàng & phân tích...</span>
            </div>
          )}
          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="p-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex gap-2"
        >
          <input
            type="text"
            className="input flex-1"
            placeholder="Hỏi Trợ lý AI (VD: Chị Tú đang tới bước nào? Soạn tin nhắn nhắc lịch họp...)"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={loading}
          />
          <button type="submit" disabled={loading || !input.trim()} className="btn-primary flex items-center gap-1.5 px-4">
            <Send size={15} /> Gửi
          </button>
        </form>
      </div>
    </div>
  );
}
