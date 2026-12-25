import React, { useMemo, useState } from 'react';
import { History, Search, Trash2, X, Clock } from 'lucide-react';
import { RequestHistoryItem, formatHistoryTime } from '../utils/requestHistory';
import { useFeedback } from './FeedbackContext';

interface HistoryPanelProps {
  items: RequestHistoryItem[];
  isCollapsed?: boolean;
  onOpenItem: (item: RequestHistoryItem) => void;
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
}

const METHOD_STYLES: Record<string, string> = {
  GET: 'text-emerald-400 bg-emerald-500/10',
  POST: 'text-amber-400 bg-amber-500/10',
  PUT: 'text-blue-400 bg-blue-500/10',
  DELETE: 'text-rose-400 bg-rose-500/10',
  PATCH: 'text-purple-400 bg-purple-500/10',
  HEAD: 'text-sky-400 bg-sky-500/10',
  OPTIONS: 'text-teal-400 bg-teal-500/10',
};

function statusStyle(code: number): string {
  if (!code) return 'text-rose-400';
  if (code >= 200 && code < 300) return 'text-emerald-400';
  if (code >= 300 && code < 400) return 'text-sky-400';
  if (code >= 400 && code < 500) return 'text-amber-400';
  return 'text-rose-400';
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  items,
  isCollapsed = false,
  onOpenItem,
  onDeleteItem,
  onClearAll,
}) => {
  const { confirm } = useFeedback();
  const [keyword, setKeyword] = useState('');

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return items;
    return items.filter((it) =>
      `${it.name} ${it.url} ${it.method}`.toLowerCase().includes(kw)
    );
  }, [items, keyword]);

  const handleClearAll = async () => {
    if (items.length === 0) return;
    const ok = await confirm({
      title: '清空最近历史',
      message: `确认清空全部 ${items.length} 条请求历史吗？此操作不可恢复。`,
      type: 'danger',
      confirmText: '确认清空',
      cancelText: '取消',
    });
    if (ok) onClearAll();
  };

  return (
    <div
      className={`flex flex-col h-full min-h-0 bg-sidebar border-r border-line relative shrink-0 transition-all duration-200 ${
        isCollapsed
          ? 'w-0 opacity-0 overflow-hidden border-none pointer-events-none'
          : 'w-[clamp(228px,16.5vw,280px)] min-w-0 opacity-100'
      }`}
    >
      {/* 顶部：搜索与清空 */}
      <div className="p-2 border-b border-line flex flex-col gap-2">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-gray-500" />
            <input
              type="text"
              placeholder="搜索历史 URL / 名称"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              className="w-full h-7 bg-canvas border border-line rounded pl-7 pr-6 text-xs text-foreground placeholder-gray-500 focus:outline-none focus:border-accent"
            />
            {keyword && (
              <button
                type="button"
                onClick={() => setKeyword('')}
                className="absolute right-1.5 top-1.5 p-0.5 rounded hover:bg-hover text-gray-400 hover:text-foreground"
                title="清空搜索"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={handleClearAll}
            disabled={items.length === 0}
            className="w-7 h-7 rounded bg-canvas border border-line hover:bg-hover text-gray-400 hover:text-rose-400 flex items-center justify-center transition disabled:opacity-40 cursor-pointer"
            title="清空全部历史"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center justify-between text-[11px] text-gray-400 px-0.5">
          <span className="flex items-center gap-1">
            <History className="w-3 h-3 text-accent" />
            <span className="font-semibold text-foreground">最近历史</span>
          </span>
          <span>{filtered.length} / {items.length}</span>
        </div>
      </div>

      {/* 历史列表 */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
        {filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-gray-500 text-xs gap-2">
            <Clock className="w-6 h-6 text-gray-600" />
            <span>{items.length === 0 ? '暂无请求历史' : '没有匹配的历史'}</span>
            <span className="text-[11px] text-gray-600">发送请求后会自动记录在这里</span>
          </div>
        )}

        {filtered.map((item) => (
          <div
            key={item.id}
            className="group relative rounded border border-transparent hover:border-line hover:bg-hover px-2 py-1.5 cursor-pointer transition"
            onClick={() => onOpenItem(item)}
            title={`${item.method} ${item.url}`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`text-[10px] font-bold px-1 rounded min-w-[30px] text-center shrink-0 font-mono ${
                  METHOD_STYLES[item.method] || 'text-gray-400 bg-gray-500/10'
                }`}
              >
                {item.method}
              </span>
              <span className="truncate text-xs text-foreground flex-1">
                {item.name || item.url}
              </span>
              <span className={`text-[10px] font-mono shrink-0 ${statusStyle(item.statusCode)}`}>
                {item.statusCode || 'ERR'}
              </span>
            </div>
            <div className="mt-0.5 pl-[34px] pr-5 text-[10px] text-gray-500 truncate font-mono">
              {item.url || '-'}
            </div>
            <div className="mt-0.5 pl-[34px] text-[10px] text-gray-600 flex items-center gap-2">
              <span>{formatHistoryTime(item.at)}</span>
              {item.timeMs > 0 && <span>{item.timeMs} ms</span>}
              {item.error && <span className="text-rose-400 truncate">{item.error}</span>}
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteItem(item.id);
              }}
              className="absolute right-1 top-1.5 p-0.5 rounded opacity-0 group-hover:opacity-100 hover:bg-canvas text-gray-500 hover:text-rose-400 transition"
              title="删除此条历史"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
