import React from 'react';
import {
  ApiDetail,
  ApiTreeNode,
  GlobalParams,
  HttpResponseResult,
  SseEventItem,
} from '../../../common/types';
import { ErrorBoundary } from './ErrorBoundary';
import { TabItem } from './TabManager';
import { ApiWorkbench } from './ApiWorkbench';
import { VariableItem } from './VariableInput';

// 重型工作台按需加载：SSE / WebSocket / MQTT / 目录工作台首次打开时才下载对应分包
const FolderWorkbench = React.lazy(() =>
  import('./FolderWorkbench').then((m) => ({ default: m.FolderWorkbench }))
);
const SseWorkbench = React.lazy(() =>
  import('./SseWorkbench').then((m) => ({ default: m.SseWorkbench }))
);
const WebSocketWorkbench = React.lazy(() =>
  import('./WebSocketWorkbench').then((m) => ({ default: m.WebSocketWorkbench }))
);
const MqttWorkbench = React.lazy(() =>
  import('./MqttWorkbench').then((m) => ({ default: m.MqttWorkbench }))
);

const WorkbenchFallback: React.FC = () => (
  <div className="flex-1 flex items-center justify-center text-xs text-gray-500">正在加载工作台…</div>
);

export interface WorkbenchAreaProps {
  tabs: TabItem[];
  activeTabId: string | null;
  streamingTabs: Record<string, ApiDetail>;
  activeDetail: ApiDetail | null;
  activeFolder: ApiTreeNode | null;
  apiResponses: Record<string, HttpResponseResult>;
  folderDetails: Record<string, any>;
  mergedFolderDetails: Record<string, any>;
  apiDetailsCacheRef: React.MutableRefObject<Record<string, ApiDetail>>;
  tabSessionRef: React.MutableRefObject<Record<string, number>>;
  latestRequestIdRef: React.MutableRefObject<Record<string, string>>;
  availableVars: Record<string, VariableItem>;
  currentEnvVars: Record<string, string>;
  globalVarsMap: Record<string, string>;
  globalParams: GlobalParams;
  treeItems: ApiTreeNode[];
  onApiChange: (updated: ApiDetail) => void;
  onSaveApi: (api?: ApiDetail) => void | Promise<void>;
  onCloneApi: (targetId: string) => void | Promise<void>;
  onSend: (api: ApiDetail, requestId?: string) => Promise<HttpResponseResult>;
  onSetApiResponse: (targetId: string, res: HttpResponseResult | null) => void;
  onExtractVariable: (key: string, value: string) => void | Promise<void>;
  onMoveApi: (targetId: string, newParentId: string) => void | Promise<void>;
  onUpdateFolderName: (folderId: string, newName: string) => void | Promise<void>;
  onSelectApi: (targetId: string) => void | Promise<void>;
  onCreateApi: (parentId?: string, targetType?: 'api' | 'sse' | 'websocket' | 'mqtt') => void | Promise<void>;
  onCreateFolder: (parentId?: string) => void | Promise<void>;
  onDeleteNode: (targetId: string) => void | Promise<void>;
  onSaveFolder: (folderId: string, detail?: any) => Promise<void>;
  onChangeFolder: (folderId: string, detail: any) => void;
  onSseSnapshot: (targetId: string, response: HttpResponseResult | null, events: SseEventItem[]) => void;
  onNewTab: (targetType?: 'api' | 'sse' | 'websocket' | 'mqtt') => void;
  preUrl: string;
}

