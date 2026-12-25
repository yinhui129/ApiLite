import React, { useEffect, useRef, useState } from 'react';
import {
  Radio,
  Save,
  BookmarkPlus,
  Plus,
  X,
  Send,
  Trash2,
  Download,
  ChevronDown,
  ChevronUp,
  Wifi,
  WifiOff,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { ApiDetail, ApiTreeNode, GlobalParams, MqttSubscription } from '../../../common/types';
import { useFeedback } from './FeedbackContext';
import { Tooltip } from './Tooltip';
import { VariableItem } from './VariableInput';

interface MqttWorkbenchProps {
  api: ApiDetail;
  onChange: (updated: ApiDetail) => void;
  onSave: () => void | Promise<void>;
  onSaveAs?: () => void;
  isDirty?: boolean;
  availableVars?: Record<string, VariableItem>;
  preUrl?: string;
  envVars?: Record<string, string>;
  globalVars?: Record<string, string>;
  treeItems?: ApiTreeNode[];
  folderDetails?: Record<string, any>;
  globalParams?: GlobalParams;
  onMoveApi?: (targetId: string, newParentId: string) => Promise<void> | void;
}

interface MqttMessageItem {
  id: string;
  dir: 'in' | 'out';
  topic: string;
  payload: string;
  qos: number;
  retain: boolean;
  at: number;
}

type MqttStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

const QOS_OPTIONS = [0, 1, 2];
/** 消息记录上限，避免高频主题导致内存与列表渲染无限增长。 */
const MAX_MQTT_MESSAGES = 2000;

export const MqttWorkbench: React.FC<MqttWorkbenchProps> = ({
  api,
  onChange,
  onSave,
  onSaveAs,
  isDirty = false,
  availableVars = {},
}) => {
  const { toast } = useFeedback();
  const connId = api.target_id;

  const [brokerUrl, setBrokerUrl] = useState(api.url || '');
  const [clientId, setClientId] = useState(api.mqtt?.clientId || '');
  const [username, setUsername] = useState(api.mqtt?.username || '');
  const [password, setPassword] = useState(api.mqtt?.password || '');
  const [keepAlive, setKeepAlive] = useState<number>(api.mqtt?.keepAlive ?? 60);
  const [cleanSession, setCleanSession] = useState<boolean>(api.mqtt?.cleanSession ?? true);
  const [subscriptions, setSubscriptions] = useState<MqttSubscription[]>(
    api.mqtt?.subscriptions || []
  );
  const [publishTopic, setPublishTopic] = useState(api.mqtt?.publishTopic || '');
  const [publishPayload, setPublishPayload] = useState(api.mqtt?.publishPayload || '');
  const [publishQos, setPublishQos] = useState<number>(api.mqtt?.publishQos ?? 0);
  const [publishRetain, setPublishRetain] = useState<boolean>(api.mqtt?.publishRetain ?? false);

  const [status, setStatus] = useState<MqttStatus>('disconnected');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [messages, setMessages] = useState<MqttMessageItem[]>([]);
  const [newTopic, setNewTopic] = useState('');
  const [newQos, setNewQos] = useState(0);

  const subscriptionsRef = useRef<MqttSubscription[]>(subscriptions);
  const statusRef = useRef<MqttStatus>(status);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const pendingMessagesRef = useRef<MqttMessageItem[]>([]);
  const messageRafRef = useRef<number | null>(null);

  const flushPendingMessages = () => {
    if (messageRafRef.current !== null) {
      cancelAnimationFrame(messageRafRef.current);
      messageRafRef.current = null;
    }
    const batch = pendingMessagesRef.current;
    if (batch.length === 0) return;
    pendingMessagesRef.current = [];
    setMessages((prev) => {
      const next = [...prev, ...batch];
      return next.length > MAX_MQTT_MESSAGES ? next.slice(-MAX_MQTT_MESSAGES) : next;
    });
  };

  useEffect(() => () => {
    if (messageRafRef.current !== null) cancelAnimationFrame(messageRafRef.current);
  }, []);

  useEffect(() => {
    subscriptionsRef.current = subscriptions;
    statusRef.current = status;
  }, [subscriptions, status]);

  // 切换接口时同步配置
  useEffect(() => {
    setBrokerUrl(api.url || '');
    setClientId(api.mqtt?.clientId || '');
    setUsername(api.mqtt?.username || '');
    setPassword(api.mqtt?.password || '');
    setKeepAlive(api.mqtt?.keepAlive ?? 60);
    setCleanSession(api.mqtt?.cleanSession ?? true);
    setSubscriptions(api.mqtt?.subscriptions || []);
    setPublishTopic(api.mqtt?.publishTopic || '');
    setPublishPayload(api.mqtt?.publishPayload || '');
    setPublishQos(api.mqtt?.publishQos ?? 0);
    setPublishRetain(api.mqtt?.publishRetain ?? false);
    if (messageRafRef.current !== null) {
      cancelAnimationFrame(messageRafRef.current);
      messageRafRef.current = null;
    }
    pendingMessagesRef.current = [];
    setMessages([]);
    setErrorMessage(null);
    setStatus('disconnected');
  }, [api.target_id]);

  const persist = (patch: Partial<NonNullable<ApiDetail['mqtt']>>) => {
    onChange({
      ...api,
      mqtt: {
        ...(api.mqtt || {}),
        clientId,
        username,
        password,
        keepAlive,
        cleanSession,
        subscriptions,
        publishTopic,
        publishPayload,
        publishQos,
        publishRetain,
        ...patch,
      },
    });
  };

  const interpolate = (text: string): string =>
    (text || '').replace(/\{\{\s*([^\s}]+)\s*\}\}/g, (raw, key: string) => {
      const item = availableVars[key];
      return item ? item.value : raw;
    });

  const appendMessage = (item: Omit<MqttMessageItem, 'id' | 'at'>) => {
    pendingMessagesRef.current.push({
      ...item,
      id: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      at: Date.now(),
    });
    if (messageRafRef.current === null) {
      messageRafRef.current = requestAnimationFrame(flushPendingMessages);
    }
  };

  // 订阅后端事件
  useEffect(() => {
    if (!window.ApiLiteAPI?.onMqttEvent) return;
    const unlisten = window.ApiLiteAPI.onMqttEvent(connId, (ev) => {
      if (ev.kind === 'connected') {
        setStatus('connected');
        setErrorMessage(null);
        toast.success('MQTT 连接成功');
        // 连接成功后自动恢复订阅
        const subs = subscriptionsRef.current;
        subs.forEach(async (sub) => {
          try {
            await window.ApiLiteAPI?.mqttSubscribe?.(connId, interpolate(sub.topic), sub.qos);
          } catch (e: any) {
            toast.error(`订阅 ${sub.topic} 失败: ${e?.message || e}`);
          }
        });
      } else if (ev.kind === 'message') {
        appendMessage({
          dir: 'in',
          topic: ev.topic,
          payload: ev.payload,
          qos: ev.qos,
          retain: ev.retain,
        });
      } else if (ev.kind === 'error') {
        setStatus('error');
        setErrorMessage(ev.message);
      } else if (ev.kind === 'disconnected') {
        setStatus('disconnected');
        if (ev.reason && ev.reason !== '连接已关闭') {
          setErrorMessage(ev.reason);
        }
      }
    });
    return () => {
      unlisten?.();
    };
  }, [connId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleConnect = async () => {
    if (status === 'connected' || status === 'connecting') {
      try {
        await window.ApiLiteAPI?.mqttDisconnect?.(connId);
      } catch (e) {
        console.warn('MQTT 断开失败', e);
      }
      setStatus('disconnected');
      return;
    }

    if (!brokerUrl.trim()) {
      toast.error('请填写 Broker 地址，例如 mqtt://broker.emqx.io:1883');
      return;
    }

    setStatus('connecting');
    setErrorMessage(null);
    try {
      await window.ApiLiteAPI?.mqttConnect?.(connId, {
        url: interpolate(brokerUrl).trim(),
        clientId: clientId || `apilite-${Math.random().toString(36).slice(2, 8)}`,
        username: username || undefined,
        password: password || undefined,
        keepAlive,
        cleanSession,
      });
    } catch (e: any) {
      setStatus('error');
      setErrorMessage(e?.message || String(e));
      toast.error(`MQTT 连接失败: ${e?.message || e}`);
    }
  };

  const handleAddSubscription = async () => {
    const topic = newTopic.trim();
    if (!topic) return;
    if (subscriptions.some((s) => s.topic === topic)) {
      toast.error('该主题已存在');
      return;
    }
    const next = [...subscriptions, { topic, qos: newQos }];
    setSubscriptions(next);
    setNewTopic('');
    persist({ subscriptions: next });

    if (statusRef.current === 'connected') {
      try {
        await window.ApiLiteAPI?.mqttSubscribe?.(connId, interpolate(topic), newQos);
        toast.success(`已订阅 ${topic}`);
      } catch (e: any) {
        toast.error(`订阅失败: ${e?.message || e}`);
      }
    }
  };

  const handleRemoveSubscription = async (topic: string) => {
    const next = subscriptions.filter((s) => s.topic !== topic);
    setSubscriptions(next);
    persist({ subscriptions: next });
    if (statusRef.current === 'connected') {
      try {
        await window.ApiLiteAPI?.mqttUnsubscribe?.(connId, interpolate(topic));
      } catch (e) {
        console.warn('取消订阅失败', e);
      }
    }
  };

  const handlePublish = async () => {
    if (statusRef.current !== 'connected') {
      toast.error('请先连接 Broker');
      return;
    }
    const topic = publishTopic.trim();
    if (!topic) {
      toast.error('请填写发布主题');
      return;
    }
    const payload = interpolate(publishPayload);
    try {
      await window.ApiLiteAPI?.mqttPublish?.(
        connId,
        interpolate(topic),
        payload,
        publishQos,
        publishRetain
      );
      appendMessage({
        dir: 'out',
        topic,
        payload,
        qos: publishQos,
        retain: publishRetain,
      });
      toast.success('消息已发布');
    } catch (e: any) {
      toast.error(`发布失败: ${e?.message || e}`);
    }
  };

  const handleExportMessages = async () => {
    if (messages.length === 0) {
      toast.error('暂无消息可导出');
      return;
    }
    const fileName = `mqtt-messages-${Date.now()}.json`;
    const content = JSON.stringify(
      messages.map((m) => ({
        direction: m.dir,
        topic: m.topic,
        payload: m.payload,
        qos: m.qos,
        retain: m.retain,
        time: new Date(m.at).toISOString(),
      })),
      null,
      2
    );
    if (window.ApiLiteAPI?.saveFile) {
      const saved = await window.ApiLiteAPI.saveFile(fileName, content);
      if (saved) toast.success(`已导出: ${fileName}`);
      return;
    }
    const blob = new Blob([content], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const statusView = () => {
    if (status === 'connected') {
      return { label: '已连接', cls: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30' };
    }
    if (status === 'connecting') {
      return { label: '连接中', cls: 'text-accent bg-accent/10 border-accent/30' };
    }
    if (status === 'error') {
      return { label: '连接异常', cls: 'text-rose-400 bg-rose-500/10 border-rose-500/30' };
    }
    return { label: '未连接', cls: 'text-gray-400 bg-gray-500/10 border-line' };
  };
  const sv = statusView();

  return (
    <div className="app-page-shell bg-canvas select-none">
      {/* 顶部：名称与操作 */}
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
            placeholder="MQTT 连接名称"
            className="bg-transparent border-none text-sm font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-accent px-2 py-0.5 rounded flex-1 min-w-[100px]"
          />
          <span
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border shrink-0 ${sv.cls}`}
          >
            {status === 'connecting' ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : status === 'connected' ? (
              <Wifi className="w-3 h-3" />
            ) : (
              <WifiOff className="w-3 h-3" />
            )}
            {sv.label}
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-xs shrink-0">
          {onSaveAs && (
            <Tooltip content="另存为 (复制为新连接)" delayMs={400}>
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
          <button
            type="button"
            onClick={() => onSave()}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              isDirty
                ? 'bg-accent hover:bg-accent-hover text-white'
                : 'bg-subtle border border-line text-gray-300 hover:bg-hover'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>保存</span>
          </button>
        </div>
      </div>

      {/* Broker 地址与连接 */}
      <div className="px-3 py-2 bg-surface border-b border-line flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 min-w-0">
        <div className="h-10 w-[92px] rounded font-bold font-mono text-xs border flex items-center justify-center gap-1 shrink-0 select-none bg-indigo-500/10 border-indigo-500/30 text-indigo-400">
          <Radio className="w-3.5 h-3.5" />
          <span>MQTT</span>
        </div>

        <div className="flex-1 flex items-center bg-canvas border border-line focus-within:border-accent rounded px-3 h-10 transition min-w-[200px]">
          <input
            type="text"
            value={brokerUrl}
            onChange={(e) => {
              setBrokerUrl(e.target.value);
              onChange({ ...api, url: e.target.value });
            }}
            placeholder="mqtt://broker.emqx.io:1883 或 mqtts://host:8883"
            className="w-full bg-transparent border-none text-xs text-foreground placeholder-gray-500 font-mono focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={handleConnect}
          className={`h-10 px-4 rounded font-bold text-xs flex items-center gap-2 transition shrink-0 select-none ${
            status === 'connected'
              ? 'bg-rose-500 hover:bg-rose-600 text-white'
              : 'bg-accent hover:bg-accent-hover text-white shadow-xs'
          }`}
        >
          {status === 'connecting' ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>连接中...</span>
            </>
          ) : status === 'connected' ? (
            <>
              <WifiOff className="w-3.5 h-3.5" />
              <span>断开</span>
            </>
          ) : (
            <>
              <Wifi className="w-3.5 h-3.5" />
              <span>连接</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="h-10 px-3 rounded border border-line bg-subtle hover:bg-hover text-gray-300 text-xs flex items-center gap-1 shrink-0"
          title="客户端参数"
        >
          <span>参数</span>
          {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* 高级参数 */}
      {showAdvanced && (
        <div className="px-3 py-2 bg-canvas border-b border-line grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs shrink-0">
          <label className="flex items-center gap-2 min-w-0">
            <span className="text-gray-400 shrink-0">Client ID</span>
            <input
              value={clientId}
              onChange={(e) => {
                setClientId(e.target.value);
                persist({ clientId: e.target.value });
              }}
              placeholder="自动生成"
              className="flex-1 min-w-0 h-7 bg-surface border border-line rounded px-2 text-foreground font-mono focus:outline-none focus:border-accent"
            />
          </label>
          <label className="flex items-center gap-2 min-w-0">
            <span className="text-gray-400 shrink-0">用户名</span>
            <input
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                persist({ username: e.target.value });
              }}
              className="flex-1 min-w-0 h-7 bg-surface border border-line rounded px-2 text-foreground focus:outline-none focus:border-accent"
            />
          </label>
          <label className="flex items-center gap-2 min-w-0">
            <span className="text-gray-400 shrink-0">密码</span>
            <input
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                persist({ password: e.target.value });
              }}
              className="flex-1 min-w-0 h-7 bg-surface border border-line rounded px-2 text-foreground focus:outline-none focus:border-accent"
            />
          </label>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2">
              <span className="text-gray-400 shrink-0">KeepAlive</span>
              <input
                type="number"
                min={5}
                max={3600}
                value={keepAlive}
                onChange={(e) => {
                  const v = Number(e.target.value) || 60;
                  setKeepAlive(v);
                  persist({ keepAlive: v });
                }}
                className="w-16 h-7 bg-surface border border-line rounded px-2 text-foreground focus:outline-none focus:border-accent"
              />
            </label>
            <label className="flex items-center gap-1.5 text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={cleanSession}
                onChange={(e) => {
                  setCleanSession(e.target.checked);
                  persist({ cleanSession: e.target.checked });
                }}
                className="accent-[var(--accent)]"
              />
              <span>Clean Session</span>
            </label>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="px-3 py-1.5 bg-rose-500/10 border-b border-rose-500/20 text-[11px] text-rose-300 flex items-center gap-1.5 shrink-0">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{errorMessage}</span>
        </div>
      )}

      {/* 主体：左订阅/发布，右消息记录 */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="w-[clamp(300px,26vw,420px)] border-r border-line flex flex-col min-h-0 overflow-y-auto p-3 gap-3 shrink-0">
          {/* 订阅 */}
          <div className="rounded-lg border border-line bg-surface p-2.5 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-foreground">
              <span>订阅主题</span>
              <span className="text-[10px] text-gray-500 font-normal">
                已保存 {subscriptions.length} 个
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                value={newTopic}
                onChange={(e) => setNewTopic(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddSubscription();
                }}
                placeholder="topic，如 sensors/+/temp"
                className="flex-1 min-w-0 h-8 bg-canvas border border-line rounded px-2 text-xs text-foreground font-mono focus:outline-none focus:border-accent"
              />
              <select
                value={newQos}
                onChange={(e) => setNewQos(Number(e.target.value))}
                className="h-8 bg-canvas border border-line rounded px-1.5 text-xs text-foreground focus:outline-none focus:border-accent"
                title="QoS"
              >
                {QOS_OPTIONS.map((q) => (
                  <option key={q} value={q}>
                    QoS {q}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAddSubscription}
                className="h-8 w-8 rounded bg-accent hover:bg-accent-hover text-white flex items-center justify-center shrink-0"
                title="订阅主题"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1">
              {subscriptions.length === 0 && (
                <div className="text-[11px] text-gray-500 py-2 text-center">暂无订阅主题</div>
              )}
              {subscriptions.map((sub) => (
                <div
                  key={sub.topic}
                  className="group flex items-center gap-2 px-2 py-1 rounded bg-canvas border border-line text-xs"
                >
                  <Radio className="w-3 h-3 text-indigo-400 shrink-0" />
                  <span className="font-mono truncate flex-1 text-foreground" title={sub.topic}>
                    {sub.topic}
                  </span>
                  <span className="text-[10px] text-gray-500 shrink-0">QoS {sub.qos}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveSubscription(sub.topic)}
                    className="p-0.5 rounded opacity-0 group-hover:opacity-100 hover:bg-hover text-gray-500 hover:text-rose-400 transition"
                    title="取消订阅并删除"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* 发布 */}
          <div className="rounded-lg border border-line bg-surface p-2.5 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-foreground">
              <span>发布消息</span>
              <label className="flex items-center gap-1.5 text-[10px] text-gray-400 font-normal cursor-pointer">
                <input
                  type="checkbox"
                  checked={publishRetain}
                  onChange={(e) => {
                    setPublishRetain(e.target.checked);
                    persist({ publishRetain: e.target.checked });
                  }}
                  className="accent-[var(--accent)]"
                />
                <span>Retain</span>
              </label>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                value={publishTopic}
                onChange={(e) => {
                  setPublishTopic(e.target.value);
                  persist({ publishTopic: e.target.value });
                }}
                placeholder="发布 topic"
                className="flex-1 min-w-0 h-8 bg-canvas border border-line rounded px-2 text-xs text-foreground font-mono focus:outline-none focus:border-accent"
              />
              <select
                value={publishQos}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setPublishQos(v);
                  persist({ publishQos: v });
                }}
                className="h-8 bg-canvas border border-line rounded px-1.5 text-xs text-foreground focus:outline-none focus:border-accent"
                title="QoS"
              >
                {QOS_OPTIONS.map((q) => (
                  <option key={q} value={q}>
                    QoS {q}
                  </option>
                ))}
              </select>
            </div>

            <textarea
              value={publishPayload}
              onChange={(e) => {
                setPublishPayload(e.target.value);
                persist({ publishPayload: e.target.value });
              }}
              placeholder='消息内容，如 {"temp": 26.5}'
              rows={5}
              className="w-full bg-canvas border border-line rounded px-2 py-1.5 text-xs text-foreground font-mono resize-y focus:outline-none focus:border-accent"
            />

            <button
              type="button"
              onClick={handlePublish}
              className="w-full h-8 rounded bg-accent hover:bg-accent-hover text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition"
            >
              <Send className="w-3.5 h-3.5" />
              <span>发布</span>
            </button>
          </div>
        </div>

        {/* 消息记录 */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <div className="px-3 py-1.5 border-b border-line bg-subtle flex items-center justify-between text-xs shrink-0">
            <div className="flex items-center gap-2 text-gray-300">
              <span className="font-semibold">消息记录</span>
              <span className="text-[10px] text-gray-500">{messages.length} 条</span>
            </div>
            <div className="flex items-center gap-1">
              <Tooltip content="导出消息记录 (JSON)" delayMs={400}>
                <button
                  type="button"
                  onClick={handleExportMessages}
                  className="p-1 rounded hover:bg-hover text-gray-400 hover:text-foreground transition"
                  aria-label="导出"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <Tooltip content="清空消息记录" delayMs={400}>
                <button
                  type="button"
                  onClick={() => {
                    if (messageRafRef.current !== null) {
                      cancelAnimationFrame(messageRafRef.current);
                      messageRafRef.current = null;
                    }
                    pendingMessagesRef.current = [];
                    setMessages([]);
                  }}
                  className="p-1 rounded hover:bg-hover text-gray-400 hover:text-rose-400 transition"
                  aria-label="清空"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto min-h-0">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-gray-500 text-xs">
                <Radio className="w-7 h-7 text-gray-600" />
                <span>还没有消息</span>
                <span className="text-[11px] text-gray-600">
                  订阅后收到的消息与发布的消息都会显示在这里
                </span>
              </div>
            ) : (
              <div className="divide-y divide-line">
                {messages.map((m) => (
                  <div key={m.id} className="px-3 py-2 text-xs hover:bg-hover/40">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-[10px] font-bold px-1 rounded shrink-0 ${
                          m.dir === 'in'
                            ? 'text-emerald-400 bg-emerald-500/10'
                            : 'text-sky-400 bg-sky-500/10'
                        }`}
                      >
                        {m.dir === 'in' ? '接收' : '发送'}
                      </span>
                      <span className="font-mono text-foreground truncate flex-1" title={m.topic}>
                        {m.topic}
                      </span>
                      <span className="text-[10px] text-gray-500 shrink-0">
                        QoS {m.qos}
                        {m.retain ? ' · Retain' : ''}
                      </span>
                      <span className="text-[10px] text-gray-600 shrink-0">
                        {new Date(m.at).toLocaleTimeString()}
                      </span>
                    </div>
                    <pre className="mt-1 text-[11px] text-gray-300 font-mono whitespace-pre-wrap break-all select-text">
                      {m.payload}
                    </pre>
                  </div>
                ))}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
