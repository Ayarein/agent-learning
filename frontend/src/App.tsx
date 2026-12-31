import { useCallback, useEffect, useState } from "react";
import {
  createSession,
  deleteSession,
  listSessions,
  updateSession,
  type Session,
} from "./api/chat";
import { fetchHealth, type HealthStatus } from "./api/health";
import {
  deleteProject,
  listProjects,
  type Project,
} from "./api/projects";
import { saveSettings } from "./api/settings";
import { CreateProjectModal } from "./components/CreateProjectModal";
import {
  DesktopShell,
  type NavKey,
  type SwitchModelPayload,
} from "./layout/DesktopShell";
import { ChatPage, type QuickActionType } from "./pages/Chat/ChatPage";
import { ConnectionsPage } from "./pages/Connections/ConnectionsPage";
import { KnowledgeBasePage } from "./pages/KnowledgeBase/KnowledgeBasePage";
import {
  ProjectWorkspacePage,
  type PendingWorkspaceMessage,
} from "./pages/Project/ProjectWorkspacePage";
import { ResultsPage, type ResultsInitialAction } from "./pages/Results/ResultsPage";
import { SettingsPage } from "./pages/Settings/SettingsPage";
import { ToolsPage } from "./pages/Tools/ToolsPage";

export default function App() {
  const [activeNav, setActiveNav] = useState<NavKey>("chat");
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [switchingModel, setSwitchingModel] = useState(false);

  // Projects 与 Sessions 状态（统一由 App 维护，驱动树状侧栏与工作区）
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);

  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionKeyword, setSessionKeyword] = useState("");
  const [prefillPrompt, setPrefillPrompt] = useState<string | null>(null);
  const [pendingProjectMsg, setPendingProjectMsg] =
    useState<PendingWorkspaceMessage | null>(null);

  // 跨模块跳转初始意图
  const [resultsInitAction, setResultsInitAction] =
    useState<ResultsInitialAction>(null);
  const [connectionsInitTab, setConnectionsInitTab] = useState<
    "overview" | "device" | null
  >(null);

  const loadHealth = useCallback(async () => {
    setLoadingHealth(true);
    try {
      const data = await fetchHealth();
      setHealth(data);
    } catch {
      setHealth(null);
    } finally {
      setLoadingHealth(false);
    }
  }, []);

  const refreshProjects = useCallback(async () => {
    try {
      const list = await listProjects();
      setProjects(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const refreshSessions = useCallback(
    async (kw?: string) => {
      try {
        const list = await listSessions(kw ?? sessionKeyword);
        setSessions(list);
        return list;
      } catch {
        return [];
      }
    },
    [sessionKeyword],
  );

  useEffect(() => {
    void loadHealth();
    void refreshProjects();
  }, [loadHealth, refreshProjects]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void refreshSessions(sessionKeyword);
    }, 180);
    return () => clearTimeout(timer);
  }, [sessionKeyword, refreshSessions]);

  const handleSwitchModel = async (payload: SwitchModelPayload) => {
    setSwitchingModel(true);
    try {
      await saveSettings(
        payload.model_mode === "local"
          ? {
              model_mode: "local",
              ...(payload.chat_model ? { chat_model: payload.chat_model } : {}),
            }
          : { model_mode: "cloud" },
      );
      await loadHealth();
    } catch {
      await loadHealth();
    } finally {
      setSwitchingModel(false);
    }
  };

  const handleNewChat = () => {
    setActiveNav("chat");
    setActiveSessionId(null);
    setActiveProjectId(null);
    setPendingProjectMsg(null);
  };

  const handleSelectProject = (projectId: string) => {
    setActiveProjectId(projectId);
    setActiveSessionId(null);
    setActiveNav("project");
  };

  const handleNewChatInProject = (projectId: string) => {
    setActiveProjectId(projectId);
    setActiveSessionId(null);
    setPendingProjectMsg(null);
    setActiveNav("chat");
  };

  const handleStartChatFromProject = async (
    project: Project,
    pending?: PendingWorkspaceMessage,
  ) => {
    if (!pending) {
      handleNewChatInProject(project.id);
      return;
    }
    const created = await createSession(
      pending.question.slice(0, 20) || "新对话",
      project.kb_id,
      project.id,
    );
    setSessions((prev) => [created, ...prev]);
    setActiveProjectId(project.id);
    setActiveSessionId(created.id);
    setPendingProjectMsg(pending);
    setActiveNav("chat");
    void refreshProjects();
  };

  const handleDeleteProject = async (project: Project) => {
    await deleteProject(project.id);
    await refreshProjects();
    await refreshSessions();
    if (activeProjectId === project.id) {
      setActiveProjectId(null);
      if (activeNav === "project") {
        setActiveNav("chat");
      }
    }
  };

  const handleSelectSession = (sessionId: string) => {
    const target = sessions.find((s) => s.id === sessionId);
    setActiveSessionId(sessionId);
    setActiveProjectId(target?.project_id ?? null);
    setPendingProjectMsg(null);
    setActiveNav("chat");
  };

  const handlePinSession = async (session: Session) => {
    await updateSession(session.id, { pinned: !session.pinned });
    await refreshSessions();
  };

  const handleRenameSession = async (sessionId: string, title: string) => {
    await updateSession(sessionId, { title });
    await refreshSessions();
  };

  const handleMoveSessionToProject = async (
    sessionId: string,
    projectId: string | null,
  ) => {
    await updateSession(sessionId, { project_id: projectId });
    await refreshSessions();
    await refreshProjects();
    if (activeSessionId === sessionId) {
      setActiveProjectId(projectId);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    await deleteSession(sessionId);
    const next = await refreshSessions();
    await refreshProjects();
    if (activeSessionId === sessionId) {
      setActiveSessionId(next[0]?.id ?? null);
      setActiveProjectId(next[0]?.project_id ?? null);
    }
  };

  const handleQuickAction = (action: QuickActionType) => {
    if (action === "creation") {
      setResultsInitAction("creation");
      setActiveNav("results");
    } else if (action === "meeting") {
      setResultsInitAction("meeting");
      setActiveNav("results");
    } else if (action === "device") {
      setConnectionsInitTab("device");
      setActiveNav("connections");
    } else if (action === "tools") {
      setActiveNav("tools");
    } else if (action === "kb") {
      setActiveNav("kb");
    }
  };

  const handleTryToolInChat = (prompt: string) => {
    setActiveSessionId(null);
    setActiveProjectId(null);
    setPrefillPrompt(prompt);
    setActiveNav("chat");
  };

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? null;
  const resolvedProjectId = activeSession?.project_id ?? activeProjectId;
  const activeProject =
    projects.find((p) => p.id === resolvedProjectId) ?? null;

  return (
    <>
      <DesktopShell
        activeNav={activeNav}
        onSelectNav={(nav) => {
          setActiveNav(nav);
        }}
        onNewChat={handleNewChat}
        projects={projects}
        activeProjectId={resolvedProjectId}
        onSelectProject={handleSelectProject}
        onOpenCreateProject={() => setCreateProjectOpen(true)}
        onNewChatInProject={handleNewChatInProject}
        onDeleteProject={(p) => void handleDeleteProject(p)}
        sessions={sessions}
        activeSessionId={activeSessionId}
        sessionKeyword={sessionKeyword}
        onSessionKeywordChange={setSessionKeyword}
        onSelectSession={handleSelectSession}
        onPinSession={(s) => void handlePinSession(s)}
        onRenameSession={(id, title) => void handleRenameSession(id, title)}
        onMoveSessionToProject={(id, pid) =>
          void handleMoveSessionToProject(id, pid)
        }
        onDeleteSession={(id) => void handleDeleteSession(id)}
        health={health}
        loadingHealth={loadingHealth}
        switchingModel={switchingModel}
        onRefreshHealth={loadHealth}
        onSwitchModel={handleSwitchModel}
        onQuickAction={handleQuickAction}
      >
        {activeNav === "project" && activeProject ? (
          <ProjectWorkspacePage
            project={activeProject}
            sessions={sessions}
            health={health}
            onProjectUpdated={async () => {
              await refreshProjects();
            }}
            onOpenSession={handleSelectSession}
            onDeleteSession={(id) => void handleDeleteSession(id)}
            onStartChatWithMessage={handleStartChatFromProject}
          />
        ) : activeNav === "chat" ? (
          <ChatPage
            activeSessionId={activeSessionId}
            activeSession={activeSession}
            activeProject={activeProject}
            health={health}
            onSwitchModel={handleSwitchModel}
            onOpenProjectWorkspace={handleSelectProject}
            prefillPrompt={prefillPrompt}
            onConsumedPrefillPrompt={() => setPrefillPrompt(null)}
            initialPendingMessage={pendingProjectMsg}
            onConsumedInitialPendingMessage={() => setPendingProjectMsg(null)}
            onSessionCreated={(created) => {
              setSessions((prev) => [created, ...prev]);
              setActiveSessionId(created.id);
              if (created.project_id) {
                setActiveProjectId(created.project_id);
                void refreshProjects();
              }
            }}
            onSessionsChanged={async () => {
              await refreshSessions();
              await refreshProjects();
            }}
            onQuickAction={handleQuickAction}
          />
        ) : activeNav === "kb" ? (
          <div className="h-full overflow-hidden">
            <KnowledgeBasePage />
          </div>
        ) : activeNav === "results" ? (
          <ResultsPage
            initialAction={resultsInitAction}
            onConsumedInitialAction={() => setResultsInitAction(null)}
            onOpenChatSession={(sessionId) => {
              setActiveSessionId(sessionId);
              setActiveNav("chat");
              void refreshSessions();
            }}
          />
        ) : activeNav === "tools" ? (
          <div className="h-full overflow-y-auto">
            <ToolsPage />
          </div>
        ) : activeNav === "connections" ? (
          <ConnectionsPage
            initialTab={connectionsInitTab}
            onConsumedInitialTab={() => setConnectionsInitTab(null)}
            onTryInChat={handleTryToolInChat}
          />
        ) : (
          <div className="h-full overflow-y-auto">
            <SettingsPage health={health} onSettingsSaved={loadHealth} />
          </div>
        )}
      </DesktopShell>

      <CreateProjectModal
        open={createProjectOpen}
        onClose={() => setCreateProjectOpen(false)}
        onCreated={(project) => {
          setCreateProjectOpen(false);
          setProjects((prev) => [project, ...prev]);
          setActiveProjectId(project.id);
          setActiveSessionId(null);
          setActiveNav("project");
        }}
      />
    </>
  );
}
