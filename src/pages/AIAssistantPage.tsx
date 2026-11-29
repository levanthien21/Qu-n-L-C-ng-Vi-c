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
  User,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { ASSISTANT_SYSTEM_PROMPT, buildWorkspaceContext, callGemini, type GeminiMessage } from '../utils/gemini';
import { currentMonthKey, getCustomerSummary, todayLocalKey } from '../domain/customerHelpers';
import { sendTelegramMessage } from '../utils/telegram';

interface ChatMessage extends GeminiMessage {
  time: string;
}

const nowTime = () => new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

const QUICK_PROMPTS = [
  { label: '🎯 Việc ưu tiên hôm nay', prompt: 'Dựa vào dữ liệu hiện tại, hôm nay tôi cần ưu tiên xử lý những khách hàng và công việc nào trước? Hãy liệt kê theo thứ tự khẩn cấp.' },
  { label: '⚠️ Khách nguy cơ trễ hạn', prompt: 'Rà soát toàn bộ khách đang triển khai: khách nào sắp hết hạn, đang chậm tiến độ SOP hoặc chưa có lịch họp tiếp theo?' },
  { label: '📅 Tóm tắt lịch họp', prompt: 'Tổng hợp tất cả lịch họp hôm nay và những ngày sắp tới, kèm gợi ý nội dung cần chuẩn bị cho từng buổi.' },
  { label: '💌 Chăm sóc khách đợt này', prompt: 'Kiểm tra lịch chăm sóc khách hàng tháng này (đợt đầu tháng & giữa tháng). Tôi còn sót những khách nào chưa nhắn hỏi thăm?' },
  { label: '📊 Nháp báo cáo cuối ngày', prompt: 'Hãy soạn giúp tôi bản nháp báo cáo tiến độ công việc cuối ngày 17h30 ngắn gọn, chuyên nghiệp để gửi nhóm.' },
];

/** Trình bày văn bản sạch (không Markdown) thành giao diện điều hành dễ đọc, sắc nét */
function FormattedAIMessage({ text }: { text: string }) {
  const lines = text.split('\n');

  const renderLabelValue = (content: string) => {
    const colonIdx = content.indexOf(':');
    if (colonIdx > 0 && colonIdx <= 42) {
      const label = content.slice(0, colonIdx + 1);
      const rest = content.slice(colonIdx + 1);
      return (
        <>
          <span className="font-semibold text-slate-900 dark:text-slate-100">{label}</span>
          <span className="text-slate-700 dark:text-slate-300">{rest}</span>
        </>
      );
    }
    return <span className="text-slate-700 dark:text-slate-300">{content}</span>;
  };

  return (
    <div className="space-y-1.5 text-[13.5px] leading-6">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1.5" />;

        // Cảnh báo nổi bật
        if (line.startsWith('⚠️') || line.startsWith('🔥') || line.startsWith('🔴')) {
          return (
            <div
              key={idx}
              className="rounded-xl border border-amber-200 bg-amber-50/80 dark:border-amber-800/60 dark:bg-amber-950/30 px-3 py-2 text-[13px] text-amber-900 dark:text-amber-200 font-medium"
            >
              {line}
            </div>
          );
        }

        // Tiêu đề mục lớn (dòng có chữ in hoa dài hoặc bắt đầu bằng emoji + số thứ tự mục lớn)
        const lettersOnly = line.replace(/[^A-Za-zÀ-ỹ]/g, '');
        const isMostlyUpper = lettersOnly.length >= 6 && lettersOnly === lettersOnly.toUpperCase();
        if (isMostlyUpper) {
          return (
            <div
              key={idx}
              className={`${idx > 0 ? 'mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-700/70' : ''} text-[13px] font-extrabold tracking-wide text-orange-600 dark:text-orange-400`}
            >
              {line}
            </div>
          );
        }

        // Tiểu mục / tên khách hàng (▸ hoặc số đầu dòng 1. / 2.)
        if (line.startsWith('▸') || /^\d+\.\s/.test(line)) {
          return (
            <div
              key={idx}
              className="mt-2 font-bold text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-900/50 border-l-3 border-orange-500 rounded-r-lg px-2.5 py-1.5"
              style={{ borderLeftWidth: '3px' }}
            >
              {line}
            </div>
          );
        }

        // Gạch đầu dòng (• hoặc -)
        if (line.startsWith('•') || line.startsWith('- ')) {
          const content = line.replace(/^[•-]\s*/, '');
          return (
            <div key={idx} className="flex items-start gap-2 pl-2">
              <span className="mt-2 h-1.5 w-1.5 rounded-full bg-orange-400 shrink-0" />
              <div className="flex-1">{renderLabelValue(content)}</div>
            </div>
          );
        }

        // Đoạn văn thường
        return (
          <p key={idx} className="text-slate-700 dark:text-slate-300">
            {renderLabelValue(line)}
          </p>
        );
      })}
    </div>
  );
}

