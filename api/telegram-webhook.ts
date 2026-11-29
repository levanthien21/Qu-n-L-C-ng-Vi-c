const DEFAULT_GAS_URL =
  'https://script.google.com/macros/s/AKfycbx7jw3ZTcMh0t6ROz4wL6kYsVnvBzj_RPxZZh9HAhMGfACUcFL3ZXrxjv0AME17O6I/exec';
const DEFAULT_DUTY_SHEET_ID = '1PRvzKQO3BLEkF6zJCwdRbnbOoWUW-P8da11Bo1sjwxE';

function normalizeVN(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function parseCell(raw: string) {
  const txt = String(raw || '').trim();
  if (!txt) return null;
  const lines = txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  const m = lines[0].match(/^(\d{1,2})\/(\d{1,2})/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const dateKey = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
  const staff = lines
    .slice(1)
    .map((l) => l.replace(/^\+\s*/, '').replace(/Tỗi/gi, 'Tối').trim())
    .filter(Boolean);
  return { dateKey, day, month, staff };
}

function parseDuty(data: Record<string, any[][]>) {
  const keys = Object.keys(data || {});
  const dutyKey =
    keys.find((k) => normalizeVN(k).includes('lich truc moi')) ||
    keys.find((k) => normalizeVN(k).includes('lich truc'));

  let shiftInfo = 'Ca tối: 9:00–13:00 & 18:30–22:00 (Từ T2 - CN)';
  const entries: { week: string; weekRange: string; weekday: string; dateKey: string; staff: string[] }[] = [];
  const weeks: { week: string; weekRange: string; days: { weekday: string; dateKey: string; staff: string[] }[] }[] = [];
  const dayOffs: { week: string; weekday: string; dateKey: string; staff: string[] }[] = [];
  const contacts: { name: string; phone: string }[] = [];

  if (dutyKey && Array.isArray(data[dutyKey])) {
    const rows = data[dutyKey];
    const infoRow = rows.find((r) => String(r?.[0] || '').toLowerCase().includes('ca tối'));
    if (infoRow?.[0]) shiftInfo = String(infoRow[0]).trim();

    const hIdx = rows.findIndex((r) => normalizeVN(String(r?.[0] || '')) === 'tuan');
    if (hIdx >= 0) {
      const headers = rows[hIdx].map((h: any) => String(h || '').trim());
      for (let i = hIdx + 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r || !r[0]) continue;
        const week = String(r[0]).trim();
        const weekRange = String(r[1] || '').trim();
        const days: { weekday: string; dateKey: string; staff: string[] }[] = [];
        for (let col = 2; col < headers.length; col++) {
          const parsed = parseCell(String(r[col] || ''));
          if (parsed) {
            entries.push({ week, weekRange, weekday: headers[col] || '', dateKey: parsed.dateKey, staff: parsed.staff });
            days.push({ weekday: headers[col] || '', dateKey: parsed.dateKey, staff: parsed.staff });
          }
        }
        if (days.length) weeks.push({ week, weekRange, days });
      }
    }
  }

  const offKey = keys.find((k) => normalizeVN(k).includes('nghi'));
  if (offKey && Array.isArray(data[offKey])) {
    const rows = data[offKey];
    const hIdx = rows.findIndex((r) => normalizeVN(String(r?.[0] || '')) === 'tuan');
    if (hIdx >= 0) {
      const headers = rows[hIdx].map((h: any) => String(h || '').trim());
      for (let i = hIdx + 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r || !r[0]) continue;
        const week = String(r[0]).trim();
        for (let col = 1; col < headers.length; col++) {
          const parsed = parseCell(String(r[col] || ''));
          if (parsed && parsed.staff.length) {
            dayOffs.push({ week, weekday: headers[col] || '', dateKey: parsed.dateKey, staff: parsed.staff });
          }
        }
      }
    }
  }

  const contactKey = keys.find((k) => normalizeVN(k).includes('lien he'));
  if (contactKey && Array.isArray(data[contactKey])) {
    const rows = data[contactKey];
    for (let i = 1; i < rows.length; i++) {
      const name = String(rows[i]?.[0] || '').trim();
      const phone = String(rows[i]?.[1] || '').trim();
      if (name && phone) contacts.push({ name, phone });
    }
  }

  return { shiftInfo, entries, weeks, dayOffs, contacts };
}

