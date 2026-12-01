import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Copy,
  Check,
  SendHorizontal,
  Calendar,
  MessageSquare,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { currentMonthKey, getBadgeTone, getCustomerSummary } from '../domain/customerHelpers';
import { Badge, ProgressBar } from '../components/ui';
import { callGemini } from '../utils/gemini';
import { sendTelegramMessage } from '../utils/telegram';
import { toast } from '../components/Toast';
import type { Customer } from '../domain/types';

type CarePhase = 'early' | 'mid';

function toTitleCaseVN(str: string): string {
  return str
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** Trích xuất cách xưng hô tự nhiên từ tên khách dạng "BBH - CHỊ VÂN - AI BASE - 39259725" */
function extractCustomerCallName(rawName: string): { callName: string; pronoun: string } {
  const parts = rawName
    .split(/[-_|]/)
    .map((p) => p.trim())
    .filter(Boolean)
    .filter(
      (p) =>
        !/^(bbh|bhh|ai bot ban hang|botbanhang|ai\s*base|al\s*base|ai\s*cơ bản|ai\s*pro|chatbot|gói\s*dvhl|\d{5,}|[\d.,]+k?)$/i.test(
          p,
        ),
    );
  const picked = parts[0] || rawName.trim();
  const lower = picked.toLowerCase();

  if (lower.startsWith('chị ') || lower.startsWith('chi ')) {
    const name = toTitleCaseVN(picked.slice(3).trim());
    return { callName: `chị ${name}`, pronoun: 'chị' };
  }
  if (lower.startsWith('anh ')) {
    const name = toTitleCaseVN(picked.slice(3).trim());
    return { callName: `anh ${name}`, pronoun: 'anh' };
  }
  return { callName: `anh/chị bên ${toTitleCaseVN(picked)}`, pronoun: 'anh/chị' };
}

function getTimeOfDayGreeting(): string {
  const h = new Date().getHours();
  if (h < 11) return 'buổi sáng';
  if (h < 13) return 'buổi trưa';
  if (h < 18) return 'buổi chiều';
  return 'buổi tối';
}

function defaultCareTemplate(customerName: string, isDone: boolean, phase: CarePhase): string {
  const { callName, pronoun } = extractCustomerCallName(customerName);
  const session = getTimeOfDayGreeting();
  if (phase === 'mid') {
    return `Em Thiện chào ${callName} ${session} ạ 😊\nLâu rồi chưa hỏi thăm, dạo này bot bên mình trả lời khách có ổn không ${pronoun}? Có câu nào khách hỏi mà bot trả lời chưa mượt hoặc cần bổ sung thêm sản phẩm mới thì ${pronoun} cứ nhắn em chỉnh lại liền nha.`;
  }
  if (isDone) {
    return `Em Thiện chào ${callName}, sang tháng mới chúc ${pronoun} buôn may bán đắt ạ 😊\nĐầu tháng em ghé hỏi thăm chút — dạo này bot bên mình chạy ổn chứ ${pronoun}? Tháng này bên mình có chương trình ưu đãi hay mẫu mới nào cần cập nhật thì gửi em hỗ trợ luôn nhé.`;
  }
  return `Em Thiện chào ${callName} ${session} ạ 😊\nĐầu tháng em ghé hỏi thăm tiến độ bên mình chút — hiện tại phần chuẩn bị thông tin có chỗ nào vướng hay cần em phụ làm cùng để mình sớm cho bot lên chạy không ${pronoun}?`;
}

export default function CustomerCarePage() {
  const customers = useStore((s) => s.customers);
  const settings = useStore((s) => s.settings);
  const updateCustomer = useStore((s) => s.updateCustomer);

  const now = new Date();
  const [monthKey, setMonthKey] = useState(currentMonthKey(now));
  const [phase, setPhase] = useState<CarePhase>(now.getDate() >= 14 ? 'mid' : 'early');
  const [draftsById, setDraftsById] = useState<Record<string, string>>({});
  const [loadingAI, setLoadingAI] = useState<string | null>(null);
  const [loadingAll, setLoadingAll] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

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

  const handleDraftMessage = async (customer: Customer, isDone: boolean, variation = false) => {
    if (!settings.geminiApiKey) {
      setDraftsById((prev) => ({ ...prev, [customer.id]: defaultCareTemplate(customer.name, isDone, phase) }));
      return;
    }

    setLoadingAI(customer.id);
    try {
      const summary = getCustomerSummary(customer);
      const { callName, pronoun } = extractCustomerCallName(customer.name);
      const session = getTimeOfDayGreeting();
      const stageHint = isDone
        ? 'Đã hoàn thành triển khai, bot đang chạy thực tế trên page.'
        : `Đang triển khai ở giai đoạn "${summary.status}", tiến độ SOP ${summary.sopPct}% (${summary.sopDone}/48).`;

      const systemInstruction = `Bạn là Thiện — nhân viên Support triển khai AI cực kỳ nhiệt tình, chân thành và gần gũi. Bạn đang nhắn tin trực tiếp trên Zalo cho khách hàng quen.

PHONG CÁCH NHẮN ZALO BẮT BUỘC:
- Viết như người thật đang gõ Zalo cho khách quen: ấm áp, tự nhiên, lịch sự nhưng KHÔNG khuôn mẫu hay sáo rỗng.
- Độ dài gọn gàng: chỉ 2–3 câu, tách thành 2 đoạn ngắn cho dễ đọc trên điện thoại.
- Xưng "em" hoặc "em Thiện", gọi đúng "${callName}" (và dùng đại từ "${pronoun}" ở các câu sau).
- Có thể dùng tối đa 1 emoji nhẹ nhàng (như 😊) hoặc không dùng cũng được.
- TUYỆT ĐỐI TRÁNH các câu văn mẫu sáo rỗng, cứng nhắc như: "hệ thống AI bên mình", "tối ưu kịch bản", "đẩy nhanh tiến độ vận hành", "chúc quý khách hàng", "trân trọng", "kính chào", "chúc bên mình một tháng mới thật nhiều đơn hàng".
- TUYỆT ĐỐI KHÔNG nhắc tên mã hợp đồng/CRM (như BBH, AI BASE, DV-Done, số ID) và KHÔNG dùng bất kỳ ký tự Markdown nào (**, *, #).

VÍ DỤ MẪU ĐÚNG GIỌNG ĐIỆU TỰ NHIÊN:
Ví dụ 1 (Khách cũ - giữa tháng):
Em Thiện chào chị Vân buổi chiều ạ 😊
Dạo này bé bot bên mình trả lời khách có ổn không chị? Nếu có câu nào khách hỏi mà bot trả lời chưa mượt hoặc shop mình mới có thêm sản phẩm cần cập nhật thì chị nhắn em chỉnh lại liền nha.

Ví dụ 2 (Khách cũ - đầu tháng):
Em chào anh Tính, chúc anh tháng mới thật nhiều niềm vui và đắt khách ạ 😊
Đầu tháng em ghé hỏi thăm chút, dạo này bot bên mình chạy êm chứ anh? Tháng này bên mình có ưu đãi hay đổi bảng giá gì cần cập nhật vào bot thì cứ gửi em hỗ trợ luôn nhé.

Ví dụ 3 (Khách đang triển khai):
Em Thiện chào anh Trọng buổi sáng ạ
Đầu tháng em ghé hỏi thăm chút — phần thông tin bên mình chuẩn bị tới đâu rồi anh, có chỗ nào cần em phụ xử lý cùng để mình sớm test bot không ạ?`;

      const prompt = `Hãy viết 1 tin nhắn Zalo chăm sóc cho ${callName}.
- Thời điểm nhắn: ${session}.
- Đợt chăm sóc: ${phase === 'early' ? 'Đầu tháng (hỏi thăm mở đầu tháng mới)' : 'Giữa tháng (hỏi thăm tình hình dùng bot của khách cũ)'}.
- Tình trạng thực tế: ${stageHint}
- Ngành hàng: ${customer.industry || 'Chưa ghi rõ'}.
- Ghi chú riêng: ${customer.notes || 'Không có'}.
${variation ? '- Lưu ý: Hãy viết theo một cách diễn đạt mới mẻ, khác câu chữ so với cách thông thường nhưng vẫn thật tự nhiên và chân thành.' : ''}
Chỉ trả về duy nhất nội dung tin nhắn để copy dán Zalo ngay.`;

      const text = await callGemini({
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel || 'gemini-3.8-flash',
        systemInstruction,
        messages: [{ role: 'user', text: prompt }],
      });
      setDraftsById((prev) => ({ ...prev, [customer.id]: text }));
    } catch {
      setDraftsById((prev) => ({ ...prev, [customer.id]: defaultCareTemplate(customer.name, isDone, phase) }));
    } finally {
      setLoadingAI(null);
    }
  };

  const handleDraftAll = async () => {
    const unchecked = activeList.filter((x) => !(phase === 'early' ? x.early?.done : x.mid?.done));
    const targets = unchecked.length > 0 ? unchecked : activeList;
    if (targets.length === 0) return;

    if (!settings.geminiApiKey) {
      const next: Record<string, string> = {};
      for (const { c, s } of targets) {
        next[c.id] = defaultCareTemplate(c.name, s.isDone, phase);
      }
      setDraftsById((prev) => ({ ...prev, ...next }));
      toast.success(`Đã soạn xong tin nhắn cho ${targets.length} khách`);
      return;
    }

    setLoadingAll(true);
    try {
      const session = getTimeOfDayGreeting();
      const CHUNK = 10;
      const chunks: (typeof targets)[] = [];
      for (let i = 0; i < targets.length; i += CHUNK) chunks.push(targets.slice(i, i + CHUNK));

      const systemInstruction = `Bạn là Thiện — nhân viên Support triển khai AI cực kỳ nhiệt tình, chân thành và gần gũi. Bạn đang soạn tin nhắn Zalo chăm sóc cho nhiều khách hàng quen.

QUY TẮC BẮT BUỘC:
- Mỗi tin nhắn chỉ 2–3 câu, tách 2 đoạn ngắn dễ đọc trên điện thoại, xưng "em" hoặc "em Thiện", gọi đúng xưng hô được cung cấp.
- GIỌNG VĂN PHẢI TỰ NHIÊN NHƯ NGƯỜI THẬT, ĐA DẠNG CÁCH MỞ LỜI (KHÔNG lặp đi lặp lại cùng 1 câu mở đầu giữa các khách!).
- TUYỆT ĐỐI TRÁNH văn mẫu cứng nhắc: "hệ thống AI bên mình", "tối ưu kịch bản", "đẩy nhanh tiến độ vận hành", "chúc quý khách hàng", "trân trọng", "kính chào".
- KHÔNG nhắc mã CRM (BBH, AI BASE, DV-Done, ID số) và KHÔNG dùng Markdown (**, *, #).
- ĐỊNH DẠNG TRẢ VỀ BẮT BUỘC cho từng khách (giữ nguyên đúng ID):
<<<ID_KHACH>>>
(nội dung tin nhắn sạch cho khách đó)
<<<END>>>`;

      const generated: Record<string, string> = {};

      await Promise.all(
        chunks.map(async (group) => {
          const itemLines = group
            .map(({ c, s }) => {
              const { callName, pronoun } = extractCustomerCallName(c.name);
              const stage = s.isDone
                ? 'Đã xong, bot đang chạy thực tế'
                : `Đang triển khai (${s.status}, SOP ${s.sopPct}%)`;
              return `- ID: ${c.id} | Gọi: "${callName}" (đại từ: ${pronoun}) | Tình trạng: ${stage} | Ngành: ${c.industry || 'Chưa rõ'} | Ghi chú: ${c.notes || 'Không'}`;
            })
            .join('\n');

          const prompt = `Thời điểm nhắn: ${session}. Đợt: ${phase === 'early' ? 'Đầu tháng' : 'Giữa tháng'}.\nHãy soạn tin nhắn Zalo riêng biệt, tự nhiên cho từng khách sau đây theo đúng định dạng <<<ID>>> ... <<<END>>>:\n${itemLines}`;

          try {
            const raw = await callGemini({
              apiKey: settings.geminiApiKey!,
              model: settings.geminiModel || 'gemini-3.8-flash',
              systemInstruction,
              messages: [{ role: 'user', text: prompt }],
            });

            const regex = /<<<([^>]+)>>>\s*([\s\S]*?)<<<END>>>/g;
            let match: RegExpExecArray | null;
            while ((match = regex.exec(raw)) !== null) {
              const id = match[1].trim();
              const msg = match[2].trim();
              if (id && msg) generated[id] = msg;
            }
          } catch {
            // fallback handled below
          }

          for (const { c, s } of group) {
            if (!generated[c.id]) {
              generated[c.id] = defaultCareTemplate(c.name, s.isDone, phase);
            }
          }
        }),
      );

      setDraftsById((prev) => ({ ...prev, ...generated }));
      toast.success(`Đã soạn xong đồng loạt ${targets.length} tin nhắn chăm sóc!`);
    } finally {
      setLoadingAll(false);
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

      {/* Checklist */}
      <div className="card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            Danh sách {phase === 'early' ? 'đầu tháng' : 'giữa tháng'} <span className="font-mono text-xs text-[var(--text-muted)]">({monthKey})</span>
            <span className="ml-2 text-xs font-mono text-[var(--text-secondary)]">
              {pct}% ({doneCount}/{activeList.length})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {Object.keys(draftsById).length > 0 && (
              <button
                onClick={() => setDraftsById({})}
                className="btn-secondary btn-sm"
              >
                Ẩn bản nháp ({Object.keys(draftsById).length})
              </button>
            )}
            <button
              disabled={loadingAll || activeList.length === 0}
              onClick={handleDraftAll}
              className="btn-primary btn-sm"
            >
              <Sparkles size={14} strokeWidth={1.8} className={loadingAll ? 'animate-spin' : ''} />
              {loadingAll
                ? 'Đang soạn đồng loạt...'
                : `Soạn tất cả (${activeList.length - doneCount > 0 ? `${activeList.length - doneCount} chưa nhắn` : `${activeList.length} khách`})`}
            </button>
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
              const draftText = draftsById[c.id];
              return (
                <div key={c.id} className="px-5 py-3.5 space-y-2.5">
                  <div className="flex flex-wrap md:flex-nowrap items-center gap-3">
                    <button
                      onClick={() => toggleCare(c, phase)}
                      className="shrink-0 text-[var(--text-muted)] hover:text-[#16a34a] transition-colors"
                      title={isChecked ? 'Đánh dấu chưa chăm' : 'Tick đã chăm sóc'}
                    >
                      {isChecked ? <CheckCircle2 size={20} strokeWidth={1.5} className="text-[#16a34a]" /> : <Circle size={20} strokeWidth={1.5} />}
                    </button>

                    <div className="min-w-[200px] flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-sm font-semibold ${isChecked ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>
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
                      disabled={loadingAI === c.id || loadingAll}
                      onClick={() => handleDraftMessage(c, s.isDone, !!draftText)}
                      className="btn-secondary btn-sm shrink-0"
                    >
                      <MessageSquare size={14} strokeWidth={1.5} />
                      {loadingAI === c.id ? 'Đang soạn' : draftText ? 'Viết lại' : 'Soạn tin nhắn'}
                    </button>
                  </div>

                  {draftText && (
                    <div className="ml-0 md:ml-8 rounded-xl bg-white dark:bg-slate-800/80 border border-orange-300/80 dark:border-orange-500/30 p-3 space-y-2 shadow-sm">
                      <textarea
                        className="w-full bg-transparent text-sm leading-relaxed text-[var(--text-primary)] focus:outline-none resize-none"
                        rows={3}
                        value={draftText}
                        onChange={(e) => setDraftsById((prev) => ({ ...prev, [c.id]: e.target.value }))}
                      />
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1.5 border-t border-[var(--border-hairline)]">
                        <button
                          disabled={loadingAI === c.id}
                          onClick={() => handleDraftMessage(c, s.isDone, true)}
                          className="btn-secondary btn-sm"
                        >
                          <RefreshCw size={13} className={loadingAI === c.id ? 'animate-spin' : ''} /> Viết lại khác
                        </button>
                        <button
                          onClick={() => {
                            navigator.clipboard.writeText(draftText);
                            setCopiedId(c.id);
                            toast.success('Đã copy tin nhắn dán Zalo');
                            setTimeout(() => setCopiedId(null), 1600);
                          }}
                          className="btn-secondary btn-sm"
                        >
                          {copiedId === c.id ? <Check size={13} className="text-[#15803d]" /> : <Copy size={13} />}
                          {copiedId === c.id ? 'Đã copy' : 'Copy'}
                        </button>
                        {!isChecked && (
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(draftText);
                              toggleCare(c, phase);
                              setCopiedId(c.id);
                              toast.success(`Đã copy & đánh dấu xong ${c.name}`);
                              setTimeout(() => setCopiedId(null), 1600);
                            }}
                            className="btn-primary btn-sm"
                          >
                            <Check size={13} /> Copy & Tick đã chăm
                          </button>
                        )}
                      </div>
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
