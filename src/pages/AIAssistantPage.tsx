import { useMemo, useRef, useState, useEffect } from 'react';
import {
  Bot,
  Send,
  KeyRound,
  Copy,
  Check,
  Trash2,
  SendHorizontal,
  User,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { ASSISTANT_SYSTEM_PROMPT, buildWorkspaceContext, callGemini, type GeminiMessage } from '../utils/gemini';
import { currentMonthKey, getCustomerSummary, todayLocalKey } from '../domain/customerHelpers';
import { DEFAULT_DUTY_SHEET_URL, parseDutySheet, type ParsedDutyData } from '../domain/dutyParser';
import { sendTelegramMessage } from '../utils/telegram';
import { toast } from '../components/Toast';

interface ChatMessage extends GeminiMessage {
  time: string;
}

const nowTime = () => new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

const QUICK_PROMPTS = [
  { label: 'Việc ưu tiên hôm nay', prompt: 'Dựa vào dữ liệu hiện tại, hôm nay tôi cần ưu tiên xử lý những khách hàng và công việc nào trước? Hãy liệt kê theo thứ tự khẩn cấp.' },
  { label: 'Khách nguy cơ trễ hạn', prompt: 'Rà soát toàn bộ khách đang triển khai: khách nào sắp hết hạn, đang chậm tiến độ SOP hoặc chưa có lịch họp tiếp theo?' },
  { label: 'Tóm tắt lịch họp', prompt: 'Tổng hợp tất cả lịch họp hôm nay và những ngày sắp tới, kèm gợi ý nội dung cần chuẩn bị cho từng buổi.' },
  { label: 'Chăm sóc khách đợt này', prompt: 'Kiểm tra lịch chăm sóc khách hàng tháng này (đợt đầu tháng và giữa tháng). Tôi còn sót những khách nào chưa nhắn hỏi thăm?' },
  { label: 'Lịch trực team tuần này', prompt: 'Cho tôi xem lịch trực và lịch nghỉ bù của team trong tuần này, kèm hôm nay ai trực và SĐT liên hệ.' },
  { label: 'Nháp báo cáo cuối ngày', prompt: 'Hãy soạn giúp tôi bản nháp báo cáo tiến độ công việc cuối ngày 17h30 ngắn gọn, chuyên nghiệp để gửi nhóm.' },
];

function FormattedAIMessage({ text }: { text: string }) {
  const lines = text.split('\n');

  const renderLabelValue = (content: string) => {
    const colonIdx = content.indexOf(':');
    if (colonIdx > 0 && colonIdx <= 42) {
      const label = content.slice(0, colonIdx + 1);
      const rest = content.slice(colonIdx + 1);
      return (
        <>
          <span className="font-medium text-[var(--text-primary)]">{label}</span>
          <span className="text-[var(--text-secondary)]">{rest}</span>
        </>
      );
    }
    return <span className="text-[var(--text-secondary)]">{content}</span>;
  };

  return (
    <div className="space-y-1.5 text-[13.5px] leading-6">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1.5" />;

        if (line.startsWith('⚠️') || line.startsWith('🔥') || line.startsWith('🔴')) {
          return (
            <div
              key={idx}
              className="rounded-lg border border-[#ca8a04]/25 bg-[#fefce8] dark:bg-[#292312] px-3 py-2 text-[13px] text-[#a16207] dark:text-[#fde047]"
            >
              {line.replace(/^[⚠️🔥🔴]\s*/, '')}
            </div>
          );
        }

        const lettersOnly = line.replace(/[^A-Za-zÀ-ỹ]/g, '');
        const isMostlyUpper = lettersOnly.length >= 6 && lettersOnly === lettersOnly.toUpperCase();
        if (isMostlyUpper) {
          return (
            <div
              key={idx}
              className={`${idx > 0 ? 'mt-3 pt-2.5 border-t border-[var(--border-hairline)]' : ''} text-[13px] font-semibold text-[var(--text-primary)]`}
            >
              {line}
            </div>
          );
        }

        if (line.startsWith('▸') || /^\d+\.\s/.test(line)) {
          return (
            <div
              key={idx}
              className="mt-2 font-medium text-[var(--text-primary)] bg-[var(--bg-raised)]/70 border-l-2 border-[var(--accent)] rounded-r-md px-2.5 py-1.5"
            >
              {line}
            </div>
          );
        }

        if (line.startsWith('•') || line.startsWith('- ')) {
          const content = line.replace(/^[•-]\s*/, '');
          return (
            <div key={idx} className="flex items-start gap-2 pl-2">
              <span className="mt-2.5 h-1 w-1 rounded-full bg-[var(--text-muted)] shrink-0" />
              <div className="flex-1">{renderLabelValue(content)}</div>
            </div>
          );
        }

        return <p key={idx}>{renderLabelValue(line)}</p>;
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
      text: 'Trợ lý AI DVHL đã kết nối dữ liệu khách hàng, tiến độ SOP, lịch họp và lịch chăm sóc.\nChọn nhanh một gợi ý phía trên hoặc nhập câu hỏi của bạn bên dưới.',
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [keyDraft, setKeyDraft] = useState(settings.geminiApiKey || '');
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [dutyData, setDutyData] = useState<ParsedDutyData | null>(() => {
    try {
      const raw = sessionStorage.getItem('dvhl_duty_cache_v2');
      return raw ? (JSON.parse(raw) as ParsedDutyData) : null;
    } catch {
      return null;
    }
  });
  const endRef = useRef<HTMLDivElement>(null);

  const loadDutyData = async (): Promise<ParsedDutyData | null> => {
    const sheetUrl = settings.dutySheetUrl || DEFAULT_DUTY_SHEET_URL;
    const gasUrl = settings.googleScriptUrl || '';
    const m = sheetUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
    if (!m || !gasUrl) return dutyData;
    try {
      const res = await fetch(`${gasUrl}?id=${m[1]}`);
      const json = await res.json();
      if (json.success && json.data) {
        const parsed = parseDutySheet(json.data);
        setDutyData(parsed);
        try {
          sessionStorage.setItem('dvhl_duty_cache_v2', JSON.stringify(parsed));
        } catch {
          // ignore
        }
        return parsed;
      }
    } catch {
      // keep existing cache if network fails
    }
    return dutyData;
  };

  useEffect(() => {
    void loadDutyData();
  }, [settings.dutySheetUrl, settings.googleScriptUrl]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const briefing = useMemo(() => {
    const todayKey = todayLocalKey();
    const monthKey = currentMonthKey();
    const day = new Date().getDate();
    const isMidCycle = day >= 14;

    const summaries = customers.map((c) => ({ c, s: getCustomerSummary(c) }));
    const active = summaries.filter((x) => !x.s.isDone && !x.s.isHeld);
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
      setError('Vui lòng nhập Gemini API Key ở khung phía trên để kích hoạt Trợ lý AI');
      return;
    }

    setError('');
    const nextMessages: ChatMessage[] = [...messages, { role: 'user', text, time: nowTime() }];
    setMessages(nextMessages);
    if (!textToSend) setInput('');
    setLoading(true);

    try {
      const activeDuty = dutyData || (await loadDutyData());
      const ctx = buildWorkspaceContext(customers, settings, activeDuty);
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
      setError(err?.message || 'Không thể kết nối Gemini AI');
    } finally {
      setLoading(false);
    }
  };

  const copyText = (idx: number, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    toast.success('Đã copy nội dung sạch');
    setTimeout(() => setCopiedIdx(null), 1800);
  };

  const pushToTelegram = async (text: string) => {
    if (!settings.telegramToken || !settings.telegramChatId) {
      toast.error('Bạn chưa cấu hình Bot Telegram trong mục Cài đặt');
      return;
    }
    await sendTelegramMessage(settings.telegramToken, settings.telegramChatId, `TRỢ LÝ AI TỔNG HỢP\n\n${text}`);
    toast.success('Đã gửi nội dung sang Telegram');
  };

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Trợ lý AI</h1>
          <p className="page-sub">Đọc trực tiếp dữ liệu khách hàng, tiến độ SOP, lịch họp và lịch chăm sóc theo thời gian thực</p>
        </div>
        <button
          onClick={() =>
            setMessages([
              {
                role: 'model',
                time: nowTime(),
                text: 'Đã làm mới cuộc trò chuyện. Bạn có thể hỏi về tiến độ khách hàng, lịch họp hoặc soạn báo cáo.',
              },
            ])
          }
          className="btn-secondary btn-sm"
        >
          <Trash2 size={14} strokeWidth={1.5} /> Làm mới
        </button>
      </div>

      {/* Live briefing strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="card p-4">
          <div className="text-xs font-medium text-[var(--text-secondary)]">Khách gấp / sắp hạn</div>
          <div className="mt-1.5 text-2xl font-medium tabular-nums text-[var(--text-primary)]">
            <span className={briefing.urgentCount > 0 ? 'text-[#dc2626]' : ''}>{briefing.urgentCount}</span>
            <span className="text-sm font-normal text-[var(--text-muted)] ml-1">/ {briefing.activeCount} đang chạy</span>
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs font-medium text-[var(--text-secondary)]">Lịch họp hôm nay</div>
          <div className="mt-1.5 text-2xl font-medium tabular-nums text-[var(--text-primary)]">
            {briefing.todayMeetingsCount} <span className="text-sm font-normal text-[var(--text-muted)]">buổi</span>
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs font-medium text-[var(--text-secondary)]">Chăm sóc ({briefing.careCycleLabel})</div>
          <div className="mt-1.5 text-2xl font-medium tabular-nums text-[var(--text-primary)]">
            {briefing.unCaredCount} <span className="text-sm font-normal text-[var(--text-muted)]">khách chưa nhắn</span>
          </div>
        </div>
      </div>

      {!settings.geminiApiKey && (
        <div className="card p-4 border-[var(--accent)]">
          <div className="flex items-start gap-3">
            <KeyRound size={18} strokeWidth={1.5} className="text-[var(--accent)] shrink-0 mt-0.5" />
            <div className="flex-1 space-y-2">
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                Nhập Gemini API Key để kích hoạt Trợ lý AI
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="password"
                  className="input max-w-md font-mono"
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
                  Lưu và kích hoạt
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Chat container */}
      <div className="card flex flex-col h-[580px] overflow-hidden">
        <div className="p-3 bg-[#1f1a17] dark:bg-[#17151c] border-b border-orange-500/20 flex flex-wrap gap-2">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q.label}
              disabled={loading}
              onClick={() => sendMessage(q.prompt)}
              className="inline-flex items-center rounded-lg px-3 py-1.5 text-xs font-semibold bg-white/10 text-orange-100 border border-orange-400/25 hover:bg-gradient-to-r hover:from-[#ff6a13] hover:to-[#ea3c0c] hover:text-white hover:border-transparent active:scale-[0.97] transition-all"
            >
              {q.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#efe0cf] dark:bg-[#141318]">
          {messages.map((m, idx) => (
            <div key={idx} className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {m.role === 'model' && (
                <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm flex items-center justify-center shrink-0 mt-0.5">
                  <Bot size={16} strokeWidth={1.8} />
                </div>
              )}

              {m.role === 'user' ? (
                <div className="max-w-[76%] flex flex-col items-end">
                  <div className="rounded-xl rounded-tr-sm px-4 py-2.5 text-sm bg-gradient-to-r from-[#ff6a13] to-[#ea3c0c] text-white font-medium shadow-md shadow-orange-600/20 leading-relaxed">
                    {m.text}
                  </div>
                  <span className="text-[11px] font-mono text-[var(--text-muted)] mt-1">{m.time}</span>
                </div>
              ) : (
                <div className="max-w-[84%] sm:max-w-[78%] rounded-xl rounded-tl-sm bg-white dark:bg-[#1e1d24] border border-orange-900/15 dark:border-white/10 shadow-sm overflow-hidden">
                  <div className="px-4 py-2 bg-[#f9efe4] dark:bg-[#27252e] border-b border-[var(--border-hairline)] flex items-center justify-between gap-4">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">Trợ lý AI DVHL</span>
                    <span className="text-[11px] font-mono text-[var(--text-muted)]">{m.time}</span>
                  </div>

                  <div className="px-4 py-3.5">
                    <FormattedAIMessage text={m.text} />
                  </div>

                  {idx > 0 && (
                    <div className="px-4 py-2 bg-[#fcf6ef] dark:bg-[#222029] border-t border-[var(--border-hairline)] flex items-center justify-end gap-2">
                      <button onClick={() => copyText(idx, m.text)} className="btn-secondary btn-sm">
                        {copiedIdx === idx ? <Check size={13} strokeWidth={1.5} className="text-[#16a34a]" /> : <Copy size={13} strokeWidth={1.5} />}
                        {copiedIdx === idx ? 'Đã copy' : 'Copy dán Zalo'}
                      </button>
                      <button onClick={() => pushToTelegram(m.text)} className="btn-secondary btn-sm">
                        <SendHorizontal size={13} strokeWidth={1.5} /> Gửi Telegram
                      </button>
                    </div>
                  )}
                </div>
              )}

              {m.role === 'user' && (
                <div className="h-8 w-8 rounded-lg bg-[#1f1a17] text-orange-300 shadow-sm flex items-center justify-center shrink-0 mt-0.5">
                  <User size={15} strokeWidth={1.8} />
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex gap-3 items-center text-sm text-[var(--text-secondary)]">
              <div className="h-8 w-8 rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-sm flex items-center justify-center shrink-0">
                <Bot size={16} strokeWidth={1.8} />
              </div>
              <span className="font-medium">Đang phân tích dữ liệu khách hàng...</span>
            </div>
          )}

          {error && (
            <div className="rounded-lg bg-[#fef2f2] border border-[#dc2626]/25 px-4 py-2.5 text-xs text-[#b91c1c]">
              {error}
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="p-3 border-t border-[var(--border-hairline)] bg-[var(--bg-card)] flex gap-2"
        >
          <input
            type="text"
            className="input flex-1"
            placeholder="Nhập câu hỏi về tiến độ khách hàng, lịch họp hoặc báo cáo"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={loading}
          />
          <button type="submit" disabled={loading || !input.trim()} className="btn-primary px-4 shrink-0">
            <Send size={15} strokeWidth={1.5} /> Gửi
          </button>
        </form>
      </div>
    </div>
  );
}
