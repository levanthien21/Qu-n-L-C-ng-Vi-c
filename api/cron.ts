import { createClient } from '@supabase/supabase-js';

export default async function handler(_req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  try {
    const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://nccbtvknetlnnakpsnvr.supabase.co';
    const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ipeOUgEM0W09kvBmcKFQ_Q_4_3W-bCH';

    if (!supabaseUrl || !supabaseKey) {
      return res.status(500).json({ error: 'Missing Supabase credentials' });
    }

    const supabase = createClient(supabaseUrl, supabaseKey);

    const { data: rows, error } = await supabase.from('app_data').select('*');

    if (error || !rows) {
      return res.status(500).json({ error: 'Failed to fetch data' });
    }

    let globalHasUpdates = false;
    const updatePromises: Promise<any>[] = [];

    const now = Date.now();
    const vnDateObj = new Date(now + 7 * 3600000);
    const vnYear = vnDateObj.getUTCFullYear();
    const vnMonth = vnDateObj.getUTCMonth() + 1;
    const vnDay = vnDateObj.getUTCDate();
    const vnHour = vnDateObj.getUTCHours();
    const vnMin = vnDateObj.getUTCMinutes();
    const vnDayOfWeek = vnDateObj.getUTCDay(); // 0=Sun, 6=Sat

    const currentDateStr = `${vnYear}-${String(vnMonth).padStart(2, '0')}-${String(vnDay).padStart(2, '0')}`;
    const currentMonthStr = `${vnYear}-${String(vnMonth).padStart(2, '0')}`;
    const tomorrowObj = new Date(now + 7 * 3600000 + 86400000);
    const tomorrowDateStr = `${tomorrowObj.getUTCFullYear()}-${String(tomorrowObj.getUTCMonth() + 1).padStart(2, '0')}-${String(tomorrowObj.getUTCDate()).padStart(2, '0')}`;
    const isLastDayOfMonth = tomorrowObj.getUTCDate() === 1;

    for (const tenantRow of rows) {
      const appData = tenantRow.data as any;
      if (!appData) continue;
      const tenantId = tenantRow.id;
      const settings = appData.settings || {};
      const customers = appData.customers || [];

      const token = settings.telegramToken;
      const chatId = settings.telegramChatId;

      if (!token || !chatId) {
        // Still allow duty group notification if configured separately
        if (!settings.dutyTelegramChatId || !(settings.dutyTelegramToken || token)) {
          continue;
        }
      }

      let hasUpdates = false;

      // --- 0. DAILY TEAM DUTY SCHEDULE NOTIFICATION (08:00 AM & 18:00 PM VN) ---
      const dutyToken = settings.dutyTelegramToken || token;
      const dutyChatId = settings.dutyTelegramChatId;
      if (dutyToken && dutyChatId && settings.dutyAutoNotify !== false) {
        const shouldMorning = vnHour === 8 && vnMin < 30 && settings.lastDutyMorningNotify !== currentDateStr;
        const shouldEvening = vnHour === 18 && vnMin < 25 && settings.lastDutyEveningNotify !== currentDateStr;
        if (shouldMorning || shouldEvening) {
          const dutyUrl =
            settings.dutySheetUrl ||
            'https://docs.google.com/spreadsheets/d/1PRvzKQO3BLEkF6zJCwdRbnbOoWUW-P8da11Bo1sjwxE/edit?usp=sharing';
          const gasUrl =
            settings.googleScriptUrl ||
            'https://script.google.com/macros/s/AKfycbx7jw3ZTcMh0t6ROz4wL6kYsVnvBzj_RPxZZh9HAhMGfACUcFL3ZXrxjv0AME17O6I/exec';
          const mId = dutyUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
          if (mId) {
            try {
              const dRes = await fetch(`${gasUrl}?id=${mId[1]}`);
              const dJson = await dRes.json();
              if (dJson.success && dJson.data) {
                const todayDDMM = `${String(vnDay).padStart(2, '0')}/${String(vnMonth).padStart(2, '0')}`;
                const tmrDDMM = `${String(tomorrowObj.getUTCDate()).padStart(2, '0')}/${String(tomorrowObj.getUTCMonth() + 1).padStart(2, '0')}`;
                const msg = buildDutyCronMsg(dJson.data, todayDDMM, tmrDDMM, shouldEvening ? 'evening' : 'morning');
                if (msg) {
                  await sendTelegram(dutyToken, dutyChatId, msg);
                  if (shouldMorning) settings.lastDutyMorningNotify = currentDateStr;
                  if (shouldEvening) settings.lastDutyEveningNotify = currentDateStr;
                  hasUpdates = true;
                }
              }
            } catch (e) {
              console.error('Duty cron error:', e);
            }
          }
        }
      }

      if (!token || !chatId) {
        if (hasUpdates) {
          globalHasUpdates = true;
          appData.settings = settings;
          updatePromises.push(Promise.resolve(supabase.from('app_data').upsert({ id: tenantId, data: appData })));
        }
        continue;
      }

      // Helper to classify active vs done
      const isCustomerDone = (c: any): boolean => {
        if (c.manualStatus === 'completed' || c.manualStatus === 'DV – Done') return true;
        const milestones = parseMilestones(c.sheetData);
        const getSt = (kw: string) => {
          const m = milestones.find((x: any) => x.name.toLowerCase().includes(kw));
          return m ? String(m.status || '').toLowerCase() : '';
        };
        const doneCheck = (s: string) => s.includes('hoàn thành') || s.includes('xong');
        return doneCheck(getSt('nghiệm thu')) || doneCheck(getSt('buổi 3'));
      };

      // --- 1. TIMELINE REMINDER (ONCE A DAY) ---
      if (settings.lastTimelineReminder !== currentDateStr) {
        const reportLines: string[] = [];
        for (const c of customers) {
          if (!c.sheetData) continue;
          const milestones = parseMilestones(c.sheetData);
          for (const m of milestones) {
            const mIsDone = (m.status || '').toLowerCase().includes('hoàn thành');
            if (mIsDone) continue;

            if (m.start === currentDateStr || m.end === currentDateStr) {
              reportLines.push(`🔸 <b>${c.name}</b>: ${m.name} (Hôm nay)`);
            } else if (m.start === tomorrowDateStr || m.end === tomorrowDateStr) {
              reportLines.push(`🔹 <b>${c.name}</b>: ${m.name} (Ngày mai)`);
            }
          }
        }
        if (reportLines.length > 0) {
          const msg = `📅 <b>BÁO CÁO LỘ TRÌNH TRIỂN KHAI</b>\n\n` + reportLines.join('\n');
          await sendTelegram(token, chatId, msg);
        }

        settings.lastTimelineReminder = currentDateStr;
        hasUpdates = true;
      }

      // --- 2. AUTOMATED REPORTS (09:00, 17:30, SATURDAY, END OF MONTH) ---
      if (settings.telegramNotifyReports !== false) {
        const activeCustomers = customers.filter((c: any) => !isCustomerDone(c));
        const doneCustomers = customers.filter((c: any) => isCustomerDone(c));
        const todayPlans = settings.dailyPlans?.[currentDateStr] || [];
        const todayMeetings = customers.flatMap((c: any) =>
          (c.meetingNotes || [])
            .filter((m: any) => !m.done && String(m.date || '').startsWith(currentDateStr))
            .map((m: any) => `${String(m.date).slice(11, 16)} · ${c.name} (${m.note})`),
        );

        // 09:00 Morning Report
        if (vnHour === 9 && vnMin < 25 && settings.lastMorningReport !== currentDateStr) {
          const planTxt = todayPlans.length
            ? todayPlans.map((p: any, i: number) => `${i + 1}. ${p.text}`).join('\n')
            : '- Chưa nhập kế hoạch ngày trên web';
          const mtgTxt = todayMeetings.length ? todayMeetings.map((x: string) => `• ${x}`).join('\n') : '- Không có lịch họp hôm nay';
          const msg =
            `☀️ <b>NHẮC BÁO CÁO SÁNG 09:00 (${vnDay}/${vnMonth})</b>\n\n` +
            `📌 <b>Khách đang triển khai:</b> ${activeCustomers.length} | <b>Đã xong:</b> ${doneCustomers.length}\n\n` +
            `<b>Kế hoạch hôm nay:</b>\n${planTxt}\n\n` +
            `<b>Lịch họp hôm nay:</b>\n${mtgTxt}\n\n` +
            `👉 Vào mục <b>Báo cáo tự động</b> trên web để copy gửi nhóm ngay!`;
          await sendTelegram(token, chatId, msg);
          settings.lastMorningReport = currentDateStr;
          hasUpdates = true;
        }

        // 17:30 Evening Report
        if (((vnHour === 17 && vnMin >= 30) || (vnHour === 18 && vnMin < 15)) && settings.lastEveningReport !== currentDateStr) {
          const donePlans = todayPlans.filter((p: any) => p.done);
          const pendingPlans = todayPlans.filter((p: any) => !p.done);
          const msg =
            `🌆 <b>NHẮC BÁO CÁO CUỐI NGÀY 17:30 (${vnDay}/${vnMonth})</b>\n\n` +
            `✅ <b>Công việc hoàn thành:</b> ${donePlans.length}/${todayPlans.length}\n` +
            (donePlans.length ? donePlans.map((p: any) => `• ${p.text}`).join('\n') + '\n' : '') +
            (pendingPlans.length ? `\n⏳ <b>Chưa xong:</b>\n` + pendingPlans.map((p: any) => `• ${p.text}`).join('\n') + '\n' : '') +
            `\n📌 <b>Khách đang triển khai:</b> ${activeCustomers.length} | <b>Đã xong:</b> ${doneCustomers.length}\n` +
            `👉 Mở tab <b>Báo cáo tự động</b> để hoàn thiện & gửi báo cáo cuối ngày!`;
          await sendTelegram(token, chatId, msg);
          settings.lastEveningReport = currentDateStr;
          hasUpdates = true;
        }

        // Saturday Weekly Report (17:00)
        if (vnDayOfWeek === 6 && vnHour === 17 && vnMin < 30 && settings.lastWeeklyReport !== currentDateStr) {
          const msg =
            `📅 <b>NHẮC BÁO CÁO TUẦN (THỨ 7 - ${vnDay}/${vnMonth})</b>\n\n` +
            `• Đang triển khai: <b>${activeCustomers.length}</b> khách\n` +
            `• Đã hoàn thành (DV – Done): <b>${doneCustomers.length}</b> khách\n\n` +
            `👉 Vào mục <b>Báo cáo tự động → Báo cáo Tuần</b> để tổng hợp & gửi ngay!`;
          await sendTelegram(token, chatId, msg);
          settings.lastWeeklyReport = currentDateStr;
          hasUpdates = true;
        }

        // End of Month Report (17:00 on last day of month)
        if (isLastDayOfMonth && vnHour === 17 && vnMin < 30 && settings.lastMonthlyReport !== currentDateStr) {
          const msg =
            `📊 <b>NHẮC BÁO CÁO CUỐI THÁNG (${currentMonthStr})</b>\n\n` +
            `Hôm nay là ngày cuối tháng! Tổng số khách đang quản lý: <b>${customers.length}</b> (${activeCustomers.length} đang chạy, ${doneCustomers.length} đã hoàn thành).\n` +
            `👉 Vào mục <b>Báo cáo tự động → Báo cáo Tháng</b> để xuất báo cáo tháng nhé!`;
          await sendTelegram(token, chatId, msg);
          settings.lastMonthlyReport = currentDateStr;
          hasUpdates = true;
        }
      }

      // --- 3. PERIODIC CUSTOMER CARE REMINDERS (EARLY & MID MONTH) ---
      if (settings.telegramNotifyCare !== false && vnHour === 9 && vnMin < 30 && settings.lastCareReminder !== currentDateStr) {
        if (vnDay === 1 || vnDay === 3) {
          // Early month: active + done
          const pending = customers.filter((c: any) => !c.careCycles?.[currentMonthStr]?.early?.done);
          if (pending.length > 0) {
            const msg =
              `💌 <b>NHẮC LỊCH CHĂM SÓC ĐẦU THÁNG (${currentMonthStr})</b>\n` +
              `Giai đoạn đầu tháng: Nhắn chăm sóc khách đang triển khai & đã hoàn thành.\n\n` +
              `<b>Còn ${pending.length} khách chưa nhắn:</b>\n` +
              pending.slice(0, 15).map((c: any, i: number) => `${i + 1}. ${c.name}`).join('\n') +
              (pending.length > 15 ? `\n...và ${pending.length - 15} khách khác` : '') +
              `\n\n👉 Vào mục <b>Chăm sóc KH</b> trên web để tick & dùng AI soạn tin nhắn!`;
            await sendTelegram(token, chatId, msg);
          }
          settings.lastCareReminder = currentDateStr;
          hasUpdates = true;
        } else if (vnDay === 15 || vnDay === 17) {
          // Mid month: old completed customers (DV - Done)
          const doneCustomers = customers.filter((c: any) => isCustomerDone(c));
          const pending = doneCustomers.filter((c: any) => !c.careCycles?.[currentMonthStr]?.mid?.done);
          if (pending.length > 0) {
            const msg =
              `💌 <b>NHẮC LỊCH HỎI THĂM GIỮA THÁNG (${currentMonthStr})</b>\n` +
              `Giai đoạn giữa tháng: Nhắn hỏi thăm các khách cũ đã hoàn thành (DV – Done).\n\n` +
              `<b>Còn ${pending.length} khách cũ chưa hỏi thăm:</b>\n` +
              pending.slice(0, 15).map((c: any, i: number) => `${i + 1}. ${c.name}`).join('\n') +
              (pending.length > 15 ? `\n...và ${pending.length - 15} khách khác` : '') +
              `\n\n👉 Vào mục <b>Chăm sóc KH → Đợt Giữa tháng</b> để tick & soạn tin nhắn nhanh!`;
            await sendTelegram(token, chatId, msg);
          }
          settings.lastCareReminder = currentDateStr;
          hasUpdates = true;
        }
      }

      // --- 4. MEETING REMINDERS (EVERY MINUTE) ---
      for (const c of customers) {
        if (!c.meetingNotes) continue;
        const newNotes = [];
        for (const m of c.meetingNotes) {
          if (m.done) {
            newNotes.push(m);
            continue;
          }
          const mTime = new Date(m.date + '+07:00').getTime();
          const diffMins = (mTime - now) / 60000;
          let shouldUpdate = false;
          const timeStr = new Date(m.date + '+07:00').toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

          if (diffMins > 0 && diffMins <= 30 && !m.notified) {
            await sendTelegram(
              token,
              chatId,
              `⏰ [NHẮC LỊCH 30 PHÚT] Sắp tới lịch hẹn với khách hàng <b>${c.name}</b>\n- Thời gian: ${timeStr}\n- Ghi chú: ${m.note || 'Không có'}`,
            );
            m.notified = true;
            shouldUpdate = true;
          }

          if (diffMins <= 0 && diffMins > -10 && !m.notified0) {
            await sendTelegram(
              token,
              chatId,
              `🔴 [ĐÃ TỚI GIỜ HẸN] Khách hàng <b>${c.name}</b> đã đến giờ họp rồi nhé!\n- Thời gian: ${timeStr}`,
            );
            m.notified0 = true;
            shouldUpdate = true;
          }

          if (diffMins > 0 && diffMins <= 10 && !m.notified10) {
            await sendTelegram(
              token,
              chatId,
              `🔥 [NHẮC LỊCH 10 PHÚT] Khách hàng <b>${c.name}</b> đã sắp đến giờ họp!\n- Thời gian: ${timeStr}`,
            );
            m.notified10 = true;
            shouldUpdate = true;
          }

          if (shouldUpdate) hasUpdates = true;
          newNotes.push(m);
        }
        c.meetingNotes = newNotes;
      }

      if (hasUpdates) {
        globalHasUpdates = true;
        appData.settings = settings;
        updatePromises.push(Promise.resolve(supabase.from('app_data').upsert({ id: tenantId, data: appData })));
      }
    }

    await Promise.all(updatePromises);
    return res.status(200).json({ success: true, updated: globalHasUpdates });
  } catch (err: any) {
    console.error(err);
    return res.status(500).json({ error: err.message });
  }
}

