import React from 'react';
import {
  Code2,
  FileText,
  Search,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  Filter,
  WrapText,
  ArrowDownToLine,
  Copy,
  Download,
  Trash2,
  AlertCircle,
  Activity,
  Sparkles,
  Check,
  ListTree,
  X,
} from 'lucide-react';
import { SseEventItem } from '../../../common/types';
import { Tooltip } from './Tooltip';
import { JsonCodeEditor } from './JsonCodeEditor';
import { formatResponseText } from '../../../common/responseFormatter';

/**
 * Format an SSE event into standard wire protocol block format:
 * event: <name>
 * data: <payload>
 * id: <id>
 */
export const formatEventRawBlock = (ev: SseEventItem): string => {
  if (ev.raw && ev.raw.trim()) {
    return ev.raw.trim().replace(/\r\n/g, '\n');
  }
  const lines: string[] = [];
  if (ev.event) {
    lines.push(`event: ${ev.event}`);
  }
  if (ev.data !== undefined) {
    const dLines = ev.data.split(/\r?\n/);
    for (const dl of dLines) {
      lines.push(`data: ${dl}`);
    }
  }
  if (ev.eventId) {
    lines.push(`id: ${ev.eventId}`);
  }
  return lines.join('\n');
};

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

/**
 * Lightweight JSON syntax colorizer that returns React nodes
 */
const highlightJson = (json: string): React.ReactNode => {
  if (!json) return null;

  const tokenRegex =
    /("(?:\\u[\da-fA-F]{4}|\\[^u]|[^\\"])*"(?:\s*:)?)|(\b(?:true|false|null)\b)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],])/g;

  const elements: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(json)) !== null) {
    if (match.index > lastIndex) {
      elements.push(json.substring(lastIndex, match.index));
    }
    const token = match[0];
    const keyMatch = match[1];
    const boolNullMatch = match[2];
    const numMatch = match[3];
    const punctMatch = match[4];

    if (keyMatch) {
      if (token.endsWith(':')) {
        const colonIdx = token.lastIndexOf(':');
        const keyPart = token.substring(0, colonIdx);
        const colonPart = token.substring(colonIdx);
        elements.push(
          <span key={`k-${match.index}`} className="text-sky-300 font-semibold">
            {keyPart}
          </span>,
          <span key={`c-${match.index}`} className="text-gray-400">
            {colonPart}
          </span>
        );
      } else {
        elements.push(
          <span key={`s-${match.index}`} className="text-emerald-300">
            {token}
          </span>
        );
      }
    } else if (boolNullMatch) {
      if (token === 'null') {
        elements.push(
          <span key={`nl-${match.index}`} className="text-rose-400 font-medium">
            {token}
          </span>
        );
      } else {
        elements.push(
          <span key={`b-${match.index}`} className="text-purple-400 font-medium">
            {token}
          </span>
        );
      }
    } else if (numMatch) {
      elements.push(
        <span key={`n-${match.index}`} className="text-amber-300 font-medium">
          {token}
        </span>
      );
    } else if (punctMatch) {
      elements.push(
        <span key={`p-${match.index}`} className="text-gray-400 font-bold">
          {token}
        </span>
      );
    } else {
      elements.push(token);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < json.length) {
    elements.push(json.substring(lastIndex));
  }

  return elements;
};

/**
 * Render a single line in SSE wire protocol format with keyword highlighting
 */
