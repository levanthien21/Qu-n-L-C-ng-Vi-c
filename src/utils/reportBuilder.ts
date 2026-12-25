import { currentMonthKey, formatDateVN, getCustomerSummary, todayLocalKey } from '../domain/customerHelpers';
import type { Customer, DailyPlanItem, Settings } from '../domain/types';

export type ReportKind = 'morning' | 'evening' | 'weekly' | 'monthly';

export function buildAutoReport(
  kind: ReportKind,
  customers: Customer[],
  settings: Settings,
  now = new Date(),
): string {
  const todayKey = todayLocalKey(now);
  const monthKey = currentMonthKey(now);
  const dateVN = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

  const summaries = customers.map((c) => ({ c, s: getCustomerSummary(c) }));
  const active = summaries.filter((x) => !x.s.isDone && !x.s.isHeld);
  const held = summaries.filter((x) => x.s.isHeld);
  const done = summaries.filter((x) => x.s.isDone);

  const todayPlans: DailyPlanItem[] = settings.dailyPlans?.[todayKey] || [];
  const donePlans = todayPlans.filter((p) => p.done);
  const pendingPlans = todayPlans.filter((p) => !p.done);

  const todayMeetings = customers
    .flatMap((c) =>
      (c.meetingNotes || [])
        .filter((m) => m.date.startsWith(todayKey))
        .map((m) => ({ customer: c.name, ...m })),
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  const formatCustomerLine = ({ c, s }: (typeof summaries)[number]) => {
    const rem =
      s.remainingDays === null
        ? ''
        : s.remainingDays < 0
          ? ` | Trễ ${-s.remainingDays} ngày`
          : s.remainingDays === 0
            ? ' | Hạn hôm nay'
            : ` | Còn ${s.remainingDays} ngày`;
    return `- ${c.name}: ${s.status} (SOP ${s.sopPct}%${rem})`;
  };

  if (kind === 'morning') {
    const lines: string[] = [
      `☀️ BÁO CÁO KẾ HOẠCH ĐẦU NGÀY (${dateVN} - 09:00)`,
      ``,
      `1. KẾ HOẠCH CÔNG VIỆC HÔM NAY (${todayPlans.length} việc):`,
      ...(todayPlans.length
        ? todayPlans.map((p, i) => `${i + 1}. ${p.text}`)
        : ['- (Chưa nhập việc đề ra — cập nhật trong mục Kế hoạch ngày)']),
      ``,
      `2. LỊCH HỌP HÔM NAY (${todayMeetings.length} buổi):`,
      ...(todayMeetings.length
        ? todayMeetings.map((m) => `- ${m.date.slice(11, 16)} | ${m.customer}: ${m.note}`)
        : ['- Không có lịch họp cố định hôm nay']),
      ``,
      `3. TIẾN ĐỘ KHÁCH ĐANG TRIỂN KHAI (${active.length} khách):`,
      ...(active.length ? active.map(formatCustomerLine) : ['- Không có khách đang triển khai']),
    ];
    return lines.join('\n');
  }

  if (kind === 'evening') {
    const lines: string[] = [
      `🌆 BÁO CÁO TỔNG KẾT CUỐI NGÀY (${dateVN} - 17:30)`,
      ``,
      `1. KẾT QUẢ CÔNG VIỆC TRONG NGÀY (${donePlans.length}/${todayPlans.length} hoàn thành):`,
      ...(donePlans.length ? donePlans.map((p) => `✅ ${p.text}`) : ['- Chưa tick việc hoàn thành nào']),
      ...(pendingPlans.length
        ? [`\nChưa xong / Chuyển ngày mai:`, ...pendingPlans.map((p) => `⏳ ${p.text}`)]
        : []),
      ``,
      `2. LỊCH HỌP ĐÃ DIỄN RA HÔM NAY:`,
      ...(todayMeetings.length
        ? todayMeetings.map((m) => `${m.done ? '✅' : '⏳'} ${m.date.slice(11, 16)} | ${m.customer}: ${m.note}`)
        : ['- Không có buổi họp trong ngày']),
      ``,
      `3. CẬP NHẬT KHÁCH ĐANG TRIỂN KHAI (${active.length} khách):`,
      ...(active.length ? active.map(formatCustomerLine) : ['- Không có khách đang triển khai']),
      ``,
      `4. TỔNG ĐÃ HOÀN THÀNH (DV – Done): ${done.length} khách${held.length ? ` | Tạm dừng/Bảo lưu: ${held.length} khách` : ''}`,
    ];
    return lines.join('\n');
  }

  if (kind === 'weekly') {
    const sevenDaysAgo = Date.now() - 7 * 86400000;
    const completedThisWeek = done.filter((x) => x.c.completedAt && new Date(x.c.completedAt).getTime() >= sevenDaysAgo);
    const createdThisWeek = summaries.filter((x) => x.c.createdAt && new Date(x.c.createdAt).getTime() >= sevenDaysAgo);
    const avgSop = active.length
      ? Math.round(active.reduce((acc, x) => acc + x.s.sopPct, 0) / active.length)
      : 100;

    const lines: string[] = [
      `📅 BÁO CÁO TỔNG KẾT TUẦN (${dateVN})`,
      ``,
      `1. SỐ LIỆU TUẦN NÀY:`,
      `- Khách mới tiếp nhận trong tuần: ${createdThisWeek.length}`,
      `- Khách hoàn thành (DV – Done) trong tuần: ${completedThisWeek.length}`,
      `- Tổng khách đang triển khai: ${active.length} (SOP trung bình: ${avgSop}%)`,
      `- Tổng khách đã hoàn thành tích lũy: ${done.length}`,
      ``,
      `2. CHI TIẾT KHÁCH ĐANG TRIỂN KHAI:`,
      ...(active.length ? active.map(formatCustomerLine) : ['- Không có']),
      ``,
      `3. KHÁCH HOÀN THÀNH TRONG TUẦN:`,
      ...(completedThisWeek.length
        ? completedThisWeek.map((x) => `- ✅ ${x.c.name} (Xong ngày ${formatDateVN(x.c.completedAt?.slice(0, 10) || null)})`)
        : ['- Chưa có khách mới chuyển Done tuần này']),
      ``,
      `4. TRỌNG TÂM TUẦN TỚI:`,
      `- Đẩy nhanh nghiệm thu các khách sắp đến hạn và đảm bảo đúng lịch họp.`,
    ];
    return lines.join('\n');
  }

  // monthly
  const earlyDone = summaries.filter((x) => x.c.careCycles?.[monthKey]?.early?.done).length;
  const midDone = done.filter((x) => x.c.careCycles?.[monthKey]?.mid?.done).length;
  const completedThisMonth = done.filter((x) => (x.c.completedAt || '').startsWith(monthKey));
  const createdThisMonth = summaries.filter((x) => (x.c.createdAt || '').startsWith(monthKey));

  const lines: string[] = [
    `📊 BÁO CÁO TỔNG KẾT THÁNG ${monthKey} (${dateVN})`,
    ``,
    `1. TỔNG QUAN THÁNG ${monthKey}:`,
    `- Tổng khách đang quản lý: ${customers.length}`,
    `- Khách tiếp nhận trong tháng: ${createdThisMonth.length}`,
    `- Khách hoàn thành nghiệm thu trong tháng: ${completedThisMonth.length}`,
    `- Tổng khách đã hoàn thành (DV – Done): ${done.length}`,
    `- Khách đang triển khai chuyển sang tháng sau: ${active.length}`,
    ``,
    `2. CHĂM SÓC KHÁCH HÀNG THÁNG ${monthKey}:`,
    `- Đợt đầu tháng (Đang chạy + Done): ${earlyDone}/${summaries.length} khách`,
    `- Đợt giữa tháng (Khách cũ Done): ${midDone}/${done.length} khách`,
    ``,
    `3. DANH SÁCH KHÁCH ĐANG TRIỂN KHAI:`,
    ...(active.length ? active.map(formatCustomerLine) : ['- Không có']),
    ``,
    `4. DANH SÁCH KHÁCH ĐÃ HOÀN THÀNH (${done.length}):`,
    ...(done.length ? done.map((x) => `- ✅ ${x.c.name}`) : ['- Chưa có']),
  ];
  return lines.join('\n');
}
