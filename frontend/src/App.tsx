import { useCallback, useEffect, useState } from "react";
import {
  deleteSession,
  listSessions,
  updateSession,
  type Session,
} from "./api/chat";
import { fetchHealth, type HealthStatus } from "./api/health";
import { saveSettings } from "./api/settings";
import {
  DesktopShell,
  type NavKey,
  type SwitchModelPayload,
} from "./layout/DesktopShell";
import { ChatPage, type QuickActionType } from "./pages/Chat/ChatPage";
import { ConnectionsPage } from "./pages/Connections/ConnectionsPage";
import { KnowledgeBasePage } from "./pages/KnowledgeBase/KnowledgeBasePage";
import {
  ResultsPage,
  type ResultsInitialAction,
} from "./pages/Results/ResultsPage";
import { SettingsPage } from "./pages/Settings/SettingsPage";
import { ToolsPage } from "./pages/Tools/ToolsPage";

export default function App() {
  const [activeNav, setActiveNav] = useState<NavKey>("chat");
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionKeyword, setSessionKeyword] = useState("");

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [switchingModel, setSwitchingModel] = useState(false);

  const [resultsInitAction, setResultsInitAction] =
    useState<ResultsInitialAction>(null);
  const [connectionsInitTab, setConnectionsInitTab] = useState<
    "overview" | "device" | null
  >(null);
  const [prefillPrompt, setPrefillPrompt] = useState<string | null>(null);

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

  const refreshSessions = useCallback(async (kw?: string) => {
    try {
      const list = await listSessions(kw ?? sessionKeyword);
      setSessions(list);
      return list;
    } catch {
      return [];
    }
  }, [sessionKeyword]);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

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
      // 切换失败时刷新健康状态保持一致
      await loadHealth();
    } finally {
      setSwitchingModel(false);
    }
  };

  const handleNewChat = () => {
    setActiveNav("chat");
    setActiveSessionId(null);
  };

  const handleSelectSession = (sessionId: string) => {
    setActiveSessionId(sessionId);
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

  const handleDeleteSession = async (sessionId: string) => {
    await deleteSession(sessionId);
    const next = await refreshSessions();
    if (activeSessionId === sessionId) {
      setActiveSessionId(next[0]?.id ?? null);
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
    setPrefillPrompt(prompt);
    setActiveNav("chat");
  };

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? null;

  return (
    <DesktopShell
      activeNav={activeNav}
      onSelectNav={setActiveNav}
      onNewChat={handleNewChat}
      sessions={sessions}
      activeSessionId={activeSessionId}
      sessionKeyword={sessionKeyword}
      onSessionKeywordChange={setSessionKeyword}
      onSelectSession={handleSelectSession}
      onPinSession={handlePinSession}
      onRenameSession={handleRenameSession}
      onDeleteSession={handleDeleteSession}
      health={health}
      loadingHealth={loadingHealth}
      switchingModel={switchingModel}
      onRefreshHealth={loadHealth}
      onSwitchModel={handleSwitchModel}
    >
      {activeNav === "chat" ? (
        <ChatPage
          activeSessionId={activeSessionId}
          activeSession={activeSession}
          health={health}
          prefillPrompt={prefillPrompt}
          onConsumedPrefillPrompt={() => setPrefillPrompt(null)}
          onSessionCreated={(created) => {
            setSessions((prev) => [created, ...prev]);
            setActiveSessionId(created.id);
          }}
          onSessionsChanged={async () => {
            await refreshSessions();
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
  );
}
