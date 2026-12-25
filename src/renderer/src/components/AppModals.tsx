import React from 'react';
import {
  ApiTreeNode,
  EnvironmentInfo,
  GlobalParams,
  ProjectInfo,
} from '../../../common/types';
import { ErrorBoundary } from './ErrorBoundary';
import { ProjectModal } from './ProjectModal';
import { EnvModal } from './EnvModal';
import { ImportDataSource, ImportModal } from './ImportModal';
import { CurlImportModal } from './CurlImportModal';
import { SettingsModal } from './SettingsModal';

export interface AppModalsProps {
  isProjectModalOpen: boolean;
  projectModalMode: 'create' | 'manage';
  isEnvModalOpen: boolean;
  envModalInitialTab: string | null;
  isImportModalOpen: boolean;
  importInitialSource: ImportDataSource;
  isCurlModalOpen: boolean;
  isSettingsModalOpen: boolean;
  projects: ProjectInfo[];
  currentProject: ProjectInfo | null;
  envs: EnvironmentInfo[];
  currentEnv: EnvironmentInfo | null;
  globalParams: GlobalParams;
  treeItems: ApiTreeNode[];

  onCloseProjectModal: () => void;
  onCloseEnvModal: () => void;
  onCloseImportModal: () => void;
  onCloseCurlModal: () => void;
  onCloseSettingsModal: () => void;
  onOpenEnvModal: (envId: string) => void;
  onOpenProjectModalFromSettings: () => void;

  onSelectProject: (p: ProjectInfo) => void;
  onCreateProject: (name: string, intro: string, customPath?: string) => Promise<void>;
  onUpdateProject: (
    projectId: string,
    updates: { name: string; intro: string }
  ) => Promise<ProjectInfo | null>;
  onDeleteProject: (projectId: string, deleteFiles: boolean) => Promise<boolean>;
  onRefreshProjects: () => Promise<void>;
  onSaveEnv: (env: EnvironmentInfo) => Promise<void>;
  onDeleteEnv: (envId: string) => Promise<void>;
  onSaveGlobalParams: (params: GlobalParams) => Promise<void>;
  onImportComplete: () => Promise<void>;
  onCurlImported: (newId: string) => Promise<void>;
}

const AppModalsComponent: React.FC<AppModalsProps> = ({
  isProjectModalOpen,
  projectModalMode,
  isEnvModalOpen,
  envModalInitialTab,
  isImportModalOpen,
  importInitialSource,
  isCurlModalOpen,
  isSettingsModalOpen,
  projects,
  currentProject,
  envs,
  currentEnv,
  globalParams,
  treeItems,
  onCloseProjectModal,
  onCloseEnvModal,
  onCloseImportModal,
  onCloseCurlModal,
  onCloseSettingsModal,
  onOpenProjectModalFromSettings,
  onSelectProject,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onRefreshProjects,
  onSaveEnv,
  onDeleteEnv,
  onSaveGlobalParams,
  onImportComplete,
  onCurlImported,
}) => {
  return (
    <>
      <ProjectModal
        isOpen={isProjectModalOpen}
        onClose={onCloseProjectModal}
        projects={projects}
        currentProject={currentProject}
        initialMode={projectModalMode}
        onSelectProject={onSelectProject}
        onCreateProject={onCreateProject}
        onUpdateProject={onUpdateProject}
        onDeleteProject={onDeleteProject}
        onRefreshProjects={onRefreshProjects}
      />

      {isEnvModalOpen && (
        <ErrorBoundary key="env-modal-boundary" isModal onClose={onCloseEnvModal}>
          <EnvModal
            isOpen={isEnvModalOpen}
            onClose={onCloseEnvModal}
            envs={envs}
            currentEnv={currentEnv}
            initialEnvId={envModalInitialTab}
            globalParams={globalParams}
            onSaveEnv={onSaveEnv}
            onDeleteEnv={onDeleteEnv}
            onSaveGlobalParams={onSaveGlobalParams}
          />
        </ErrorBoundary>
      )}

      {isImportModalOpen && (
        <ImportModal
          isOpen={isImportModalOpen}
          onClose={onCloseImportModal}
          projectId={currentProject?.project_id || ''}
          initialSource={importInitialSource}
          onImportComplete={onImportComplete}
          onSelectProject={onSelectProject}
          onRefreshProjects={onRefreshProjects}
        />
      )}

      <CurlImportModal
        isOpen={isCurlModalOpen}
        onClose={onCloseCurlModal}
        projectId={currentProject?.project_id || ''}
        treeItems={treeItems}
        onImported={onCurlImported}
      />

      {isSettingsModalOpen && (
        <ErrorBoundary key="settings-modal-boundary" isModal onClose={onCloseSettingsModal}>
          <SettingsModal
            isOpen={isSettingsModalOpen}
            onClose={onCloseSettingsModal}
            currentProject={currentProject}
            treeItems={treeItems}
            onOpenProjectModal={onOpenProjectModalFromSettings}
            onUpdateProject={onUpdateProject}
          />
        </ErrorBoundary>
      )}
    </>
  );
};

export const AppModals = React.memo(AppModalsComponent);
