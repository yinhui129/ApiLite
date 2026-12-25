import React from 'react';
import { Check, Copy, Globe, FileText } from 'lucide-react';
import { ApiDetail } from '../../../common/types';
import { useFeedback } from './FeedbackContext';

import type { InheritedParamItem } from '../../../common/paramUtils';

export interface WsConnectionOverviewProps {
  api: ApiDetail;
  status: string;
  elapsedDuration: string;
  copiedUrl: boolean;
  setCopiedUrl: (v: boolean) => void;
  buildFullWsUrl: (withInterpolation?: boolean) => string;
  protocolsInput: string;
  heartbeatEnabled: boolean;
  heartbeatInterval: number;
  heartbeatMsg: string;
  isItemChecked: (item: any) => boolean;
  interpolate: (val: string) => string;
  inheritedHeaders: InheritedParamItem[];
  inheritedQuery: InheritedParamItem[];
}

export const WsConnectionOverview: React.FC<WsConnectionOverviewProps> = ({
  api,
  status,
  elapsedDuration,
  copiedUrl,
  setCopiedUrl,
  buildFullWsUrl,
  protocolsInput,
  heartbeatEnabled,
  heartbeatInterval,
  heartbeatMsg,
  isItemChecked,
  interpolate,
  inheritedHeaders,
  inheritedQuery,
}) => {
  const { toast } = useFeedback();
  return (
            <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0 bg-canvas select-text">
              {/* Connection Summary Card */}
              <div className="p-4 rounded-lg border border-line bg-surface/40 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-xs text-foreground flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-accent" />
                    <span>WebSocket 连接概览</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const resolved = buildFullWsUrl(true);
                        navigator.clipboard.writeText(resolved);
                        setCopiedUrl(true);
                        setTimeout(() => setCopiedUrl(false), 2000);
                        toast.success('已复制完整连接地址');
                      }}
                      className="px-2 py-1 rounded bg-subtle hover:bg-hover border border-line text-xs text-gray-300 hover:text-white flex items-center gap-1 transition"
                    >
                      {copiedUrl ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>复制地址</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="space-y-1">
                    <span className="text-gray-500 text-[11px]">实际连接 URL:</span>
                    <div className="font-mono text-accent bg-subtle p-2 rounded border border-line/50 break-all select-all">
                      {buildFullWsUrl(true) || '未指定地址'}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-gray-500 text-[11px]">连接状态与时长:</span>
                    <div className="bg-subtle p-2 rounded border border-line/50 flex items-center justify-between">
                      <span className="font-medium">
                        {status === 'connected' ? '已连接' : status === 'connecting' ? '正在连接' : status === 'error' ? '异常' : '未连接'}
                      </span>
                      <span className="font-mono text-gray-400">{elapsedDuration}</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-gray-500 text-[11px]">Sec-WebSocket-Protocol:</span>
                    <div className="bg-subtle p-2 rounded border border-line/50 font-mono text-gray-300">
                      {protocolsInput.trim() || '无子协议'}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-gray-500 text-[11px]">心跳保活状态:</span>
                    <div className="bg-subtle p-2 rounded border border-line/50 flex items-center justify-between">
                      <span>{heartbeatEnabled ? '已启用' : '未启用'}</span>
                      {heartbeatEnabled && (
                        <span className="font-mono text-accent">
                          {heartbeatInterval}s / &quot;{heartbeatMsg}&quot;
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Handshake Parameters (Query & Headers) */}
              <div className="p-4 rounded-lg border border-line bg-surface/40 space-y-3">
                <span className="font-semibold text-xs text-foreground flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-accent" />
                  <span>握手请求参数</span>
                </span>

                <div className="space-y-2">
                  <span className="text-xs text-gray-400 font-medium">URL 查询参数 (Query):</span>
                  {(api.request?.query?.parameter || []).filter((p) => isItemChecked(p) && p.key).length === 0 &&
                  inheritedQuery.filter((q) => !q.overridden && q.is_checked !== -1 && q.key).length === 0 ? (
                    <div className="text-xs text-gray-500 italic p-2 bg-subtle/50 rounded">无查询参数</div>
                  ) : (
                    <div className="rounded border border-line overflow-hidden">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-subtle text-gray-400 border-b border-line">
                          <tr>
                            <th className="px-3 py-1.5 font-medium">参数名 (Key)</th>
                            <th className="px-3 py-1.5 font-medium">参数值 (Value)</th>
                            <th className="px-3 py-1.5 font-medium w-28">来源</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line/40">
                          {inheritedQuery
                            .filter((q) => !q.overridden && q.is_checked !== -1 && q.key)
                            .map((q, i) => {
                              const resolvedKey = interpolate(q.key);
                              const resolvedVal = interpolate(q.value || '');
                              const hasVar = resolvedVal !== q.value || resolvedKey !== q.key;

                              return (
                                <tr key={`inh-q-${i}`} className="hover:bg-hover/40 font-mono text-[11px]">
                                  <td className="px-3 py-1.5 text-accent">{resolvedKey}</td>
                                  <td className="px-3 py-1.5 text-gray-300">
                                    {hasVar ? (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-gray-400 font-sans text-[10px] bg-subtle px-1.5 py-0.5 rounded border border-line">
                                          {q.value}
                                        </span>
                                        <span className="text-gray-500">→</span>
                                        <span className="text-emerald-400 font-semibold">{resolvedVal}</span>
                                      </div>
                                    ) : (
                                      resolvedVal || '<空>'
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5 text-amber-400/80 font-sans text-[10px]">
                                    {q.sourceName || '继承自父目录'}
                                  </td>
                                </tr>
                              );
                            })}
                          {(api.request?.query?.parameter || [])
                            .filter((p) => isItemChecked(p) && p.key)
                            .map((p, i) => {
                              const resolvedKey = interpolate(p.key);
                              const resolvedVal = interpolate(p.value || '');
                              const hasVar = resolvedVal !== p.value || resolvedKey !== p.key;

                              return (
                                <tr key={`dir-q-${i}`} className="hover:bg-hover/40 font-mono text-[11px]">
                                  <td className="px-3 py-1.5 text-accent">{resolvedKey}</td>
                                  <td className="px-3 py-1.5 text-gray-300">
                                    {hasVar ? (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-gray-400 font-sans text-[10px] bg-subtle px-1.5 py-0.5 rounded border border-line">
                                          {p.value}
                                        </span>
                                        <span className="text-gray-500">→</span>
                                        <span className="text-emerald-400 font-semibold">{resolvedVal}</span>
                                      </div>
                                    ) : (
                                      resolvedVal || '<空>'
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5 text-gray-500 font-sans text-[10px]">接口直接指定</td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="space-y-2 pt-2">
                  <span className="text-xs text-gray-400 font-medium">请求头 (Headers):</span>
                  {(api.request?.header?.parameter || []).filter((h) => isItemChecked(h) && h.key).length === 0 &&
                  inheritedHeaders.filter((h) => !h.overridden && h.is_checked !== -1 && h.key).length === 0 ? (
                    <div className="text-xs text-gray-500 italic p-2 bg-subtle/50 rounded">无自定义请求头</div>
                  ) : (
                    <div className="rounded border border-line overflow-hidden">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-subtle text-gray-400 border-b border-line">
                          <tr>
                            <th className="px-3 py-1.5 font-medium">Header 名</th>
                            <th className="px-3 py-1.5 font-medium">Header 值</th>
                            <th className="px-3 py-1.5 font-medium w-28">来源</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line/40">
                          {inheritedHeaders
                            .filter((h) => !h.overridden && h.is_checked !== -1 && h.key)
                            .map((h, i) => {
                              const resolvedKey = interpolate(h.key);
                              const resolvedVal = interpolate(h.value || '');
                              const hasVar = resolvedVal !== h.value || resolvedKey !== h.key;

                              return (
                                <tr key={`inh-h-${i}`} className="hover:bg-hover/40 font-mono text-[11px]">
                                  <td className="px-3 py-1.5 text-accent">{resolvedKey}</td>
                                  <td className="px-3 py-1.5 text-gray-300">
                                    {hasVar ? (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-gray-400 font-sans text-[10px] bg-subtle px-1.5 py-0.5 rounded border border-line">
                                          {h.value}
                                        </span>
                                        <span className="text-gray-500">→</span>
                                        <span className="text-emerald-400 font-semibold">{resolvedVal}</span>
                                      </div>
                                    ) : (
                                      resolvedVal || '<空>'
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5 text-amber-400/80 font-sans text-[10px]">
                                    {h.sourceName || '继承自父目录'}
                                  </td>
                                </tr>
                              );
                            })}
                          {(api.request?.header?.parameter || [])
                            .filter((h) => isItemChecked(h) && h.key)
                            .map((h, i) => {
                              const resolvedKey = interpolate(h.key);
                              const resolvedVal = interpolate(h.value || '');
                              const hasVar = resolvedVal !== h.value || resolvedKey !== h.key;

                              return (
                                <tr key={`dir-h-${i}`} className="hover:bg-hover/40 font-mono text-[11px]">
                                  <td className="px-3 py-1.5 text-accent">{resolvedKey}</td>
                                  <td className="px-3 py-1.5 text-gray-300">
                                    {hasVar ? (
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-gray-400 font-sans text-[10px] bg-subtle px-1.5 py-0.5 rounded border border-line">
                                          {h.value}
                                        </span>
                                        <span className="text-gray-500">→</span>
                                        <span className="text-emerald-400 font-semibold">{resolvedVal}</span>
                                      </div>
                                    ) : (
                                      resolvedVal || '<空>'
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5 text-gray-500 font-sans text-[10px]">接口直接指定</td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
  );
};
