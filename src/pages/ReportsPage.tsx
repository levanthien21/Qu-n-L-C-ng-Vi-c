import { useEffect, useState } from 'react';
import {
  Copy,
  Check,
  SendHorizontal,
  Plus,
  Trash2,
  CheckCircle2,
  Circle,
  Settings2,
  Wand2,
  Bot,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { buildAutoReport, type ReportKind } from '../utils/reportBuilder';
import { getCustomerSummary, todayLocalKey } from '../domain/customerHelpers';
import { buildWorkspaceContext, callGemini } from '../utils/gemini';
import { sendTelegramMessage } from '../utils/telegram';
import { toast } from '../components/Toast';
import type { DailyPlanItem } from '../domain/types';

const REPORT_TABS: { key: ReportKind; label: string; sub: string }[] = [
  { key: 'morning', label: 'Báo cáo sáng', sub: '09:00 hàng ngày' },
  { key: 'evening', label: 'Báo cáo chiều', sub: '17:30 tổng kết ngày' },
  { key: 'weekly', label: 'Báo cáo tuần', sub: 'Thứ 7 cuối tuần' },
  { key: 'monthly', label: 'Báo cáo tháng', sub: 'Cuối tháng' },
];

export default function ReportsPage() {
  const customers = useStore((s) => s.customers);
  const settings = useStore((s) => s.settings);
  const updateSettings = useStore((s) => s.updateSettings);

  const todayKey = todayLocalKey();
  const todayPlans: DailyPlanItem[] = settings.dailyPlans?.[todayKey] || [];

  const [kind, setKind] = useState<ReportKind>(() => {
    const h = new Date().getHours();
    return h >= 14 ? 'evening' : 'morning';
  });
  const [reportText, setReportText] = useState('');
  const [newPlan, setNewPlan] = useState('');
  const [copied, setCopied] = useState(false);
  const [loadingAI, setLoadingAI] = useState(false);
  const [showTemplateEditor, setShowTemplateEditor] = useState(false);
  const [templateDraft, setTemplateDraft] = useState(settings.reportTemplates?.[kind] || '');

  useEffect(() => {
    setReportText(buildAutoReport(kind, customers, settings));
    setTemplateDraft(settings.reportTemplates?.[kind] || '');
  }, [kind, customers, settings.dailyPlans]);

  const savePlans = (next: DailyPlanItem[]) => {
    updateSettings({
      dailyPlans: {
        ...(settings.dailyPlans || {}),
        [todayKey]: next,
      },
    });
  };

  const addPlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlan.trim()) return;
    const item: DailyPlanItem = {
      id: Date.now().toString(),
      text: newPlan.trim(),
      done: false,
      createdAt: new Date().toISOString(),
    };
    savePlans([...todayPlans, item]);
    setNewPlan('');
  };

  const togglePlan = (id: string) => {
    savePlans(
      todayPlans.map((p) =>
        p.id === id ? { ...p, done: !p.done, doneAt: !p.done ? new Date().toISOString() : undefined } : p,
      ),
    );
  };

  const deletePlan = (id: string) => {
    savePlans(todayPlans.filter((p) => p.id !== id));
  };

  const autoSuggestPlans = () => {
    const suggestions: string[] = [];
    for (const c of customers) {
      const s = getCustomerSummary(c);
      const todayMtgs = (c.meetingNotes || []).filter((m) => !m.done && m.date.startsWith(todayKey));
      for (const m of todayMtgs) {
        suggestions.push(`Họp ${m.date.slice(11, 16)} với ${c.name}: ${m.note}`);
      }
      if (!s.isDone && s.remainingDays !== null && s.remainingDays <= 5) {
        suggestions.push(`Đẩy tiến độ và rà soát SOP cho ${c.name} (${s.remainingDays < 0 ? `trễ ${-s.remainingDays} ngày` : `còn ${s.remainingDays} ngày`})`);
      }
    }
    if (suggestions.length === 0) {
      toast.info('Không tìm thấy lịch họp hôm nay hoặc khách sắp đến hạn để gợi ý');
      return;
    }
    const existingTexts = new Set(todayPlans.map((p) => p.text));
    const toAdd: DailyPlanItem[] = suggestions
      .filter((t) => !existingTexts.has(t))
      .map((text, i) => ({
        id: `${Date.now()}_${i}`,
        text,
        done: false,
        createdAt: new Date().toISOString(),
      }));
    if (toAdd.length) savePlans([...todayPlans, ...toAdd]);
  };

  const saveCustomTemplate = () => {
    updateSettings({
      reportTemplates: {
        morning: settings.reportTemplates?.morning || '',
        evening: settings.reportTemplates?.evening || '',
        weekly: settings.reportTemplates?.weekly || '',
        monthly: settings.reportTemplates?.monthly || '',
        [kind]: templateDraft,
      },
    });
    toast.success('Đã lưu form báo cáo mẫu');
  };

  const generateWithAI = async () => {
    if (!settings.geminiApiKey) {
      toast.error('Vui lòng nhập Gemini API Key trong mục Cài đặt hoặc Trợ lý AI');
      return;
    }
    setLoadingAI(true);
    try {
      const ctx = buildWorkspaceContext(customers, settings);
      const customForm = settings.reportTemplates?.[kind]?.trim();
      const tabLabel = REPORT_TABS.find((t) => t.key === kind)?.label || kind;

      const prompt = customForm
        ? `Hãy điền đầy đủ dữ liệu thật vào đúng FORM BÁO CÁO MẪU bên dưới cho "${tabLabel}". Giữ nguyên cấu trúc form mẫu, không dùng Markdown. Chỉ trả về nội dung tin nhắn báo cáo hoàn chỉnh để copy gửi ngay.\n\n=== FORM MẪU ===\n${customForm}\n\n=== DỮ LIỆU THẬT ===\n${ctx}`
        : `Hãy viết "${tabLabel}" dạng tin nhắn sạch (không Markdown), ngắn gọn, rõ ràng để gửi nhóm Zalo/Telegram dựa trên dữ liệu thật bên dưới.\n\n=== DỮ LIỆU THẬT ===\n${ctx}`;

      const result = await callGemini({
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel || 'gemini-3.8-flash',
        messages: [{ role: 'user', text: prompt }],
      });
      setReportText(result);
      toast.success('AI đã soạn xong báo cáo');
    } catch (e: any) {
      toast.error(e?.message || 'Lỗi khi gọi Gemini AI');
    } finally {
      setLoadingAI(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(reportText);
    setCopied(true);
    toast.success('Đã copy nội dung báo cáo');
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSendTelegram = async () => {
    if (!settings.telegramToken || !settings.telegramChatId) {
      toast.error('Bạn chưa cấu hình Bot Telegram trong mục Cài đặt');
      return;
    }
    await sendTelegramMessage(settings.telegramToken, settings.telegramChatId, reportText);
    toast.success('Đã gửi báo cáo lên Telegram');
  };

  return (
    <div className="space-y-6 pb-12">
      <div>
        <h1 className="page-title">Kế hoạch ngày và báo cáo</h1>
        <p className="page-sub">Lập việc đề ra đầu ngày, tick hoàn thành cuối ngày và tạo báo cáo Sáng, Chiều, Tuần, Tháng</p>
      </div>

      {/* Daily Plan Section */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Công việc hôm nay <span className="font-mono text-xs text-[var(--text-muted)]">({todayKey} · {todayPlans.filter((p) => p.done).length}/{todayPlans.length} xong)</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Dữ liệu tự động tổng hợp vào Báo cáo sáng (09:00) và đối chiếu kết quả ở Báo cáo chiều (17:30)
            </p>
          </div>
          <button onClick={autoSuggestPlans} className="btn-secondary btn-sm">
            <Wand2 size={14} strokeWidth={1.5} /> Gợi ý từ lịch và khách gấp
          </button>
        </div>

        <form onSubmit={addPlan} className="flex gap-2">
          <input
            type="text"
            className="input flex-1"
            placeholder="Thêm công việc trong ngày"
            value={newPlan}
            onChange={(e) => setNewPlan(e.target.value)}
          />
          <button type="submit" disabled={!newPlan.trim()} className="btn-primary">
            <Plus size={15} strokeWidth={1.5} /> Thêm
          </button>
        </form>

        {todayPlans.length > 0 && (
          <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] pt-1">
            {todayPlans.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2 py-2.5">
                <button onClick={() => togglePlan(p.id)} className="flex items-center gap-2.5 text-left flex-1 min-w-0">
                  {p.done ? (
                    <CheckCircle2 size={18} strokeWidth={1.5} className="text-[#16a34a] shrink-0" />
                  ) : (
                    <Circle size={18} strokeWidth={1.5} className="text-[var(--text-muted)] shrink-0" />
                  )}
                  <span className={`text-sm ${p.done ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>
                    {p.text}
                  </span>
                </button>
                <button onClick={() => deletePlan(p.id)} className="btn-ghost btn-sm !p-1.5 hover:text-[#dc2626]">
                  <Trash2 size={14} strokeWidth={1.5} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Report Type Tabs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {REPORT_TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setKind(t.key)}
            className={`card p-4 text-left ${kind === t.key ? 'border-[var(--accent)]' : ''}`}
          >
            <div className={`text-sm font-medium ${kind === t.key ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'}`}>
              {t.label}
            </div>
            <div className="text-xs text-[var(--text-muted)] mt-0.5 font-mono">{t.sub}</div>
          </button>
        ))}
      </div>

      {/* Report Output & Custom Template */}
      <div className="card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold text-[var(--text-primary)]">Nội dung tin nhắn báo cáo</div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setShowTemplateEditor((v) => !v)} className="btn-secondary btn-sm">
              <Settings2 size={14} strokeWidth={1.5} /> {showTemplateEditor ? 'Ẩn form mẫu' : 'Cài form mẫu'}
            </button>
            <button disabled={loadingAI} onClick={generateWithAI} className="btn-secondary btn-sm">
              <Bot size={14} strokeWidth={1.5} /> {loadingAI ? 'AI đang soạn' : 'AI viết theo form'}
            </button>
            <button onClick={handleCopy} className="btn-primary btn-sm">
              {copied ? <Check size={14} strokeWidth={1.5} /> : <Copy size={14} strokeWidth={1.5} />}
              {copied ? 'Đã copy' : 'Copy tin nhắn'}
            </button>
            <button onClick={handleSendTelegram} className="btn-secondary btn-sm">
              <SendHorizontal size={14} strokeWidth={1.5} /> Gửi Telegram
            </button>
          </div>
        </div>

        {showTemplateEditor && (
          <div className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-raised)]/60 p-4 space-y-2.5">
            <div className="text-xs font-medium text-[var(--text-secondary)]">
              Dán form báo cáo riêng cho mục {REPORT_TABS.find((t) => t.key === kind)?.label}
            </div>
            <textarea
              className="input font-mono text-xs"
              rows={5}
              placeholder="Dán mẫu báo cáo của bạn tại đây"
              value={templateDraft}
              onChange={(e) => setTemplateDraft(e.target.value)}
            />
            <div className="flex justify-end">
              <button onClick={saveCustomTemplate} className="btn-primary btn-sm">Lưu form mẫu</button>
            </div>
          </div>
        )}

        <textarea
          className="input font-mono text-[13px] leading-relaxed"
          rows={15}
          value={reportText}
          onChange={(e) => setReportText(e.target.value)}
        />
      </div>
    </div>
  );
}
