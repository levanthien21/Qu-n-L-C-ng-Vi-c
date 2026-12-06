import { createClient } from '@supabase/supabase-js';
import type { AppData, Customer, Settings, Task, Template } from '../domain/types';
import { normalizeData } from './localStorageRepository';
import type { Repository } from './repository';

// @ts-ignore
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
// @ts-ignore
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

const supabase = createClient(supabaseUrl, supabaseKey);

function workspaceId(): string {
  return localStorage.getItem('dvhl_workspace') || 'thienbbh';
}

function cacheKey(): string {
  return `dvhl_cache_${workspaceId()}`;
}

function backupKey(): string {
  return `dvhl_backup_${workspaceId()}`;
}

export function readLocalCache(): AppData | null {
  try {
    const raw = localStorage.getItem(cacheKey());
    if (!raw) return null;
    return normalizeData(JSON.parse(raw) as Partial<AppData>);
  } catch {
    return null;
  }
}

export function readLocalBackup(): AppData | null {
  try {
    const raw = localStorage.getItem(backupKey());
    if (!raw) return null;
    return normalizeData(JSON.parse(raw) as Partial<AppData>);
  } catch {
    return null;
  }
}

export function writeLocalCache(data: AppData): void {
  try {
    localStorage.setItem(cacheKey(), JSON.stringify(data));
    // Tự động giữ bản sao lưu an toàn gần nhất có dữ liệu khách hàng
    if (data.customers && data.customers.length > 0) {
      localStorage.setItem(backupKey(), JSON.stringify(data));
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export class SupabaseRepository implements Repository {
  private memory: AppData | null = null;
  private writeTimer: ReturnType<typeof setTimeout> | null = null;
  private lastMutationAt = 0;

  wasMutatedSince(timestampMs: number): boolean {
    return this.lastMutationAt >= timestampMs;
  }

  private async read(): Promise<AppData | null> {
    const startedAt = Date.now();
    const { data, error } = await supabase
      .from('app_data')
      .select('data')
      .eq('id', workspaceId())
      .single();

    if (error) {
      // Chỉ coi là workspace mới khi PostgREST xác nhận đúng mã "không có dòng nào" (PGRST116).
      // Mọi lỗi mạng/timeout khác phải ném lỗi để KHÔNG BAO GIỜ ghi đè dữ liệu trắng lên Supabase!
      if (error.code === 'PGRST116') return null;
      throw new Error(error.message || 'Lỗi kết nối Supabase');
    }
    if (!data) return null;
    const normalized = normalizeData(data.data as Partial<AppData>);
    // Nếu người dùng vừa thao tác (xóa/sửa) trong lúc đang tải từ server, KHÔNG ghi đè memory/cache bằng bản cũ
    if (this.lastMutationAt >= startedAt && this.memory) {
      return this.memory;
    }
    this.memory = normalized;
    writeLocalCache(normalized);
    return normalized;
  }

  private async flushNow(appData: AppData): Promise<void> {
    this.lastMutationAt = Date.now();
    this.memory = appData;
    writeLocalCache(appData);
    if (this.writeTimer) {
      clearTimeout(this.writeTimer);
      this.writeTimer = null;
    }
    const { error } = await supabase
      .from('app_data')
      .upsert({ id: workspaceId(), data: appData });
    if (error) {
      console.error('Supabase immediate write error:', error);
      throw new Error(error.message);
    }
  }

  private scheduleWrite(appData: AppData): Promise<void> {
    this.lastMutationAt = Date.now();
    this.memory = appData;
    writeLocalCache(appData);

    if (this.writeTimer) clearTimeout(this.writeTimer);
    return new Promise((resolve) => {
      this.writeTimer = setTimeout(async () => {
        try {
          await supabase
            .from('app_data')
            .upsert({ id: workspaceId(), data: this.memory ?? appData });
        } catch (e) {
          console.error('Supabase sync error:', e);
        } finally {
          resolve();
        }
      }, 350);
    });
  }

  private async mutate(fn: (d: AppData) => void, immediate = false): Promise<void> {
    const base = this.memory ?? readLocalCache() ?? (await this.read()) ?? normalizeData({});
    const clone: AppData = {
      ...base,
      templates: [...base.templates],
      customers: [...base.customers],
      tasks: [...base.tasks],
      settings: { ...base.settings },
    };
    fn(clone);
    if (immediate) {
      await this.flushNow(clone);
    } else {
      await this.scheduleWrite(clone);
    }
  }

  async loadAll(): Promise<AppData | null> {
    return this.read();
  }

  async replaceAll(data: AppData): Promise<void> {
    const normalized = normalizeData(data);
    await this.flushNow(normalized);
  }

  saveCustomer(customer: Customer): Promise<void> {
    return this.mutate((d) => {
      const i = d.customers.findIndex((c) => c.id === customer.id);
      if (i >= 0) d.customers[i] = customer;
      else d.customers.push(customer);
    });
  }

  deleteCustomer(customerId: string): Promise<void> {
    // Ghi lập tức lên Supabase (không debounce 350ms) để bấm F5 ngay sau khi xóa vẫn không bị hiện lại
    return this.mutate((d) => {
      d.customers = d.customers.filter((c) => c.id !== customerId);
      d.tasks = d.tasks.filter((t) => t.customerId !== customerId);
    }, true);
  }

  saveTasks(tasks: Task[]): Promise<void> {
    return this.mutate((d) => {
      const map = new Map(d.tasks.map((t, i) => [t.id, i] as const));
      for (const t of tasks) {
        const i = map.get(t.id);
        if (i !== undefined) d.tasks[i] = t;
        else {
          map.set(t.id, d.tasks.length);
          d.tasks.push(t);
        }
      }
    });
  }

  deleteTasks(taskIds: string[]): Promise<void> {
    const set = new Set(taskIds);
    return this.mutate((d) => {
      d.tasks = d.tasks.filter((t) => !set.has(t.id));
    });
  }

  saveTemplate(template: Template): Promise<void> {
    return this.mutate((d) => {
      const i = d.templates.findIndex((t) => t.id === template.id);
      if (i >= 0) d.templates[i] = template;
      else d.templates.push(template);
    });
  }

  deleteTemplate(templateId: string): Promise<void> {
    return this.mutate((d) => {
      d.templates = d.templates.filter((t) => t.id !== templateId);
    });
  }

  saveSettings(settings: Settings): Promise<void> {
    return this.mutate((d) => {
      d.settings = settings;
    });
  }
}