async function sendTelegram(token: string, chatId: string, message: string) {
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text: message, parse_mode: 'HTML' }),
  }).catch(console.error);
}

function parseMilestones(data: any): any[] {
  const milestones: any[] = [];
  if (!data || Object.keys(data).length === 0) return milestones;

  const formatDate = (rawDate: any): string => {
    if (!rawDate) return '';
    if (typeof rawDate === 'string') {
      if (rawDate.match(/^\d{4}-\d{2}-\d{2}T/)) {
        const d = new Date(rawDate);
        if (!isNaN(d.getTime())) {
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        }
      }
      if (rawDate.match(/^\d{4}-\d{2}-\d{2}/)) {
        return rawDate.substring(0, 10);
      }
      if (rawDate.includes('/')) {
        const parts = rawDate.split('/');
        if (parts.length === 3) return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
      }
    }
    return String(rawDate);
  };

  const timelineKey = Object.keys(data).find((k) => k.trim().toLowerCase().includes('timeline'));
  const timeline = timelineKey ? data[timelineKey] : undefined;
  if (timeline && timeline.length > 0) {
    const mIdx = timeline.findIndex((r: any[]) => {
      const c0 = String(r[0] || '').trim().toLowerCase();
      const c1 = String(r[1] || '').trim().toLowerCase();
      return (c0 === 'giai đoạn' || c0 === 'giai doan') && c1.includes('bắt đầu');
    });
    if (mIdx >= 0) {
      for (let i = mIdx + 1; i < mIdx + 15; i++) {
        if (!timeline[i] || !timeline[i][0] || String(timeline[i][0]).trim() === '') break;
        const mName = String(timeline[i][0]).trim();
        const mStart = formatDate(timeline[i][1]);
        const mEnd = formatDate(timeline[i][2]);
        const mStatus = String(timeline[i][4] || '').trim();
        if (mName) milestones.push({ name: mName, start: mStart, end: mEnd, status: mStatus });
      }
    }
  }
  return milestones;
}

