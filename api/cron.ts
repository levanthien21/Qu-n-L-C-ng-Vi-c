import { createClient } from '@supabase/supabase-js';

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  const forceBriefing = req?.query?.briefing === '1';
  const forceSync = req?.query?.sync === '1' || forceBriefing;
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

      // --- 0. DAILY TEAM DUTY SCHEDULE NOTIFICATION (customizable HH:mm VN) ---
      const dutyToken = settings.dutyTelegramToken || token;
      const dutyChatId = settings.dutyTelegramChatId;
      if (dutyToken && dutyChatId && settings.dutyAutoNotify !== false) {
        const shouldMorning =
          isWithinWindow(vnHour, vnMin, settings.tgDutyMorningTime || '08:00', 25) &&
          settings.lastDutyMorningNotify !== currentDateStr;
        const shouldEvening =
          isWithinWindow(vnHour, vnMin, settings.tgDutyEveningTime || '18:00', 25) &&
          settings.lastDutyEveningNotify !== currentDateStr;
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

      // Helper to classify active vs done & stage
      const getCustomerStage = (c: any): string => {
        if (c.manualStatus === 'completed' || c.manualStatus === 'DV – Done') return 'DV – Done';
        const milestones = parseMilestones(c.sheetData);
        const getSt = (kw: string) => {
          const m = milestones.find((x: any) => x.name.toLowerCase().includes(kw));
          return m ? String(m.status || '').toLowerCase() : '';
        };
        const isDone = (s: string) => s.includes('hoàn thành') || s.includes('xong');
        const isDoing = (s: string) => s.includes('đang thực hiện') || isDone(s);
        if (isDone(getSt('nghiệm thu')) || isDone(getSt('buổi 3'))) return 'DV – Done';
        if (isDoing(getSt('vận hành')) || isDoing(getSt('actual run'))) return 'DV – Actual Run';
        if (isDoing(getSt('setup')) || isDoing(getSt('set ai'))) return 'DV – Test AI';
        if (isDone(getSt('kick-off')) || isDone(getSt('kick off'))) return 'DV – CB Kiến Thức';
        return 'DV-Gets';
      };
      const isCustomerHeld = (c: any): boolean =>
        c.manualStatus === 'paused' || c.manualStatus === 'reserved' || c.manualStatus === 'ticket_closed';
      const isCustomerDone = (c: any): boolean => !isCustomerHeld(c) && getCustomerStage(c) === 'DV – Done';

      // --- 0.5 SERVER-SIDE AUTO-SYNC GOOGLE SHEETS & AUTO-SCHEDULE TIMELINE MEETINGS ---
      const gasUrlForSync =
        settings.googleScriptUrl ||
        'https://script.google.com/macros/s/AKfycbx7jw3ZTcMh0t6ROz4wL6kYsVnvBzj_RPxZZh9HAhMGfACUcFL3ZXrxjv0AME17O6I/exec';
      const lastCronSyncMs = settings.lastCronSheetSync ? new Date(settings.lastCronSheetSync).getTime() : 0;
      const shouldAutoSyncSheets = forceSync || now - lastCronSyncMs > 2 * 3600 * 1000;
      if (shouldAutoSyncSheets && gasUrlForSync) {
        const toSync = customers.filter((c: any) => c.sheetLink && !isCustomerDone(c));
        const BATCH = 5;
        for (let i = 0; i < toSync.length; i += BATCH) {
          const slice = toSync.slice(i, i + BATCH);
          await Promise.all(
            slice.map(async (c: any) => {
              const mId = String(c.sheetLink || '').match(/\/d\/([a-zA-Z0-9-_]+)/);
              if (!mId) return;
              try {
                const sRes = await fetch(`${gasUrlForSync}?id=${mId[1]}`);
                const sJson = await sRes.json();
                if (sJson.success && sJson.data) {
                  const slimmed: Record<string, any> = {};
                  for (const k of Object.keys(sJson.data)) {
                    const lk = k.trim().toLowerCase();
                    if (lk.includes('timeline') || lk.includes('lộ trình') || lk.includes('bàn giao') || lk.includes('hướng dẫn')) {
                      slimmed[k] = sJson.data[k];
                    }
                  }
                  c.sheetData = Object.keys(slimmed).length ? slimmed : undefined;
                  c.lastSheetSync = new Date(now).toISOString();
                  // Tự động tạo/cập nhật lịch hẹn từ Timeline Sheet
                  const autoRes = syncCronMeetingsFromSheet(c.meetingNotes, c.sheetData, currentDateStr);
                  if (autoRes.changed) c.meetingNotes = autoRes.meetings;
                  hasUpdates = true;
                }
              } catch {
                // ignore single sheet failure
              }
            }),
          );
        }
        settings.lastCronSheetSync = new Date(now).toISOString();
        hasUpdates = true;
      }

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
        const activeCustomers = customers.filter((c: any) => !isCustomerDone(c) && !isCustomerHeld(c));
        const heldCustomers = customers.filter((c: any) => isCustomerHeld(c));
        const doneCustomers = customers.filter((c: any) => isCustomerDone(c));
        const todayPlans = settings.dailyPlans?.[currentDateStr] || [];
        const todayMeetings = [
          ...customers.flatMap((c: any) =>
            (c.meetingNotes || [])
              .filter((m: any) => !m.done && String(m.date || '').startsWith(currentDateStr))
              .map((m: any) => `${String(m.date).slice(11, 16)} · ${c.name} (${m.note})`),
          ),
          ...(settings.personalMeetings || [])
            .filter((m: any) => !m.done && String(m.date || '').startsWith(currentDateStr))
            .map((m: any) => `${String(m.date).slice(11, 16)} · [Cá nhân] ${m.title}${m.note ? ` (${m.note})` : ''}`),
        ].sort();

        // Morning Agent Digest (customizable HH:mm VN, default 09:00)
        if (forceBriefing || (isWithinWindow(vnHour, vnMin, settings.tgMorningReportTime || '09:00', 25) && settings.lastMorningReport !== currentDateStr)) {
          const progressLines = activeCustomers.map((c: any, idx: number) => {
            const stage = getCustomerStage(c);
            const sopDone = Math.min(Object.values(c.sopChecklist || {}).filter(Boolean).length, 48);
            const sopPct = Math.round((sopDone / 48) * 100);
            const rem = calcCustomerRemainingDays(c, currentDateStr);
            const remLabel = rem === null ? '' : rem < 0 ? ` · 🔴 TRỄ ${-rem} ngày` : rem <= 5 ? ` · 🟠 Còn ${rem} ngày` : ` · Còn ${rem} ngày`;
            return `${idx + 1}. <b>${c.name}</b>\n   ↳ ${stage} | SOP ${sopPct}% (${sopDone}/48)${remLabel}`;
          });

          const tomorrowMeetings = customers.flatMap((c: any) =>
            (c.meetingNotes || [])
              .filter((m: any) => !m.done && String(m.date || '').startsWith(tomorrowDateStr))
              .map((m: any) => `${String(m.date).slice(11, 16)} · ${c.name} (${m.note})`),
          );

          const mtgTxt = todayMeetings.length ? todayMeetings.map((x: string) => `• ${x}`).join('\n') : '• Không có lịch họp hôm nay';
          const tmrMtgTxt = tomorrowMeetings.length ? `\n\n📅 <b>Lịch họp ngày mai:</b>\n${tomorrowMeetings.map((x: string) => `• ${x}`).join('\n')}` : '';

          const msg =
            `🤖 <b>TRỢ LÝ GIÁM SÁT TIẾN ĐỘ HÀNG NGÀY (${vnDay}/${vnMonth})</b>\n` +
            `📌 Đang triển khai: <b>${activeCustomers.length}</b> | Tạm dừng/Bảo lưu: <b>${heldCustomers.length}</b> | Đã hoàn thành: <b>${doneCustomers.length}</b>\n\n` +
            `<b>📊 TIẾN ĐỘ TỪNG KHÁCH ĐANG CHẠY:</b>\n` +
            (progressLines.length ? progressLines.join('\n') : '• Không có khách đang triển khai') +
            `\n\n⏰ <b>LỊCH HỌP HÔM NAY:</b>\n${mtgTxt}${tmrMtgTxt}\n\n` +
            `<i>Dữ liệu đã được tự động đồng bộ trực tiếp từ Google Sheet.</i>`;

          await sendTelegram(token, chatId, msg);
          if (!forceBriefing) {
            settings.lastMorningReport = currentDateStr;
            hasUpdates = true;
          }
        }

        // Evening Report (customizable HH:mm VN, default 17:30)
        if (isWithinWindow(vnHour, vnMin, settings.tgEveningReportTime || '17:30', 25) && settings.lastEveningReport !== currentDateStr) {
          const donePlans = todayPlans.filter((p: any) => p.done);
          const pendingPlans = todayPlans.filter((p: any) => !p.done);
          const msg =
            `🌆 <b>NHẮC BÁO CÁO CUỐI NGÀY ${settings.tgEveningReportTime || '17:30'} (${vnDay}/${vnMonth})</b>\n\n` +
            `✅ <b>Công việc hoàn thành:</b> ${donePlans.length}/${todayPlans.length}\n` +
            (donePlans.length ? donePlans.map((p: any) => `• ${p.text}`).join('\n') + '\n' : '') +
            (pendingPlans.length ? `\n⏳ <b>Chưa xong:</b>\n` + pendingPlans.map((p: any) => `• ${p.text}`).join('\n') + '\n' : '') +
            `\n📌 <b>Khách đang triển khai:</b> ${activeCustomers.length} | <b>Đã xong:</b> ${doneCustomers.length}\n` +
            `👉 Mở tab <b>Báo cáo tự động</b> để hoàn thiện & gửi báo cáo cuối ngày!`;
          await sendTelegram(token, chatId, msg);
          settings.lastEveningReport = currentDateStr;
          hasUpdates = true;
        }

        // Saturday Weekly Report (customizable HH:mm VN, default 17:00)
        if (vnDayOfWeek === 6 && isWithinWindow(vnHour, vnMin, settings.tgWeeklyReportTime || '17:00', 25) && settings.lastWeeklyReport !== currentDateStr) {
          const msg =
            `📅 <b>NHẮC BÁO CÁO TUẦN (THỨ 7 - ${vnDay}/${vnMonth})</b>\n\n` +
            `• Đang triển khai: <b>${activeCustomers.length}</b> khách\n` +
            `• Đã hoàn thành (DV – Done): <b>${doneCustomers.length}</b> khách\n\n` +
            `👉 Vào mục <b>Báo cáo tự động → Báo cáo Tuần</b> để tổng hợp & gửi ngay!`;
          await sendTelegram(token, chatId, msg);
          settings.lastWeeklyReport = currentDateStr;
          hasUpdates = true;
        }

        // End of Month Report (customizable HH:mm VN, default 17:00)
        if (isLastDayOfMonth && isWithinWindow(vnHour, vnMin, settings.tgWeeklyReportTime || '17:00', 25) && settings.lastMonthlyReport !== currentDateStr) {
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
      if (settings.telegramNotifyCare !== false && isWithinWindow(vnHour, vnMin, settings.tgCareReminderTime || '09:00', 25) && settings.lastCareReminder !== currentDateStr) {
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

      // --- 4. MEETING REMINDERS (CUSTOMIZABLE ADVANCE MINUTES) ---
      const firstRemindMins = Number(settings.tgMeetingRemindFirst) || 30;
      const secondRemindMins = Number(settings.tgMeetingRemindSecond) || 10;
      if (settings.telegramNotifyMeetings !== false) for (const c of customers) {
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

          if (diffMins > 0 && diffMins <= firstRemindMins && !m.notified) {
            await sendTelegram(
              token,
              chatId,
              `⏰ [NHẮC LỊCH ${firstRemindMins} PHÚT] Sắp tới lịch hẹn với khách hàng <b>${c.name}</b>\n- Thời gian: ${timeStr}\n- Ghi chú: ${m.note || 'Không có'}`,
            );
            m.notified = true;
            shouldUpdate = true;
          }

          if (diffMins <= 2 && diffMins > -15 && !m.notified0) {
            await sendTelegram(
              token,
              chatId,
              `🔴 [ĐÃ TỚI GIỜ HẸN] Khách hàng <b>${c.name}</b> đã đến giờ họp rồi nhé!\n- Thời gian: ${timeStr}`,
            );
            m.notified0 = true;
            shouldUpdate = true;
          }

          if (diffMins > 0 && diffMins <= secondRemindMins && !m.notified10) {
            await sendTelegram(
              token,
              chatId,
              `🔥 [NHẮC LỊCH ${secondRemindMins} PHÚT] Khách hàng <b>${c.name}</b> đã sắp đến giờ họp!\n- Thời gian: ${timeStr}`,
            );
            m.notified10 = true;
            shouldUpdate = true;
          }

          if (shouldUpdate) hasUpdates = true;
          newNotes.push(m);
        }
        c.meetingNotes = newNotes;
      }

      // --- 4.5 PERSONAL MEETING REMINDERS ---
      if (settings.telegramNotifyMeetings !== false && Array.isArray(settings.personalMeetings)) {
        for (const m of settings.personalMeetings) {
          if (m.done) continue;
          const mTime = new Date(m.date + '+07:00').getTime();
          const diffMins = (mTime - now) / 60000;
          const timeStr = new Date(m.date + '+07:00').toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
          if (diffMins > 0 && diffMins <= firstRemindMins && !m.notified) {
            await sendTelegram(
              token,
              chatId,
              `🟣 [NHẮC LỊCH CÁ NHÂN ${firstRemindMins} PHÚT] <b>${m.title}</b>\n- Thời gian: ${timeStr}\n- Ghi chú: ${m.note || 'Không có'}`,
            );
            m.notified = true;
            hasUpdates = true;
          }
          if (diffMins > 0 && diffMins <= secondRemindMins && !m.notified10) {
            await sendTelegram(
              token,
              chatId,
              `🔥 [LỊCH CÁ NHÂN ${secondRemindMins} PHÚT] Sắp đến giờ: <b>${m.title}</b>\n- Thời gian: ${timeStr}`,
            );
            m.notified10 = true;
            hasUpdates = true;
          }
          if (diffMins <= 2 && diffMins > -15 && !m.notified0) {
            await sendTelegram(
              token,
              chatId,
              `🔴 [ĐÃ TỚI GIỜ LỊCH CÁ NHÂN] <b>${m.title}</b>\n- Thời gian: ${timeStr}`,
            );
            m.notified0 = true;
            hasUpdates = true;
          }
        }
      }

      if (hasUpdates) {
        globalHasUpdates = true;
        // Đọc lại danh sách khách hàng mới nhất trên Supabase trước khi ghi đè để KHÔNG BAO GIỜ làm sống lại khách người dùng vừa xóa
        updatePromises.push(
          (async () => {
            const { data: freshRow } = await supabase
              .from('app_data')
              .select('data')
              .eq('id', tenantId)
              .single();
            const freshData = (freshRow?.data as any) || appData;
            const freshCustomerIds = new Set((freshData.customers || []).map((c: any) => c.id));
            const updatedById = new Map(customers.map((c: any) => [c.id, c]));

            const mergedCustomers = (freshData.customers || []).map((fc: any) => {
              const uc = updatedById.get(fc.id);
              if (!uc) return fc;
              return {
                ...fc,
                sheetData: uc.sheetData ?? fc.sheetData,
                lastSheetSync: uc.lastSheetSync ?? fc.lastSheetSync,
                meetingNotes: uc.meetingNotes ?? fc.meetingNotes,
              };
            });

            // Chỉ giữ lại các khách hàng vẫn còn tồn tại trên bản mới nhất
            const mergedData = {
              ...freshData,
              customers: mergedCustomers.filter((c: any) => freshCustomerIds.has(c.id)),
              settings: {
                ...(freshData.settings || {}),
                ...settings,
              },
            };
            await supabase.from('app_data').upsert({ id: tenantId, data: mergedData });
          })(),
        );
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
    const offRows = data[offKey];
    const ohIdx = offRows.findIndex((r: any) => norm(String(r?.[0] || '')) === 'tuan');
    const offHeaders = ohIdx >= 0 ? offRows[ohIdx].map((h: any) => norm(String(h || ''))) : [];
    for (let i = Math.max(0, ohIdx + 1); i < offRows.length; i++) {
      const r = offRows[i];
      for (let col = 1; col < (r?.length || 0); col++) {
        // Bỏ qua cột CN vì đó là nhân sự trực Chủ Nhật, không phải nghỉ bù
        if (offHeaders[col] === 'cn' || col === 1) continue;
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

function syncCronMeetingsFromSheet(existing: any[] | undefined, sheetData: any, todayStr: string): { meetings: any[]; changed: boolean } {
  const list = [...(existing || [])];
  if (!sheetData) return { meetings: list, changed: false };
  const milestones = parseMilestones(sheetData);
  const specs = [
    { id: 'auto_sheet_kickoff', type: 'kickoff', label: 'Kick-off (Tự động từ Sheet)', match: (n: string) => n.includes('kick-off') || n.includes('kick off') },
    { id: 'auto_sheet_buoi2', type: 'b2', label: 'Buổi 2 (Tự động từ Sheet)', match: (n: string) => n.includes('buổi 2') },
    { id: 'auto_sheet_buoi3', type: 'b3', label: 'Buổi 3 / Nghiệm thu (Tự động từ Sheet)', match: (n: string) => n.includes('buổi 3') || n.includes('nghiệm thu') },
  ];
  let changed = false;
  for (const spec of specs) {
    const m = milestones.find((x: any) => spec.match(String(x.name || '').toLowerCase()));
    if (!m) continue;
    const st = String(m.status || '').toLowerCase();
    const isDone = st.includes('hoàn thành') || st.includes('xong');
    const dateStr = String(m.start || m.end || '').slice(0, 10);
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(dateStr);
    const idx = list.findIndex((x: any) => x.id === spec.id);
    if (isDone) {
      if (idx >= 0 && !list[idx].done) {
        list[idx] = { ...list[idx], done: true };
        changed = true;
      }
      continue;
    }
    if (!valid || dateStr < todayStr) continue;
    if (idx >= 0) {
      if (!list[idx].userEdited && String(list[idx].date || '').slice(0, 10) !== dateStr) {
        const hhmm = String(list[idx].date || '').length >= 16 ? String(list[idx].date).slice(11, 16) : '09:00';
        list[idx] = { ...list[idx], date: `${dateStr}T${hhmm}`, done: false, notified: false, notified10: false, notified0: false };
        changed = true;
      }
    } else {
      const dup = list.some((x: any) => !x.done && String(x.date || '').slice(0, 10) === dateStr && x.type === spec.type);
      if (!dup) {
        list.push({ id: spec.id, date: `${dateStr}T09:00`, note: spec.label, type: spec.type, autoFromSheet: true });
        changed = true;
      }
    }
  }
  if (changed) list.sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());
  return { meetings: list, changed };
}

function calcCustomerRemainingDays(c: any, todayStr: string): number | null {
  const milestones = parseMilestones(c.sheetData);
  const dates = milestones
    .map((m: any) => String(m.start || m.end || '').slice(0, 10))
    .filter((d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const startStr = dates[0] || (typeof c.startDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(c.startDate) ? c.startDate.slice(0, 10) : null);
  if (!startStr) return null;
  const durationDays = String(c.name || '').toLowerCase().includes('b2c') || String(c.name || '').toLowerCase().includes('499k') ? 7 : 30;
  const endMs = new Date(startStr + 'T00:00:00Z').getTime() + durationDays * 86400000;
  const todayMs = new Date(todayStr + 'T00:00:00Z').getTime();
  return Math.round((endMs - todayMs) / 86400000);
}

function isWithinWindow(vnHour: number, vnMin: number, targetHHMM: string, windowMins = 25): boolean {
  const m = String(targetHHMM || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return false;
  const targetTotal = Number(m[1]) * 60 + Number(m[2]);
  const nowTotal = vnHour * 60 + vnMin;
  return nowTotal >= targetTotal && nowTotal < targetTotal + windowMins;
}
