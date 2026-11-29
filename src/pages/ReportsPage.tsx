import { useEffect, useState } from 'react';
import {
  FileText,
  Copy,
  Check,
  SendHorizontal,
  Sparkles,
  Plus,
  Trash2,
  CheckCircle2,
  Circle,
  Settings2,
  Wand2,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { buildAutoReport, type ReportKind } from '../utils/reportBuilder';
import { getCustomerSummary, todayLocalKey } from '../domain/customerHelpers';
import { buildWorkspaceContext, callGemini } from '../utils/gemini';
import { sendTelegramMessage } from '../utils/telegram';
import type { DailyPlanItem } from '../domain/types';

const REPORT_TABS: { key: ReportKind; label: string; sub: string }[] = [
  { key: 'morning', label: '☀️ Báo cáo Sáng', sub: '09:00 hàng ngày' },
  { key: 'evening', label: '🌆 Báo cáo Chiều', sub: '17:30 tổng kết ngày' },
  { key: 'weekly', label: '📅 Báo cáo Tuần', sub: 'Thứ 7 cuối tuần' },
  { key: 'monthly', label: '📊 Báo cáo Tháng', sub: 'Cuối tháng' },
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
        suggestions.push(`Đẩy tiến độ & rà soát SOP cho ${c.name} (${s.remainingDays < 0 ? `trễ ${-s.remainingDays} ngày` : `còn ${s.remainingDays} ngày`})`);
      }
    }
    if (suggestions.length === 0) {
      alert('Không tìm thấy lịch họp hôm nay hoặc khách sắp đến hạn để gợi ý.');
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
    alert('Đã lưu Form báo cáo mẫu!');
  };

  const generateWithAI = async () => {
    if (!settings.geminiApiKey) {
      alert('Vui lòng nhập Gemini API Key trong mục Cài đặt hoặc Trợ lý AI để dùng tính năng viết báo cáo bằng AI.');
      return;
    }
    setLoadingAI(true);
    try {
      const ctx = buildWorkspaceContext(customers, settings);
      const customForm = settings.reportTemplates?.[kind]?.trim();
      const tabLabel = REPORT_TABS.find((t) => t.key === kind)?.label || kind;

      const prompt = customForm
        ? `Hãy điền đầy đủ dữ liệu thật vào đúng FORM BÁO CÁO MẪU bên dưới cho "${tabLabel}". Giữ nguyên cấu trúc, bố cục và phong cách của form mẫu. Chỉ trả về nội dung tin nhắn báo cáo hoàn chỉnh để copy gửi ngay.\n\n=== FORM MẪU CỦA TÔI ===\n${customForm}\n\n=== DỮ LIỆU THẬT HIỆN TẠI ===\n${ctx}`
        : `Hãy viết "${tabLabel}" dạng tin nhắn chuyên nghiệp, ngắn gọn, rõ ràng để gửi nhóm Zalo/Telegram dựa trên dữ liệu thật bên dưới. Chỉ trả về nội dung tin nhắn báo cáo.\n\n=== DỮ LIỆU THẬT HIỆN TẠI ===\n${ctx}`;

      const result = await callGemini({
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel || 'gemini-3.8-flash',
        messages: [{ role: 'user', text: prompt }],
      });
      setReportText(result);
    } catch (e: any) {
      alert(e?.message || 'Lỗi khi gọi Gemini AI');
    } finally {
      setLoadingAI(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(reportText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSendTelegram = async () => {
    if (!settings.telegramToken || !settings.telegramChatId) {
      alert('Bạn chưa cấu hình Bot Telegram trong mục Cài đặt.');
      return;
    }
    await sendTelegramMessage(settings.telegramToken, settings.telegramChatId, reportText);
    alert('Đã gửi báo cáo lên Telegram thành công!');
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
          <FileText className="text-orange-500" size={22} />
          Kế hoạch Ngày & Tạo Báo cáo Tự động
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          Lập việc đề ra đầu ngày, tick hoàn thành cuối ngày — tổng hợp báo cáo Sáng (9h), Chiều (17h30), Tuần (T7) và Tháng chỉ bằng 1 click.
        </p>
      </div>

      {/* Daily Plan Section */}
      <div className="card p-4 space-y-3 border-orange-200/70">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-sm text-slate-800 dark:text-slate-100">
              📋 Công việc đề ra hôm nay ({todayKey}) — Đã xong {todayPlans.filter((p) => p.done).length}/{todayPlans.length}
            </h2>
            <p className="text-xs text-slate-500">
              Dữ liệu này tự động đổ vào Báo cáo Sáng (9h) và đối chiếu kết quả trong Báo cáo Chiều (17h30).
            </p>
          </div>
          <button onClick={autoSuggestPlans} className="btn-secondary btn-sm flex items-center gap-1.5">
            <Wand2 size={13} className="text-orange-500" /> Gợi ý tự động từ lịch & khách gấp
          </button>
        </div>

        <form onSubmit={addPlan} className="flex gap-2">
          <input
            type="text"
            className="input flex-1"
            placeholder="Nhập việc cần làm hôm nay (VD: Gửi kịch bản test cho chị Tú, họp Kick-off 14h...)"
            value={newPlan}
            onChange={(e) => setNewPlan(e.target.value)}
          />
          <button type="submit" disabled={!newPlan.trim()} className="btn-primary flex items-center gap-1">
            <Plus size={15} /> Thêm
          </button>
        </form>

        {todayPlans.length > 0 && (
          <div className="space-y-1.5 pt-1">
            {todayPlans.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2"
              >
                <button
                  onClick={() => togglePlan(p.id)}
                  className="flex items-center gap-2.5 text-left flex-1 min-w-0"
                >
                  {p.done ? (
                    <CheckCircle2 size={18} className="text-emerald-500 shrink-0" />
                  ) : (
                    <Circle size={18} className="text-slate-400 shrink-0" />
                  )}
                  <span className={`text-sm ${p.done ? 'line-through text-slate-400' : 'text-slate-800 dark:text-slate-100'}`}>
                    {p.text}
                  </span>
                </button>
                <button onClick={() => deletePlan(p.id)} className="text-slate-400 hover:text-red-500 p-1">
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Report Type Tabs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {REPORT_TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setKind(t.key)}
            className={`card p-3 text-left transition-all ${
              kind === t.key
                ? 'ring-2 ring-orange-500 bg-orange-50/50 dark:bg-orange-950/20'
                : 'hover:border-orange-200'
            }`}
          >
            <div className="font-bold text-sm text-slate-800 dark:text-slate-100">{t.label}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">{t.sub}</div>
          </button>
        ))}
      </div>

      {/* Custom Template Editor (Collapsible) */}
      <div className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-sm text-slate-800 dark:text-slate-100">
            Nội dung tin nhắn báo cáo
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowTemplateEditor((v) => !v)}
              className="btn-secondary btn-sm flex items-center gap-1.5"
            >
              <Settings2 size={14} /> {showTemplateEditor ? 'Ẩn Form mẫu' : 'Cài Form mẫu riêng'}
            </button>
            <button
              disabled={loadingAI}
              onClick={generateWithAI}
              className="btn-secondary btn-sm flex items-center gap-1.5 border-orange-200 text-orange-700 bg-orange-50 hover:bg-orange-100"
            >
              <Sparkles size={14} /> {loadingAI ? 'AI đang soạn...' : 'AI viết theo Form mẫu'}
            </button>
            <button onClick={handleCopy} className="btn-primary btn-sm flex items-center gap-1.5">
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Đã copy!' : 'Copy tin nhắn'}
            </button>
            <button
              onClick={handleSendTelegram}
              className="btn-secondary btn-sm flex items-center gap-1.5 bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100"
            >
              <SendHorizontal size={14} /> Gửi Telegram
            </button>
          </div>
        </div>

        {showTemplateEditor && (
          <div className="rounded-xl border border-orange-200 bg-orange-50/40 dark:bg-slate-800/60 p-3 space-y-2">
            <div className="text-xs font-semibold text-orange-800 dark:text-orange-300">
              Dán Form báo cáo riêng của bạn vào đây (cho loại: {REPORT_TABS.find((t) => t.key === kind)?.label}). Khi bấm "AI viết theo Form mẫu", Gemini sẽ điền đúng dữ liệu khách hàng vào form này:
            </div>
            <textarea
              className="input bg-white dark:bg-slate-900 font-mono text-xs"
              rows={6}
              placeholder="Ví dụ:\n[BÁO CÁO NGÀY ...]\n1. Khách mới nhận:\n2. Tiến độ triển khai:\n3. Lịch họp:\n4. Vướng mắc:"
              value={templateDraft}
              onChange={(e) => setTemplateDraft(e.target.value)}
            />
            <div className="flex justify-end">
              <button onClick={saveCustomTemplate} className="btn-primary btn-sm">
                Lưu Form mẫu
              </button>
            </div>
          </div>
        )}

        <textarea
          className="input font-mono text-sm leading-relaxed bg-slate-50/50 dark:bg-slate-900"
          rows={16}
          value={reportText}
          onChange={(e) => setReportText(e.target.value)}
        />
      </div>
    </div>
  );
}
