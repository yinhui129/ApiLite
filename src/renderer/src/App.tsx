import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ApiDetail,
  ApiTreeNode,
  EnvironmentInfo,
  GlobalParams,
  HttpResponseResult,
  ProjectInfo,
  SseEventItem,
} from '../../common/types';
import { ParamUtils } from '../../common/paramUtils';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { TabItem, TabManager } from './components/TabManager';
import { ActivityBar } from './components/ActivityBar';
import { HistoryPanel } from './components/HistoryPanel';
import { WorkbenchArea } from './components/WorkbenchArea';
import { AppModals } from './components/AppModals';
import { useFeedback } from './components/FeedbackContext';
import {
  appendRequestHistory,
  clearRequestHistory,
  loadRequestHistory,
  removeRequestHistory,
  RequestHistoryItem,
} from './utils/requestHistory';
import { PostmanExporter } from '../../common/postmanExporter';
import { buildDefaultApiDetail, buildQuickRequestTemplate } from './utils/apiFactories';
import {
  loadWorkspaceState,
  persistWorkspaceState,
  resolveRestoredProjectSession,
} from './utils/workspaceState';
import { useWorkspacePersistence } from './hooks/useWorkspacePersistence';
import { useAppShortcuts } from './hooks/useAppShortcuts';

/** 返回引用稳定的回调代理，内部始终调用最新实现，便于 memo 化重型子组件。 */
function useStableHandlers<T extends Record<string, (...args: any[]) => any>>(handlers: T): T {
  const latestRef = React.useRef(handlers);
  const [keys] = React.useState(() => Object.keys(handlers));
  useEffect(() => {
    latestRef.current = handlers;
  });
  return React.useMemo(() => {
    const proxy: Record<string, (...args: any[]) => any> = {};
    for (const key of keys) {
      proxy[key] = (...args: any[]) => (latestRef.current as any)[key](...args);
    }
    return proxy as T;
  }, [keys]);
}

