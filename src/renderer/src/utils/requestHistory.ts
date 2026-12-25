import { ApiDetail, HttpMethod } from '../../../common/types';

export interface RequestHistoryItem {
  id: string;
  at: number;
  projectId: string;
  projectName: string;
  /** 来自已保存接口时记录其 target_id，便于历史项回到原接口 */
  apiId?: string;
  name: string;
  method: HttpMethod;
  url: string;
  statusCode: number;
  timeMs: number;
  error?: string;
  /** 发送时的请求快照，接口被删除后仍可还原请求 */
  request: ApiDetail['request'];
}

const STORAGE_KEY = 'ApiLite:request-history:v1';
const MAX_ITEMS = 200;

// 进程内缓存：避免每次发送都重新解析整段 localStorage JSON（最多 200 条完整请求）。
let historyCache: RequestHistoryItem[] | null = null;

export function loadRequestHistory(): RequestHistoryItem[] {
  if (historyCache) return historyCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      historyCache = [];
      return historyCache;
    }
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) {
      historyCache = [];
      return historyCache;
    }
    historyCache = list.filter((it: any) => it && typeof it === 'object' && it.id && it.request);
    return historyCache;
  } catch {
    historyCache = [];
    return historyCache;
  }
}

function persist(items: RequestHistoryItem[]) {
  historyCache = items.slice(0, MAX_ITEMS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(historyCache));
  } catch {
    // 忽略存储失败（隐私模式 / 配额不足）
  }
}

export function appendRequestHistory(
  entry: Omit<RequestHistoryItem, 'id' | 'at'> & { at?: number }
): RequestHistoryItem[] {
  const item: RequestHistoryItem = {
    ...entry,
    id: `h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    at: entry.at || Date.now(),
  };
  const next = [item, ...loadRequestHistory()].slice(0, MAX_ITEMS);
  persist(next);
  return next;
}

export function removeRequestHistory(id: string): RequestHistoryItem[] {
  const next = loadRequestHistory().filter((it) => it.id !== id);
  persist(next);
  return next;
}

export function clearRequestHistory(): RequestHistoryItem[] {
  persist([]);
  return [];
}

export function formatHistoryTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
