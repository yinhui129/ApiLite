import { useCallback, useEffect, useRef } from 'react';
import { ApiDetail, ApiTreeNode, EnvironmentInfo, ProjectInfo } from '../../../common/types';
import { TabItem } from '../components/TabManager';
import {
  buildProjectWorkspaceState,
  createEmptyWorkspaceState,
  persistWorkspaceState,
  WorkspaceState,
} from '../utils/workspaceState';

export interface WorkspaceLiveState {
  currentProject: ProjectInfo | null;
  currentEnv: EnvironmentInfo | null;
  tabs: TabItem[];
  activeTabId: string | null;
  treeItems: ApiTreeNode[];
  activeNavTab: 'apis' | 'history';
  isSidebarCollapsed: boolean;
}

/**
 * 工作区状态持久化：负责捕获当前工作区快照、防抖保存与退出前 flush。
 * 原先内联在 App.tsx 中，抽离后 App 只负责持有并调用返回的句柄。
 */
export function useWorkspacePersistence(params: {
  liveState: WorkspaceLiveState;
  modifiedApisRef: React.MutableRefObject<Record<string, ApiDetail>>;
  apiDetailsCacheRef: React.MutableRefObject<Record<string, ApiDetail>>;
}) {
  const { liveState, modifiedApisRef, apiDetailsCacheRef } = params;
  const workspaceStateRef = useRef<WorkspaceState>(createEmptyWorkspaceState());
  const hasHydratedRef = useRef(false);
  const isLoadingProjectRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedRef = useRef<string | null>(null);
  const liveRefs = useRef<WorkspaceLiveState>(liveState);

  useEffect(() => {
    liveRefs.current = liveState;
  });

  const captureWorkspaceSnapshot = useCallback((): WorkspaceState | null => {
    const snap = liveRefs.current;
    if (!snap.currentProject) return null;
    const nextState: WorkspaceState = {
      ...workspaceStateRef.current,
      version: 1,
      activeProjectId: snap.currentProject.project_id,
      activeNavTab: snap.activeNavTab,
      isSidebarCollapsed: snap.isSidebarCollapsed,
      projects: {
        ...workspaceStateRef.current.projects,
        [snap.currentProject.project_id]: buildProjectWorkspaceState({
          selectedEnvId: snap.currentEnv ? snap.currentEnv.env_id : null,
          tabs: snap.tabs,
          activeTabId: snap.activeTabId,
          treeItems: snap.treeItems,
          modifiedApis: modifiedApisRef.current,
          cachedApis: apiDetailsCacheRef.current,
        }),
      },
    };
    workspaceStateRef.current = nextState;
    return nextState;
  }, [modifiedApisRef, apiDetailsCacheRef]);

  const flushWorkspaceSave = useCallback((): Promise<void> => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!hasHydratedRef.current || isLoadingProjectRef.current) {
      return Promise.resolve();
    }
    const next = captureWorkspaceSnapshot();
    if (!next) return Promise.resolve();
    const serialized = JSON.stringify(next);
    if (serialized === lastSavedRef.current) return Promise.resolve();
    lastSavedRef.current = serialized;
    return persistWorkspaceState(next);
  }, [captureWorkspaceSnapshot]);

  const scheduleWorkspaceSave = useCallback(
    (delayMs: number = 250) => {
      if (!hasHydratedRef.current || isLoadingProjectRef.current) return;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        void flushWorkspaceSave();
      }, delayMs);
    },
    [flushWorkspaceSave]
  );

  return {
    workspaceStateRef,
    hasHydratedRef,
    isLoadingProjectRef,
    saveTimerRef,
    captureWorkspaceSnapshot,
    flushWorkspaceSave,
    scheduleWorkspaceSave,
  };
}