export const App: React.FC = () => {
  const { toast, confirm } = useFeedback();
  const modifiedApisRef = React.useRef<Record<string, ApiDetail>>({});
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [currentProject, setCurrentProject] = useState<ProjectInfo | null>(null);
  const [treeItems, setTreeItems] = useState<ApiTreeNode[]>([]);
  const [envs, setEnvs] = useState<EnvironmentInfo[]>([]);
  const [currentEnv, setCurrentEnv] = useState<EnvironmentInfo | null>(null);
  const [globalParams, setGlobalParams] = useState<GlobalParams>({
    header: [],
    query: [],
    body: [],
    vars: [],
  });

  const isParamChecked = (item: any): boolean => {
    if (!item || typeof item !== 'object') return false;
    return item.is_checked === undefined || item.is_checked === 1 || item.is_checked === true || item.is_checked === '1';
  };

  // Available environment & global variables for interpolation and autocomplete
  const availableVars = React.useMemo(() => {
    const map: Record<string, { value: string; source: 'env' | 'global' }> = {};
    for (const v of globalParams?.vars || []) {
      if (v && typeof v === 'object' && isParamChecked(v) && v.key) {
        map[v.key] = { value: typeof v.value === 'string' ? v.value : String(v.value || ''), source: 'global' };
      }
    }
    for (const v of currentEnv?.list || []) {
      if (v && typeof v === 'object' && isParamChecked(v) && v.key) {
        map[v.key] = { value: typeof v.value === 'string' ? v.value : String(v.value || ''), source: 'env' };
      }
    }
    return map;
  }, [globalParams?.vars, currentEnv?.list]);

  // Tabs
  const [tabs, setTabs] = useState<TabItem[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [activeDetail, setActiveDetail] = useState<ApiDetail | null>(null);
  const [activeFolder, setActiveFolder] = useState<ApiTreeNode | null>(null);
  const [streamingTabs, setStreamingTabs] = useState<Record<string, ApiDetail>>({});
  const [folderDetails, setFolderDetails] = useState<Record<string, any>>({});
  const [apiResponses, setApiResponses] = useState<Record<string, HttpResponseResult>>({});
  const apiResponsesRef = React.useRef<Record<string, HttpResponseResult>>({});
  const sseSnapshotsRef = React.useRef<
    Record<string, { response: HttpResponseResult | null; events: SseEventItem[] }>
  >({});
  const apiDetailsCacheRef = React.useRef<Record<string, ApiDetail>>({});
  const tabSessionRef = React.useRef<Record<string, number>>({});
  const latestRequestIdRef = React.useRef<Record<string, string>>({});

  const bumpTabSession = useCallback((targetId: string) => {
    tabSessionRef.current[targetId] = (tabSessionRef.current[targetId] || 0) + 1;
    delete latestRequestIdRef.current[targetId];
  }, []);

  const invalidateAllTabSessions = useCallback((tabList: TabItem[]) => {
    const ids = new Set<string>([
      ...Object.keys(tabSessionRef.current),
      ...tabList.map((t) => t.id),
    ]);
    ids.forEach((id) => {
      tabSessionRef.current[id] = (tabSessionRef.current[id] || 0) + 1;
    });
    latestRequestIdRef.current = {};
  }, []);

  const setApiResponsesSynced = useCallback((next: Record<string, HttpResponseResult>) => {
    apiResponsesRef.current = next;
    setApiResponses(next);
  }, []);

  const setApiResponseForTarget = useCallback((targetId: string, res: HttpResponseResult | null) => {
    if (res === null) {
      if (!apiResponsesRef.current[targetId]) return;
      const copy = { ...apiResponsesRef.current };
      delete copy[targetId];
      apiResponsesRef.current = copy;
      setApiResponses(copy);
    } else {
      const next = { ...apiResponsesRef.current, [targetId]: res };
      apiResponsesRef.current = next;
      setApiResponses(next);
    }
  }, []);

  const handleSseSnapshot = useCallback(
    (targetId: string, response: HttpResponseResult | null, events: SseEventItem[]) => {
      sseSnapshotsRef.current[targetId] = { response, events };
    },
    []
  );

  // Merged folder details cache combining synchronous cache and react state
  const mergedFolderDetails = React.useMemo(() => {
    return { ...apiDetailsCacheRef.current, ...folderDetails };
  }, [folderDetails]);

  // Modals
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [projectModalMode, setProjectModalMode] = useState<'create' | 'manage'>('manage');
  const [isEnvModalOpen, setIsEnvModalOpen] = useState(false);
  const [envModalInitialTab, setEnvModalInitialTab] = useState<string | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importInitialSource, setImportInitialSource] = useState<'swagger' | 'swagger_url' | 'curl' | 'postman'>('swagger_url');
  const [isCurlModalOpen, setIsCurlModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);

  const currentEnvVars = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of currentEnv?.list || []) {
      if (item && isParamChecked(item) && item.key) {
        map[item.key] = typeof item.value === 'string' ? item.value : String(item.value || '');
      }
    }
    return map;
  }, [currentEnv?.list]);

  const globalVarsMap = React.useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of globalParams?.vars || []) {
      if (item && isParamChecked(item) && item.key) {
        map[item.key] = typeof item.value === 'string' ? item.value : String(item.value || '');
      }
    }
    return map;
  }, [globalParams?.vars]);

  const ensureAncestorFolderDetails = async (
    parentId: string | undefined,
    tree: ApiTreeNode[],
    forceRefresh: boolean = false
  ) => {
    if (!currentProject) return;
    const folderIdsToLoad: string[] = [];
    const newDetails: Record<string, ApiDetail> = {};
    let cur = parentId;
    while (cur && cur !== '0') {
      if (!forceRefresh && apiDetailsCacheRef.current[cur]) {
        newDetails[cur] = apiDetailsCacheRef.current[cur];
      } else {
        folderIdsToLoad.push(cur);
      }
      const node = (tree || []).find((t) => t.target_id === cur);
      cur = node ? node.parent_id : '';
    }
    if (!forceRefresh && apiDetailsCacheRef.current['0']) {
      newDetails['0'] = apiDetailsCacheRef.current['0'];
    } else {
      folderIdsToLoad.push('0');
    }

    if (folderIdsToLoad.length > 0) {
      await Promise.all(
        folderIdsToLoad.map(async (fId) => {
          try {
            const detail = await window.ApiLiteAPI.getApiDetail(currentProject.project_id, fId);
            if (detail) {
              apiDetailsCacheRef.current[fId] = detail;
              newDetails[fId] = detail;
            }
          } catch (e) {
            console.warn(`Failed to preload ancestor folder ${fId}:`, e);
          }
        })
      );
    }

    if (Object.keys(newDetails).length > 0) {
      setFolderDetails((prev) => {
        let hasChange = false;
        for (const [k, v] of Object.entries(newDetails)) {
          if (prev[k] !== v) {
            hasChange = true;
            break;
          }
        }
        return hasChange ? { ...prev, ...newDetails } : prev;
      });
    }
  };

  // Top-level Navigation View ('apis' | 'history')
  const [activeNavTab, setActiveNavTab] = useState<'apis' | 'history'>('apis');
  const [historyItems, setHistoryItems] = useState<RequestHistoryItem[]>(() => loadRequestHistory());
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // Workspace & Tab Session Persistence Refs（抽离至 hooks/useWorkspacePersistence）
  const loadSeqRef = useRef(0);
  const {
    workspaceStateRef,
    hasHydratedRef,
    isLoadingProjectRef,
    saveTimerRef,
    captureWorkspaceSnapshot,
    flushWorkspaceSave,
    scheduleWorkspaceSave,
  } = useWorkspacePersistence({
    liveState: {
      currentProject,
      currentEnv,
      tabs,
      activeTabId,
      treeItems,
      activeNavTab,
      isSidebarCollapsed,
    },
    modifiedApisRef,
    apiDetailsCacheRef,
  });

  // Shortcuts: Ctrl+B, Ctrl+T, Ctrl+W, Ctrl+D, Ctrl+Shift+S, Ctrl+,（抽离至 hooks/useAppShortcuts）
  useAppShortcuts({
    activeTabId,
    activeDetail,
    onOpenSettings: () => setIsSettingsModalOpen(true),
    onToggleSidebar: () => setIsSidebarCollapsed((prev) => !prev),
    onNewTab: () => handleNewTab('api'),
    onCloseTab: (id) => handleCloseTab(id),
    onCloneApi: (id) => handleCloneApi(id),
    onSaveAll: () => handleSaveAll(),
  });

  // Initial load & workspace restoration
  useEffect(() => {
    let cancelled = false;
    const initWorkspace = async () => {
      try {
        const [savedWorkspace, list] = await Promise.all([
          loadWorkspaceState(),
          window.ApiLiteAPI.listProjects(),
        ]);
        if (cancelled) return;
        workspaceStateRef.current = savedWorkspace;
        setActiveNavTab(savedWorkspace.activeNavTab);
        setIsSidebarCollapsed(savedWorkspace.isSidebarCollapsed);

        const validProjects = list || [];
        setProjects(validProjects);
        if (validProjects.length > 0) {
          const targetProject =
            (savedWorkspace.activeProjectId &&
              validProjects.find((p) => p.project_id === savedWorkspace.activeProjectId)) ||
            validProjects[0];
          isLoadingProjectRef.current = true;
          setCurrentProject(targetProject);
        } else {
          hasHydratedRef.current = true;
        }
      } catch (e) {
        console.error('Failed to initialize workspace:', e);
        hasHydratedRef.current = true;
      }
    };
    void initWorkspace();

    const savedCloseToTray = localStorage.getItem('ApiLite:system:closeToTray');
    if (savedCloseToTray !== null && window.ApiLiteAPI?.setCloseToTray) {
      window.ApiLiteAPI.setCloseToTray(savedCloseToTray === 'true');
    }

    return () => {
      cancelled = true;
    };
  }, []);

  // Persist workspace state on discrete UI changes
  useEffect(() => {
    if (!hasHydratedRef.current || isLoadingProjectRef.current || !currentProject) return;
    scheduleWorkspaceSave(150);
  }, [
    currentProject?.project_id,
    currentEnv?.env_id,
    tabs,
    activeTabId,
    activeNavTab,
    isSidebarCollapsed,
    scheduleWorkspaceSave,
  ]);

  // Flush pending workspace state before page unload / hide / explicit app exit
  useEffect(() => {
    const handleFlush = (e?: Event) => {
      const p = flushWorkspaceSave();
      const custom = e as CustomEvent<{ promises?: Promise<void>[] }> | undefined;
      if (custom?.detail?.promises) {
        custom.detail.promises.push(p);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushWorkspaceSave();
      }
    };
    window.addEventListener('beforeunload', handleFlush);
    window.addEventListener('pagehide', handleFlush);
    window.addEventListener('ApiLite:flush-workspace', handleFlush);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', handleFlush);
      window.removeEventListener('pagehide', handleFlush);
      window.removeEventListener('ApiLite:flush-workspace', handleFlush);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, [flushWorkspaceSave]);

  // Dynamic window title with current project name
  useEffect(() => {
    document.title = currentProject?.name ? `${currentProject.name} - ApiLite` : 'ApiLite';
  }, [currentProject?.name]);

  const handleSwitchProject = (project: ProjectInfo, skipSaveCurrent: boolean = false) => {
    if (!project) return;
    if (currentProject?.project_id === project.project_id) return;
    if (!skipSaveCurrent && hasHydratedRef.current && !isLoadingProjectRef.current) {
      captureWorkspaceSnapshot();
      workspaceStateRef.current = {
        ...workspaceStateRef.current,
        activeProjectId: project.project_id,
      };
      void persistWorkspaceState(workspaceStateRef.current);
    }
    isLoadingProjectRef.current = true;
    // Clear tabs immediately to prevent mismatched project data
    invalidateAllTabSessions(tabs);
    modifiedApisRef.current = {};
    apiDetailsCacheRef.current = {};
    sseSnapshotsRef.current = {};
    setTabs([]);
    setActiveTabId(null);
    setActiveDetail(null);
    setActiveFolder(null);
    setStreamingTabs({});
    setApiResponsesSynced({});
    setCurrentProject(project);
  };

  // When project changes
  useEffect(() => {
    if (currentProject) {
      loadProjectData(currentProject.project_id);
    }
  }, [currentProject?.project_id]);

  const loadProjects = async () => {
    try {
      const list = await window.ApiLiteAPI.listProjects();
      setProjects(list || []);
      if (list && list.length > 0 && !currentProject) {
        setCurrentProject(list[0]);
      }
    } catch (e) {
      console.error('Failed to load projects:', e);
    }
  };

  async function loadProjectData(projectId: string, preserveTabs: boolean = false) {
    const seq = ++loadSeqRef.current;
    if (!preserveTabs) {
      isLoadingProjectRef.current = true;
    }
    try {
      const [tree, envList, gParams] = await Promise.all([
        window.ApiLiteAPI.getProjectTree(projectId),
        window.ApiLiteAPI.getEnvs(projectId),
        window.ApiLiteAPI.getGlobalParams(projectId),
      ]);
      if (seq !== loadSeqRef.current) return;

      const validTree = Array.isArray(tree) ? tree : [];
      const validEnvs = Array.isArray(envList) ? envList : [];
      const validGlobals = gParams || { header: [], query: [], body: [], vars: [] };

      setTreeItems(validTree);
      setEnvs(validEnvs);
      setGlobalParams(validGlobals);

      if (preserveTabs && tabs.length > 0) {
        if (validEnvs.length > 0) {
          setCurrentEnv((prev) => (prev && validEnvs.some((e) => e.env_id === prev.env_id) ? prev : validEnvs[0]));
        } else {
          setCurrentEnv(null);
        }
        return;
      }

      invalidateAllTabSessions(tabs);
      sseSnapshotsRef.current = {};
      modifiedApisRef.current = {};
      apiDetailsCacheRef.current = {};
      setFolderDetails({});
      setApiResponsesSynced({});

      const savedProjectState = workspaceStateRef.current.projects[projectId];
      if (savedProjectState) {
        const restored = await resolveRestoredProjectSession({
          projectId,
          savedProjectState,
          treeItems: validTree,
          envs: validEnvs,
          fetchApiDetail: (pId, tId) => window.ApiLiteAPI.getApiDetail(pId, tId),
        });
        if (seq !== loadSeqRef.current) return;

        apiDetailsCacheRef.current = restored.apiDetailsCache;
        modifiedApisRef.current = restored.modifiedApis;
        setCurrentEnv(restored.selectedEnv);
        setTabs(restored.tabs);
        setActiveTabId(restored.activeTabId);
        setActiveDetail(restored.activeDetail);
        setActiveFolder(restored.activeFolder);
        setStreamingTabs(restored.streamingTabs);
        setFolderDetails(restored.folderDetails);
        setApiResponsesSynced(restored.apiResponses);

        if (restored.activeDetail) {
          await ensureAncestorFolderDetails(restored.activeDetail.parent_id, validTree);
        } else if (restored.activeFolder && restored.activeFolder.target_id !== '0') {
          await ensureAncestorFolderDetails(restored.activeFolder.parent_id, validTree);
        }
        return;
      }

      if (validEnvs.length > 0) {
        setCurrentEnv((prev) => (prev && validEnvs.some((e) => e.env_id === prev.env_id) ? prev : validEnvs[0]));
      } else {
        setCurrentEnv(null);
      }

      // Open first api if available (no prior saved session for this project)
      const firstApi = validTree.find(
        (t) => t.target_type === 'api' || t.target_type === 'sse' || t.target_type === 'websocket' || t.target_type === 'mqtt'
      );
      if (firstApi) {
        await ensureAncestorFolderDetails(firstApi.parent_id, validTree);
        if (seq !== loadSeqRef.current) return;
        const detail = await window.ApiLiteAPI.getApiDetail(projectId, firstApi.target_id);
        if (seq !== loadSeqRef.current) return;
        if (detail) {
          const newTab: TabItem = {
            id: detail.target_id,
            name: detail.name,
            method: detail.method,
            type: (detail.target_type as any) || 'api',
            isDirty: false,
          };
          setTabs([newTab]);
          setActiveTabId(detail.target_id);
          setActiveDetail(detail);
          apiDetailsCacheRef.current[detail.target_id] = detail;
          if (detail.target_type === 'sse' || detail.target_type === 'websocket' || detail.target_type === 'mqtt') {
            setStreamingTabs({ [detail.target_id]: detail });
          } else {
            setStreamingTabs({});
            if (detail.response?.savedResponse) {
              setApiResponsesSynced({ [detail.target_id]: detail.response.savedResponse });
            }
          }
          setActiveFolder(null);
        } else {
          setTabs([]);
          setActiveTabId(null);
          setActiveDetail(null);
          setActiveFolder(null);
          setStreamingTabs({});
        }
      } else {
        const firstFolder = validTree.find((t) => t.target_type === 'folder');
        if (firstFolder) {
          const newTab: TabItem = {
            id: firstFolder.target_id,
            name: firstFolder.name,
            method: '',
            type: 'folder',
            isDirty: false,
          };
          setTabs([newTab]);
          setActiveTabId(firstFolder.target_id);
          setActiveFolder(firstFolder);
          setActiveDetail(null);
        } else {
          setTabs([]);
          setActiveTabId(null);
          setActiveDetail(null);
          setActiveFolder(null);
          setStreamingTabs({});
        }
      }
    } catch (e) {
      console.error('Failed to load project data:', e);
      setTreeItems([]);
      setTabs([]);
      setActiveTabId(null);
      setActiveDetail(null);
      setActiveFolder(null);
      setStreamingTabs({});
    } finally {
      if (seq === loadSeqRef.current) {
        isLoadingProjectRef.current = false;
        hasHydratedRef.current = true;
      }
    }
  }

  const openFolderTab = async (folderId: string) => {
    let folder: ApiTreeNode | undefined;
    if (folderId === '0') {
      folder = {
        target_id: '0',
        parent_id: '',
        target_type: 'folder',
        name: '根目录',
        method: '',
        url: '',
        sort: 0,
        status: 1,
      };
    } else {
      folder = treeItems.find((t) => t.target_id === folderId);
    }
    if (!folder) return;
    const existing = tabs.find((t) => t.id === folderId);
    if (!existing) {
      const newTab: TabItem = {
        id: folder.target_id,
        name: folder.name,
        method: '',
        type: 'folder',
        isDirty: false,
      };
      setTabs((prev) => [...prev, newTab]);
    }
    setActiveTabId(folderId);
    setActiveFolder(folder);
    setActiveDetail(null);

    // Load ancestor folders & current folder details from cache or backend if not loaded
    if (currentProject) {
      if (folderId !== '0') {
        ensureAncestorFolderDetails(folder.parent_id, treeItems);
      }
      if (!apiDetailsCacheRef.current[folderId]) {
        try {
          const detail = await window.ApiLiteAPI.getApiDetail(currentProject.project_id, folderId);
          if (detail) {
            apiDetailsCacheRef.current[folderId] = detail;
            setFolderDetails((prev) => ({ ...prev, [folderId]: detail }));
          }
        } catch (e) {
          console.warn('Failed to load folder detail:', e);
        }
      }
    }
  };

  const openApiTab = async (targetId: string) => {
    if (!currentProject) return;

    setActiveFolder(null);

    const node = treeItems.find((t) => t.target_id === targetId);
    await ensureAncestorFolderDetails(node?.parent_id, treeItems);

    // 1. Check synchronous cache in memory
    const cached = modifiedApisRef.current[targetId] || apiDetailsCacheRef.current[targetId];

    // Check if tab already exists in tabs
    const existing = tabs.find((t) => t.id === targetId);
    if (existing) {
      setActiveTabId(targetId);
      if (cached) {
        // Synchronize parent_id with current tree node if needed
        const synced =
          node?.parent_id !== undefined && cached.parent_id !== node.parent_id
            ? { ...cached, parent_id: node.parent_id }
            : cached;
        if (synced !== cached) {
          apiDetailsCacheRef.current[targetId] = synced;
          if (modifiedApisRef.current[targetId]) {
            modifiedApisRef.current[targetId] = synced;
          }
        }
        // Immediate synchronous switch - 0ms delay!
        setActiveDetail(synced);
        if (synced.target_type === 'sse' || synced.target_type === 'websocket' || synced.target_type === 'mqtt') {
          setStreamingTabs((prev) => (prev[targetId] ? prev : { ...prev, [targetId]: synced }));
        }
        return;
      }
      const detail = await window.ApiLiteAPI.getApiDetail(currentProject.project_id, targetId);
      if (detail) {
        if (node?.parent_id !== undefined) {
          detail.parent_id = node.parent_id;
        }
        apiDetailsCacheRef.current[targetId] = detail;
        setActiveDetail(detail);
        if (detail.target_type === 'sse' || detail.target_type === 'websocket' || detail.target_type === 'mqtt') {
          setStreamingTabs((prev) => ({ ...prev, [targetId]: detail }));
        } else if (detail.response?.savedResponse && apiResponsesRef.current[targetId] === undefined) {
          setApiResponseForTarget(targetId, detail.response.savedResponse);
        }
      }
      return;
    }

    // 2. Tab is not yet in tabs, open new tab
    if (cached) {
      const synced =
        node?.parent_id !== undefined && cached.parent_id !== node.parent_id
          ? { ...cached, parent_id: node.parent_id }
          : cached;
      if (synced !== cached) {
        apiDetailsCacheRef.current[targetId] = synced;
        if (modifiedApisRef.current[targetId]) {
          modifiedApisRef.current[targetId] = synced;
        }
      }
      const newTab: TabItem = {
        id: synced.target_id,
        name: synced.name,
        method: synced.method,
        type: (synced.target_type as any) || 'api',
        isDirty: !!modifiedApisRef.current[targetId],
      };
      setTabs((prev) => (prev.some((t) => t.id === synced.target_id) ? prev : [...prev, newTab]));
      setActiveTabId(synced.target_id);
      setActiveDetail(synced);
      if (synced.target_type === 'sse' || synced.target_type === 'websocket' || synced.target_type === 'mqtt') {
        setStreamingTabs((prev) => ({ ...prev, [synced.target_id]: synced }));
      } else if (synced.response?.savedResponse && apiResponsesRef.current[synced.target_id] === undefined) {
        setApiResponseForTarget(synced.target_id, synced.response.savedResponse);
      }
      return;
    }

    const detail = await window.ApiLiteAPI.getApiDetail(currentProject.project_id, targetId);
    if (detail) {
      if (node?.parent_id !== undefined) {
        detail.parent_id = node.parent_id;
      }
      apiDetailsCacheRef.current[detail.target_id] = detail;
      const newTab: TabItem = {
        id: detail.target_id,
        name: detail.name,
        method: detail.method,
        type: (detail.target_type as any) || 'api',
        isDirty: false,
      };
      setTabs((prev) => (prev.some((t) => t.id === detail.target_id) ? prev : [...prev, newTab]));
      setActiveTabId(detail.target_id);
      setActiveDetail(detail);
      if (detail.target_type === 'sse' || detail.target_type === 'websocket' || detail.target_type === 'mqtt') {
        setStreamingTabs((prev) => ({ ...prev, [detail.target_id]: detail }));
      } else if (detail.response?.savedResponse && apiResponsesRef.current[detail.target_id] === undefined) {
        setApiResponseForTarget(detail.target_id, detail.response.savedResponse);
      }
    }
  };

  const handleOpenHistoryItem = (item: RequestHistoryItem) => {
    if (!currentProject) return;

    // 历史对应的接口仍在当前项目中，直接打开原接口
    if (item.apiId && treeItems.some((t) => t.target_id === item.apiId)) {
      openApiTab(item.apiId);
      return;
    }

    // 否则还原为一个未保存的快捷请求标签页
    const newId = `history-${item.id}`;
    const newApi: ApiDetail = {
      target_id: newId,
      parent_id: '0',
      project_id: currentProject.project_id,
      target_type: 'api',
      name: item.name || `${item.method} ${item.url || ''}`.slice(0, 60),
      method: item.method,
      url: item.url || '',
      sort: Date.now(),
      status: 1,
      request: JSON.parse(JSON.stringify(item.request)),
    };

    apiDetailsCacheRef.current[newId] = newApi;
    setTabs((prev) => {
      if (prev.some((t) => t.id === newId)) {
        return prev.map((t) => (t.id === newId ? { ...t, isDirty: true } : t));
      }
      return [
        ...prev,
        {
          id: newId,
          name: newApi.name,
          method: newApi.method,
          type: 'api' as const,
          isDirty: true,
        },
      ];
    });
    setActiveTabId(newId);
    setActiveFolder(null);
    setActiveDetail(newApi);
  };

  const handleExportPostman = async () => {
    if (!currentProject) {
      toast.error('请先选择项目');
      return;
    }
    const apiNodes = treeItems.filter((t) => t.target_type !== 'folder');
    if (apiNodes.length === 0) {
      toast.error('当前项目还没有可导出的接口');
      return;
    }

    const details: Record<string, ApiDetail> = {};
    await Promise.all(
      apiNodes.map(async (node) => {
        const cached = modifiedApisRef.current[node.target_id] || apiDetailsCacheRef.current[node.target_id];
        if (cached) {
          details[node.target_id] = cached;
          return;
        }
        try {
          const detail = await window.ApiLiteAPI.getApiDetail(currentProject.project_id, node.target_id);
          if (detail) details[node.target_id] = detail;
        } catch (e) {
          console.warn(`导出时读取接口详情失败: ${node.target_id}`, e);
        }
      })
    );

    try {
      const collection = PostmanExporter.buildCollection({
        projectName: currentProject.name,
        tree: treeItems,
        details,
      });
      const fileName = `${currentProject.name || 'ApiLite'}.postman_collection.json`;
      const saved = await window.ApiLiteAPI.saveFile(
        fileName,
        JSON.stringify(collection, null, 2)
      );
      if (saved) {
        toast.success(`已导出 Postman 集合: ${fileName}`);
      }
    } catch (e: any) {
      toast.error(`导出失败: ${e?.message || e}`);
    }
  };

  const handleSelectTab = (id: string) => {
    if (id === activeTabId) return;
    const node = treeItems.find((t) => t.target_id === id);
    if (id === '0' || node?.target_type === 'folder') {
      openFolderTab(id);
    } else {
      openApiTab(id);
    }
  };

  const handleCloseTab = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    bumpTabSession(id);
    delete modifiedApisRef.current[id];
    delete apiDetailsCacheRef.current[id];
    delete sseSnapshotsRef.current[id];
    const nextTabs = tabs.filter((t) => t.id !== id);
    setTabs(nextTabs);
    setStreamingTabs((prev) => {
      if (!prev[id]) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
    setApiResponseForTarget(id, null);

    if (activeTabId === id) {
      if (nextTabs.length > 0) {
        const next = nextTabs[nextTabs.length - 1];
        handleSelectTab(next.id);
      } else {
        setActiveTabId(null);
        setActiveDetail(null);
        setActiveFolder(null);
      }
    }
  };

  const handleNewTab = (targetType: 'api' | 'sse' | 'websocket' | 'mqtt' = 'api') => {
    if (!currentProject) return;
    const { id: newId, api: newApi } = buildQuickRequestTemplate(
      targetType,
      currentProject.project_id,
      Date.now()
    );

    const newTab: TabItem = {
      id: newId,
      name: newApi.name,
      method: newApi.method,
      type: targetType,
      isDirty: true,
    };

    apiDetailsCacheRef.current[newId] = newApi;
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newId);
    setActiveFolder(null);
    setActiveDetail(newApi);
    if (targetType === 'sse' || targetType === 'websocket' || targetType === 'mqtt') {
      setStreamingTabs((prev) => ({ ...prev, [newId]: newApi }));
    }
    ensureAncestorFolderDetails('0', treeItems);
  };

  const handleApiChange = (updated: ApiDetail) => {
    setActiveDetail(updated);
    modifiedApisRef.current[updated.target_id] = updated;
    apiDetailsCacheRef.current[updated.target_id] = updated;
    if (updated.target_type === 'sse' || updated.target_type === 'websocket' || updated.target_type === 'mqtt') {
      setStreamingTabs((prev) => ({ ...prev, [updated.target_id]: updated }));
    }
    setTabs((prev) => {
      const current = prev.find((t) => t.id === updated.target_id);
      if (!current) return prev;
      // 仅修改请求体等字段时保持 tabs 引用不变，避免标签栏随每次按键重渲染。
      if (current.name === updated.name && current.method === updated.method && current.isDirty) {
        return prev;
      }
      return prev.map((t) =>
        t.id === updated.target_id
          ? { ...t, name: updated.name, method: updated.method, isDirty: true }
          : t
      );
    });
    scheduleWorkspaceSave();
  };

  const handleFolderChange = (folderId: string, updated: any) => {
    const existing = apiDetailsCacheRef.current[folderId] || {};
    const merged = { ...existing, ...updated };
    apiDetailsCacheRef.current[folderId] = merged;
    modifiedApisRef.current[folderId] = merged;
    setFolderDetails((prev) => ({ ...prev, [folderId]: merged }));
    setTabs((prev) =>
      prev.map((t) =>
        t.id === folderId ? { ...t, name: updated.name || t.name, isDirty: true } : t
      )
    );
    scheduleWorkspaceSave();
  };

  const handleSaveFolder = async (folderId: string, updatedData?: any) => {
    if (!currentProject) return;
    const existing = apiDetailsCacheRef.current[folderId] || {};
    const data = updatedData || existing;
    const reqSrc = data.request || existing.request || {};
    const bodyParams = Array.isArray(reqSrc.body?.parameter) ? reqSrc.body.parameter : [];
    const toSave: ApiDetail = {
      ...existing,
      target_id: folderId,
      parent_id: folderId === '0' ? '' : (existing.parent_id || '0'),
      project_id: currentProject.project_id,
      target_type: 'folder',
      name: folderId === '0' ? '根目录' : (data.name || existing.name || '新建目录'),
      method: '' as any,
      url: '',
      sort: existing.sort || 0,
      status: 1,
      description: data.description ?? existing.description ?? '',
      request: {
        query: { parameter: reqSrc.query?.parameter || [] },
        header: { parameter: reqSrc.header?.parameter || [] },
        body: {
          mode: bodyParams.length > 0 ? 'form-data' : (reqSrc.body?.mode || 'none'),
          parameter: bodyParams,
        },
        cookie: { parameter: reqSrc.cookie?.parameter || [] },
        auth: reqSrc.auth || { type: 'inherit' },
        pre_tasks: Array.isArray(reqSrc.pre_tasks) ? reqSrc.pre_tasks : [],
        post_tasks: Array.isArray(reqSrc.post_tasks) ? reqSrc.post_tasks : [],
      },
    };
    try {
      await window.ApiLiteAPI.saveApiDetail(currentProject.project_id, folderId, toSave);
      apiDetailsCacheRef.current[folderId] = toSave;
      setFolderDetails((prev) => ({ ...prev, [folderId]: toSave }));
      delete modifiedApisRef.current[folderId];

      // If folder name changed, update project tree
      const currentTreeNode = treeItems.find((n) => n.target_id === folderId);
      if (folderId !== '0' && data.name && (!currentTreeNode || data.name !== currentTreeNode.name)) {
        const nextTree = treeItems.map((n) =>
          n.target_id === folderId ? { ...n, name: data.name } : n
        );
        await window.ApiLiteAPI.saveProjectTree(currentProject.project_id, nextTree);
        setTreeItems(nextTree);
        if (activeFolder && activeFolder.target_id === folderId) {
          setActiveFolder({ ...activeFolder, name: data.name });
        }
      }

      setTabs((prev) =>
        prev.map((t) => (t.id === folderId ? { ...t, name: toSave.name, isDirty: false } : t))
      );
    } catch (e: any) {
      console.error('Save folder error:', e);
      toast.error(`目录保存失败: ${e.message || e}`);
    }
  };

  const isSavingRef = useRef(false);

  const buildApiToSave = (target: ApiDetail): ApiDetail => {
    const treeNode = treeItems.find((t) => t.target_id === target.target_id);
    const parentId =
      treeNode?.parent_id !== undefined ? treeNode.parent_id : (target.parent_id || '0');
    const targetType = target.target_type || 'api';

    if (targetType === 'api') {
      const currentResponse = apiResponsesRef.current[target.target_id] ?? null;
      return {
        ...target,
        parent_id: parentId,
        response: {
          example: target.response?.example || [],
          is_check_result: target.response?.is_check_result ?? 1,
          ...target.response,
          savedResponse: currentResponse,
        },
      };
    }

    if (targetType === 'sse') {
      const sseSnap = sseSnapshotsRef.current[target.target_id];
      if (sseSnap) {
        return {
          ...target,
          parent_id: parentId,
          response: {
            example: target.response?.example || [],
            is_check_result: target.response?.is_check_result ?? 1,
            ...target.response,
            savedResponse: sseSnap.response ?? null,
            savedSseEvents: sseSnap.events || [],
          },
        };
      }
    }

    return {
      ...target,
      parent_id: parentId,
    };
  };

  const handleSaveApi = async (specificApi?: ApiDetail) => {
    if (isSavingRef.current) return;
    const targetToSave = specificApi || activeDetail;
    if (!currentProject || !targetToSave) return;

    isSavingRef.current = true;
    try {
      const apiToSave = buildApiToSave(targetToSave);

      await window.ApiLiteAPI.saveApiDetail(
        currentProject.project_id,
        apiToSave.target_id,
        apiToSave
      );
      delete modifiedApisRef.current[apiToSave.target_id];
      apiDetailsCacheRef.current[apiToSave.target_id] = apiToSave;
      setActiveDetail((prev) =>
        prev && prev.target_id === apiToSave.target_id ? apiToSave : prev
      );
      setStreamingTabs((prev) =>
        prev[apiToSave.target_id] ? { ...prev, [apiToSave.target_id]: apiToSave } : prev
      );

      // Refresh tree
      const tree = await window.ApiLiteAPI.getProjectTree(currentProject.project_id);
      setTreeItems(tree);

      // Clear dirty flag
      setTabs((prev) =>
        prev.map((t) => (t.id === apiToSave.target_id ? { ...t, isDirty: false } : t))
      );
      toast.success('接口保存成功');
    } catch (e: any) {
      console.error('Save API error:', e);
      toast.error(`接口保存失败: ${e.message || e}`);
    } finally {
      isSavingRef.current = false;
    }
  };

  // Global Ctrl+S / Cmd+S shortcut to save the active API or Folder
  const saveShortcutRef = React.useRef({ activeDetail, activeFolder, folderDetails, handleSaveApi, handleSaveFolder });
  saveShortcutRef.current = { activeDetail, activeFolder, folderDetails, handleSaveApi, handleSaveFolder };
  useEffect(() => {
    const handleGlobalSave = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        const latest = saveShortcutRef.current;
        if (latest.activeDetail) {
          latest.handleSaveApi(latest.activeDetail);
        } else if (latest.activeFolder) {
          const detail =
            latest.folderDetails[latest.activeFolder.target_id] ||
            apiDetailsCacheRef.current[latest.activeFolder.target_id];
          latest.handleSaveFolder(latest.activeFolder.target_id, detail || latest.activeFolder);
        }
      }
    };
    window.addEventListener('keydown', handleGlobalSave);
    return () => window.removeEventListener('keydown', handleGlobalSave);
  }, []);

  const handleSaveAll = async () => {
    if (!currentProject) return;
    try {
      const savedIds = new Set<string>();
      const persistOne = async (detail: ApiDetail) => {
        const apiToSave = buildApiToSave(detail);
        await window.ApiLiteAPI.saveApiDetail(
          currentProject.project_id,
          apiToSave.target_id,
          apiToSave
        );
        apiDetailsCacheRef.current[apiToSave.target_id] = apiToSave;
        setActiveDetail((prev) =>
          prev && prev.target_id === apiToSave.target_id ? apiToSave : prev
        );
        setStreamingTabs((prev) =>
          prev[apiToSave.target_id] ? { ...prev, [apiToSave.target_id]: apiToSave } : prev
        );
        savedIds.add(apiToSave.target_id);
      };

      if (activeDetail) {
        await persistOne(activeDetail);
      }
      for (const [id, detail] of Object.entries(modifiedApisRef.current)) {
        if (!savedIds.has(id)) {
          if (detail.target_type === 'folder' || id === '0' || tabs.some((t) => t.id === id && t.type === 'folder')) {
            await handleSaveFolder(id, detail);
            savedIds.add(id);
          } else {
            await persistOne(detail);
          }
        }
      }
      for (const tab of tabs) {
        if (savedIds.has(tab.id)) continue;
        const cached = apiDetailsCacheRef.current[tab.id];
        if (!cached) continue;
        if (
          tab.type === 'api' &&
          (apiResponsesRef.current[tab.id] || cached.response?.savedResponse) &&
          cached.response?.savedResponse !== apiResponsesRef.current[tab.id]
        ) {
          await persistOne(cached);
        } else if (tab.type === 'sse' && sseSnapshotsRef.current[tab.id]) {
          await persistOne(cached);
        }
      }
      modifiedApisRef.current = {};
      const tree = await window.ApiLiteAPI.getProjectTree(currentProject.project_id);
      setTreeItems(tree);
      setTabs((prev) => prev.map((t) => ({ ...t, isDirty: false })));
      toast.success('所有标签已全部保存');
    } catch (e: any) {
      console.error('Failed to save all:', e);
      toast.error('保存失败');
    }
  };

  const handleCloseOthers = (id: string) => {
    const target = tabs.find((t) => t.id === id);
    if (!target) return;
    for (const tab of tabs) {
      if (tab.id !== id) {
        bumpTabSession(tab.id);
        delete modifiedApisRef.current[tab.id];
        delete apiDetailsCacheRef.current[tab.id];
        delete sseSnapshotsRef.current[tab.id];
      }
    }
    setTabs([target]);
    setStreamingTabs((prev) => (prev[id] ? { [id]: prev[id] } : {}));
    const keptResponse = apiResponsesRef.current[id];
    setApiResponsesSynced(keptResponse ? { [id]: keptResponse } : {});
    if (activeTabId !== id) {
      handleSelectTab(id);
    }
  };

  const handleCloseRight = (id: string) => {
    const idx = tabs.findIndex((t) => t.id === id);
    if (idx < 0) return;
    const closed = tabs.slice(idx + 1);
    const closedIds = new Set(closed.map((c) => c.id));
    for (const c of closed) {
      bumpTabSession(c.id);
      delete modifiedApisRef.current[c.id];
      delete apiDetailsCacheRef.current[c.id];
      delete sseSnapshotsRef.current[c.id];
    }
    const nextTabs = tabs.slice(0, idx + 1);
    setTabs(nextTabs);
    setStreamingTabs((prev) => {
      const copy = { ...prev };
      closedIds.forEach((cid) => delete copy[cid]);
      return copy;
    });
    const nextResponses = { ...apiResponsesRef.current };
    closedIds.forEach((cid) => delete nextResponses[cid]);
    setApiResponsesSynced(nextResponses);
    if (!nextTabs.some((t) => t.id === activeTabId)) {
      handleSelectTab(id);
    }
  };

  const handleCloseLeft = (id: string) => {
    const idx = tabs.findIndex((t) => t.id === id);
    if (idx < 0) return;
    const closed = tabs.slice(0, idx);
    const closedIds = new Set(closed.map((c) => c.id));
    for (const c of closed) {
      bumpTabSession(c.id);
      delete modifiedApisRef.current[c.id];
      delete apiDetailsCacheRef.current[c.id];
      delete sseSnapshotsRef.current[c.id];
    }
    const nextTabs = tabs.slice(idx);
    setTabs(nextTabs);
    setStreamingTabs((prev) => {
      const copy = { ...prev };
      closedIds.forEach((cid) => delete copy[cid]);
      return copy;
    });
    const nextResponses = { ...apiResponsesRef.current };
    closedIds.forEach((cid) => delete nextResponses[cid]);
    setApiResponsesSynced(nextResponses);
    if (!nextTabs.some((t) => t.id === activeTabId)) {
      handleSelectTab(id);
    }
  };

  const handleCloseAll = () => {
    invalidateAllTabSessions(tabs);
    modifiedApisRef.current = {};
    apiDetailsCacheRef.current = {};
    sseSnapshotsRef.current = {};
    setTabs([]);
    setActiveTabId(null);
    setActiveDetail(null);
    setActiveFolder(null);
    setStreamingTabs({});
    setApiResponsesSynced({});
  };

  const handleSendRequest = async (apiToSend: ApiDetail, requestId?: string): Promise<HttpResponseResult> => {
    if (requestId) {
      latestRequestIdRef.current[apiToSend.target_id] = requestId;
    }
    if (currentProject) {
      await ensureAncestorFolderDetails(apiToSend.parent_id, treeItems);
    }

    const envVars: Record<string, string> = {};
    if (currentEnv?.list) {
      for (const item of currentEnv.list) {
        if (isParamChecked(item) && item.key) {
          envVars[item.key] = typeof item.value === 'string' ? item.value : String(item.value || '');
        }
      }
    }

    const globalVars: Record<string, string> = {};
    if (globalParams?.vars) {
      for (const item of globalParams.vars) {
        if (isParamChecked(item) && item.key) {
          globalVars[item.key] = typeof item.value === 'string' ? item.value : String(item.value || '');
        }
      }
    }

    const finalApiToSend = ParamUtils.mergeApiWithFolderParams(
      apiToSend,
      treeItems,
      apiDetailsCacheRef.current,
      globalParams
    );

    const preUrl = currentEnv?.pre_url || '';
    const timeoutRaw = Number(localStorage.getItem('ApiLite:req:timeoutMs') ?? 0);
    const maxRedirRaw = Number(localStorage.getItem('ApiLite:req:maxRedirects') ?? 10);
    const rejectUnauthRaw = localStorage.getItem('ApiLite:ssl:rejectUnauthorized') !== 'false';

    // 记录到最近历史（发送成功与失败都记录）
    const buildHistoryUrl = (api: ApiDetail): string => {
      const query = (api.request?.query?.parameter || [])
        .filter((it) => it && it.key && (it.is_checked === undefined || Number(it.is_checked) === 1))
        .map((it) => `${it.key}=${String(it.value ?? '')}`)
        .join('&');
      const base = api.url || '';
      if (!query) return base;
      return `${base}${base.includes('?') ? '&' : '?'}${query}`;
    };

    const recordHistory = (payload: {
      statusCode: number;
      timeMs: number;
      url: string;
      error?: string;
    }) => {
      const savedApi = treeItems.some((t) => t.target_id === apiToSend.target_id);
      setHistoryItems(
        appendRequestHistory({
          projectId: currentProject?.project_id || '',
          projectName: currentProject?.name || '',
          apiId: savedApi && apiToSend.target_type === 'api' ? apiToSend.target_id : undefined,
          name: apiToSend.name,
          method: apiToSend.method,
          url: payload.url,
          statusCode: payload.statusCode,
          timeMs: payload.timeMs,
          error: payload.error,
          request: JSON.parse(JSON.stringify(apiToSend.request)),
        })
      );
    };

    try {
      const res = await window.ApiLiteAPI.sendRequest(finalApiToSend, envVars, globalVars, preUrl, requestId, {
        timeoutMs: Number.isFinite(timeoutRaw) && timeoutRaw >= 0 ? timeoutRaw : 0,
        maxRedirects: Number.isFinite(maxRedirRaw) && maxRedirRaw >= 0 ? maxRedirRaw : 10,
        rejectUnauthorized: rejectUnauthRaw,
      });
      recordHistory({
        statusCode: res?.statusCode || 0,
        timeMs: res?.timeMs || 0,
        url: res?.actualRequest?.fullUrl || buildHistoryUrl(apiToSend),
        error: res?.error,
      });
      return res;
    } catch (e: any) {
      recordHistory({
        statusCode: 0,
        timeMs: 0,
        url: buildHistoryUrl(apiToSend),
        error: e?.message || String(e),
      });
      throw e;
    }
  };

  const handleCreateApi = async (
    parentId = '0',
    targetType: 'api' | 'sse' | 'websocket' | 'mqtt' = 'api'
  ) => {
    if (!currentProject) return;
    const prefix =
      targetType === 'sse'
        ? 'sse'
        : targetType === 'websocket'
        ? 'ws'
        : targetType === 'mqtt'
        ? 'mqtt'
        : 'api';
    const newId = `${prefix}-${Date.now().toString(36)}`;
    let defaultName = '新建接口';
    let defaultUrl = '';
    if (targetType === 'sse') {
      defaultName = '新建 SSE 流式接口';
      defaultUrl = '/api/stream';
    } else if (targetType === 'websocket') {
      defaultName = '新建 WebSocket 接口';
      defaultUrl = '/ws';
    } else if (targetType === 'mqtt') {
      defaultName = '新建 MQTT 连接';
      defaultUrl = 'mqtt://broker.emqx.io:1883';
    }

    const newApi = buildDefaultApiDetail({
      id: newId,
      projectId: currentProject.project_id,
      parentId,
      targetType,
      name: defaultName,
      url: defaultUrl,
      sort: treeItems.length * 1000 + 1000,
    });

    await window.ApiLiteAPI.saveApiDetail(currentProject.project_id, newId, newApi);
    const tree = await window.ApiLiteAPI.getProjectTree(currentProject.project_id);
    setTreeItems(tree);
    openApiTab(newId);
  };

  const handleCreateFolder = async (parentId = '0') => {
    if (!currentProject) return;
    const folderId = `folder-${Date.now().toString(36)}`;
    const folderNode: ApiTreeNode = {
      target_id: folderId,
      parent_id: parentId,
      target_type: 'folder',
      name: '新建目录',
      method: '',
      url: '',
      sort: treeItems.length * 1000 + 1000,
      status: 1,
    };
    const nextTree = [...treeItems, folderNode];
    await window.ApiLiteAPI.saveProjectTree(currentProject.project_id, nextTree);
    setTreeItems(nextTree);
    openFolderTab(folderId);
  };

  const handleUpdateFolderName = async (folderId: string, newName: string) => {
    if (!currentProject) return;
    const nextTree = treeItems.map((t) => (t.target_id === folderId ? { ...t, name: newName } : t));
    await window.ApiLiteAPI.saveProjectTree(currentProject.project_id, nextTree);
    setTreeItems(nextTree);
    setTabs((prev) => prev.map((t) => (t.id === folderId ? { ...t, name: newName } : t)));
    if (activeFolder?.target_id === folderId) {
      setActiveFolder({ ...activeFolder, name: newName });
    }
  };

  const handleRenameNode = async (targetId: string, newName: string) => {
    if (!currentProject) return;
    const node = treeItems.find((t) => t.target_id === targetId);
    if (!node) return;

    const nextTree = treeItems.map((t) =>
      t.target_id === targetId ? { ...t, name: newName, updated_at: new Date().toISOString() } : t
    );
    await window.ApiLiteAPI.saveProjectTree(currentProject.project_id, nextTree);
    setTreeItems(nextTree);

    // Update open tab
    setTabs((prev) => prev.map((t) => (t.id === targetId ? { ...t, name: newName } : t)));

    if (node.target_type === 'folder') {
      if (activeFolder?.target_id === targetId) {
        setActiveFolder({ ...activeFolder, name: newName });
      }
    } else {
      if (activeDetail?.target_id === targetId) {
        const updated = { ...activeDetail, name: newName };
        setActiveDetail(updated);
        await window.ApiLiteAPI.saveApiDetail(currentProject.project_id, targetId, updated);
      } else {
        const detail = await window.ApiLiteAPI.getApiDetail(currentProject.project_id, targetId);
        if (detail) {
          detail.name = newName;
          await window.ApiLiteAPI.saveApiDetail(currentProject.project_id, targetId, detail);
        }
      }
    }
  };

  const handleReorderTree = async (newTree: ApiTreeNode[], movedId?: string, newParentId?: string) => {
    if (!currentProject) return;
    setTreeItems(newTree);
    await window.ApiLiteAPI.saveProjectTree(currentProject.project_id, newTree);

    if (movedId && newParentId !== undefined) {
      const movedNode = newTree.find((t) => t.target_id === movedId);

      // Preload & refresh ancestor folder details for the destination folder
      await ensureAncestorFolderDetails(newParentId, newTree, true);

      if (movedNode) {
        const existingDetail =
          modifiedApisRef.current[movedId] ||
          apiDetailsCacheRef.current[movedId] ||
          (await window.ApiLiteAPI.getApiDetail(currentProject.project_id, movedId));

        if (existingDetail) {
          const updatedDetail: ApiDetail = {
            ...existingDetail,
            parent_id: newParentId,
          };
          await window.ApiLiteAPI.saveApiDetail(currentProject.project_id, movedId, updatedDetail);
          apiDetailsCacheRef.current[movedId] = updatedDetail;
          if (modifiedApisRef.current[movedId]) {
            modifiedApisRef.current[movedId] = updatedDetail;
          }
          setActiveDetail((prev) =>
            prev && prev.target_id === movedId ? { ...prev, parent_id: newParentId } : prev
          );
          setStreamingTabs((prev) => {
            if (!prev[movedId]) return prev;
            return {
              ...prev,
              [movedId]: { ...prev[movedId], parent_id: newParentId },
            };
          });
        }
      }

      if (movedNode?.target_type === 'folder' && activeDetail) {
        await ensureAncestorFolderDetails(activeDetail.parent_id, newTree, true);
      }
    }
  };

  const handleClearRootApis = async () => {
    if (!currentProject) return;
    try {
      await window.ApiLiteAPI.clearProjectApis(currentProject.project_id);
      invalidateAllTabSessions(tabs);
      modifiedApisRef.current = {};
      apiDetailsCacheRef.current = {};
      sseSnapshotsRef.current = {};
      setTabs([]);
      setActiveTabId(null);
      setActiveDetail(null);
      setActiveFolder(null);
      setStreamingTabs({});
      setApiResponsesSynced({});
      setTreeItems([]);
      toast.success('已清空根目录下的所有接口');
    } catch (e: any) {
      console.error('Failed to clear root apis:', e);
      toast.error(`清空失败: ${e.message || e}`);
    }
  };

  const handleDeleteNode = async (targetId: string) => {
    if (!currentProject) return;
    if (targetId === '0') {
      await handleClearRootApis();
      return;
    }
    await window.ApiLiteAPI.deleteApi(currentProject.project_id, targetId);
    const tree = await window.ApiLiteAPI.getProjectTree(currentProject.project_id);
    setTreeItems(tree);
    if (activeTabId === targetId) {
      handleCloseTab(targetId, { stopPropagation: () => {} } as any);
    }
  };

  const handleCloneApi = async (targetId: string) => {
    if (!currentProject) return;
    const detail = await window.ApiLiteAPI.getApiDetail(currentProject.project_id, targetId);
    if (!detail) return;
    const newId = `api-${Date.now()}`;
    const newDetail: ApiDetail = {
      ...detail,
      target_id: newId,
      name: `${detail.name} (Copy)`,
    };
    await window.ApiLiteAPI.saveApiDetail(currentProject.project_id, newId, newDetail);
    const tree = await window.ApiLiteAPI.getProjectTree(currentProject.project_id);
    setTreeItems(tree);
    openApiTab(newId);
  };

  const handleMoveApi = async (targetId: string, newParentId: string) => {
    if (!currentProject) return;
    try {
      await window.ApiLiteAPI.moveApi(currentProject.project_id, targetId, newParentId);
      const tree = await window.ApiLiteAPI.getProjectTree(currentProject.project_id);
      setTreeItems(tree);

      // Preload and refresh ancestor folder details for the new folder hierarchy
      await ensureAncestorFolderDetails(newParentId, tree, true);

      // Update in-memory caches and modified tracking
      if (apiDetailsCacheRef.current[targetId]) {
        apiDetailsCacheRef.current[targetId] = {
          ...apiDetailsCacheRef.current[targetId],
          parent_id: newParentId,
        };
      }
      if (modifiedApisRef.current[targetId]) {
        modifiedApisRef.current[targetId] = {
          ...modifiedApisRef.current[targetId],
          parent_id: newParentId,
        };
      }

      // Update activeDetail if targetId is currently active
      setActiveDetail((prev) =>
        prev && prev.target_id === targetId ? { ...prev, parent_id: newParentId } : prev
      );

      // Update streamingTabs if targetId is open
      setStreamingTabs((prev) => {
        if (!prev[targetId]) return prev;
        return {
          ...prev,
          [targetId]: { ...prev[targetId], parent_id: newParentId },
        };
      });

      const targetNode = tree.find((t) => t.target_id === targetId);
      const parentNode = tree.find((t) => t.target_id === newParentId);
      const parentName = newParentId === '0' ? '根目录' : parentNode?.name || '指定目录';
      toast.success(`已将 "${targetNode?.name || '接口'}" 移动至 "${parentName}"`);
    } catch (e: any) {
      console.error('Failed to move API:', e);
      toast.error(`移动失败: ${e.message || e}`);
    }
  };

  const handleExtractVariable = async (key: string, value: string) => {
    if (!currentProject) return;
    try {
      let targetEnv = currentEnv;
      if (!targetEnv) {
        if (envs.length > 0) {
          targetEnv = envs[0];
        } else {
          const createdEnv: EnvironmentInfo = {
            env_id: `env-${Date.now().toString(36)}`,
            name: '默认环境',
            pre_url: '',
            list: [],
          };
          targetEnv = createdEnv;
        }
      }

      const list = [...(targetEnv.list || [])];
      const existingIdx = list.findIndex((item) => item.key === key);
      if (existingIdx >= 0) {
        list[existingIdx] = { ...list[existingIdx], value, is_checked: 1 };
      } else {
        list.push({
          param_id: `p-${Date.now().toString(36)}`,
          key,
          value,
          description: '从响应提取',
          is_checked: 1,
          type: 'text',
        });
      }

      const updatedEnv: EnvironmentInfo = { ...targetEnv, list };
      await window.ApiLiteAPI.saveEnv(currentProject.project_id, updatedEnv);
      const nextEnvs = await window.ApiLiteAPI.getEnvs(currentProject.project_id);
      setEnvs(nextEnvs);
      setCurrentEnv(updatedEnv);
    } catch (e: any) {
      console.error('Failed to extract variable to env:', e);
    }
  };

  const handleSaveGlobalParams = async (params: GlobalParams) => {
    if (!currentProject) return;
    await window.ApiLiteAPI.saveGlobalParams(currentProject.project_id, params);
    setGlobalParams(params);
  };

  const handleCreateProject = async (name: string, intro: string, customPath?: string) => {
    const created = await window.ApiLiteAPI.createProject(name, intro, customPath);
    await loadProjects();
    setCurrentProject(created);
    setIsProjectModalOpen(false);
  };

  const handleUpdateProject = async (
    projectId: string,
    updates: { name: string; intro: string }
  ): Promise<ProjectInfo | null> => {
    try {
      const updated = await window.ApiLiteAPI.updateProject(projectId, updates);
      if (!updated) {
        toast.error('更新项目失败');
        return null;
      }
      setProjects((prev) =>
        prev.map((p) =>
          p.project_id === projectId
            ? { ...p, name: updates.name, intro: updates.intro, updated_at: updated.updated_at }
            : p
        )
      );
      if (currentProject?.project_id === projectId) {
        setCurrentProject((prev) =>
          prev ? { ...prev, name: updates.name, intro: updates.intro, updated_at: updated.updated_at } : prev
        );
      }
      toast.success(`项目「${updates.name}」已更新！`);
      return updated;
    } catch (e: any) {
      toast.error(`更新项目失败: ${e?.message || e}`);
      return null;
    }
  };

  const handleDeleteProject = async (
    projectId: string,
    deleteFiles: boolean = false
  ): Promise<boolean> => {
    try {
      const success = await window.ApiLiteAPI.deleteProject(projectId, deleteFiles);
      if (!success) {
        toast.error('删除项目失败');
        return false;
      }
      const updatedList = await window.ApiLiteAPI.listProjects();
      setProjects(updatedList || []);

      const nextProjects = { ...workspaceStateRef.current.projects };
      delete nextProjects[projectId];
      workspaceStateRef.current = { ...workspaceStateRef.current, projects: nextProjects };

      if (currentProject?.project_id === projectId) {
        if (updatedList && updatedList.length > 0) {
          handleSwitchProject(updatedList[0], true);
        } else {
          const freshList = await window.ApiLiteAPI.listProjects();
          setProjects(freshList);
          if (freshList.length > 0) {
            handleSwitchProject(freshList[0], true);
          }
        }
      }
      void persistWorkspaceState(workspaceStateRef.current);
      toast.success('项目已成功删除');
      return true;
    } catch (e: any) {
      toast.error(`删除项目失败: ${e?.message || e}`);
      return false;
    }
  };

  const handleRefreshProjectFromDisk = async () => {
    if (!currentProject) return;
    const hasDirty = tabs.some((t) => t.isDirty);
    if (hasDirty) {
      const ok = await confirm({
        title: '从磁盘刷新确认',
        message: '当前仍有未保存的标签页修改，重新加载磁盘数据将保留未保存草稿并同步目录树与环境变量，是否继续？',
        type: 'warning',
        confirmText: '刷新加载',
        cancelText: '取消',
      });
      if (!ok) return;
    }
    await loadProjectData(currentProject.project_id, true);
    toast.success('已从磁盘刷新当前项目数据');
  };

  const currentProjectId = currentProject?.project_id;
  const filteredHistoryItems = React.useMemo(
    () => historyItems.filter((it) => !currentProjectId || it.projectId === currentProjectId),
    [historyItems, currentProjectId]
  );

  // 传给 memo 化组件的回调统一走稳定代理，避免每次按键都重渲染侧栏/标签栏/标题栏。
  const ui = useStableHandlers({
    handleSwitchProject,
    handleSelectTab,
    handleCloseTab,
    handleCloseOthers,
    handleCloseRight,
    handleCloseLeft,
    handleCloseAll,
    handleOpenApi: (id: string) => openApiTab(id),
    handleOpenFolder: (id: string) => openFolderTab(id),
    handleNewTab,
    handleCloneApi,
    handleSaveApi,
    handleSaveAll,
    handleCreateApi,
    handleCreateFolder,
    handleDeleteNode,
    handleClearRootApis,
    handleRenameNode,
    handleReorderTree,
    handleMoveApi,
    handleUpdateFolderName,
    handleSaveFolder,
    handleFolderChange,
    handleExportPostman,
    handleRefreshProjectFromDisk,
    loadProjects,
    handleCreateProject,
    handleUpdateProject,
    handleDeleteProject,
    handleOpenHistoryItem,
    handleSelectHistoryItemDelete: (id: string) => setHistoryItems(removeRequestHistory(id)),
    handleClearHistory: () => {
      setHistoryItems(clearRequestHistory());
      toast.success('已清空请求历史');
    },
    handleOpenSettings: () => setIsSettingsModalOpen(true),
    handleToggleSidebar: () => setIsSidebarCollapsed((prev) => !prev),
    handleExpandSidebar: () => setIsSidebarCollapsed(false),
    handleOpenCreateProject: () => {
      setProjectModalMode('create');
      setIsProjectModalOpen(true);
    },
    handleOpenImport: () => {
      setImportInitialSource('swagger_url');
      setIsImportModalOpen(true);
    },
    handleOpenCurlImport: () => setIsCurlModalOpen(true),
    handleOpenPasteImport: () => {
      setImportInitialSource('curl');
      setIsImportModalOpen(true);
    },
    handleOpenManageProjects: () => {
      setProjectModalMode('manage');
      setIsProjectModalOpen(true);
    },
    handleSelectEnv: (e: EnvironmentInfo | null) => setCurrentEnv(e),
    handleOpenEnvModal: (targetEnvId?: string | null) => {
      setEnvModalInitialTab(targetEnvId ?? null);
      setIsEnvModalOpen(true);
    },
    handleCloseProjectModal: () => setIsProjectModalOpen(false),
    handleCloseEnvModal: () => {
      setIsEnvModalOpen(false);
      setEnvModalInitialTab(null);
    },
    handleCloseImportModal: () => setIsImportModalOpen(false),
    handleCloseCurlModal: () => setIsCurlModalOpen(false),
    handleCloseSettingsModal: () => setIsSettingsModalOpen(false),
    handleOpenProjectModalFromSettings: () => {
      setIsSettingsModalOpen(false);
      setProjectModalMode('manage');
      setIsProjectModalOpen(true);
    },
    handleSaveEnv: async (env: EnvironmentInfo) => {
      if (currentProject) {
        await window.ApiLiteAPI.saveEnv(currentProject.project_id, env);
        const nextEnvs = await window.ApiLiteAPI.getEnvs(currentProject.project_id);
        setEnvs(nextEnvs);
        if (!currentEnv || currentEnv.env_id === env.env_id) setCurrentEnv(env);
      }
    },
    handleDeleteEnv: async (envId: string) => {
      if (currentProject) {
        await window.ApiLiteAPI.deleteEnv(currentProject.project_id, envId);
        const nextEnvs = await window.ApiLiteAPI.getEnvs(currentProject.project_id);
        setEnvs(nextEnvs);
        if (currentEnv?.env_id === envId) setCurrentEnv(nextEnvs[0] || null);
      }
    },
    handleSaveGlobalParams,
    handleImportComplete: async () => {
      if (currentProject) await loadProjectData(currentProject.project_id, true);
    },
    handleCurlImported: async (newId: string) => {
      if (currentProject) {
        const tree = await window.ApiLiteAPI.getProjectTree(currentProject.project_id);
        setTreeItems(tree);
        openApiTab(newId);
      }
    },
  });

  return (
    <div className="w-full h-dvh flex flex-col bg-canvas select-none overflow-hidden">
      {/* Title Bar (44px Custom Frameless Header) */}
      <TitleBar
        projects={projects}
        currentProject={currentProject}
        onSelectProject={ui.handleSwitchProject}
        onOpenCreateProject={ui.handleOpenCreateProject}
        onOpenImportProject={ui.handleOpenImport}
        onOpenManageProjects={ui.handleOpenManageProjects}
        onRefreshProject={ui.handleRefreshProjectFromDisk}
        envs={envs}
        currentEnv={currentEnv}
        globalParams={globalParams}
        onSelectEnv={ui.handleSelectEnv}
        onOpenEnvModal={ui.handleOpenEnvModal}
      />

      {/* Main Workspace with Far Left ActivityBar */}
      <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
        {/* Far Left Activity Rail */}
        <ActivityBar
          activeTab={activeNavTab}
          isSidebarCollapsed={isSidebarCollapsed}
          onSelectTab={(tab) => {
            if (tab === activeNavTab) {
              setIsSidebarCollapsed((prev) => !prev);
            } else {
              setActiveNavTab(tab);
              setIsSidebarCollapsed(false);
            }
          }}
          onOpenSettings={ui.handleOpenSettings}
        />

        {/* View 1: API Management Page (Sidebar / History + Workbench) */}
        {(
          <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
            {/* Left Sidebar: API Tree or Request History */}
            {activeNavTab === 'history' ? (
              <HistoryPanel
                items={filteredHistoryItems}
                isCollapsed={isSidebarCollapsed}
                onOpenItem={ui.handleOpenHistoryItem}
                onDeleteItem={ui.handleSelectHistoryItemDelete}
                onClearAll={ui.handleClearHistory}
              />
            ) : (
            <Sidebar
              treeItems={treeItems}
              activeApiId={activeTabId}
              isCollapsed={isSidebarCollapsed}
              onToggleCollapse={setIsSidebarCollapsed}
              onSelectApi={ui.handleOpenApi}
              onSelectFolder={ui.handleOpenFolder}
              onCreateApi={ui.handleCreateApi}
              onCreateFolder={ui.handleCreateFolder}
              onCloneApi={ui.handleCloneApi}
              onDeleteNode={ui.handleDeleteNode}
              onClearRootApis={ui.handleClearRootApis}
              onRenameNode={ui.handleRenameNode}
              onReorderTree={ui.handleReorderTree}
              onMoveApi={ui.handleMoveApi}
              onOpenImport={ui.handleOpenImport}
              onOpenCurlImport={ui.handleOpenCurlImport}
              onOpenPasteImport={ui.handleOpenPasteImport}
              onRefreshTree={ui.handleRefreshProjectFromDisk}
              onOpenSettings={ui.handleOpenSettings}
              onExportPostman={ui.handleExportPostman}
            />
            )}

            {/* Center / Right Workbench */}
            <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-canvas">
              {/* Tab Strip + Right Env Selector */}
              <TabManager
                tabs={tabs}
                activeTabId={activeTabId}
                isSidebarCollapsed={isSidebarCollapsed}
                onExpandSidebar={ui.handleExpandSidebar}
                onSelectTab={ui.handleSelectTab}
                onCloseTab={ui.handleCloseTab}
                onNewTab={ui.handleNewTab}
                onSaveAll={ui.handleSaveAll}
                onCloseOthers={ui.handleCloseOthers}
                onCloseRight={ui.handleCloseRight}
                onCloseLeft={ui.handleCloseLeft}
                onCloseAll={ui.handleCloseAll}
                envs={envs}
                currentEnv={currentEnv}
                globalParams={globalParams}
                onSelectEnv={ui.handleSelectEnv}
                onOpenEnvModal={ui.handleOpenEnvModal}
              />

              {/* Workbench: API Workbench or Folder Workbench or Empty State（抽离至 components/WorkbenchArea） */}
              <WorkbenchArea
                tabs={tabs}
                activeTabId={activeTabId}
                streamingTabs={streamingTabs}
                activeDetail={activeDetail}
                activeFolder={activeFolder}
                apiResponses={apiResponses}
                folderDetails={folderDetails}
                mergedFolderDetails={mergedFolderDetails}
                apiDetailsCacheRef={apiDetailsCacheRef}
                tabSessionRef={tabSessionRef}
                latestRequestIdRef={latestRequestIdRef}
                availableVars={availableVars}
                currentEnvVars={currentEnvVars}
                globalVarsMap={globalVarsMap}
                globalParams={globalParams}
                treeItems={treeItems}
                onApiChange={handleApiChange}
                onSaveApi={handleSaveApi}
                onCloneApi={handleCloneApi}
                onSend={handleSendRequest}
                onSetApiResponse={setApiResponseForTarget}
                onExtractVariable={handleExtractVariable}
                onMoveApi={handleMoveApi}
                onUpdateFolderName={handleUpdateFolderName}
                onSelectApi={openApiTab}
                onCreateApi={handleCreateApi}
                onCreateFolder={handleCreateFolder}
                onDeleteNode={handleDeleteNode}
                onSaveFolder={handleSaveFolder}
                onChangeFolder={handleFolderChange}
                onSseSnapshot={handleSseSnapshot}
                onNewTab={handleNewTab}
                preUrl={currentEnv?.pre_url || ''}
              />
            </div>
          </div>
        )}

      </div>

      {/* Modals（抽离至 components/AppModals） */}
      <AppModals
        isProjectModalOpen={isProjectModalOpen}
        projectModalMode={projectModalMode}
        isEnvModalOpen={isEnvModalOpen}
        envModalInitialTab={envModalInitialTab}
        isImportModalOpen={isImportModalOpen}
        importInitialSource={importInitialSource}
        isCurlModalOpen={isCurlModalOpen}
        isSettingsModalOpen={isSettingsModalOpen}
        projects={projects}
        currentProject={currentProject}
        envs={envs}
        currentEnv={currentEnv}
        globalParams={globalParams}
        treeItems={treeItems}
        onCloseProjectModal={ui.handleCloseProjectModal}
        onCloseEnvModal={ui.handleCloseEnvModal}
        onCloseImportModal={ui.handleCloseImportModal}
        onCloseCurlModal={ui.handleCloseCurlModal}
        onCloseSettingsModal={ui.handleCloseSettingsModal}
        onOpenEnvModal={ui.handleOpenEnvModal}
        onOpenProjectModalFromSettings={ui.handleOpenProjectModalFromSettings}
        onSelectProject={ui.handleSwitchProject}
        onCreateProject={ui.handleCreateProject}
        onUpdateProject={ui.handleUpdateProject}
        onDeleteProject={ui.handleDeleteProject}
        onRefreshProjects={ui.loadProjects}
        onSaveEnv={ui.handleSaveEnv}
        onDeleteEnv={ui.handleDeleteEnv}
        onSaveGlobalParams={handleSaveGlobalParams}
        onImportComplete={ui.handleImportComplete}
        onCurlImported={ui.handleCurlImported}
      />
    </div>
  );
};
