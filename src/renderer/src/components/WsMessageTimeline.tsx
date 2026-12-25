import React from 'react';
import {
  Copy,
  Check,
  Search,
  ArrowDownToLine,
  Zap,
  ChevronUp,
  ChevronDown,
  Filter,
  Download,
  Trash2,
  ArrowUpRight,
  ArrowDownLeft,
  Code2,
  ListTree,
  X,
} from 'lucide-react';
import type { WsMessageItem } from './WebSocketWorkbench';
import { Tooltip } from './Tooltip';
import { JsonCodeEditor } from './JsonCodeEditor';
import { formatResponseText } from '../../../common/responseFormatter';

/**
 * Text highlighter for search query matches
 */
const renderHighlightedText = (text: string, query: string): React.ReactNode => {
  if (!query || !query.trim() || !text) return text;
  const q = query.trim();
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = text.split(regex);
    if (parts.length === 1) return text;
    return parts.map((part, i) =>
      part.toLowerCase() === q.toLowerCase() ? (
        <mark key={i} className="bg-amber-400/35 text-amber-200 px-0.5 rounded font-medium">
          {part}
        </mark>
      ) : (
        part
      )
    );
  } catch {
    return text;
  }
};

export interface WsMessageTimelineProps {
  status: string;
  filterText: string;
  setFilterText: (v: string) => void;
  filterOnly: boolean;
  setFilterOnly: (v: boolean) => void;
  activeMatchIndex: number;
  setActiveMatchIndex: (v: number) => void;
  directionFilter: 'all' | 'send' | 'receive' | 'system';
  setDirectionFilter: (v: 'all' | 'send' | 'receive' | 'system') => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  handlePrevMatch: () => void;
  handleNextMatch: () => void;
  totalDataCount: number;
  sentCount: number;
  recvCount: number;
  systemCount: number;
  autoScroll: boolean;
  setAutoScroll: (v: boolean) => void;
  handleExportMessages: () => void;
  handleClearMessages: () => void;
  messages: WsMessageItem[];
  visibleMessages: WsMessageItem[];
  matchedMessageIds: string[];
  currentMatchId: string | null;
  dataMessageIndexMap: Map<string, number>;
  expandedJsonIds: Record<string, boolean>;
  setExpandedJsonIds: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  copiedId: string | null;
  handleCopyMessage: (msg: WsMessageItem) => void;
}

