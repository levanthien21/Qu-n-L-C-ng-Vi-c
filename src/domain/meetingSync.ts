import { parseSheetData } from './sheetParser';
import type { Customer } from './types';

export type MeetingNoteItem = NonNullable<Customer['meetingNotes']>[number];

const TRACKED_MILESTONES: {
  id: string;
  type: string;
  label: string;
  match: (name: string) => boolean;
}[] = [
  {
    id: 'auto_sheet_kickoff',
    type: 'kickoff',
    label: 'Kick-off (Tự động từ Sheet)',
    match: (n) => n.includes('kick-off') || n.includes('kick off'),
  },
  {
    id: 'auto_sheet_buoi2',
    type: 'b2',
    label: 'Buổi 2 (Tự động từ Sheet)',
    match: (n) => n.includes('buổi 2'),
  },
  {
    id: 'auto_sheet_buoi3',
    type: 'b3',
    label: 'Buổi 3 / Nghiệm thu (Tự động từ Sheet)',
    match: (n) => n.includes('buổi 3') || n.includes('nghiệm thu'),
  },
];

function todayLocalYYYYMMDD(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function syncMeetingsFromSheet(
  existing: MeetingNoteItem[] | undefined,
  sheetData: any,
): { meetings: MeetingNoteItem[]; changed: boolean; added: number; updated: number } {
  const list: MeetingNoteItem[] = [...(existing || [])];
  if (!sheetData) return { meetings: list, changed: false, added: 0, updated: 0 };

  const stats = parseSheetData(sheetData);
  const today = todayLocalYYYYMMDD();
  let changed = false;
  let added = 0;
  let updated = 0;

  for (const spec of TRACKED_MILESTONES) {
    const milestone = stats.milestones.find((m) => spec.match(m.name.toLowerCase()));
    if (!milestone) continue;

    const statusLower = (milestone.status || '').toLowerCase();
    const isDone = statusLower.includes('hoàn thành') || statusLower.includes('xong');
    const dateStr = (milestone.start || milestone.end || '').slice(0, 10);
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr);

    const existingIdx = list.findIndex((m) => m.id === spec.id);

    if (isDone) {
      if (existingIdx >= 0 && !list[existingIdx].done) {
        list[existingIdx] = { ...list[existingIdx], done: true };
        changed = true;
        updated++;
      }
      continue;
    }

    if (!validDate || dateStr < today) continue;

    if (existingIdx >= 0) {
      const cur = list[existingIdx];
      // Tôn trọng giờ do người dùng đã tự chỉnh tay
      if (!cur.userEdited && cur.date.slice(0, 10) !== dateStr) {
        const prevTime = cur.date.length >= 16 ? cur.date.slice(11, 16) : '09:00';
        list[existingIdx] = {
          ...cur,
          date: `${dateStr}T${prevTime}`,
          done: false,
          notified: false,
          notified10: false,
          notified0: false,
        };
        changed = true;
        updated++;
      }
    } else {
      // Tránh tạo trùng nếu người dùng đã đặt thủ công cùng ngày & cùng loại buổi
      const hasManualSame = list.some(
        (m) => !m.done && m.date.slice(0, 10) === dateStr && (m.type === spec.type || m.note.toLowerCase().includes(spec.type)),
      );
      if (!hasManualSame) {
        list.push({
          id: spec.id,
          date: `${dateStr}T09:00`,
          note: spec.label,
          type: spec.type,
          autoFromSheet: true,
        });
        changed = true;
        added++;
      }
    }
  }

  if (changed) {
    list.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }

  return { meetings: list, changed, added, updated };
}
