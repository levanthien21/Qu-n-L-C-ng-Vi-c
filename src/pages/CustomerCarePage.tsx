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
  if (phase === 'mid') {
    return `Dạ em chào ${callName}, chúc ${pronoun} một tuần làm việc hiệu quả và kinh doanh thuận lợi ạ.\n\nGiữa tháng em nhắn hỏi thăm tình hình AI hỗ trợ tư vấn bên ${pronoun} thời gian qua có ổn định không ạ? Toàn bộ kiến thức và prompt của ${pronoun} em vẫn lưu đầy đủ — nếu cần tinh chỉnh thêm câu trả lời, cập nhật thông tin mới hoặc kích hoạt lại khi có nhu cầu, ${pronoun} cứ báo em hỗ trợ và tiếp tục đồng hành cùng ${pronoun} nhé!`;
  }
  if (isDone) {
    return `Dạ em chào ${callName}, chúc ${pronoun} tháng mới nhiều sức khỏe và kinh doanh thuận lợi ạ.\n\nĐầu tháng em nhắn hỏi thăm tình hình sử dụng AI bên mình thời gian qua có ổn định không ạ? Nếu tháng này ${pronoun} có sản phẩm mới, thay đổi bảng giá hay cần chỉnh sửa lại kiến thức và prompt AI thì cứ báo em, em hỗ trợ cập nhật ngay và tiếp tục đồng hành cùng ${pronoun} ạ!`;
  }
  return `Dạ em chào ${callName}, chúc ${pronoun} tháng mới nhiều sức khỏe và kinh doanh thuận lợi ạ.\n\nĐầu tháng em nhắn kiểm tra lại tiến độ triển khai AI bên mình — nếu có phần thông tin, kiến thức hay khâu test nào cần em hỗ trợ xử lý cùng để hoàn thiện sớm thì ${pronoun} cứ báo em nhé, em luôn sẵn sàng đồng hành cùng ${pronoun} ạ!`;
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
  const [viewFilter, setViewFilter] = useState<'pending' | 'done' | 'all'>('pending');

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
  const pendingCount = activeList.length - doneCount;
  const pct = activeList.length > 0 ? Math.round((doneCount / activeList.length) * 100) : 0;

  const displayedList = useMemo(() => {
    return activeList.filter((x) => {
      const checked = !!(phase === 'early' ? x.early?.done : x.mid?.done);
      if (viewFilter === 'pending') return !checked;
      if (viewFilter === 'done') return checked;
      return true;
    });
  }, [activeList, phase, viewFilter]);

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

      const systemInstruction = `Bạn là nhân viên Support triển khai AI chuyên nghiệp, điềm đạm, lịch sự và chân thành. Bạn đang viết tin nhắn Zalo chăm sóc khách hàng doanh nghiệp/chủ shop.

CHUẨN GIỌNG VĂN BẮT BUỘC (HỌC CHÍNH XÁC TỪ MẪU CHUẨN CỦA NGƯỜI DÙNG):
Mẫu chuẩn gốc:
"Dạ em chào anh, chúc anh tháng mới nhiều sức khỏe và kinh doanh thuận lợi ạ

Hiện tại em vẫn lưu lại toàn bộ kiến thức và prompt của anh đã xây dựng trước đó. Khi nào anh có nhu cầu sử dụng lại AI, cứ báo em nhé. Em sẽ hỗ trợ triển khai, kích hoạt lại và tiếp tục đồng hành cùng anh ạ!"

QUY TẮC BẮT BUỘC:
1. Bố cục chuẩn đúng 2 đoạn ngắn (cách nhau 1 dòng trống):
   - Đoạn 1: Mở đầu bằng "Dạ em chào ${callName}, ..." kèm lời chúc ngắn gọn, lịch sự, chân thành (ví dụ: chúc ${pronoun} tháng mới / tuần mới nhiều sức khỏe và kinh doanh thuận lợi ạ).
   - Đoạn 2: Đi thẳng vào đúng trọng tâm hỗ trợ thực tế (dựa trên tình trạng triển khai / đã hoàn thành / ghi chú của khách): hỏi thăm tình hình AI hỗ trợ tư vấn, nhắc rằng em vẫn lưu đầy đủ kiến thức & prompt, sẵn sàng hỗ trợ cập nhật, chỉnh sửa, kích hoạt lại và tiếp tục đồng hành cùng ${pronoun} ạ!
2. Xưng "em", gọi đúng "${callName}" ở câu chào và dùng "${pronoun}" nhất quán ở các câu sau.
3. Giọng văn: ĐIỀM ĐẠM, LỊCH SỰ, RÕ RÀNG, ĐÁNG TIN CẬY.
4. TUYỆT ĐỐI CẤM:
   - Không dùng từ ngữ nhí nhảnh, thiếu chuyên nghiệp (cấm "bé bot", "chạy êm", "ghé hỏi thăm chút", "nha", emoji lố bịch — không dùng emoji hoặc tối đa không cần emoji).
   - Không viết lan man, mơ hồ hay sáo rỗng kiểu văn quảng cáo.
   - Không nhắc mã CRM/hợp đồng (BBH, AI BASE, DV-Done, ID số) và không dùng Markdown (**, *, #).`;

      const prompt = `Viết 1 tin nhắn Zalo chăm sóc chuẩn xác cho ${callName}.
- Đợt chăm sóc: ${phase === 'early' ? 'Đầu tháng (chúc tháng mới & hỏi thăm tình hình)' : 'Giữa tháng (hỏi thăm tình hình sử dụng AI của khách đã hoàn thành)'}.
- Tình trạng thực tế: ${stageHint}
- Ngành hàng: ${customer.industry || 'Chưa ghi rõ'}.
- Ghi chú riêng của khách (nếu có thông tin như tạm dừng / cần kích hoạt lại / vướng mắc thì bám sát 100% vào đây): ${customer.notes || 'Không có'}.
${variation ? '- Lưu ý: Giữ đúng giọng văn lịch sự, điềm đạm chuẩn mẫu nhưng diễn đạt câu chữ khác nhẹ so với bản trước.' : ''}
Chỉ trả về duy nhất nội dung tin nhắn sạch để copy dán Zalo ngay.`;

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

      const systemInstruction = `Bạn là nhân viên Support triển khai AI chuyên nghiệp, điềm đạm, lịch sự và chân thành. Bạn đang soạn tin nhắn Zalo chăm sóc cho nhiều khách hàng doanh nghiệp/chủ shop.

MẪU CHUẨN GỐC PHẢI HỌC THEO VỀ GIỌNG ĐIỆU VÀ BỐ CỤC:
"Dạ em chào anh, chúc anh tháng mới nhiều sức khỏe và kinh doanh thuận lợi ạ

Hiện tại em vẫn lưu lại toàn bộ kiến thức và prompt của anh đã xây dựng trước đó. Khi nào anh có nhu cầu sử dụng lại AI, cứ báo em nhé. Em sẽ hỗ trợ triển khai, kích hoạt lại và tiếp tục đồng hành cùng anh ạ!"

QUY TẮC BẮT BUỘC CHO MỖI KHÁCH:
- Đúng 2 đoạn ngắn gọn, cách nhau 1 dòng trống:
  + Đoạn 1: "Dạ em chào [đúng xưng hô], chúc [anh/chị] tháng mới (hoặc tuần mới) nhiều sức khỏe và kinh doanh thuận lợi ạ" (biến tấu lời chúc nhẹ nhàng để không bị trùng lặp máy móc giữa các khách).
  + Đoạn 2: Đi thẳng vào đúng tình trạng thực tế của khách đó (đang triển khai thì hỏi thăm vướng mắc/kiến thức/test để hỗ trợ hoàn thiện; đã hoàn thành thì hỏi thăm tình hình AI tư vấn, nhắc vẫn lưu đủ kiến thức & prompt và sẵn sàng hỗ trợ cập nhật/chỉnh sửa/kích hoạt lại và tiếp tục đồng hành ạ!).
- Giọng văn điềm đạm, lịch sự, rõ ràng, đáng tin cậy.
- TUYỆT ĐỐI CẤM: từ ngữ nhí nhảnh ("bé bot", "chạy êm", "ghé hỏi thăm chút", "nha"), emoji thừa, mã CRM (BBH, AI BASE, DV-Done, ID số) và Markdown (**, *, #).
- ĐỊNH DẠNG TRẢ VỀ BẮT BUỘC cho từng khách (giữ nguyên đúng ID):
<<<ID_KHACH>>>
(nội dung tin nhắn sạch gồm 2 đoạn cho khách đó)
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
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-sm font-bold text-[var(--text-primary)]">
              Danh sách {phase === 'early' ? 'đầu tháng' : 'giữa tháng'} <span className="font-mono text-xs text-[var(--text-muted)]">({monthKey})</span>
              <span className="ml-2 text-xs font-mono text-[var(--text-secondary)]">
                {pct}% ({doneCount}/{activeList.length})
              </span>
            </div>

            {/* Bộ lọc Ẩn khách đã chăm */}
            <div className="inline-flex rounded-lg bg-[var(--bg-raised)] p-0.5 border border-[var(--border-hairline)]">
              {[
                { key: 'pending', label: `Chưa chăm (${pendingCount})` },
                { key: 'done', label: `Đã chăm (${doneCount})` },
                { key: 'all', label: `Tất cả (${activeList.length})` },
              ].map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setViewFilter(f.key as any)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${
                    viewFilter === f.key
                      ? 'bg-[#1f1a17] text-white shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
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
                : `Soạn tất cả (${pendingCount > 0 ? `${pendingCount} chưa nhắn` : `${activeList.length} khách`})`}
            </button>
          </div>
        </div>

        {displayedList.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              {viewFilter === 'pending' && activeList.length > 0
                ? '🎉 Tuyệt vời! Bạn đã chăm sóc đủ 100% khách hàng trong đợt này.'
                : viewFilter === 'done'
                  ? 'Chưa có khách nào được tick đã chăm sóc.'
                  : 'Chưa có khách hàng trong nhóm này.'}
            </div>
            {viewFilter === 'pending' && doneCount > 0 && (
              <button
                type="button"
                onClick={() => setViewFilter('done')}
                className="btn-secondary btn-sm"
              >
                Xem lại {doneCount} khách đã chăm
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {displayedList.map(({ c, s, early, mid }) => {
              const item = phase === 'early' ? early : mid;
              const isChecked = !!item?.done;
              const draftText = draftsById[c.id];
              return (
                <div key={c.id} className="px-5 py-3.5 space-y-2.5">
                  <div className="flex flex-wrap md:flex-nowrap items-center gap-3">
                    <button
                      onClick={() => {
                        toggleCare(c, phase);
                        if (!isChecked && viewFilter === 'pending') {
                          toast.success(`Đã đánh dấu xong ${c.name} (ẩn khỏi danh sách chờ)`);
                        }
                      }}
                      className={`shrink-0 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold border transition-all active:scale-[0.97] ${
                        isChecked
                          ? 'bg-[#15803d] text-white border-[#166534] shadow-sm'
                          : 'bg-white hover:bg-emerald-50 text-[var(--text-secondary)] hover:text-[#15803d] border-[var(--border-strong)]'
                      }`}
                      title={isChecked ? 'Bấm để bỏ tick (chuyển lại chưa chăm)' : 'Tick đã chăm sóc & ẩn đi'}
                    >
                      {isChecked ? <CheckCircle2 size={15} strokeWidth={2} /> : <Circle size={15} strokeWidth={1.8} />}
                      <span>{isChecked ? 'Đã chăm' : 'Tick xong'}</span>
                    </button>

                    <div className="min-w-[200px] flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(c.name);
                            toast.success(`Đã copy: ${c.name}`);
                          }}
                          title="Bấm để copy tên khách hàng"
                          className={`group inline-flex items-center gap-1.5 text-left text-sm font-semibold hover:text-[var(--accent)] transition-colors ${isChecked ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}
                        >
                          <span>{c.name}</span>
                          <Copy size={12} className="opacity-40 group-hover:opacity-100 shrink-0 transition-opacity" />
                        </button>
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
