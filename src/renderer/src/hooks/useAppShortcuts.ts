import { useEffect, useRef } from 'react';
import { ApiDetail } from '../../../common/types';

function isEditingInputElement(el: Element | null): boolean {
  if (!el) return false;
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    (el as HTMLElement).isContentEditable
  );
}

/**
 * 应用级快捷键：Ctrl/Cmd + B / T / W / D / Shift+S / ,。
 * 原先内联在 App.tsx 的 useEffect 中。
 */
export function useAppShortcuts(params: {
  activeTabId: string | null;
  activeDetail: ApiDetail | null;
  onOpenSettings: () => void;
  onToggleSidebar: () => void;
  onNewTab: () => void;
  onCloseTab: (id: string) => void;
  onCloneApi: (targetId: string) => void;
  onSaveAll: () => void;
}) {
  const { activeTabId, activeDetail, onOpenSettings, onToggleSidebar, onNewTab, onCloseTab, onCloneApi, onSaveAll } = params;
  const handlersRef = useRef({ onOpenSettings, onToggleSidebar, onNewTab, onCloseTab, onCloneApi, onSaveAll, activeTabId, activeDetail });
  useEffect(() => {
    handlersRef.current = { onOpenSettings, onToggleSidebar, onNewTab, onCloseTab, onCloneApi, onSaveAll, activeTabId, activeDetail };
  });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      const isEditingInput = isEditingInputElement(document.activeElement);
      const h = handlersRef.current;
      const currentTabId = h.activeTabId;
      const currentDetail = h.activeDetail;

      if (key === ',') {
        e.preventDefault();
        h.onOpenSettings();
        return;
      }
      if (key === 's' && e.shiftKey) {
        e.preventDefault();
        h.onSaveAll();
        return;
      }
      if (key === 'b' && !isEditingInput) {
        e.preventDefault();
        h.onToggleSidebar();
      } else if (key === 't' && !isEditingInput) {
        e.preventDefault();
        h.onNewTab();
      } else if (key === 'w' && !isEditingInput && currentTabId) {
        e.preventDefault();
        h.onCloseTab(currentTabId);
      } else if (key === 'd' && !isEditingInput && currentDetail) {
        e.preventDefault();
        h.onCloneApi(currentDetail.target_id);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
}
