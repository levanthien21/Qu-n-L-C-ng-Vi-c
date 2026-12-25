import { currentMonthKey, formatDateVN, getCustomerSummary, todayLocalKey } from '../domain/customerHelpers';
import type { ParsedDutyData } from '../domain/dutyParser';
import type { Customer, Settings } from '../domain/types';

export interface GeminiMessage {
  role: 'user' | 'model';
  text: string;
}

export function buildWorkspaceContext(
  customers: Customer[],
  settings: Settings,
  dutyData?: ParsedDutyData | null,
): string {
  const now = new Date();
  const vnTime = now.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  const todayKey = todayLocalKey(now);
  const monthKey = currentMonthKey(now);
  const dayOfMonth = now.getDate();

  const summaries = customers.map((c) => ({ c, s: getCustomerSummary(c) }));
  const active = summaries.filter((x) => !x.s.isDone && !x.s.isHeld);
  const held = summaries.filter((x) => x.s.isHeld);
  const done = summaries.filter((x) => x.s.isDone);
  const urgent = active.filter((x) => x.s.remainingDays !== null && x.s.remainingDays <= 5);

  const lines: string[] = [];
  lines.push(`=== THỜI GIAN HIỆN TẠI (VIỆT NAM) ===`);
  lines.push(`Ngày giờ: ${vnTime} (Ngày ${dayOfMonth} của tháng ${monthKey})`);
  lines.push(``);
  lines.push(`=== TỔNG QUAN KHÁCH HÀNG ===`);
  lines.push(`- Tổng số khách: ${customers.length}`);
  lines.push(`- Đang triển khai: ${active.length}`);
  lines.push(`- Tạm dừng / Bảo lưu (không tính đang triển khai): ${held.length}`);
  lines.push(`- Đã hoàn thành (DV – Done): ${done.length}`);
  lines.push(`- Khách sắp đến hạn / trễ hạn (<= 5 ngày): ${urgent.length}`);
  lines.push(``);

  const formatCustomerBlock = (c: Customer, s: ReturnType<typeof getCustomerSummary>, isDoneBlock: boolean) => {
    const remTxt =
      s.remainingDays === null
        ? 'Chưa rõ hạn'
        : isDoneBlock
          ? s.remainingDays > 0
            ? `Hoàn thành sớm ${s.remainingDays} ngày`
            : 'Hoàn thành đúng hạn'
          : s.remainingDays < 0
            ? `TRỄ ${-s.remainingDays} ngày`
            : s.remainingDays === 0
              ? 'Hạn HÔM NAY'
              : `Còn ${s.remainingDays} ngày`;

    const allMeetings = (c.meetingNotes || []).map(
      (m) => `${m.date.replace('T', ' ')} [${m.done ? 'Đã họp' : m.autoFromSheet && !m.userEdited ? 'Từ Sheet' : 'Tự đặt'}] (${m.note})`,
    );
    const milestonesTxt = s.stats.milestones.length
      ? s.stats.milestones.map((m) => `${m.name}: ${formatDateVN(m.start || m.end)} [${m.status || 'Trống'}]`).join(' | ')
      : 'Chưa đồng bộ timeline';
    const earlyCare = c.careCycles?.[monthKey]?.early?.done ? 'Đã chăm đầu tháng' : 'CHƯA chăm đầu tháng';
    const midCare = c.careCycles?.[monthKey]?.mid?.done ? 'Đã hỏi thăm giữa tháng' : 'CHƯA hỏi thăm giữa tháng';

    lines.push(`• ${c.name} | Ngành: ${c.industry || 'Chưa phân loại'} | Trạng thái: ${s.status} | Gói: ${s.stats.durationDays} ngày | ${remTxt}`);
    lines.push(
      `  - Bắt đầu: ${formatDateVN(s.stats.startDate)} | Nghiệm thu: ${formatDateVN(s.handoverDate)}${c.completedAt ? ` | Ngày xong: ${formatDateVN(c.completedAt.slice(0, 10))}` : ''} | SOP: ${s.sopPct}% (${s.sopDone}/48)`,
    );
    lines.push(`  - Lịch trình Timeline: ${milestonesTxt}`);
    if (allMeetings.length) lines.push(`  - Lịch họp (${allMeetings.length}): ${allMeetings.join('; ')}`);
    lines.push(`  - Chăm sóc (${monthKey}): ${earlyCare}${isDoneBlock ? `, ${midCare}` : ''}`);
    if (c.careLogs?.length) {
      const recentLogs = c.careLogs.slice(-3).map((l) => `${l.date}: ${l.content} -> ${l.result}`).join(' | ');
      lines.push(`  - Nhật ký chăm sóc gần nhất: ${recentLogs}`);
    }
    if (c.sheetLink) lines.push(`  - Link Sheet: ${c.sheetLink}`);
    if (c.notes) lines.push(`  - Ghi chú: ${c.notes}`);
  };

  lines.push(`=== CHI TIẾT TOÀN BỘ KHÁCH ĐANG TRIỂN KHAI (${active.length}) ===`);
  if (active.length === 0) {
    lines.push(`(Không có khách đang triển khai)`);
  } else {
    for (const { c, s } of active) formatCustomerBlock(c, s, false);
  }

  if (held.length > 0) {
    lines.push(``);
    lines.push(`=== KHÁCH TẠM DỪNG / BẢO LƯU (${held.length}) ===`);
    for (const { c, s } of held) {
      lines.push(`• ${c.name} | Trạng thái: ${s.status}${c.manualStatusNote ? ` (${c.manualStatusNote})` : ''}`);
    }
  }

  lines.push(``);
  lines.push(`=== CHI TIẾT TOÀN BỘ KHÁCH ĐÃ HOÀN THÀNH (${done.length}) ===`);
  if (done.length === 0) {
    lines.push(`(Chưa có khách hoàn thành)`);
  } else {
    for (const { c, s } of done) formatCustomerBlock(c, s, true);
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

  const personalList = settings.personalMeetings || [];
  if (personalList.length > 0) {
    lines.push(``);
    lines.push(`=== LỊCH CÁ NHÂN (${personalList.length}) ===`);
    for (const pm of personalList) {
      lines.push(`• ${pm.date.replace('T', ' ')} | ${pm.title} [${pm.done ? 'Đã xong' : 'Sắp tới'}]${pm.note ? ` (${pm.note})` : ''}`);
    }
  }

  // Toàn bộ dữ liệu Lịch trực team, Lịch nghỉ bù & SĐT liên hệ
  lines.push(``);
  lines.push(`=== LỊCH TRỰC TEAM, LỊCH NGHỈ BÙ & LIÊN HỆ ===`);
  if (!dutyData || dutyData.weeks.length === 0) {
    lines.push(`(Chưa tải được dữ liệu Google Sheet Lịch trực team)`);
  } else {
    lines.push(`Giờ trực: ${dutyData.shiftInfo}`);
    if (dutyData.contacts.length) {
      lines.push(`Danh bạ SĐT team: ${dutyData.contacts.map((ct) => `${ct.name}: ${ct.phone}`).join(' | ')}`);
    }
    lines.push(`Chi tiết lịch trực từng tuần (${dutyData.weeks.length} tuần):`);
    for (const w of dutyData.weeks) {
      const dayStrs = w.days
        .filter((d) => d.dateKey && d.staff.length)
        .map((d) => `${d.weekday} ${d.dateKey}: ${d.staff.join(' + ')}`);
      if (dayStrs.length) {
        lines.push(`• ${w.week} (${w.weekRange}): ${dayStrs.join(' | ')}`);
      }
    }
    if (dutyData.dayOffs.length) {
      lines.push(`Lịch nghỉ bù luân phiên (T2/T3):`);
      for (const o of dutyData.dayOffs) {
        lines.push(`• ${o.week} · ${o.weekday} ${o.dateKey}: Nghỉ bù ${o.staff.join(', ')}`);
      }
    }
  }

  return lines.join('\n');
}

export const ASSISTANT_SYSTEM_PROMPT = `Bạn là Trợ lý AI cá nhân chuyên nghiệp của nhân viên Support triển khai AI (Thiện Bot Bán Hàng / DVHL Support Manager).
Nhiệm vụ của bạn:
1. Đọc chính xác toàn bộ dữ liệu thời gian thực về tất cả khách hàng (đang triển khai & đã hoàn thành), tiến độ SOP, lịch họp, công việc ngày, lịch chăm sóc định kỳ, VÀ toàn bộ Lịch trực team / Lịch nghỉ bù / SĐT nhân sự được cung cấp.
2. Khi người dùng hỏi lịch trực hoặc lịch nghỉ của một thành viên cụ thể (ví dụ: Văn Thiện, Ngọc Đô, Huy Bảo, Vũ Duy, Minh Phát, Thành Phát, Minh Tiến...), hãy tra cứu chính xác từ mục LỊCH TRỰC TEAM và liệt kê đầy đủ theo ngày/tuần (ưu tiên các tuần hiện tại và sắp tới trước, hoặc đầy đủ nếu họ hỏi toàn bộ).
3. Tư vấn, nhắc nhở chủ động, chỉ rõ việc ưu tiên số 1, cảnh báo sớm khách sắp trễ hạn hoặc thiếu lịch họp / thiếu chăm sóc.
4. Khi được yêu cầu tạo báo cáo hoặc soạn tin nhắn gửi khách, viết ngắn gọn, lịch sự, chuẩn format để người dùng copy dán Zalo/Telegram ngay.
5. Không bịa đặt tên khách hàng hay số liệu không có trong dữ liệu.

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
      maxOutputTokens: 4096,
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
