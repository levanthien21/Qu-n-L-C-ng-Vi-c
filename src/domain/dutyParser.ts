export interface DutyEntry {
  week: string;
  weekRange: string;
  weekday: string; // T7, CN, T2..T6
  dateKey: string; // DD/MM
  day: number;
  month: number;
  rawText: string;
  staff: string[]; // Cleaned staff lines (e.g. ["Ngọc Đô", "Vũ Duy: Tối"])
}

export interface DayOffEntry {
  week: string;
  weekday: string;
  dateKey: string; // DD/MM
  day: number;
  month: number;
  staff: string[];
}

export interface DutyContact {
  name: string;
  phone: string;
}

export interface DutyWeekRow {
  week: string;
  weekRange: string;
  days: { weekday: string; dateKey: string; staff: string[]; raw: string }[];
}

export interface ParsedDutyData {
  shiftInfo: string;
  entries: DutyEntry[];
  weeks: DutyWeekRow[];
  dayOffs: DayOffEntry[];
  contacts: DutyContact[];
}

export const DEFAULT_DUTY_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1PRvzKQO3BLEkF6zJCwdRbnbOoWUW-P8da11Bo1sjwxE/edit?usp=sharing';

export function normalizeVN(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function parseCellDateAndStaff(raw: string): { dateKey: string; day: number; month: number; staff: string[] } | null {
  const txt = String(raw || '').trim();
  if (!txt) return null;
  const lines = txt
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return null;

  const dateMatch = lines[0].match(/^(\d{1,2})\/(\d{1,2})/);
  if (!dateMatch) return null;

  const day = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const dateKey = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
  const staff = lines
    .slice(1)
    .map((l) => l.replace(/^\+\s*/, '').replace(/Tỗi/gi, 'Tối').trim())
    .filter(Boolean);

  return { dateKey, day, month, staff };
}

export function parseDutySheet(data: Record<string, any[][]> | undefined): ParsedDutyData {
  const result: ParsedDutyData = {
    shiftInfo: 'Ca tối: 9:00–13:00 & 18:30–22:00 (Từ T2 - CN)',
    entries: [],
    weeks: [],
    dayOffs: [],
    contacts: [],
  };
  if (!data || typeof data !== 'object') return result;

  const keys = Object.keys(data);

  // 1. Primary duty tab: prefer "Lịch trực mới", fallback "Lịch trực"
  const dutyKey =
    keys.find((k) => normalizeVN(k).includes('lich truc moi')) ||
    keys.find((k) => normalizeVN(k).includes('lich truc'));

  if (dutyKey && Array.isArray(data[dutyKey])) {
    const rows = data[dutyKey];
    // Find shift info
    const infoRow = rows.find((r) => String(r?.[0] || '').toLowerCase().includes('ca tối'));
    if (infoRow && infoRow[0]) result.shiftInfo = String(infoRow[0]).trim();

    // Find header row ["Tuần", "Khoảng ngày", "T7", "CN", "T2", "T3", "T4", "T5", "T6"]
    const headerIdx = rows.findIndex((r) => normalizeVN(String(r?.[0] || '')) === 'tuan');
    if (headerIdx >= 0) {
      const headers = rows[headerIdx].map((h: any) => String(h || '').trim());
      for (let i = headerIdx + 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r || !r[0]) continue;
        const week = String(r[0]).trim();
        const weekRange = String(r[1] || '').trim();
        const weekDays: DutyWeekRow['days'] = [];

        for (let col = 2; col < headers.length; col++) {
          const weekday = headers[col] || '';
          const raw = String(r[col] || '').trim();
          const parsed = parseCellDateAndStaff(raw);
          if (parsed) {
            result.entries.push({
              week,
              weekRange,
              weekday,
              dateKey: parsed.dateKey,
              day: parsed.day,
              month: parsed.month,
              rawText: raw,
              staff: parsed.staff,
            });
            weekDays.push({ weekday, dateKey: parsed.dateKey, staff: parsed.staff, raw });
          } else {
            weekDays.push({ weekday, dateKey: '', staff: [], raw });
          }
        }

        if (weekDays.some((d) => d.dateKey)) {
          result.weeks.push({ week, weekRange, days: weekDays });
        }
      }
    }
  }

  // 2. Day-off tab: "Nghỉ cố định tuần"
  const offKey = keys.find((k) => normalizeVN(k).includes('nghi'));
  if (offKey && Array.isArray(data[offKey])) {
    const rows = data[offKey];
    const headerIdx = rows.findIndex((r) => normalizeVN(String(r?.[0] || '')) === 'tuan');
    if (headerIdx >= 0) {
      const headers = rows[headerIdx].map((h: any) => String(h || '').trim());
      for (let i = headerIdx + 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r || !r[0]) continue;
        const week = String(r[0]).trim();
        for (let col = 1; col < headers.length; col++) {
          const weekday = headers[col] || '';
          // Cột CN trong tab "Nghỉ cố định tuần" là nhân sự trực Chủ Nhật, KHÔNG phải người nghỉ bù
          if (normalizeVN(weekday) === 'cn') continue;
          const parsed = parseCellDateAndStaff(String(r[col] || ''));
          if (parsed && parsed.staff.length) {
            result.dayOffs.push({
              week,
              weekday,
              dateKey: parsed.dateKey,
              day: parsed.day,
              month: parsed.month,
              staff: parsed.staff,
            });
          }
        }
      }
    }
  }

  // 3. Contacts tab: "Liên hệ"
  const contactKey = keys.find((k) => normalizeVN(k).includes('lien he'));
  if (contactKey && Array.isArray(data[contactKey])) {
    const rows = data[contactKey];
    for (let i = 1; i < rows.length; i++) {
      const name = String(rows[i]?.[0] || '').trim();
      const phone = String(rows[i]?.[1] || '').trim();
      if (name && phone) {
        result.contacts.push({ name, phone });
      }
    }
  }

  return result;
}