export const WsMessageTimeline: React.FC<WsMessageTimelineProps> = ({
  status,
  filterText,
  setFilterText,
  filterOnly,
  setFilterOnly,
  activeMatchIndex,
  setActiveMatchIndex,
  directionFilter,
  setDirectionFilter,
  searchInputRef,
  scrollContainerRef,
  handlePrevMatch,
  handleNextMatch,
  totalDataCount,
  sentCount,
  recvCount,
  systemCount,
  autoScroll,
  setAutoScroll,
  handleExportMessages,
  handleClearMessages,
  messages,
  visibleMessages,
  matchedMessageIds,
  currentMatchId,
  dataMessageIndexMap,
  expandedJsonIds,
  setExpandedJsonIds,
  copiedId,
  handleCopyMessage,
}) => {
  const matchedMessageIdSet = React.useMemo(
    () => new Set(matchedMessageIds),
    [matchedMessageIds]
  );

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Message Filter Toolbar */}
      <div className="min-h-9 px-3 py-1 border-b border-line bg-subtle/30 flex flex-wrap items-center justify-between gap-2 shrink-0 select-none min-w-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          {/* Search Box */}
          <div className="relative flex items-center flex-1 sm:flex-initial min-w-[140px] max-w-[240px]">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={filterText}
              onChange={(e) => {
                setFilterText(e.target.value);
                setActiveMatchIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (e.shiftKey) {
                    handlePrevMatch();
                  } else {
                    handleNextMatch();
                  }
                } else if (e.key === 'Escape') {
                  setFilterText('');
                  setActiveMatchIndex(0);
                }
              }}
              placeholder="搜索消息内容..."
              className="w-full bg-surface border border-line focus:border-accent rounded-md pl-7 pr-16 py-1 text-xs text-foreground placeholder-gray-500 focus:outline-none transition shadow-inner font-sans h-7"
            />

            {/* Match counter & navigation controls */}
            {filterText.trim() && (
              <div className="absolute right-1 flex items-center gap-0.5">
                <span className="text-[10px] font-mono text-gray-400 px-0.5 select-none">
                  {matchedMessageIds.length > 0 ? `${activeMatchIndex + 1}/${matchedMessageIds.length}` : '0/0'}
                </span>
                <button
                  type="button"
                  onClick={handlePrevMatch}
                  disabled={matchedMessageIds.length === 0}
                  className="p-0.5 hover:bg-hover rounded text-gray-400 hover:text-white disabled:opacity-30 transition"
                  title="上一个匹配"
                >
                  <ChevronUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={handleNextMatch}
                  disabled={matchedMessageIds.length === 0}
                  className="p-0.5 hover:bg-hover rounded text-gray-400 hover:text-white disabled:opacity-30 transition"
                  title="下一个匹配"
                >
                  <ChevronDown className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFilterText('');
                    setActiveMatchIndex(0);
                  }}
                  className="p-0.5 hover:bg-hover rounded text-gray-400 hover:text-white transition"
                  title="清空搜索"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          {/* Filter Only Toggle */}
          <button
            type="button"
            onClick={() => setFilterOnly(!filterOnly)}
            className={`h-7 px-2 rounded border text-xs flex items-center gap-1 transition shrink-0 select-none ${
              filterOnly
                ? 'bg-accent/20 border-accent/40 text-accent font-medium'
                : 'bg-surface hover:bg-hover border-line text-gray-400 hover:text-gray-200'
            }`}
            title={filterOnly ? '当前为仅展示匹配项模式' : '仅展示匹配项'}
          >
            <Filter className="w-3 h-3" />
            <span className="hidden sm:inline">仅匹配</span>
          </button>

          {/* Compact Direction Segmented Buttons */}
          <div className="flex items-center bg-surface border border-line rounded-md p-0.5 shrink-0 text-xs select-none">
            <button
              type="button"
              onClick={() => setDirectionFilter('all')}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition whitespace-nowrap ${
                directionFilter === 'all'
                  ? 'bg-subtle text-foreground shadow-sm'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              全部 ({totalDataCount})
            </button>
            <button
              type="button"
              onClick={() => setDirectionFilter('send')}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition whitespace-nowrap ${
                directionFilter === 'send'
                  ? 'bg-emerald-500/20 text-emerald-300 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              发送 ({sentCount})
            </button>
            <button
              type="button"
              onClick={() => setDirectionFilter('receive')}
              className={`px-2 py-0.5 rounded text-[11px] font-medium transition whitespace-nowrap ${
                directionFilter === 'receive'
                  ? 'bg-sky-500/20 text-sky-300 font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              接收 ({recvCount})
            </button>
            {systemCount > 0 && (
              <button
                type="button"
                onClick={() => setDirectionFilter('system')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition whitespace-nowrap ${
                  directionFilter === 'system'
                    ? 'bg-subtle text-gray-200 shadow-sm'
                    : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                系统 ({systemCount})
              </button>
            )}
          </div>
        </div>

        {/* Right Action Tools */}
        <div className="flex items-center gap-1 shrink-0">
          <Tooltip content={autoScroll ? '已开启自动滚动' : '已暂停自动滚动'}>
            <button
              type="button"
              onClick={() => setAutoScroll(!autoScroll)}
              className={`h-7 px-2 rounded border text-xs flex items-center gap-1 transition ${
                autoScroll
                  ? 'bg-accent/15 border-accent/30 text-accent hover:bg-accent/25'
                  : 'bg-surface border-line text-gray-400 hover:text-white'
              }`}
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              <span className="hidden md:inline text-[11px]">滚动</span>
            </button>
          </Tooltip>

          <Tooltip content="导出消息记录 (JSON)">
            <button
              type="button"
              onClick={handleExportMessages}
              disabled={messages.length === 0}
              className="h-7 px-2 rounded bg-surface hover:bg-hover border border-line text-gray-300 hover:text-white text-xs flex items-center gap-1 disabled:opacity-40 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden md:inline text-[11px]">导出</span>
            </button>
          </Tooltip>

          <Tooltip content="清空当前消息">
            <button
              type="button"
              onClick={handleClearMessages}
              disabled={messages.length === 0}
              className="h-7 px-2 rounded bg-surface hover:bg-rose-500/20 border border-line text-gray-300 hover:text-rose-400 text-xs flex items-center gap-1 disabled:opacity-40 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden md:inline text-[11px]">清空</span>
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Timeline Message Feed */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-3 space-y-2.5 min-h-0">
        {visibleMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-gray-500 gap-2.5 py-12">
            <Zap className="w-10 h-10 text-gray-600 stroke-1" />
            <div className="text-xs font-medium text-gray-400">
              {filterText.trim() && filterOnly
                ? '没有找到匹配搜索条件的消息'
                : status === 'connected'
                ? '已建立 WebSocket 连接，可以在上方右侧编写并发送消息'
                : '暂无消息记录，请在顶部输入 ws:// 或 wss:// 地址并点击“连接”'}
            </div>
            <div className="text-[11px] text-gray-600">
              支持实时全双工通信、心跳保活、JSON/Text 消息高亮解析与全文字段搜索
            </div>
          </div>
        ) : (
          visibleMessages.map((m, index) => {
            const isMatch = matchedMessageIdSet.has(m.id);
            const isCurrentMatch = m.id === currentMatchId;

            if (m.direction === 'system') {
              return (
                <div
                  id={`ws-msg-${m.id}`}
                  key={m.id}
                  className={`stream-item-perf flex items-center justify-center gap-2 py-1 text-[11px] text-gray-500 font-mono rounded px-2 transition ${
                    isCurrentMatch
                      ? 'bg-accent/20 text-accent ring-1 ring-accent/80 font-bold'
                      : isMatch
                      ? 'bg-subtle/80 text-gray-300'
                      : ''
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-gray-500" />
                  <span>{renderHighlightedText(m.data, filterText)}</span>
                  <span className="text-gray-600 text-[10px]">({m.timeStr})</span>
                </div>
              );
            }

            const isSend = m.direction === 'send';

            return (
              <div
                id={`ws-msg-${m.id}`}
                key={m.id}
                className={`stream-item-perf rounded-lg border transition-all duration-150 overflow-hidden text-xs ${
                  isCurrentMatch
                    ? 'ring-2 ring-accent/90 shadow-lg shadow-accent/10'
                    : isMatch
                    ? 'ring-1 ring-accent/40'
                    : ''
                } ${
                  isSend
                    ? 'border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/10'
                    : 'border-sky-500/20 bg-sky-500/5 hover:bg-sky-500/10'
                }`}
              >
                {/* Message Header */}
                <div className="px-3 py-1.5 flex items-center justify-between gap-2 border-b border-line/30 bg-subtle/40">
                  <div className="flex items-center gap-2">
                    {isSend ? (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400 flex items-center gap-1 font-mono">
                        <ArrowUpRight className="w-3 h-3" />
                        <span>发送</span>
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-500/20 text-sky-400 flex items-center gap-1 font-mono">
                        <ArrowDownLeft className="w-3 h-3" />
                        <span>接收</span>
                      </span>
                    )}

                    <span className="text-[11px] text-gray-500 font-mono">
                      #{m.seq ?? dataMessageIndexMap.get(m.id) ?? index + 1}
                    </span>

                    {m.isJson && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedJsonIds((prev) => ({
                            ...prev,
                            [m.id]: !prev[m.id],
                          }))
                        }
                        className={`p-1 rounded transition flex items-center justify-center ${
                          expandedJsonIds[m.id]
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            : 'bg-subtle hover:bg-hover text-gray-400 hover:text-gray-200 border border-line'
                        }`}
                        title={expandedJsonIds[m.id] ? '切换回纯文本视图' : '结构化格式化视图'}
                        aria-label={expandedJsonIds[m.id] ? '文本视图' : '结构化视图'}
                      >
                        {expandedJsonIds[m.id] ? (
                          <Code2 className="w-3 h-3 text-amber-400" />
                        ) : (
                          <ListTree className="w-3 h-3 text-amber-400" />
                        )}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-gray-500 font-mono">{m.timeStr}</span>
                    <span className="text-[11px] text-gray-500 font-mono">{m.size} B</span>

                    <Tooltip content={copiedId === m.id ? '已复制' : '复制'}>
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(m)}
                        className="p-1 hover:bg-hover rounded text-gray-400 hover:text-white transition"
                      >
                        {copiedId === m.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </Tooltip>
                  </div>
                </div>

                {/* Message Body */}
                <div className="p-3 bg-canvas/30">
                  {m.isJson && expandedJsonIds[m.id] ? (
                    <div className="rounded border border-line/60 bg-surface/50 overflow-hidden max-h-96">
                      <JsonCodeEditor
                        value={formatResponseText(m.data, 'json')}
                        readOnly={true}
                        format="json"
                        showToolbar={false}
                        minHeight="80px"
                        className="border-none rounded-none max-h-96"
                      />
                    </div>
                  ) : (
                    <pre className="font-mono text-xs text-gray-200 whitespace-pre-wrap break-all leading-relaxed max-h-80 overflow-y-auto">
                      {renderHighlightedText(m.data, filterText)}
                    </pre>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