export const WorkbenchArea: React.FC<WorkbenchAreaProps> = ({
  tabs,
  activeTabId,
  streamingTabs,
  activeDetail,
  activeFolder,
  apiResponses,
  folderDetails,
  mergedFolderDetails,
  apiDetailsCacheRef,
  tabSessionRef,
  latestRequestIdRef,
  availableVars,
  currentEnvVars,
  globalVarsMap,
  globalParams,
  treeItems,
  onApiChange,
  onSaveApi,
  onCloneApi,
  onSend,
  onSetApiResponse,
  onExtractVariable,
  onMoveApi,
  onUpdateFolderName,
  onSelectApi,
  onCreateApi,
  onCreateFolder,
  onDeleteNode,
  onSaveFolder,
  onChangeFolder,
  onSseSnapshot,
  onNewTab,
  preUrl,
}) => {
  return (
    <ErrorBoundary>
      {/* 1. Long-lived streaming workbenches (SSE / WebSocket / MQTT) kept alive */}
      {tabs.map((tab) => {
        if (tab.type !== 'sse' && tab.type !== 'websocket' && tab.type !== 'mqtt') return null;
        const detail = streamingTabs[tab.id] || apiDetailsCacheRef.current[tab.id];
        if (!detail) return null;
        const isVisible = tab.id === activeTabId;

        return (
          <div
            key={tab.id}
            style={{ display: isVisible ? 'flex' : 'none' }}
            className="flex-1 flex flex-col min-h-0 overflow-hidden"
          >
            <React.Suspense fallback={<WorkbenchFallback />}>
              {detail.target_type === 'sse' ? (
                <SseWorkbench
                  api={detail}
                  availableVars={availableVars}
                  onChange={onApiChange}
                  onSave={() => onSaveApi(detail)}
                  onSaveAs={() => onCloneApi(detail.target_id)}
                  isDirty={tab.isDirty}
                  preUrl={preUrl}
                  envVars={currentEnvVars}
                  globalVars={globalVarsMap}
                  treeItems={treeItems}
                  folderDetails={mergedFolderDetails}
                  globalParams={globalParams}
                  onMoveApi={onMoveApi}
                  onSseSnapshot={onSseSnapshot}
                />
              ) : detail.target_type === 'mqtt' ? (
                <MqttWorkbench
                  api={detail}
                  availableVars={availableVars}
                  onChange={onApiChange}
                  onSave={() => onSaveApi(detail)}
                  onSaveAs={() => onCloneApi(detail.target_id)}
                  isDirty={tab.isDirty}
                  preUrl={preUrl}
                  envVars={currentEnvVars}
                  globalVars={globalVarsMap}
                  treeItems={treeItems}
                  folderDetails={mergedFolderDetails}
                  globalParams={globalParams}
                  onMoveApi={onMoveApi}
                />
              ) : (
                <WebSocketWorkbench
                  api={detail}
                  availableVars={availableVars}
                  onChange={onApiChange}
                  onSave={() => onSaveApi(detail)}
                  onSaveAs={() => onCloneApi(detail.target_id)}
                  isDirty={tab.isDirty}
                  preUrl={preUrl}
                  envVars={currentEnvVars}
                  globalVars={globalVarsMap}
                  treeItems={treeItems}
                  folderDetails={mergedFolderDetails}
                  globalParams={globalParams}
                  onMoveApi={onMoveApi}
                />
              )}
            </React.Suspense>
          </div>
        );
      })}

      {/* 2. Active HTTP API Workbench (Single instance in DOM for instant 0ms switching) */}
      {activeDetail &&
        activeDetail.target_type !== 'sse' &&
        activeDetail.target_type !== 'websocket' &&
        activeDetail.target_type !== 'mqtt' &&
        !activeFolder &&
        (() => {
          const currentTargetId = activeDetail.target_id;
          const sessionToken = tabSessionRef.current[currentTargetId] || 0;
          return (
            <ApiWorkbench
              key={currentTargetId}
              api={activeDetail}
              availableVars={availableVars}
              onChange={onApiChange}
              onSave={() => onSaveApi(activeDetail)}
              onSaveAs={() => onCloneApi(currentTargetId)}
              isDirty={tabs.find((t) => t.id === currentTargetId)?.isDirty}
              onSend={onSend}
              cachedResponse={apiResponses[currentTargetId] || null}
              folderDetails={mergedFolderDetails}
              globalParams={globalParams}
              onResponseChange={(res, reqId) => {
                if ((tabSessionRef.current[currentTargetId] || 0) !== sessionToken) {
                  return;
                }
                if (res === null && reqId) {
                  latestRequestIdRef.current[currentTargetId] = reqId;
                } else if (
                  reqId &&
                  latestRequestIdRef.current[currentTargetId] &&
                  latestRequestIdRef.current[currentTargetId] !== reqId
                ) {
                  return;
                }
                onSetApiResponse(currentTargetId, res);
              }}
              preUrl={preUrl}
              onExtractVariable={onExtractVariable}
              treeItems={treeItems}
              onMoveApi={onMoveApi}
            />
          );
        })()}

      {/* 3. Folder Workbench */}
      {activeFolder && activeTabId === activeFolder.target_id && (
        <React.Suspense fallback={<WorkbenchFallback />}>
          <FolderWorkbench
            key={activeFolder.target_id}
            folder={activeFolder}
            availableVars={availableVars}
            treeItems={treeItems}
            onUpdateFolderName={onUpdateFolderName}
            onSelectApi={onSelectApi}
            onCreateApi={onCreateApi}
            onCreateSubFolder={onCreateFolder}
            onDeleteFolder={onDeleteNode}
            folderDetail={
              folderDetails[activeFolder.target_id] || apiDetailsCacheRef.current[activeFolder.target_id]
            }
            folderDetails={mergedFolderDetails}
            globalParams={globalParams}
            onSaveFolder={(fId, detail) => onSaveFolder(fId, detail)}
            onChangeFolder={(detail) => onChangeFolder(activeFolder.target_id, detail)}
            isDirty={tabs.find((t) => t.id === activeFolder.target_id)?.isDirty}
          />
        </React.Suspense>
      )}

      {/* 4. Empty State when no tabs are open or no active tab */}
      {tabs.length === 0 && !activeFolder && (
        <div className="flex-1 flex flex-col items-center justify-center text-gray-500 gap-3 p-6 text-center min-w-0">
          <div className="w-14 h-14 rounded-2xl bg-subtle border border-line flex items-center justify-center shadow-2xl p-2.5">
            <img src="./icon.svg" alt="ApiLite logo" className="w-full h-full object-contain" />
          </div>
          <div className="text-sm font-semibold text-gray-300">ApiLite 高效专业的 API 研发与调试协同工具</div>
          <div className="text-xs text-gray-500">
            请在左侧点击接口或目录进行配置，或点击下方新建快捷请求
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 mt-2">
            <button
              onClick={() => onNewTab('api')}
              className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white font-bold text-xs shadow-lg shadow-orange-500/10 transition"
            >
              新建 HTTP 请求
            </button>
            <button
              onClick={() => onNewTab('sse')}
              className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs shadow-lg shadow-sky-500/10 transition"
            >
              新建 SSE 接口
            </button>
            <button
              onClick={() => onNewTab('websocket')}
              className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs shadow-lg shadow-teal-500/10 transition"
            >
              新建 WebSocket 接口
            </button>
            <button
              onClick={() => onNewTab('mqtt')}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-lg shadow-indigo-500/10 transition"
            >
              新建 MQTT 连接
            </button>
          </div>
        </div>
      )}
    </ErrorBoundary>
  );
};
