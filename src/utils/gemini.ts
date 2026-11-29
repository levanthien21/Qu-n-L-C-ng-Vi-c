import { currentMonthKey, formatDateVN, getCustomerSummary, todayLocalKey } from '../domain/customerHelpers';
import type { Customer, Settings } from '../domain/types';

export interface GeminiMessage {
  role: 'user' | 'model';
  text: string;
}

export function buildWorkspaceContext(customers: Customer[], settings: Settings): string {
  const now = new Date();
  const vnTime = now.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  const todayKey = todayLocalKey(now);
  const monthKey = currentMonthKey(now);
  const dayOfMonth = now.getDate();

  const summaries = customers.map((c) => ({ c, s: getCustomerSummary(c) }));
  const active = summaries.filter((x) => !x.s.isDone);
  const done = summaries.filter((x) => x.s.isDone);
  const urgent = active.filter((x) => x.s.remainingDays !== null && x.s.remainingDays <= 5);

  const lines: string[] = [];
  lines.push(`=== THỜI GIAN HIỆN TẠI (VIỆT NAM) ===`);
  lines.push(`Ngày giờ: ${vnTime} (Ngày ${dayOfMonth} của tháng ${monthKey})`);
  lines.push(``);
  lines.push(`=== TỔNG QUAN KHÁCH HÀNG ===`);
  lines.push(`- Tổng số khách: ${customers.length}`);
  lines.push(`- Đang triển khai: ${active.length}`);
  lines.push(`- Đã hoàn thành (DV – Done): ${done.length}`);
  lines.push(`- Khách sắp đến hạn / trễ hạn (<= 5 ngày): ${urgent.length}`);
  lines.push(``);

  lines.push(`=== CHI TIẾT KHÁCH ĐANG TRIỂN KHAI (${active.length}) ===`);
  if (active.length === 0) {
    lines.push(`(Không có khách đang triển khai)`);
  } else {
    for (const { c, s } of active) {
      const remTxt =
        s.remainingDays === null
          ? 'Chưa rõ hạn'
          : s.remainingDays < 0
            ? `TRỄ ${-s.remainingDays} ngày`
            : s.remainingDays === 0
              ? 'Hạn HÔM NAY'
              : `Còn ${s.remainingDays} ngày`;
      const meetingsTxt = s.upcomingMeetings.length
        ? s.upcomingMeetings.map((m) => `${m.date.replace('T', ' ')} (${m.note})`).join('; ')
        : 'Chưa có lịch hẹn sắp tới';
      const milestonesTxt = s.stats.milestones.length
        ? s.stats.milestones.map((m) => `${m.name}: ${formatDateVN(m.start || m.end)} [${m.status || 'Trống'}]`).join(' | ')
        : 'Chưa đồng bộ timeline';
      const earlyCare = c.careCycles?.[monthKey]?.early?.done ? 'Đã chăm đầu tháng' : 'Chưa chăm đầu tháng';

      lines.push(`• ${c.name} | Trạng thái: ${s.status} | Gói: ${s.stats.durationDays} ngày | ${remTxt}`);
      lines.push(`  - Bắt đầu: ${formatDateVN(s.stats.startDate)} | Nghiệm thu dự kiến: ${formatDateVN(s.handoverDate)} | SOP: ${s.sopPct}% (${s.sopDone}/48)`);
      lines.push(`  - Lịch trình: ${milestonesTxt}`);
      lines.push(`  - Lịch họp sắp tới: ${meetingsTxt}`);
      lines.push(`  - Chăm sóc (${monthKey}): ${earlyCare}`);
      if (c.notes) lines.push(`  - Ghi chú: ${c.notes}`);
    }
  }

  lines.push(``);
  lines.push(`=== CHI TIẾT KHÁCH ĐÃ HOÀN THÀNH (${done.length}) ===`);
  if (done.length === 0) {
    lines.push(`(Chưa có khách hoàn thành)`);
  } else {
    for (const { c, s } of done) {
      const earlyCare = c.careCycles?.[monthKey]?.early?.done ? 'Đã chăm đầu tháng' : 'CHƯA chăm đầu tháng';
      const midCare = c.careCycles?.[monthKey]?.mid?.done ? 'Đã hỏi thăm giữa tháng' : 'CHƯA hỏi thăm giữa tháng';
      lines.push(`• ${c.name} | Gói: ${s.stats.durationDays} ngày | SOP: ${s.sopPct}% | Chăm sóc (${monthKey}): ${earlyCare}, ${midCare}`);
    }
  }

  const todayPlans = settings.dailyPlans?.[todayKey] || [];
  lines.push(``);
  lines.push(`=== KẾ HOẠCH CÔNG VIỆC HÔM NAY (${todayKey}) ===`);
  if (todayPlans.length === 0) {
    lines.push(`(Chưa nhập danh sách việc đề ra hôm nay)`);
  } else {
    for (const p of todayPlans) {
      lines.push(`- [${p.done ? 'ĐÃ XONG' : 'CHƯA XONG'}] ${p.text}`);
    }
  }

  return lines.join('\n');
}

