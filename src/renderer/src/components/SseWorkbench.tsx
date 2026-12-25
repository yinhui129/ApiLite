import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Play,
  Square,
  Save,
  ChevronDown,
  Code2,
  BookmarkPlus,
  Folder,
} from 'lucide-react';
import { ApiDetail, ApiTreeNode, GlobalParams, HttpMethod, HttpResponseResult, KeyValueItem, SseEventItem } from '../../../common/types';
import { ParamUtils } from '../../../common/paramUtils';
import { UrlUtils } from '../../../common/urlUtils';
import { DataImporters } from '../../../common/importers';
import { VariableItem, VariableInput } from './VariableInput';
import { RequestEditor } from './RequestEditor';
import { ResponseViewer } from './ResponseViewer';
import { Tooltip } from './Tooltip';
import { useFeedback } from './FeedbackContext';
import { CodeDrawer } from './CodeDrawer';
import { MoveToModal } from './MoveToModal';
import { SseStreamPanel, formatEventRawBlock } from './SseStreamPanel';
import { encodeUtf8ToBase64 } from '../../../common/responseUtils';

export type { SseEventItem };
export { formatEventRawBlock };

/** 长连接最多保留的事件数，避免无限增长占用内存并拖慢列表渲染。 */
const MAX_SSE_EVENTS = 2000;


interface SseWorkbenchProps {
  api: ApiDetail;
  availableVars?: Record<string, VariableItem>;
  onChange: (updated: ApiDetail) => void;
  onSave: () => void;
  onSaveAs?: () => void;
  isDirty?: boolean;
  preUrl?: string;
  envVars?: Record<string, string>;
  globalVars?: Record<string, string>;
  treeItems?: ApiTreeNode[];
  folderDetails?: Record<string, any>;
  globalParams?: GlobalParams;
  onMoveApi?: (targetId: string, newParentId: string) => Promise<void> | void;
  onSseSnapshot?: (targetId: string, response: HttpResponseResult | null, events: SseEventItem[]) => void;
}