async function replyTelegram(token: string, chatId: string | number, text: string, replyTo?: number) {
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      reply_to_message_id: replyTo,
    }),
  }).catch(console.error);
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(200).json({ ok: true, message: 'Telegram Duty Search Webhook is running' });
  }

  try {
    const token = String(req.query?.token || process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const sheetId = String(req.query?.sheetId || DEFAULT_DUTY_SHEET_ID).trim();
    const gasUrl = String(req.query?.gasUrl || DEFAULT_GAS_URL).trim();

    const message = req.body?.message;
    if (!token || !message?.text || !message?.chat?.id) {
      return res.status(200).json({ ok: true });
    }

    const chatId = message.chat.id;
    const msgId = message.message_id;
    const rawText = String(message.text).trim();

    // Only react to slash commands
    if (!rawText.startsWith('/')) {
      return res.status(200).json({ ok: true });
    }

    const parts = rawText.split(/\s+/);
    const cmd = parts[0].split('@')[0].toLowerCase();
    const arg = parts.slice(1).join(' ').trim();

    const supported = ['/homnay', '/truc', '/ngaymai', '/tuan', '/tim', '/search', '/sdt', '/lienhe', '/nghi', '/help', '/start'];
    if (!supported.includes(cmd)) {
      return res.status(200).json({ ok: true });
    }

    if (cmd === '/help' || cmd === '/start') {
      const help =
        `🤖 <b>BOT TRA CỨU LỊCH TRỰC TEAM SUPPORT</b>\n\n` +
        `Các lệnh hỗ trợ trong nhóm:\n` +
        `• <code>/homnay</code> hoặc <code>/truc</code> — Xem ai trực & ai nghỉ hôm nay\n` +
        `• <code>/ngaymai</code> — Xem lịch trực ngày mai\n` +
        `• <code>/tuan</code> — Xem toàn bộ lịch trực tuần này\n` +
        `• <code>/tim [tên hoặc ngày]</code> — VD: <code>/tim Thiện</code> hoặc <code>/tim 02/12</code>\n` +
        `• <code>/sdt [tên]</code> — Tra cứu SĐT đồng nghiệp\n` +
        `• <code>/nghi</code> — Xem lịch nghỉ luân phiên tuần này`;
      await replyTelegram(token, chatId, help, msgId);
      return res.status(200).json({ ok: true });
    }

    // Fetch live Google Sheet
    const sheetRes = await fetch(`${gasUrl}?id=${encodeURIComponent(sheetId)}`);
    const sheetJson = await sheetRes.json();
    if (!sheetJson.success || !sheetJson.data) {
      await replyTelegram(token, chatId, '⚠️ Không tải được dữ liệu từ Google Sheet lịch trực. Vui lòng thử lại sau!', msgId);
      return res.status(200).json({ ok: true });
    }

    const parsed = parseDuty(sheetJson.data);
    const nowVN = new Date(Date.now() + 7 * 3600000);
    const ddmm = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const todayKey = ddmm(nowVN);
    const tomorrowKey = ddmm(new Date(nowVN.getTime() + 86400000));

    const findPhones = (staff: string[]) => {
      const joined = normalizeVN(staff.join(' '));
      return parsed.contacts.filter((c) => joined.includes(normalizeVN(c.name)));
    };

    if (cmd === '/homnay' || cmd === '/truc') {
      const e = parsed.entries.find((x) => x.dateKey === todayKey);
      const o = parsed.dayOffs.find((x) => x.dateKey === todayKey);
      const phones = e ? findPhones(e.staff) : [];
      const lines = [
        `🔥 <b>LỊCH TRỰC HÔM NAY (${e?.weekday || ''} ${todayKey})</b>`,
        `⏰ ${parsed.shiftInfo}`,
        ``,
        e && e.staff.length ? e.staff.map((s) => `• <b>${s}</b>`).join('\n') : '• Chưa có dữ liệu trực hôm nay',
      ];
      if (phones.length) lines.push(`📞 ${phones.map((p) => `${p.name}: ${p.phone}`).join(' · ')}`);
      if (o && o.staff.length) lines.push(`\n🌴 <b>Nghỉ luân phiên:</b> ${o.staff.join(', ')}`);
      await replyTelegram(token, chatId, lines.join('\n'), msgId);
      return res.status(200).json({ ok: true });
    }

    if (cmd === '/ngaymai') {
      const e = parsed.entries.find((x) => x.dateKey === tomorrowKey);
      const o = parsed.dayOffs.find((x) => x.dateKey === tomorrowKey);
      const phones = e ? findPhones(e.staff) : [];
      const lines = [
        `📅 <b>LỊCH TRỰC NGÀY MAI (${e?.weekday || ''} ${tomorrowKey})</b>`,
        e && e.staff.length ? e.staff.map((s) => `• <b>${s}</b>`).join('\n') : '• Chưa có dữ liệu trực ngày mai',
      ];
      if (phones.length) lines.push(`📞 ${phones.map((p) => `${p.name}: ${p.phone}`).join(' · ')}`);
      if (o && o.staff.length) lines.push(`\n🌴 <b>Nghỉ ngày mai:</b> ${o.staff.join(', ')}`);
      await replyTelegram(token, chatId, lines.join('\n'), msgId);
      return res.status(200).json({ ok: true });
    }

    if (cmd === '/tuan') {
      const w = parsed.weeks.find((wk) => wk.days.some((d) => d.dateKey === todayKey));
      if (!w) {
        await replyTelegram(token, chatId, `⚠️ Không tìm thấy lịch tuần hiện tại (${todayKey}).`, msgId);
        return res.status(200).json({ ok: true });
      }
      const lines = [
        `📆 <b>LỊCH TRỰC ${w.week.toUpperCase()} (${w.weekRange})</b>`,
        `⏰ ${parsed.shiftInfo}`,
        ``,
        ...w.days.map((d) => {
          const mark = d.dateKey === todayKey ? ' 🔥' : '';
          return `• <b>${d.weekday} (${d.dateKey})${mark}:</b> ${d.staff.join(' + ') || '—'}`;
        }),
      ];
      await replyTelegram(token, chatId, lines.join('\n'), msgId);
      return res.status(200).json({ ok: true });
    }

    if (cmd === '/nghi') {
      const curWeek = parsed.entries.find((e) => e.dateKey === todayKey)?.week;
      const offs = curWeek ? parsed.dayOffs.filter((o) => o.week === curWeek) : parsed.dayOffs.slice(-6);
      const lines = [
        `🌴 <b>LỊCH NGHỈ LUÂN PHIÊN ${curWeek ? `(${curWeek})` : ''}</b>`,
        ``,
        ...(offs.length
          ? offs.map((o) => `• <b>${o.weekday} (${o.dateKey}):</b> ${o.staff.join(', ')}`)
          : ['• Không có dữ liệu lịch nghỉ tuần này.']),
      ];
      await replyTelegram(token, chatId, lines.join('\n'), msgId);
      return res.status(200).json({ ok: true });
    }

    if (cmd === '/sdt' || cmd === '/lienhe') {
      const q = normalizeVN(arg);
      const list = q
        ? parsed.contacts.filter((c) => normalizeVN(c.name).includes(q) || c.phone.includes(q))
        : parsed.contacts;
      const lines = [
        `📞 <b>DANH BẠ TEAM SUPPORT</b>`,
        ``,
        ...(list.length ? list.map((c) => `• <b>${c.name}:</b> <code>${c.phone}</code>`) : [`Không tìm thấy liên hệ khớp "${arg}".`]),
      ];
      await replyTelegram(token, chatId, lines.join('\n'), msgId);
      return res.status(200).json({ ok: true });
    }

    if (cmd === '/tim' || cmd === '/search') {
      if (!arg) {
        await replyTelegram(token, chatId, '🔍 Vui lòng nhập tên hoặc ngày cần tìm. Ví dụ: <code>/tim Thiện</code> hoặc <code>/tim 02/12</code>', msgId);
        return res.status(200).json({ ok: true });
      }
      const q = normalizeVN(arg);
      const shifts = parsed.entries.filter(
        (e) => normalizeVN(e.dateKey).includes(q) || e.staff.some((s) => normalizeVN(s).includes(q)),
      );
      const offs = parsed.dayOffs.filter(
        (o) => normalizeVN(o.dateKey).includes(q) || o.staff.some((s) => normalizeVN(s).includes(q)),
      );
      const contacts = parsed.contacts.filter((c) => normalizeVN(c.name).includes(q) || c.phone.includes(q));

      const lines = [`🔍 <b>KẾT QUẢ TÌM KIẾM: "${arg}"</b>`];
      if (contacts.length) {
        lines.push(`📞 SĐT: ${contacts.map((c) => `${c.name} (<code>${c.phone}</code>)`).join(' · ')}`);
      }
      if (shifts.length) {
        lines.push(`\n📅 <b>Ca trực (${shifts.length} ca — hiển thị gần nhất):</b>`);
        shifts.slice(-8).forEach((s) => {
          lines.push(`• <b>${s.weekday} ${s.dateKey}</b> (${s.week}): ${s.staff.join(' + ')}`);
        });
      }
      if (offs.length) {
        lines.push(`\n🌴 <b>Lịch nghỉ gần nhất:</b>`);
        offs.slice(-5).forEach((o) => {
          lines.push(`• ${o.weekday} ${o.dateKey}: ${o.staff.join(', ')}`);
        });
      }
      if (!contacts.length && !shifts.length && !offs.length) {
        lines.push(`\nKhông tìm thấy thông tin nào khớp với "${arg}".`);
      }
      await replyTelegram(token, chatId, lines.join('\n'), msgId);
      return res.status(200).json({ ok: true });
    }

    return res.status(200).json({ ok: true });
  } catch (err: any) {
    console.error('Telegram webhook error:', err);
    return res.status(200).json({ ok: false, error: err?.message });
  }
}