export function dateToDDMM(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function findDutyByDateKey(parsed: ParsedDutyData, dateKey: string) {
  const duty = parsed.entries.find((e) => e.dateKey === dateKey) || null;
  const dayOff = parsed.dayOffs.find((o) => o.dateKey === dateKey) || null;
  return { duty, dayOff };
}

export function findContactsForStaff(parsed: ParsedDutyData, staffList: string[]): DutyContact[] {
  const joined = normalizeVN(staffList.join(' '));
  return parsed.contacts.filter((c) => joined.includes(normalizeVN(c.name)));
}

export function buildDailyDutyTelegramMessage(parsed: ParsedDutyData, now = new Date()): string {
  const todayKey = dateToDDMM(now);
  const tomorrow = new Date(now.getTime() + 86400000);
  const tomorrowKey = dateToDDMM(tomorrow);

  const todayInfo = findDutyByDateKey(parsed, todayKey);
  const tomorrowInfo = findDutyByDateKey(parsed, tomorrowKey);

  const todayContacts = todayInfo.duty ? findContactsForStaff(parsed, todayInfo.duty.staff) : [];

  const lines: string[] = [
    `📢 <b>THÔNG BÁO LỊCH TRỰC HÔM NAY (${todayKey})</b>`,
    `⏰ ${parsed.shiftInfo}`,
    ``,
    `🔥 <b>TRỰC HÔM NAY (${todayInfo.duty?.weekday || ''} ${todayKey}):</b>`,
    todayInfo.duty && todayInfo.duty.staff.length
      ? todayInfo.duty.staff.map((s) => `• <b>${s}</b>`).join('\n')
      : '• (Chưa có dữ liệu trên sheet)',
  ];

  if (todayContacts.length) {
    lines.push(`📞 Liên hệ: ${todayContacts.map((c) => `${c.name} (${c.phone})`).join(' · ')}`);
  }

  if (todayInfo.dayOff && todayInfo.dayOff.staff.length) {
    lines.push(``);
    lines.push(`🌴 <b>NGHỈ LUÂN PHIÊN HÔM NAY:</b> ${todayInfo.dayOff.staff.join(', ')}`);
  }

  lines.push(``);
  lines.push(`📅 <b>TRỰC NGÀY MAI (${tomorrowInfo.duty?.weekday || ''} ${tomorrowKey}):</b>`);
  lines.push(
    tomorrowInfo.duty && tomorrowInfo.duty.staff.length
      ? tomorrowInfo.duty.staff.map((s) => `• ${s}`).join('\n')
      : '• (Chưa có dữ liệu)',
  );

  if (tomorrowInfo.dayOff && tomorrowInfo.dayOff.staff.length) {
    lines.push(`🌴 Nghỉ ngày mai: ${tomorrowInfo.dayOff.staff.join(', ')}`);
  }

  lines.push(``);
  lines.push(`💡 Gõ <code>/homnay</code>, <code>/tuan</code>, <code>/tim [tên/ngày]</code>, <code>/sdt</code> để tra cứu nhanh!`);
  return lines.join('\n');
}