function buildDutyCronMsg(data: Record<string, any[][]>, todayDDMM: string, tmrDDMM: string, mode: 'morning' | 'evening'): string | null {
  const norm = (s: string) =>
    String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
  const keys = Object.keys(data || {});
  const dutyKey = keys.find((k) => norm(k).includes('lich truc moi')) || keys.find((k) => norm(k).includes('lich truc'));
  if (!dutyKey || !Array.isArray(data[dutyKey])) return null;

  const parseCell = (raw: string) => {
    const lines = String(raw || '').trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return null;
    const m = lines[0].match(/^(\d{1,2})\/(\d{1,2})/);
    if (!m) return null;
    const dk = `${String(Number(m[1])).padStart(2, '0')}/${String(Number(m[2])).padStart(2, '0')}`;
    const staff = lines.slice(1).map((l) => l.replace(/^\+\s*/, '').replace(/Tỗi/gi, 'Tối').trim()).filter(Boolean);
    return { dk, staff };
  };

  let todayStaff: string[] = [];
  let tmrStaff: string[] = [];
  const rows = data[dutyKey];
  const hIdx = rows.findIndex((r) => norm(String(r?.[0] || '')) === 'tuan');
  if (hIdx >= 0) {
    for (let i = hIdx + 1; i < rows.length; i++) {
      for (let col = 2; col < (rows[i]?.length || 0); col++) {
        const p = parseCell(String(rows[i][col] || ''));
        if (!p) continue;
        if (p.dk === todayDDMM) todayStaff = p.staff;
        if (p.dk === tmrDDMM) tmrStaff = p.staff;
      }
    }
  }

  let todayOff: string[] = [];
  const offKey = keys.find((k) => norm(k).includes('nghi'));
  if (offKey && Array.isArray(data[offKey])) {
    for (const r of data[offKey]) {
      for (let col = 1; col < (r?.length || 0); col++) {
        const p = parseCell(String(r[col] || ''));
        if (p && p.dk === todayDDMM) todayOff = p.staff;
      }
    }
  }

  const contacts: { name: string; phone: string }[] = [];
  const cKey = keys.find((k) => norm(k).includes('lien he'));
  if (cKey && Array.isArray(data[cKey])) {
    for (let i = 1; i < data[cKey].length; i++) {
      const name = String(data[cKey][i]?.[0] || '').trim();
      const phone = String(data[cKey][i]?.[1] || '').trim();
      if (name && phone) contacts.push({ name, phone });
    }
  }
  const joined = norm(todayStaff.join(' '));
  const todayPhones = contacts.filter((c) => joined.includes(norm(c.name)));

  if (mode === 'evening') {
    return (
      `🔔 <b>NHẮC CA TRỰC TỐI HÔM NAY (${todayDDMM} · 18:30–22:00)</b>\n\n` +
      `🔥 <b>Nhân sự trực tối nay:</b>\n` +
      (todayStaff.length ? todayStaff.map((s) => `• <b>${s}</b>`).join('\n') : '• (Chưa có dữ liệu)') +
      (todayPhones.length ? `\n📞 Liên hệ: ${todayPhones.map((p) => `${p.name} (${p.phone})`).join(' · ')}` : '') +
      `\n\nChúc anh/chị ca trực suôn sẻ!`
    );
  }

  return (
    `📢 <b>THÔNG BÁO LỊCH TRỰC HÔM NAY (${todayDDMM})</b>\n` +
    `⏰ Ca tối: 9:00–13:00 & 18:30–22:00\n\n` +
    `🔥 <b>TRỰC HÔM NAY (${todayDDMM}):</b>\n` +
    (todayStaff.length ? todayStaff.map((s) => `• <b>${s}</b>`).join('\n') : '• (Chưa có dữ liệu)') +
    (todayPhones.length ? `\n📞 Liên hệ: ${todayPhones.map((p) => `${p.name} (${p.phone})`).join(' · ')}` : '') +
    (todayOff.length ? `\n\n🌴 <b>Nghỉ luân phiên hôm nay:</b> ${todayOff.join(', ')}` : '') +
    `\n\n📅 <b>Trực ngày mai (${tmrDDMM}):</b> ${tmrStaff.length ? tmrStaff.join(' + ') : 'Chưa có dữ liệu'}\n\n` +
    `💡 Gõ <code>/homnay</code>, <code>/tuan</code>, <code>/tim [tên/ngày]</code>, <code>/sdt</code> để tra cứu nhanh!`
  );
}