export const SseWorkbench: React.FC<SseWorkbenchProps> = ({
  api,
  availableVars = {},
  onChange,
  onSave,
  onSaveAs,
  isDirty = false,
  preUrl = '',
  envVars = {},
  globalVars = {},
  treeItems = [],
  folderDetails = {},
  globalParams,
  onMoveApi,
  onSseSnapshot,
}) => {
  const { toast } = useFeedback();
  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);

  const allVars = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const [k, v] of Object.entries(availableVars || {})) {
      map[k] = v.value;
    }
    for (const [k, v] of Object.entries(globalVars || {})) {
      map[k] = v;
    }
    for (const [k, v] of Object.entries(envVars || {})) {
      map[k] = v;
    }
    return map;
  }, [availableVars, globalVars, envVars]);

  const interpolate = (val: string): string => {
    if (!val || typeof val !== 'string') return val;
    return val.replace(/\{\{([^{}]+)\}\}/g, (_, key) => {
      const k = key.trim();
      return allVars[k] !== undefined ? allVars[k] : `{{${key}}}`;
    });
  };

  // Connection & Stream State
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [events, setEvents] = useState<SseEventItem[]>(() => api.response?.savedSseEvents || []);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [connectedTime, setConnectedTime] = useState<number | null>(null);
  const [elapsedDuration, setElapsedDuration] = useState('00:00');
  const [totalBytes, setTotalBytes] = useState(() => api.response?.savedResponse?.sizeBytes || 0);
  const [cumulativeEventsCount, setCumulativeEventsCount] = useState<number>(() => (api.response?.savedSseEvents || []).length);

  // Response snapshot for unified ResponseViewer tabs (headers, actual, console, examples)
  const [sseResponse, setSseResponse] = useState<HttpResponseResult | null>(() => api.response?.savedResponse || null);
  const [isCodeDrawerOpen, setIsCodeDrawerOpen] = useState(false);

  const savedSnapshotRef = useRef({
    response: api.response?.savedResponse || null,
    events: api.response?.savedSseEvents || [],
  });
  savedSnapshotRef.current = {
    response: api.response?.savedResponse || null,
    events: api.response?.savedSseEvents || [],
  };

  useEffect(() => {
    onSseSnapshot?.(api.target_id, sseResponse, events);
  }, [api.target_id, sseResponse, events, onSseSnapshot]);

  // Compute all implicit / inherited parameters from global params, parent folders, Auth, and SSE system defaults
  const { headers: inheritedHeaders, query: inheritedQuery } = React.useMemo(() => {
    return ParamUtils.computeImplicitParams(api, treeItems, folderDetails, { isSse: true, globalParams });
  }, [api, treeItems, folderDetails, globalParams]);

  // Current folder name lookup
  const currentFolderName = React.useMemo(() => {
    const treeNode = (treeItems || []).find((t) => t.target_id === api.target_id);
    const parentId = (treeNode && treeNode.parent_id !== undefined) ? treeNode.parent_id : (api.parent_id || '0');
    if (!parentId || parentId === '0') return '根目录';
    const parentNode = (treeItems || []).find((t) => t.target_id === parentId);
    return parentNode?.name || '指定目录';
  }, [api.target_id, api.parent_id, treeItems]);

  // Streaming real-time area UI state
  const [filterText, setFilterText] = useState('');
  const [filterOnly, setFilterOnly] = useState(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const sseSearchInputRef = useRef<HTMLInputElement>(null);
  const [selectedEventType, setSelectedEventType] = useState<string>('all');
  const [autoScroll, setAutoScroll] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedEvents, setExpandedEvents] = useState<Record<string, boolean>>({});
  const [treeEventIds, setTreeEventIds] = useState<Record<string, boolean>>({});

  // View mode inside streaming response body: 'pretty' (美化响应) vs 'raw' (原始报文)
  const [responseViewMode, setResponseViewMode] = useState<'pretty' | 'raw'>('pretty');
  const [wrapRawLines, setWrapRawLines] = useState<boolean>(true);
  const [allExpanded, setAllExpanded] = useState<boolean>(true);

  // Vertical split resizer state between RequestEditor and ResponseViewer
  const [reqHeightPercent, setReqHeightPercent] = useState<number>(42);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const splitContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      const relativeY = e.clientY - rect.top;
      const totalH = rect.height;
      if (totalH > 0) {
        const percent = Math.min(Math.max((relativeY / totalH) * 100, 15), 85);
        setReqHeightPercent(percent);
      }
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'row-resize';

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, [isDragging]);

  const abortControllerRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<any>(null);
  const currentStreamIdRef = useRef<string | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  // Performance & Capacity Refs
  const sseSeqRef = useRef<number>(0);
  const pendingEventsRef = useRef<SseEventItem[]>([]);
  const sseRafIdRef = useRef<number | null>(null);
  const pendingBytesRef = useRef(0);

  // Flush queued events into React state in a high-efficiency RAF batch without frame limit
  const flushPendingSseEvents = () => {
    if (sseRafIdRef.current) {
      cancelAnimationFrame(sseRafIdRef.current);
      sseRafIdRef.current = null;
    }
    if (pendingEventsRef.current.length === 0) return;

    const batch = pendingEventsRef.current;
    pendingEventsRef.current = [];
    const bytes = pendingBytesRef.current;
    pendingBytesRef.current = 0;

    setEvents((prev) => {
      const next = [...prev, ...batch];
      return next.length > MAX_SSE_EVENTS ? next.slice(-MAX_SSE_EVENTS) : next;
    });
    if (bytes > 0) {
      setTotalBytes((prev) => prev + bytes);
      setSseResponse((prev) => (prev ? { ...prev, sizeBytes: (prev.sizeBytes || 0) + bytes } : prev));
    }
  };

  // Clean up RAF on unmount
  useEffect(() => {
    return () => {
      if (sseRafIdRef.current) {
        cancelAnimationFrame(sseRafIdRef.current);
      }
    };
  }, []);

  // Auto scroll effect
  useEffect(() => {
    if (autoScroll && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [events, autoScroll]);

  // Elapsed duration timer
  useEffect(() => {
    if (status === 'connected' && connectedTime) {
      timerRef.current = setInterval(() => {
        const diff = Math.floor((Date.now() - connectedTime) / 1000);
        const mins = String(Math.floor(diff / 60)).padStart(2, '0');
        const secs = String(diff % 60).padStart(2, '0');
        setElapsedDuration(`${mins}:${secs}`);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [status, connectedTime]);

  // Clean up on unmount or api change
  // Clean up and reset stream state on unmount or api change: avoids cross-talk
  useEffect(() => {
    if (currentStreamIdRef.current && window.ApiLiteAPI?.stopSseStream) {
      window.ApiLiteAPI.stopSseStream(currentStreamIdRef.current);
      currentStreamIdRef.current = null;
    }
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (timerRef.current) {
      clearInterval(timerRef.current);
    }
    sseSeqRef.current++;
    const initialEvents = savedSnapshotRef.current.events || [];
    const initialResp = savedSnapshotRef.current.response || null;
    setEvents(initialEvents);
    setCumulativeEventsCount(initialEvents.length);
    pendingEventsRef.current = [];
    pendingBytesRef.current = 0;
    setSseResponse(initialResp);
    setStatus('idle');
    setTotalBytes(initialResp?.sizeBytes || 0);
    setFilterText('');
    setActiveMatchIndex(0);

    if (api?.url && api.url.includes('?')) {
      const currentQuery = api.request?.query?.parameter || [];
      const currentPath = api.request?.path?.parameter || [];
      const { cleanUrl, queryParams } = UrlUtils.syncUrlToParams(api.url, currentQuery);
      const pathParams = UrlUtils.extractPathParams(cleanUrl, currentPath);
      onChange({
        ...api,
        url: cleanUrl,
        request: {
          ...api.request,
          query: { parameter: queryParams },
          path: { parameter: pathParams },
        },
      });
      return;
    }

    if (api?.url) {
      const currentPath = api.request?.path?.parameter || [];
      const extracted = UrlUtils.extractPathParams(api.url, currentPath);
      const keysExtracted = extracted.map((p) => p.key).sort().join(',');
      const keysCurrent = currentPath.map((p) => p.key).sort().join(',');
      if (keysExtracted !== keysCurrent) {
        onChange({
          ...api,
          request: {
            ...api.request,
            path: { parameter: extracted },
          },
        });
      }
    }

    return () => {
      if (currentStreamIdRef.current && window.ApiLiteAPI?.stopSseStream) {
        window.ApiLiteAPI.stopSseStream(currentStreamIdRef.current);
      }
      if (cleanupListenersRef.current) {
        cleanupListenersRef.current();
        cleanupListenersRef.current = null;
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [api.target_id]);

  const methodColors: Record<HttpMethod, string> = {
    GET: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    POST: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
    PUT: 'text-blue-400 bg-blue-500/10 border-blue-500/30',
    DELETE: 'text-rose-400 bg-rose-500/10 border-rose-500/30',
    PATCH: 'text-purple-400 bg-purple-500/10 border-purple-500/30',
    HEAD: 'text-teal-400 bg-teal-500/10 border-teal-500/30',
    OPTIONS: 'text-gray-400 bg-gray-500/10 border-gray-500/30',
  };


  // Interpolate URL with variables, apply path parameters, and ensure valid protocol
  const resolveUrl = (
    rawUrl: string,
    pathParams?: KeyValueItem[]
  ): { fullUrl: string; appliedPathParams: Record<string, string> } => {
    const finalUrl = (rawUrl || '').trim();
    if (!finalUrl) return { fullUrl: '', appliedPathParams: {} };
    const { url: pathApplied, appliedParams } = UrlUtils.applyPathParams(
      finalUrl,
      pathParams ?? api.request?.path?.parameter,
      interpolate
    );
    const fullUrl = UrlUtils.buildRequestUrl(pathApplied, preUrl);
    return { fullUrl, appliedPathParams: appliedParams };
  };

  // URL input handler with automatic cURL command detection & URL -> Query & Path parameter sync
  const handleUrlChange = (newUrl: string) => {
    if (DataImporters.isCurl(newUrl)) {
      try {
        const parsedApi = DataImporters.curlToApiDetail(newUrl, api, preUrl);
        onChange(parsedApi);
        return;
      } catch (err: any) {
        console.error('Failed to parse curl from input:', err);
      }
    }

    const currentQuery = api.request?.query?.parameter || [];
    const currentPath = api.request?.path?.parameter || [];
    const { cleanUrl, queryParams } = UrlUtils.syncUrlToParams(newUrl, currentQuery);
    const pathParams = UrlUtils.extractPathParams(cleanUrl, currentPath);

    onChange({
      ...api,
      url: cleanUrl,
      request: {
        ...api.request,
        query: { parameter: queryParams },
        path: { parameter: pathParams },
      },
    });
  };

  const handleUrlPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pastedText = e.clipboardData.getData('text');
    if (DataImporters.isCurl(pastedText)) {
      e.preventDefault();
      try {
        const parsedApi = DataImporters.curlToApiDetail(pastedText, api, preUrl);
        onChange(parsedApi);
      } catch (err: any) {
        console.error('Failed to parse pasted curl:', err);
      }
    }
  };

  const processSseChunk = (
    chunk: string,
    state: { buffer: string }
  ): SseEventItem[] => {
    state.buffer += chunk;
    const messages = state.buffer.split(/\r?\n\r?\n/);
    state.buffer = messages.pop() || '';

    const newItems: SseEventItem[] = [];
    for (const msg of messages) {
      if (!msg.trim()) continue;

      let currentEvent = 'message';
      let currentId: string | undefined = undefined;
      const dataLines: string[] = [];

      const lines = msg.split(/\r?\n/);
      for (const line of lines) {
        if (line.startsWith(':')) {
          continue;
        } else if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        } else if (line.startsWith('id:')) {
          currentId = line.slice(3).trim();
        }
      }

      // Skip pure heartbeat / comment frames (e.g. :ok)
      if (dataLines.length === 0 && !currentId && currentEvent === 'message') {
        continue;
      }

      const rawData = dataLines.join('\n');
      let isJson: boolean;
      let prettyData: string;
      try {
        const parsed = JSON.parse(rawData);
        isJson = true;
        prettyData = JSON.stringify(parsed, null, 2);
      } catch {
        isJson = false;
        prettyData = rawData;
      }

      const now = new Date();
      const timeStr =
        now.toTimeString().split(' ')[0] +
        '.' +
        String(now.getMilliseconds()).padStart(3, '0');

      sseSeqRef.current += 1;

      newItems.push({
        id: `sse-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        seq: sseSeqRef.current,
        eventId: currentId,
        event: currentEvent,
        data: rawData,
        prettyData,
        timestamp: Date.now(),
        timeStr,
        size: new TextEncoder().encode(msg).length,
        raw: msg,
        isJson,
      });
    }
    return newItems;
  };

  const handleDisconnect = () => {
    flushPendingSseEvents();
    if (currentStreamIdRef.current && window.ApiLiteAPI?.stopSseStream) {
      window.ApiLiteAPI.stopSseStream(currentStreamIdRef.current);
      currentStreamIdRef.current = null;
    }
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setStatus('idle');
    setSseResponse((prev) =>
      prev
        ? {
            ...prev,
            logs: [...(prev.logs || []), `[${new Date().toLocaleTimeString()}] 已断开 SSE 连接`],
          }
        : prev
    );
    toast.info('已主动断开 SSE 连接');
  };

  const handleStartStream = async () => {
    if (status === 'connecting' || status === 'connected') {
      handleDisconnect();
      return;
    }

    setErrorMessage(null);
    const { fullUrl: resolvedUrl, appliedPathParams: pathRecord } = resolveUrl(
      api.url,
      api.request?.path?.parameter
    );
    if (!resolvedUrl) {
      toast.error('请输入有效的 SSE 请求 URL 地址');
      return;
    }

    // Reset previous connection state cleanly so only current request data is shown
    setEvents([]);
    setSseResponse(null);
    pendingEventsRef.current = [];
    pendingBytesRef.current = 0;
    sseSeqRef.current = 0;
    setTotalBytes(0);
    setCumulativeEventsCount(0);
    setFilterText('');
    setActiveMatchIndex(0);
    setSelectedEventType('all');

    setStatus('connecting');

    try {
      // Construct URL with query parameters (including inherited query params)
      const [cleanResolvedUrl, existingQuery] = resolvedUrl.split('?', 2);
      const urlObj = new URL(cleanResolvedUrl);
      const queryParams = api.request?.query?.parameter || [];
      const queryRecord: Record<string, string | string[]> = {};
      const isCheckedSseItem = (c: any) =>
        c && (c.is_checked === undefined || c.is_checked === 1 || c.is_checked === true || c.is_checked === '1');

      if (existingQuery) {
        const sp = new URLSearchParams(existingQuery);
        sp.forEach((val, key) => {
          const hasInDirect = queryParams.some(
            (p) => isCheckedSseItem(p) && p.key === key && (p.value || '') === val
          );
          const hasInInherited = inheritedQuery.some(
            (p) => !p.overridden && p.is_checked !== -1 && p.key === key && (p.value || '') === val
          );
          if (!hasInDirect && !hasInInherited) {
            urlObj.searchParams.append(key, val);
            queryRecord[key] = val;
          }
        });
      }

      for (const inh of inheritedQuery) {
        if (!inh.overridden && inh.is_checked !== -1 && inh.key) {
          const interpKey = interpolate(inh.key);
          const interpVal = interpolate(inh.value || '');
          urlObj.searchParams.append(interpKey, interpVal);
          if (queryRecord[interpKey] !== undefined) {
            queryRecord[interpKey] = Array.isArray(queryRecord[interpKey])
              ? [...(queryRecord[interpKey] as string[]), interpVal]
              : [queryRecord[interpKey] as string, interpVal];
          } else {
            queryRecord[interpKey] = interpVal;
          }
        }
      }

      for (const p of queryParams) {
        if (isCheckedSseItem(p) && p.key) {
          const interpKey = interpolate(p.key);
          const interpVal = interpolate(p.value || '');

          if ((p.data_type === 'array' || p.type === 'array') && interpVal.startsWith('[') && interpVal.endsWith(']')) {
            try {
              const parsed = JSON.parse(interpVal);
              if (Array.isArray(parsed)) {
                for (const elem of parsed) {
                  const elemStr = String(elem);
                  urlObj.searchParams.append(interpKey, elemStr);
                  if (queryRecord[interpKey] !== undefined) {
                    queryRecord[interpKey] = Array.isArray(queryRecord[interpKey])
                      ? [...(queryRecord[interpKey] as string[]), elemStr]
                      : [queryRecord[interpKey] as string, elemStr];
                  } else {
                    queryRecord[interpKey] = [elemStr];
                  }
                }
                continue;
              }
            } catch {}
          }

          urlObj.searchParams.append(interpKey, interpVal);
          if (queryRecord[interpKey] !== undefined) {
            queryRecord[interpKey] = Array.isArray(queryRecord[interpKey])
              ? [...(queryRecord[interpKey] as string[]), interpVal]
              : [queryRecord[interpKey] as string, interpVal];
          } else {
            queryRecord[interpKey] = interpVal;
          }
        }
      }

      // Construct headers (including inherited headers) with case-insensitive deduplication
      const headerKeyLookup = new Map<string, string>();
      const headers: Record<string, string> = {};

      const setHeader = (k: string, v: string) => {
        if (!k) return;
        const lower = k.trim().toLowerCase();
        const existingKey = headerKeyLookup.get(lower);
        if (existingKey && existingKey !== k) {
          delete headers[existingKey];
        }
        headerKeyLookup.set(lower, k);
        headers[k] = v;
      };

      for (const inh of inheritedHeaders) {
        if (!inh.overridden && inh.is_checked !== -1 && inh.key) {
          setHeader(interpolate(inh.key), interpolate(inh.value || ''));
        }
      }
      const isAcceptDisabled = inheritedHeaders.some(
        (h) => h.source === 'system' && h.key === 'Accept' && h.is_checked === -1
      );
      const isCacheControlDisabled = inheritedHeaders.some(
        (h) => h.source === 'system' && h.key === 'Cache-Control' && h.is_checked === -1
      );
      if (!isAcceptDisabled) {
        setHeader('Accept', headers['Accept'] || 'text/event-stream, text/*, */*');
      }
      if (!isCacheControlDisabled) {
        setHeader('Cache-Control', headers['Cache-Control'] || 'no-cache');
      }

      const headerParams = api.request?.header?.parameter || [];
      for (const h of headerParams) {
        if (isCheckedSseItem(h) && h.key) {
          setHeader(interpolate(h.key), interpolate(h.value || ''));
        }
      }

      // Cookies (global cookies < API cookies, respecting disabled_inherited)
      const mergedSseApi = ParamUtils.mergeApiWithFolderParams(api, treeItems, folderDetails, globalParams);
      const shouldEncodeSseCookie = api.request?.cookie?.cookie_url_encode !== 0;
      const cookieStrings = (mergedSseApi.request?.cookie?.parameter || [])
        .filter((c) => isCheckedSseItem(c) && c.key)
        .map((c) => {
          const ck = interpolate(c.key);
          const cv = interpolate(c.value || '');
          return `${ck}=${shouldEncodeSseCookie ? encodeURIComponent(cv) : cv}`;
        });
      if (cookieStrings.length > 0) {
        setHeader('Cookie', cookieStrings.join('; '));
      }

      // Auth headers (supports 'inherit' -> folder/global auth, respecting disabled_inherited)
      const auth = mergedSseApi.request?.auth;
      if (auth?.type === 'bearer' && auth.bearer?.token) {
        setHeader('Authorization', `Bearer ${interpolate(auth.bearer.token)}`);
      } else if (auth?.type === 'basic' && auth.basic?.username) {
        const creds = encodeUtf8ToBase64(`${interpolate(auth.basic.username)}:${interpolate(auth.basic.password || '')}`);
        setHeader('Authorization', `Basic ${creds}`);
      } else if (auth?.type === 'apikey' && auth.apikey?.key && auth.apikey?.value) {
        const k = interpolate(auth.apikey.key);
        const v = interpolate(auth.apikey.value);
        if (auth.apikey.in === 'header') {
          setHeader(k, v);
        } else {
          urlObj.searchParams.append(k, v);
        }
      }

      // Request Body (for POST/PUT/PATCH/DELETE)
      const method = api.method || 'GET';
      let body: string | undefined = undefined;
      const bodyMode = api.request?.body?.mode || 'none';
      if (method !== 'GET' && method !== 'HEAD') {
        if (bodyMode === 'raw') {
          body = interpolate(api.request?.body?.raw || '');
          if (!headers['Content-Type']) {
            const rawType = api.request?.body?.raw_type || 'json';
            setHeader(
              'Content-Type',
              rawType === 'json'
                ? 'application/json'
                : rawType === 'xml'
                ? 'application/xml'
                : 'text/plain'
            );
          }
        } else if (bodyMode === 'urlencoded') {
          const mergedItems = (mergedSseApi.request?.body?.urlencoded?.length
            ? mergedSseApi.request.body.urlencoded
            : mergedSseApi.request?.body?.parameter) || [];
          const searchParams = new URLSearchParams();
          for (const item of mergedItems.filter((i) => isCheckedSseItem(i) && i.key)) {
            searchParams.append(interpolate(item.key), interpolate(item.value || ''));
          }
          body = searchParams.toString();
          if (!headers['Content-Type']) {
            setHeader('Content-Type', 'application/x-www-form-urlencoded');
          }
        } else if (bodyMode === 'form-data') {
          const mergedItems = mergedSseApi.request?.body?.parameter || [];
          const searchParams = new URLSearchParams();
          for (const item of mergedItems.filter((i) => isCheckedSseItem(i) && i.key)) {
            searchParams.append(interpolate(item.key), interpolate(item.value || ''));
          }
          body = searchParams.toString();
          // SSE 后端仅传输字符串体，form-data 按 urlencoded 形式发送并显式声明类型，避免服务端误判。
          if (!headers['Content-Type']) {
            setHeader('Content-Type', 'application/x-www-form-urlencoded');
          }
        }
      }

      const reqTimeStr = new Date().toLocaleTimeString();
      const initialLogs: string[] = [
        `[${reqTimeStr}] [REQ] 发起 SSE 连接: ${method} ${urlObj.toString()}`,
      ];
      if (Object.keys(headers).length > 0) {
        initialLogs.push(`[${reqTimeStr}] [REQ-HEADER] ${JSON.stringify(headers)}`);
      }
      if (Object.keys(queryRecord).length > 0) {
        initialLogs.push(`[${reqTimeStr}] [REQ-QUERY] ${JSON.stringify(queryRecord)}`);
      }
      if (Object.keys(pathRecord).length > 0) {
        initialLogs.push(`[${reqTimeStr}] [REQ-PATH] ${JSON.stringify(pathRecord)}`);
      }
      if (bodyMode !== 'none' && body) {
        initialLogs.push(`[${reqTimeStr}] [REQ-BODY] (mode: ${bodyMode}) ${body}`);
      }

      // Initial response state with actual request snapshot
      const initialResponse: HttpResponseResult = {
        statusCode: 0,
        statusText: 'Connecting...',
        timeMs: 0,
        sizeBytes: 0,
        headers: {},
        cookies: [],
        data: null,
        rawText: '',
        actualRequest: {
          url: api.url,
          fullUrl: urlObj.toString(),
          method,
          headers,
          queryParams: queryRecord,
          pathParams: pathRecord,
          bodyMode,
          bodyData: body,
        },
        logs: initialLogs,
      };
      setSseResponse(initialResponse);

      // Prefer Node.js native streaming IPC bridge (bypasses CORS, preflight & browser limits)
      if (window.ApiLiteAPI?.startSseStream) {
        const streamId = `sse-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        currentStreamIdRef.current = streamId;
        const parserState = { buffer: '' };

        const unsubs: Array<() => void> = [];

        unsubs.push(
          window.ApiLiteAPI.onSseConnected(streamId, (info: { statusCode: number; headers: any }) => {
            const resTime = new Date().toLocaleTimeString();
            setStatus('connected');
            setConnectedTime(Date.now());
            setSseResponse((prev) => ({
              ...(prev || initialResponse),
              statusCode: info?.statusCode || 200,
              statusText: 'OK (EventStream)',
              headers: info?.headers || {},
              logs: [
                ...(prev?.logs || []),
                `[${resTime}] [RES] SSE 连接成功建立 (HTTP ${info?.statusCode || 200})`,
                ...(info?.headers && Object.keys(info.headers).length > 0
                  ? [`[${resTime}] [RES-HEADER] ${JSON.stringify(info.headers)}`]
                  : []),
              ],
            }));
            toast.success('已成功连接 SSE 事件流');
          })
        );

        unsubs.push(
          window.ApiLiteAPI.onSseChunk(streamId, (chunk: string) => {
            pendingBytesRef.current += new TextEncoder().encode(chunk).length;
            const newEvents = processSseChunk(chunk, parserState);
            if (newEvents.length > 0) {
              setCumulativeEventsCount((prev) => prev + newEvents.length);
              pendingEventsRef.current.push(...newEvents);
              if (!sseRafIdRef.current) {
                sseRafIdRef.current = requestAnimationFrame(flushPendingSseEvents);
              }
            }
          })
        );

        unsubs.push(
          window.ApiLiteAPI.onSseEnd(streamId, () => {
            flushPendingSseEvents();
            if (cleanupListenersRef.current) {
              cleanupListenersRef.current();
              cleanupListenersRef.current = null;
            }
            currentStreamIdRef.current = null;
            setStatus('idle');
            setSseResponse((prev) =>
              prev
                ? {
                    ...prev,
                    logs: [...(prev.logs || []), `[${new Date().toLocaleTimeString()}] SSE 事件流已结束`],
                  }
                : prev
            );
            toast.info('SSE 事件流已结束');
          })
        );

        unsubs.push(
          window.ApiLiteAPI.onSseError(streamId, (err: string) => {
            flushPendingSseEvents();
            if (cleanupListenersRef.current) {
              cleanupListenersRef.current();
              cleanupListenersRef.current = null;
            }
            currentStreamIdRef.current = null;
            const errTime = new Date().toLocaleTimeString();
            setStatus('error');
            setErrorMessage(err);
            setSseResponse((prev) =>
              prev
                ? {
                    ...prev,
                    statusCode: prev.statusCode || 500,
                    statusText: 'Error',
                    error: err,
                    logs: [...(prev.logs || []), `[${errTime}] [ERROR] SSE 连接异常: ${err}`],
                  }
                : prev
            );
            toast.error(`SSE 连接失败: ${err}`);
          })
        );

        cleanupListenersRef.current = () => {
          unsubs.forEach((fn) => fn());
        };

        const started = await window.ApiLiteAPI.startSseStream(streamId, {
          url: urlObj.toString(),
          method,
          headers,
          body,
          rejectUnauthorized: localStorage.getItem('ApiLite:ssl:rejectUnauthorized') !== 'false',
        });

        if (!started) {
          throw new Error('启动 SSE 连接失败');
        }
      } else {
        // Fallback for non-Electron / web environments
        const abortController = new AbortController();
        abortControllerRef.current = abortController;

        const response = await fetch(urlObj.toString(), {
          method,
          headers,
          body,
          signal: abortController.signal,
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status} ${response.statusText}`);
        }

        if (!response.body) {
          throw new Error('服务器未返回可读取的流式响应体 (response.body is null)');
        }

        setStatus('connected');
        setConnectedTime(Date.now());
        const resHeaders: Record<string, string> = {};
        response.headers.forEach((v, k) => {
          resHeaders[k] = v;
        });

        const resTime = new Date().toLocaleTimeString();
        setSseResponse((prev) => ({
          ...(prev || initialResponse),
          statusCode: response.status,
          statusText: response.statusText || 'OK',
          headers: resHeaders,
          logs: [
            ...(prev?.logs || []),
            `[${resTime}] [RES] SSE 连接成功建立 (HTTP ${response.status})`,
            ...(Object.keys(resHeaders).length > 0
              ? [`[${resTime}] [RES-HEADER] ${JSON.stringify(resHeaders)}`]
              : []),
          ],
        }));
        toast.success('已成功连接 SSE 事件流');

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        const parserState = { buffer: '' };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          const chunk = decoder.decode(value, { stream: true });
          pendingBytesRef.current += value.length;

          const newEvents = processSseChunk(chunk, parserState);
          if (newEvents.length > 0) {
            setCumulativeEventsCount((prev) => prev + newEvents.length);
            pendingEventsRef.current.push(...newEvents);
            if (!sseRafIdRef.current) {
              sseRafIdRef.current = requestAnimationFrame(flushPendingSseEvents);
            }
          }
        }

        flushPendingSseEvents();
        setStatus('idle');
        setSseResponse((prev) =>
          prev
            ? {
                ...prev,
                logs: [...(prev.logs || []), `[${new Date().toLocaleTimeString()}] SSE 事件流已结束`],
              }
            : prev
        );
        toast.info('SSE 事件流已正常结束');
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        setStatus('idle');
      } else {
        const errTime = new Date().toLocaleTimeString();
        setStatus('error');
        setErrorMessage(err.message || '连接失败');
        setSseResponse((prev) =>
          prev
            ? {
                ...prev,
                statusCode: prev.statusCode || 500,
                statusText: 'Error',
                error: err.message || '连接失败',
                logs: [...(prev.logs || []), `[${errTime}] [ERROR] SSE 连接失败: ${err.message || err}`],
              }
            : prev
        );
        toast.error(`SSE 连接失败: ${err.message || err}`);
      }
    } finally {
      abortControllerRef.current = null;
    }
  };

  const toggleAllExpanded = () => {
    const nextState = !allExpanded;
    setAllExpanded(nextState);
    const newMap: Record<string, boolean> = {};
    for (const ev of events) {
      newMap[ev.id] = nextState;
    }
    setExpandedEvents(newMap);
  };

  const handleClearEvents = () => {
    if (sseRafIdRef.current) {
      cancelAnimationFrame(sseRafIdRef.current);
      sseRafIdRef.current = null;
    }
    pendingEventsRef.current = [];
    pendingBytesRef.current = 0;
    setEvents([]);
    setTotalBytes(0);
    setCumulativeEventsCount(0);
    sseSeqRef.current = 0;
    setExpandedEvents({});
    setSseResponse((prev) => (prev ? { ...prev, sizeBytes: 0 } : null));
    toast.success('已清空事件列表与统计');
  };

  const handleCopyEvent = (ev: SseEventItem) => {
    const textToCopy = ev.prettyData || ev.data;
    navigator.clipboard.writeText(textToCopy);
    setCopiedId(ev.id);
    setTimeout(() => setCopiedId(null), 1500);
    toast.success('已复制事件数据');
  };

  const toggleExpand = (id: string) => {
    setExpandedEvents((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Distinct event types
  const distinctEventTypes = useMemo(() => {
    const set = new Set<string>();
    for (const e of events) set.add(e.event);
    return Array.from(set);
  }, [events]);

  // Search matching predicate covering all SSE event content (event name, event ID, data, timeStr, seq, raw)
  const sseEventMatchesQuery = (ev: SseEventItem, query: string): boolean => {
    if (!query) return false;
    const q = query.toLowerCase();
    if (ev.data && ev.data.toLowerCase().includes(q)) return true;
    if (ev.event && ev.event.toLowerCase().includes(q)) return true;
    if (ev.eventId && ev.eventId.toLowerCase().includes(q)) return true;
    if (ev.timeStr && ev.timeStr.toLowerCase().includes(q)) return true;
    if (ev.seq !== undefined && String(ev.seq).includes(q)) return true;
    if (ev.raw && ev.raw.toLowerCase().includes(q)) return true;
    return false;
  };

  // Visible events depending on event type filter and filterOnly mode
  const visibleEvents = useMemo(() => {
    const trimmed = filterText.trim();
    return events.filter((ev) => {
      if (selectedEventType !== 'all' && ev.event !== selectedEventType) {
        return false;
      }
      if (filterOnly && trimmed) {
        return sseEventMatchesQuery(ev, trimmed);
      }
      return true;
    });
  }, [events, selectedEventType, filterOnly, filterText]);

  // Matching event IDs within currently visible events
  const matchedEventIds = useMemo(() => {
    const trimmed = filterText.trim();
    if (!trimmed) return [];
    return visibleEvents.filter((ev) => sseEventMatchesQuery(ev, trimmed)).map((ev) => ev.id);
  }, [visibleEvents, filterText]);

  const currentMatchEventId = matchedEventIds[activeMatchIndex] || null;

  const scrollToEvent = (evId: string) => {
    const el = document.getElementById(`sse-ev-${evId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const handleNextSseMatch = () => {
    if (matchedEventIds.length === 0) return;
    const nextIdx = (activeMatchIndex + 1) % matchedEventIds.length;
    setActiveMatchIndex(nextIdx);
    scrollToEvent(matchedEventIds[nextIdx]);
  };

  const handlePrevSseMatch = () => {
    if (matchedEventIds.length === 0) return;
    const prevIdx = (activeMatchIndex - 1 + matchedEventIds.length) % matchedEventIds.length;
    setActiveMatchIndex(prevIdx);
    scrollToEvent(matchedEventIds[prevIdx]);
  };

  // 原始报文只在复制时生成，避免每次事件到达都拼接全量字符串。
  const buildFullRawText = () => visibleEvents.map((ev) => formatEventRawBlock(ev)).join('\n\n');

  const handleCopyAll = () => {
    if (responseViewMode === 'raw') {
      navigator.clipboard.writeText(buildFullRawText());
      toast.success('已复制全部原始流式报文');
    } else {
      const all = visibleEvents
        .map((e) => `[${e.timeStr}] event: ${e.event}\ndata: ${e.prettyData || e.data}`)
        .join('\n\n');
      navigator.clipboard.writeText(all);
      toast.success('已复制全部美化事件流');
    }
  };

  const handleExportJson = () => {
    const exportData = {
      exportedAt: new Date().toISOString(),
      url: api.url,
      stats: {
        retainedCount: events.length,
        cumulativeEventsCount,
        totalBytes,
      },
      events,
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sse-events-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('已导出事件数据');
  };

  // Customized Real-time Streaming Body Component (for ResponseViewer's streamingBodySlot)
  const streamingBodySlot = (
    <SseStreamPanel
      status={status}
      errorMessage={errorMessage}
      responseViewMode={responseViewMode}
      setResponseViewMode={setResponseViewMode}
      filterText={filterText}
      setFilterText={setFilterText}
      filterOnly={filterOnly}
      setFilterOnly={setFilterOnly}
      activeMatchIndex={activeMatchIndex}
      setActiveMatchIndex={setActiveMatchIndex}
      sseSearchInputRef={sseSearchInputRef}
      handlePrevSseMatch={handlePrevSseMatch}
      handleNextSseMatch={handleNextSseMatch}
      matchedEventIds={matchedEventIds}
      distinctEventTypes={distinctEventTypes}
      selectedEventType={selectedEventType}
      setSelectedEventType={setSelectedEventType}
      events={events}
      allExpanded={allExpanded}
      toggleAllExpanded={toggleAllExpanded}
      wrapRawLines={wrapRawLines}
      setWrapRawLines={setWrapRawLines}
      autoScroll={autoScroll}
      setAutoScroll={setAutoScroll}
      handleCopyAll={handleCopyAll}
      handleExportJson={handleExportJson}
      handleClearEvents={handleClearEvents}
      scrollContainerRef={scrollContainerRef}
      visibleEvents={visibleEvents}
      expandedEvents={expandedEvents}
      treeEventIds={treeEventIds}
      setTreeEventIds={setTreeEventIds}
      currentMatchEventId={currentMatchEventId}
      toggleExpand={toggleExpand}
      handleCopyEvent={handleCopyEvent}
      onRawCopied={(id, msg) => {
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 1500);
        toast.success(msg);
      }}
      copiedId={copiedId}
    />
  );

  return (
    <div className="app-page-shell bg-canvas select-none">
      {/* Top Bar: Name & Actions */}
      <div className="app-page-header border-b border-line bg-subtle">
        <div className="flex items-center gap-2.5 flex-1 min-w-[180px]">
          <input
            type="text"
            value={api.name || ''}
            onChange={(e) => onChange({ ...api, name: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                (e.target as HTMLInputElement).blur();
                onSave();
              }
            }}
            placeholder="SSE 接口名称"
            className="bg-transparent border-none text-sm font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-accent px-2 py-0.5 rounded flex-1 min-w-[100px]"
          />
          {onMoveApi && (
            <button
              type="button"
              onClick={() => setIsMoveModalOpen(true)}
              className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs bg-canvas/60 hover:bg-hover border border-line text-gray-400 hover:text-foreground transition group shrink-0"
              title="当前所属目录 (点击更换目录)"
            >
              <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="max-w-[clamp(80px,14vw,180px)] truncate">{currentFolderName}</span>
              <ChevronDown className="w-3 h-3 text-gray-500 group-hover:text-foreground shrink-0" />
            </button>
          )}
        </div>

        {/* Right side: Save As, Share, and Code Drawer buttons */}
        <div className="flex items-center gap-1.5 text-xs shrink-0">
          {onSaveAs && (
            <Tooltip content="另存为 (复制为新接口)" delayMs={400}>
              <button
                type="button"
                onClick={onSaveAs}
                className="p-1.5 hover:bg-hover rounded-lg border border-line text-gray-400 hover:text-foreground transition flex items-center justify-center"
                aria-label="另存为"
              >
                <BookmarkPlus className="w-4 h-4" />
              </button>
            </Tooltip>
          )}

          <Tooltip
            content={isCodeDrawerOpen ? '收起代码侧边栏' : '生成客户端代码 (右侧抽屉)'}
            delayMs={400}
          >
            <button
              type="button"
              onClick={() => setIsCodeDrawerOpen(!isCodeDrawerOpen)}
              className={`p-1.5 rounded-lg border transition flex items-center justify-center ${
                isCodeDrawerOpen
                  ? 'bg-accent/20 text-accent border-accent/40 shadow-sm'
                  : 'bg-subtle hover:bg-hover border-line text-accent hover:text-accent-hover'
              }`}
              aria-label="生成客户端代码"
            >
              <Code2 className="w-4 h-4" />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* URL & Connect Bar (Layout & styling unified with HTTP ApiWorkbench) */}
      <div className="px-3 py-2 bg-surface border-b border-line flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 min-w-0">
        {/* SSE HTTP Method selector (GET / POST per SSE spec) */}
        <select
          value={api.method === 'POST' ? 'POST' : 'GET'}
          onChange={(e) => onChange({ ...api, method: e.target.value as HttpMethod })}
          className={`h-10 w-[86px] px-1 rounded font-bold font-mono text-xs border appearance-none text-center focus:outline-none focus:ring-1 focus:ring-accent transition cursor-pointer shrink-0 select-none ${
            methodColors[api.method === 'POST' ? 'POST' : 'GET'] || 'text-gray-300 bg-subtle border-line'
          }`}
          title="切换 SSE 请求方法 (GET / POST)"
        >
          {(['GET', 'POST'] as const).map((m) => (
            <option
              key={m}
              value={m}
              className="bg-surface text-foreground font-mono font-bold text-xs py-1"
            >
              {m}
            </option>
          ))}
        </select>

        {/* URL Input with preUrl, VariableInput, Enter key shortcut */}
        <div className="flex-1 flex items-center bg-canvas border border-line focus-within:border-accent rounded px-3 h-10 transition min-w-[200px]">
          {preUrl && (
            <span
              className="text-gray-500 text-xs font-mono select-none mr-1.5 max-w-[40%] truncate shrink-0"
              title={preUrl}
            >
              {preUrl}
            </span>
          )}
          <VariableInput
            value={api.url || ''}
            onChange={handleUrlChange}
            onPaste={handleUrlPaste}
            availableVars={availableVars}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleStartStream();
              }
            }}
            placeholder="/api/stream 或 {{baseUrl}}/stream"
            className="w-full bg-transparent border-none text-xs text-foreground placeholder-gray-500 font-mono focus:outline-none"
          />
        </div>

        {/* Send / Stop Button */}
        <button
          type="button"
          onClick={handleStartStream}
          className={`h-10 px-4 rounded font-bold text-xs flex items-center gap-2 transition shrink-0 select-none ${
            status === 'connected'
              ? 'bg-rose-500 hover:bg-rose-600 text-white'
              : status === 'connecting'
              ? 'bg-accent hover:bg-accent-hover text-white'
              : 'bg-accent hover:bg-accent-hover text-white shadow-xs'
          }`}
          title="发起流式请求"
        >
          {status === 'connecting' ? (
            <>
              <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              <span>连接中...</span>
            </>
          ) : status === 'connected' ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>停止连接</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>发起流式请求</span>
            </>
          )}
        </button>

        {/* Save Button (Identical to HTTP) */}
        <button
          type="button"
          onClick={onSave}
          className={`h-10 px-3.5 rounded border bg-canvas hover:bg-hover font-bold text-xs flex items-center gap-1.5 transition shrink-0 select-none ${
            isDirty
              ? 'border-accent text-accent shadow-xs'
              : 'border-line text-foreground'
          }`}
          title="保存当前配置 (Ctrl+S)"
          aria-label="保存修改"
        >
          <Save className="w-3.5 h-3.5" />
          <span>保存</span>
          {isDirty && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse ml-0.5"
              title="有未保存修改"
            />
          )}
        </button>

      </div>

      {/* Main Split Area: Request Configuration (top) & Response Viewer (bottom) */}
      <div ref={splitContainerRef} className="flex-1 flex flex-col min-h-0 overflow-hidden relative">
        {/* Upper Area: Reusable HTTP Request Editor */}
        <div
          style={{ height: `${reqHeightPercent}%` }}
          className="flex flex-col bg-surface shrink-0 min-h-[90px] overflow-hidden"
        >
          <RequestEditor
            api={api}
            onChange={onChange}
            availableVars={availableVars}
            accentColor="accent"
            showScripts={false}
            treeItems={treeItems}
            folderDetails={folderDetails}
            globalParams={globalParams}
            isSse={true}
          />
        </div>

        {/* Vertical Drag Resizer Bar */}
        <div
          onMouseDown={() => setIsDragging(true)}
          onDoubleClick={() => setReqHeightPercent(42)}
          className={`h-1.5 hover:h-2 bg-subtle hover:bg-accent/40 border-y border-line cursor-row-resize transition-all flex items-center justify-center select-none group z-10 shrink-0 ${
            isDragging ? 'bg-accent/50 h-2' : ''
          }`}
          title="上下拖动调整请求配置与响应展示区域大小 (双击恢复默认 42%)"
        >
          <div className="w-8 h-1 rounded-full bg-gray-400/40 group-hover:bg-accent transition" />
        </div>

        {/* Lower Area: Reusable ResponseViewer with customized real-time streaming body slot */}
        <div
          style={{ height: `calc(${100 - reqHeightPercent}% - 6px)` }}
          className="flex-1 flex flex-col min-h-[120px] bg-canvas overflow-hidden"
        >
          <ResponseViewer
            response={sseResponse}
            loading={false}
            isStreaming={true}
            streamStats={{
              status,
              elapsedDuration,
              totalBytes,
              eventsCount: events.length,
              errorMessage,
            }}
            activeApi={api}
            streamingBodySlot={streamingBodySlot}
          />
        </div>
      </div>

      {/* Multi-language Code Generator Drawer */}
      <CodeDrawer
        isOpen={isCodeDrawerOpen}
        onClose={() => setIsCodeDrawerOpen(false)}
        api={React.useMemo(() => ParamUtils.mergeApiWithFolderParams(api, treeItems, folderDetails, globalParams), [api, treeItems, folderDetails, globalParams])}
        preUrl={preUrl}
        availableVars={allVars}
      />

      {/* Move to directory modal */}
      <MoveToModal
        isOpen={isMoveModalOpen}
        onClose={() => setIsMoveModalOpen(false)}
        targetNode={api}
        treeItems={treeItems}
        onMove={async (targetId, newParentId) => {
          if (onMoveApi) {
            await onMoveApi(targetId, newParentId);
          }
        }}
      />
    </div>
  );
};
