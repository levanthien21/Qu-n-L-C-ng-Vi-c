import { parseSheetData, type SheetStats } from './sheetParser';
import type { Customer } from './types';

export const TOTAL_SOP_ITEMS = 48;

export function getBadgeTone(status: string): 'red' | 'purple' | 'dark-yellow' | 'dark-blue' | 'green' | 'slate' {
  switch (status) {
    case 'DV-Gets':
      return 'red';
    case 'DV – CB Kiến Thức':
      return 'purple';
    case 'DV – Test AI':
      return 'dark-yellow';
    case 'DV – Actual Run':
      return 'dark-blue';
    case 'DV – Done':
      return 'green';
    default:
      return 'slate';
  }
}

export function getCustomerStatus(stats: SheetStats): string {
  const getStatus = (name: string) => {
    const m = stats.milestones.find((x) => x.name.toLowerCase().includes(name.toLowerCase()));
    return m ? m.status.toLowerCase() : '';
  };

  const isDone = (s: string) => s.includes('hoàn thành') || s.includes('xong');
  const isDoing = (s: string) => s.includes('đang thực hiện') || s.includes('đang triển khai') || isDone(s);

  const nghiemThuStatus = getStatus('nghiệm thu');
  const kickOffStatus = getStatus('kick-off') || getStatus('kick off');
  const setupStatus = getStatus('setup & test') || getStatus('setup') || getStatus('set ai');
  const vanHanhStatus = getStatus('vận hành') || getStatus('actual run');
  const buoi3Status = getStatus('buổi 3');

  if (isDone(nghiemThuStatus) || isDone(buoi3Status)) return 'DV – Done';
  if (isDoing(vanHanhStatus)) return 'DV – Actual Run';
  if (isDoing(setupStatus)) return 'DV – Test AI';
  if (isDone(kickOffStatus)) return 'DV – CB Kiến Thức';

  return 'DV-Gets';
}

export function addDaysStr(dateStr: string | null, days: number): string | null {
  if (!dateStr || !dateStr.match(/^\d{4}-\d{2}-\d{2}/)) return null;
  const d = new Date(dateStr);
  d.setDate(d.getDate() + days);
  return d.toISOString().substring(0, 10);
}

export function getRemainingDays(dateStr: string | null, fromDateStr?: string | null): number | null {
  if (!dateStr || !dateStr.match(/^\d{4}-\d{2}-\d{2}/)) return null;
  const from = fromDateStr ? new Date(fromDateStr) : new Date();
  from.setHours(0, 0, 0, 0);
  const target = new Date(dateStr);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - from.getTime()) / 86400000);
}

export function formatDateVN(dateStr: string | null): string {
  if (!dateStr || !dateStr.match(/^\d{4}-\d{2}-\d{2}/)) return dateStr || '---';
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}

export function getCustomerSummary(c: Customer) {
  const stats = parseSheetData(c.sheetData);
  const status = getCustomerStatus(stats);
  const isDone = status === 'DV – Done';
  const handoverDate = addDaysStr(stats.startDate, stats.durationDays);
  const remainingDays = getRemainingDays(handoverDate, isDone && c.completedAt ? c.completedAt : null);
  const sopDone = Math.min(Object.values(c.sopChecklist || {}).filter(Boolean).length, TOTAL_SOP_ITEMS);
  const sopPct = Math.round((sopDone / TOTAL_SOP_ITEMS) * 100);
  const upcomingMeetings = (c.meetingNotes || [])
    .filter((m) => !m.done && new Date(m.date).getTime() >= Date.now() - 3600000)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  return {
    stats,
    status,
    isDone,
    handoverDate,
    remainingDays,
    sopDone,
    sopPct,
    upcomingMeetings,
  };
}

export function currentMonthKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function todayLocalKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