const renderHighlightedRawLine = (line: string, lineIdx: number, query?: string): React.ReactNode => {
  if (line.startsWith('event:')) {
    const val = line.slice(6);
    return (
      <div key={lineIdx} className="leading-5">
        <span className="text-sky-400 font-semibold">event:</span>
        <span className="text-sky-200">{renderHighlightedText(val, query || '')}</span>
      </div>
    );
  }
  if (line.startsWith('data:')) {
    const val = line.slice(5);
    const trimmed = val.trim();
    return (
      <div key={lineIdx} className="leading-5">
        <span className="text-emerald-400 font-semibold">data:</span>
        {trimmed === '[DONE]' ? (
          <span className="text-amber-400 font-bold ml-1.5 px-1 py-0.2 rounded bg-amber-500/15 border border-amber-500/25 text-[10px]">
            [DONE]
          </span>
        ) : (
          <span className="text-gray-200">{renderHighlightedText(val, query || '')}</span>
        )}
      </div>
    );
  }
  if (line.startsWith('id:')) {
    const val = line.slice(3);
    return (
      <div key={lineIdx} className="leading-5">
        <span className="text-amber-400 font-semibold">id:</span>
        <span className="text-amber-200">{renderHighlightedText(val, query || '')}</span>
      </div>
    );
  }
  if (line.startsWith('retry:')) {
    const val = line.slice(6);
    return (
      <div key={lineIdx} className="leading-5">
        <span className="text-purple-400 font-semibold">retry:</span>
        <span className="text-purple-200">{renderHighlightedText(val, query || '')}</span>
      </div>
    );
  }
  if (line.startsWith(':')) {
    return (
      <div key={lineIdx} className="leading-5 text-gray-500 italic">
        {renderHighlightedText(line, query || '')}
      </div>
    );
  }
  return (
    <div key={lineIdx} className="leading-5 text-gray-300">
      {renderHighlightedText(line, query || '')}
    </div>
  );
};

export interface SseStreamPanelProps {
  status: 'idle' | 'connecting' | 'connected' | 'error';
  errorMessage: string | null;
  responseViewMode: 'pretty' | 'raw';
  setResponseViewMode: (v: 'pretty' | 'raw') => void;
  filterText: string;
  setFilterText: (v: string) => void;
  filterOnly: boolean;
  setFilterOnly: (v: boolean) => void;
  activeMatchIndex: number;
  setActiveMatchIndex: (v: number) => void;
  sseSearchInputRef: React.RefObject<HTMLInputElement | null>;
  handlePrevSseMatch: () => void;
  handleNextSseMatch: () => void;
  matchedEventIds: string[];
  distinctEventTypes: string[];
  selectedEventType: string;
  setSelectedEventType: (v: string) => void;
  events: SseEventItem[];
  allExpanded: boolean;
  toggleAllExpanded: () => void;
  wrapRawLines: boolean;
  setWrapRawLines: (v: boolean) => void;
  autoScroll: boolean;
  setAutoScroll: (v: boolean) => void;
  handleCopyAll: () => void;
  handleExportJson: () => void;
  handleClearEvents: () => void;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  visibleEvents: SseEventItem[];
  expandedEvents: Record<string, boolean>;
  treeEventIds: Record<string, boolean>;
  setTreeEventIds: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  currentMatchEventId: string | null;
  toggleExpand: (id: string) => void;
  handleCopyEvent: (ev: SseEventItem) => void;
  onRawCopied: (id: string, message: string) => void;
  copiedId: string | null;
}