export const ASSISTANT_SYSTEM_PROMPT = `Bạn là Trợ lý AI cá nhân chuyên nghiệp của nhân viên Support triển khai AI (Thiện Bot Bán Hàng / DVHL Support Manager).
Nhiệm vụ của bạn:
1. Đọc chính xác dữ liệu thời gian thực về tất cả khách hàng, tiến độ SOP, lịch họp, công việc ngày và lịch chăm sóc định kỳ được cung cấp.
2. Tư vấn, nhắc nhở chủ động, chỉ rõ việc ưu tiên số 1, cảnh báo sớm khách sắp trễ hạn hoặc thiếu lịch họp / thiếu chăm sóc.
3. Khi được yêu cầu tạo báo cáo hoặc soạn tin nhắn gửi khách, viết ngắn gọn, lịch sự, chuẩn format để người dùng copy dán Zalo/Telegram ngay.
4. Không bịa đặt tên khách hàng hay số liệu không có trong dữ liệu.

QUY TẮC TRÌNH BÀY BẮT BUỘC (TUYỆT ĐỐI TUÂN THỦ):
- TUYỆT ĐỐI KHÔNG sử dụng ký tự Markdown: KHÔNG dùng **, KHÔNG dùng ###, KHÔNG dùng ####, KHÔNG dùng ---, KHÔNG dùng dấu * ở đầu dòng, KHÔNG dùng dấu \`.
- Trình bày dạng văn bản sạch, chuyên nghiệp, dễ đọc như bản tin điều hành (dán thẳng vào Zalo vẫn đẹp):
  + Tiêu đề mục lớn: dùng 1 emoji + chữ IN HOA (Ví dụ: 📌 1. TÌNH HÌNH LỊCH HỌP HIỆN TẠI).
  + Tên khách hàng / tiểu mục: dùng ký hiệu ▸ ở đầu dòng (Ví dụ: ▸ Anh Trọng - Xe đạp trợ lực).
  + Ý chi tiết: dùng dấu • ở đầu dòng, có nhãn rõ ràng trước dấu hai chấm (Ví dụ: • Loại buổi họp: Kick-off).
  + Cảnh báo quan trọng: đặt ⚠️ ở đầu dòng.
  + Giữa các mục lớn cách nhau đúng 1 dòng trống, ngắn gọn, súc tích.`;

export function cleanPlainMessage(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    // Remove horizontal rules like --- or ***
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    // Remove heading hashes (###, ####, etc.)
    .replace(/^\s*#{1,6}\s*/gm, '')
    // Convert leading markdown bullets (* or -) to clean •
    .replace(/^\s*\*\s+/gm, '• ')
    // Remove bold/italic/code markers **, __, `
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    // Remove leftover standalone * used for italic
    .replace(/(^|\s)\*([^\s*][^*]*[^\s*])\*(\s|$|[.,;:!?])/g, '$1$2$3')
    // Collapse 3+ consecutive blank lines into max 1 blank line
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function callGemini(params: {
  apiKey: string;
  model?: string;
  systemInstruction?: string;
  messages: GeminiMessage[];
}): Promise<string> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    throw new Error('Chưa nhập Gemini API Key. Vui lòng vào Cài đặt hoặc nhập key ở phía trên.');
  }

  const primary = (params.model || 'gemini-3.8-flash').trim();
  const candidates = Array.from(new Set([primary, 'gemini-3.8-flash', 'gemini-flash-latest']));

  const contents = params.messages.map((m) => ({
    role: m.role,
    parts: [{ text: m.text }],
  }));

  const body: Record<string, any> = {
    contents,
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: 2048,
    },
  };

  if (params.systemInstruction) {
    body.systemInstruction = {
      parts: [{ text: params.systemInstruction }],
    };
  }

  let lastErr = 'Không thể kết nối Gemini API.';
  for (const model of candidates) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const text = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('').trim();
      if (text) return cleanPlainMessage(text);
      lastErr = 'Gemini không trả về nội dung. Vui lòng thử lại.';
      continue;
    }

    lastErr = `Lỗi Gemini API (${model}): ${data?.error?.message || `HTTP ${res.status}`}`;
    // Only retry fallback models if this model is not found / deprecated
    if (res.status !== 404) {
      throw new Error(lastErr);
    }
  }

  throw new Error(lastErr);
}