export default function AIAssistantPage() {
  const customers = useStore((s) => s.customers);
  const settings = useStore((s) => s.settings);
  const updateSettings = useStore((s) => s.updateSettings);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'model',
      time: nowTime(),
      text: 'Chào bạn! Tôi là Trợ lý AI DVHL của riêng bạn.\nTôi đã kết nối trực tiếp với toàn bộ danh sách khách hàng, tiến độ SOP, lịch họp và lịch chăm sóc của bạn.\n\nBạn có thể bấm nhanh một gợi ý phía trên hoặc đặt câu hỏi bất kỳ về công việc hôm nay!',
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
    const nextMessages: ChatMessage[] = [...messages, { role: 'user', text, time: nowTime() }];
    setMessages(nextMessages);
    if (!textToSend) setInput('');
    setLoading(true);

    try {
      const ctx = buildWorkspaceContext(customers, settings);
      const systemInstruction = `${ASSISTANT_SYSTEM_PROMPT}\n\nDỮ LIỆU THỜI GIAN THỰC CỦA KHÔNG GIAN LÀM VIỆC:\n${ctx}`;
      const apiMessages: GeminiMessage[] = nextMessages.slice(1).map(({ role, text }) => ({ role, text }));
      const reply = await callGemini({
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel || 'gemini-3.8-flash',
        systemInstruction,
        messages: apiMessages,
      });
      setMessages((prev) => [...prev, { role: 'model', text: reply, time: nowTime() }]);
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
    <div className="space-y-4 pb-12">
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
                time: nowTime(),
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
      <div className="card flex flex-col h-[600px] overflow-hidden border-orange-100/80 shadow-sm">
        {/* Quick prompt chips */}
        <div className="p-3 border-b border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q.label}
              disabled={loading}
              onClick={() => sendMessage(q.prompt)}
              className="text-xs font-semibold px-3 py-1.5 rounded-full bg-orange-50/60 dark:bg-slate-800 border border-orange-200/80 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-orange-500 hover:text-white hover:border-orange-500 transition-all disabled:opacity-50"
            >
              {q.label}
            </button>
          ))}
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 bg-gradient-to-b from-slate-50/70 to-orange-50/20 dark:from-slate-950/60 dark:to-slate-900/60">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {m.role === 'model' && (
                <div className="h-9 w-9 rounded-2xl bg-gradient-to-br from-orange-500 to-red-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-orange-500/20 mt-0.5">
                  <Bot size={18} />
                </div>
              )}

              {m.role === 'user' ? (
                <div className="max-w-[78%] flex flex-col items-end">
                  <div className="rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-md shadow-orange-500/20 leading-relaxed">
                    {m.text}
                  </div>
                  <span className="text-[10px] text-slate-400 mt-1 mr-1">{m.time}</span>
                </div>
              ) : (
                <div className="max-w-[86%] sm:max-w-[80%] rounded-2xl rounded-tl-sm bg-white dark:bg-slate-800/95 border border-slate-200/80 dark:border-slate-700 shadow-sm overflow-hidden">
                  {/* AI Message Header */}
                  <div className="px-4 py-2 bg-slate-50/80 dark:bg-slate-900/60 border-b border-slate-100 dark:border-slate-700/70 flex items-center justify-between gap-4">
                    <span className="text-[11px] font-bold text-orange-600 dark:text-orange-400 flex items-center gap-1.5">
                      <Sparkles size={12} /> Trợ lý AI DVHL
                    </span>
                    <span className="text-[10px] text-slate-400">{m.time}</span>
                  </div>

                  {/* Clean formatted body */}
                  <div className="px-4 py-3.5">
                    <FormattedAIMessage text={m.text} />
                  </div>

                  {/* Action footer */}
                  {idx > 0 && (
                    <div className="px-4 py-2 bg-slate-50/60 dark:bg-slate-900/40 border-t border-slate-100 dark:border-slate-700/70 flex items-center justify-end gap-2">
                      <button
                        onClick={() => copyText(idx, m.text)}
                        className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-orange-300 hover:text-orange-600 flex items-center gap-1.5 transition-colors"
                      >
                        {copiedIdx === idx ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                        {copiedIdx === idx ? 'Đã copy sạch' : 'Copy dán Zalo'}
                      </button>
                      <button
                        onClick={() => pushToTelegram(m.text)}
                        className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-100 flex items-center gap-1.5 transition-colors"
                      >
                        <SendHorizontal size={13} /> Gửi Telegram
                      </button>
                    </div>
                  )}
                </div>
              )}

              {m.role === 'user' && (
                <div className="h-8 w-8 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-200 flex items-center justify-center shrink-0 mt-0.5">
                  <User size={15} />
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex gap-3 items-center">
              <div className="h-9 w-9 rounded-2xl bg-orange-100 text-orange-600 flex items-center justify-center animate-pulse shrink-0">
                <Sparkles size={17} />
              </div>
              <div className="rounded-2xl bg-white dark:bg-slate-800 border border-orange-100 dark:border-slate-700 px-4 py-3 text-sm text-slate-500 shadow-sm animate-pulse">
                Trợ lý AI đang phân tích dữ liệu khách hàng & trình bày...
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-700 font-medium">
              {error}
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input bar with extra right padding so floating chatbox widget never covers Send */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="p-3 pr-20 sm:pr-24 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex gap-2"
        >
          <input
            type="text"
            className="input flex-1"
            placeholder="Hỏi Trợ lý AI (VD: Chị Tú đang tới bước nào? Soạn tin nhắn nhắc lịch họp...)"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={loading}
          />
          <button type="submit" disabled={loading || !input.trim()} className="btn-primary flex items-center gap-1.5 px-5 shrink-0">
            <Send size={15} /> Gửi
          </button>
        </form>
      </div>
    </div>
  );
}