export const SseStreamPanel: React.FC<SseStreamPanelProps> = ({
  status,
  errorMessage,
  responseViewMode,
  setResponseViewMode,
  filterText,
  setFilterText,
  filterOnly,
  setFilterOnly,
  activeMatchIndex,
  setActiveMatchIndex,
  sseSearchInputRef,
  handlePrevSseMatch,
  handleNextSseMatch,
  matchedEventIds,
  distinctEventTypes,
  selectedEventType,
  setSelectedEventType,
  events,
  allExpanded,
  toggleAllExpanded,
  wrapRawLines,
  setWrapRawLines,
  autoScroll,
  setAutoScroll,
  handleCopyAll,
  handleExportJson,
  handleClearEvents,
  scrollContainerRef,
  visibleEvents,
  expandedEvents,
  treeEventIds,
  setTreeEventIds,
  currentMatchEventId,
  toggleExpand,
  handleCopyEvent,
  onRawCopied,
  copiedId,
}) => {
  const matchedEventIdSet = React.useMemo(
    () => new Set(matchedEventIds),
    [matchedEventIds]
  );

  return (
    <div className="h-full flex flex-col min-h-0 bg-canvas overflow-hidden">
      {/* Stream Sub-Toolbar */}
      <div className="min-h-10 border-b border-line px-3 py-1 flex flex-wrap items-center justify-between gap-2 bg-subtle/30 shrink-0 min-w-0">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          {/* Response Display Mode Switch: 美化响应 vs 原始报文 */}
          <div className="flex items-center bg-subtle border border-line rounded-md p-0.5 shrink-0 text-xs select-none">
            <button
              type="button"
              onClick={() => setResponseViewMode('pretty')}
              className={`px-2 py-0.5 rounded text-[11px] font-medium flex items-center gap-1 transition ${
                responseViewMode === 'pretty'
                  ? 'bg-surface text-accent font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
              title="美化结构展示"
            >
              <Code2 className="w-3 h-3" />
              <span>美化</span>
            </button>
            <button
              type="button"
              onClick={() => setResponseViewMode('raw')}
              className={`px-2 py-0.5 rounded text-[11px] font-medium flex items-center gap-1 transition ${
                responseViewMode === 'raw'
                  ? 'bg-surface text-accent font-semibold shadow-sm'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
              title="原始网络报文"
            >
              <FileText className="w-3 h-3" />
              <span>原始</span>
            </button>
          </div>

          {/* Search Box with match navigation & clear */}
          <div className="relative flex items-center flex-1 sm:flex-initial min-w-[140px] max-w-[260px]">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 pointer-events-none" />
            <input
              ref={sseSearchInputRef}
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
                    handlePrevSseMatch();
                  } else {
                    handleNextSseMatch();
                  }
                } else if (e.key === 'Escape') {
                  setFilterText('');
                  setActiveMatchIndex(0);
                }
              }}
              placeholder="搜索事件、数据、ID..."
              className="w-full bg-subtle border border-line focus:border-accent rounded-lg pl-8 pr-16 py-1 text-xs text-foreground placeholder-gray-500 focus:outline-none transition shadow-inner font-sans"
            />

            {/* Match counter & navigation controls inside search box */}
            {filterText.trim() && (
              <div className="absolute right-1.5 flex items-center gap-0.5">
                <span className="text-[10px] font-mono text-gray-400 px-1 select-none">
                  {matchedEventIds.length > 0 ? `${activeMatchIndex + 1}/${matchedEventIds.length}` : '0/0'}
                </span>
                <button
                  type="button"
                  onClick={handlePrevSseMatch}
                  disabled={matchedEventIds.length === 0}
                  className="p-0.5 hover:bg-hover rounded text-gray-400 hover:text-white disabled:opacity-30 transition"
                  title="上一个匹配"
                >
                  <ChevronUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={handleNextSseMatch}
                  disabled={matchedEventIds.length === 0}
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
            className={`h-7 px-2 rounded-md border text-xs flex items-center gap-1 transition shrink-0 select-none ${
              filterOnly
                ? 'bg-accent/20 border-accent/40 text-accent font-medium'
                : 'bg-subtle hover:bg-hover border-line text-gray-400 hover:text-gray-200'
            }`}
            title={filterOnly ? "当前为仅展示匹配项模式，点击切换回全量展示" : "点击仅展示匹配项"}
          >
            <Filter className="w-3 h-3" />
            <span>仅匹配</span>
          </button>

          {/* Filter by Event Type */}
          {distinctEventTypes.length > 1 && (
            <div className="relative shrink-0 flex items-center">
              <select
                value={selectedEventType}
                onChange={(e) => setSelectedEventType(e.target.value)}
                className="appearance-none bg-subtle hover:bg-hover border border-line text-gray-300 text-xs pl-2.5 pr-6 py-1 rounded cursor-pointer focus:outline-none focus:border-accent transition shadow-sm"
                title="筛选事件类型"
              >
                <option value="all" className="bg-surface text-gray-200">
                  所有事件 ({distinctEventTypes.length})
                </option>
                {distinctEventTypes.map((t) => (
                  <option key={t} value={t} className="bg-surface text-gray-200">
                    {t}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3 h-3 text-gray-400 absolute right-1.5 pointer-events-none" />
            </div>
          )}

          <span className="text-[11px] text-gray-500 font-mono shrink-0 hidden lg:inline">
            {events.length} 个事件
          </span>
        </div>

        {/* Right Action Buttons */}
        <div className="flex items-center gap-1.5 shrink-0">
          {responseViewMode === 'pretty' ? (
            <Tooltip content={allExpanded ? '折叠全部' : '展开全部'} placement="bottom">
              <button
                type="button"
                onClick={toggleAllExpanded}
                disabled={events.length === 0}
                className="w-7 h-7 rounded bg-subtle hover:bg-hover border border-line text-gray-400 hover:text-white flex items-center justify-center disabled:opacity-40 transition"
              >
                {allExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </Tooltip>
          ) : (
            <Tooltip content={wrapRawLines ? '关闭换行' : '自动换行'} placement="bottom">
              <button
                type="button"
                onClick={() => setWrapRawLines(!wrapRawLines)}
                className={`w-7 h-7 rounded flex items-center justify-center border transition ${
                  wrapRawLines
                    ? 'bg-accent/20 border-accent/40 text-accent shadow-sm'
                    : 'bg-subtle hover:bg-hover border-line text-gray-400 hover:text-white'
                }`}
              >
                <WrapText className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
          )}

          {/* Auto Scroll */}
          <Tooltip content={autoScroll ? '暂停滚动' : '自动滚动'} placement="bottom">
            <button
              type="button"
              onClick={() => setAutoScroll(!autoScroll)}
              className={`w-7 h-7 rounded flex items-center justify-center border transition ${
                autoScroll
                  ? 'bg-accent/15 border-accent/30 text-accent shadow-sm'
                  : 'bg-subtle hover:bg-hover border-line text-gray-400 hover:text-white'
              }`}
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <div className="w-[1px] h-3.5 bg-line mx-0.5 shrink-0" />

          {/* Copy All */}
          <Tooltip content={responseViewMode === 'raw' ? '复制报文' : '复制全部'} placement="bottom">
            <button
              type="button"
              onClick={handleCopyAll}
              disabled={events.length === 0}
              className="w-7 h-7 rounded bg-subtle hover:bg-hover border border-line text-gray-400 hover:text-white flex items-center justify-center disabled:opacity-40 transition"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          {/* Export JSON */}
          <Tooltip content="导出 JSON" placement="bottom">
            <button
              type="button"
              onClick={handleExportJson}
              disabled={events.length === 0}
              className="w-7 h-7 rounded bg-subtle hover:bg-hover border border-line text-gray-400 hover:text-white flex items-center justify-center disabled:opacity-40 transition"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          {/* Clear */}
          <Tooltip content="清空" placement="bottom">
            <button
              type="button"
              onClick={handleClearEvents}
              disabled={events.length === 0}
              className="w-7 h-7 rounded bg-subtle hover:bg-rose-500/20 border border-line text-gray-400 hover:text-rose-400 flex items-center justify-center disabled:opacity-40 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Response Display Box (Cards Timeline or Raw Wire Protocol Stream) */}
      {responseViewMode === 'pretty' ? (
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto p-3 space-y-2">
          {errorMessage && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center gap-2 text-rose-400 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {visibleEvents.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-500 gap-2 py-12">
              <Activity className="w-10 h-10 text-gray-600 stroke-1" />
              <div className="text-xs font-medium text-gray-400">
                {filterText.trim() && filterOnly
                  ? '没有找到匹配搜索条件的 SSE 事件'
                  : status === 'connecting'
                  ? '正在连接 SSE 服务器，请稍候...'
                  : status === 'connected'
                  ? '已建立连接，等待服务器推送事件流...'
                  : '暂无事件流，请在顶部配置 URL 并点击“发起流式请求”'}
              </div>
              <div className="text-[11px] text-gray-600">
                支持各类符合 Server-Sent Events (SSE) 协议规范的流式服务与全文字段搜索
              </div>
            </div>
          ) : (
            visibleEvents.map((ev, index) => {
              const isExpanded = expandedEvents[ev.id] ?? true;
              const isDone = ev.data.trim() === '[DONE]';
              const isMatch = matchedEventIdSet.has(ev.id);
              const isCurrentMatch = ev.id === currentMatchEventId;

              return (
                <div
                  id={`sse-ev-${ev.id}`}
                  key={ev.id}
                  className={`stream-item-perf rounded-lg border transition-all duration-150 overflow-hidden text-xs ${
                    isCurrentMatch
                      ? 'ring-2 ring-accent/90 shadow-lg shadow-accent/10 border-accent/50'
                      : isMatch
                      ? 'ring-1 ring-accent/40 border-accent/30'
                      : 'border-line'
                  } bg-subtle/40 hover:bg-subtle/70`}
                >
                  {/* Event Header */}
                  <div
                    onClick={() => toggleExpand(ev.id)}
                    className="px-3 py-1.5 flex items-center justify-between gap-2 bg-subtle/60 border-b border-line/40 cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      )}

                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-accent/15 text-accent border border-accent/20 font-mono">
                        {renderHighlightedText(ev.event, filterText)}
                      </span>

                      {ev.eventId && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono text-amber-300 bg-amber-500/10 border border-amber-500/20">
                          id: {renderHighlightedText(ev.eventId, filterText)}
                        </span>
                      )}

                      {isDone && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold text-amber-400 bg-amber-500/15 border border-amber-500/30 flex items-center gap-1">
                          <Sparkles className="w-2.5 h-2.5" />
                          [DONE]
                        </span>
                      )}

                      {ev.isJson && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTreeEventIds((prev) => ({
                              ...prev,
                              [ev.id]: !prev[ev.id],
                            }));
                          }}
                          className={`p-1 rounded transition flex items-center justify-center ${
                            treeEventIds[ev.id]
                              ? 'text-amber-300 bg-amber-500/20 border border-amber-500/30'
                              : 'text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 hover:bg-emerald-500/20'
                          }`}
                          title={treeEventIds[ev.id] ? "切换回代码文本视图" : "结构化折叠视图"}
                          aria-label={treeEventIds[ev.id] ? "代码视图" : "结构化视图"}
                        >
                          {treeEventIds[ev.id] ? (
                            <Code2 className="w-3 h-3 text-amber-400" />
                          ) : (
                            <ListTree className="w-3 h-3 text-emerald-400" />
                          )}
                        </button>
                      )}

                      <span className="text-[11px] text-gray-500 font-mono">#{ev.seq ?? index + 1}</span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] text-gray-500 font-mono">{ev.timeStr}</span>
                      <span className="text-[11px] text-gray-500 font-mono">{ev.size} B</span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopyEvent(ev);
                        }}
                        className="p-1 hover:bg-hover rounded text-gray-400 hover:text-white transition"
                        title="复制"
                      >
                        {copiedId === ev.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Event Body */}
                  {isExpanded && (
                    <div className="p-3 bg-canvas/40">
                      {isDone ? (
                        <div className="flex items-center gap-2 py-1 px-2.5 rounded bg-amber-500/10 border border-amber-500/20 text-amber-400 font-mono text-xs w-fit">
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span>[DONE] 流式响应传输结束</span>
                        </div>
                      ) : ev.isJson && treeEventIds[ev.id] ? (
                        <div className="rounded border border-line/60 bg-surface/50 overflow-hidden max-h-96">
                          <JsonCodeEditor
                            value={ev.prettyData || formatResponseText(ev.data, 'json')}
                            readOnly={true}
                            format="json"
                            showToolbar={false}
                            minHeight="80px"
                            className="border-none rounded-none max-h-96"
                          />
                        </div>
                      ) : ev.isJson && ev.prettyData ? (
                        filterText.trim() ? (
                          <pre className="font-mono text-xs leading-relaxed max-h-96 overflow-y-auto select-text whitespace-pre-wrap break-all text-gray-200">
                            {renderHighlightedText(ev.prettyData, filterText)}
                          </pre>
                        ) : (
                          <pre className="font-mono text-xs leading-relaxed max-h-96 overflow-y-auto select-text whitespace-pre-wrap break-all">
                            {highlightJson(ev.prettyData)}
                          </pre>
                        )
                      ) : (
                        <pre className="font-mono text-xs text-gray-200 whitespace-pre-wrap break-all leading-relaxed max-h-96 overflow-y-auto select-text">
                          {renderHighlightedText(ev.data, filterText)}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* Raw Wire Protocol Stream */
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto bg-canvas/60 font-mono text-xs select-text"
        >
          {errorMessage && (
            <div className="m-3 p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center gap-2 text-rose-400 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {visibleEvents.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-500 gap-2 py-12">
              <Activity className="w-10 h-10 text-gray-600 stroke-1" />
              <div className="text-xs font-medium text-gray-400">
                {filterText.trim() && filterOnly
                  ? '没有找到匹配搜索条件的 SSE 报文'
                  : status === 'connecting'
                  ? '正在连接 SSE 服务器，请稍候...'
                  : status === 'connected'
                  ? '已建立连接，等待服务器推送事件流...'
                  : '暂无事件流，请在顶部配置 URL 并点击“发起流式请求”'}
              </div>
              <div className="text-[11px] text-gray-600">
                原始报文模式将直接展示 event: / data: / id: 协议数据与匹配高亮
              </div>
            </div>
          ) : (
            <div className="p-3 space-y-3">
              {visibleEvents.map((ev, index) => {
                const rawBlock = formatEventRawBlock(ev);
                const isMatch = matchedEventIdSet.has(ev.id);
                const isCurrentMatch = ev.id === currentMatchEventId;

                return (
                  <div
                    id={`sse-ev-${ev.id}`}
                    key={ev.id}
                    className={`stream-item-perf p-3 rounded-lg bg-subtle/25 border transition-all duration-150 group relative ${
                      isCurrentMatch
                        ? 'ring-2 ring-accent/90 shadow-lg shadow-accent/10 border-accent/50 bg-subtle/50'
                        : isMatch
                        ? 'ring-1 ring-accent/40 border-accent/30'
                        : 'border-line/50 hover:border-accent/40 hover:bg-subtle/40'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] text-gray-500 mb-2 pb-1.5 border-b border-line/30 select-none">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-gray-400 font-medium">#{ev.seq ?? index + 1}</span>
                        <span className="text-gray-600">•</span>
                        <span className="font-mono text-gray-400">{ev.timeStr}</span>
                        <span className="text-gray-600">•</span>
                        <span className="font-mono text-gray-500">{ev.size} B</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(rawBlock);
                          onRawCopied(ev.id, `已复制第 #${ev.seq ?? index + 1} 条原始报文`);
                        }}
                        className="opacity-0 group-hover:opacity-100 px-2 py-0.5 rounded bg-subtle hover:bg-hover border border-line text-gray-300 hover:text-white flex items-center gap-1 transition text-[11px]"
                        title="复制"
                      >
                        {copiedId === ev.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            <span className="text-emerald-400">已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>复制</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div
                      className={`font-mono text-xs select-text ${
                        wrapRawLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre overflow-x-auto'
                      }`}
                    >
                      {rawBlock.split('\n').map((line, idx) => renderHighlightedRawLine(line, idx, filterText))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
