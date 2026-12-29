import { useCallback, useEffect, useState } from "react";
import { fetchHealth, type HealthStatus } from "./api/health";
import { DesktopShell, type NavKey } from "./layout/DesktopShell";
import { ChatPage } from "./pages/Chat/ChatPage";
import { ComingSoon } from "./pages/ComingSoon";
import { CreationPage } from "./pages/Creation/CreationPage";
import { DevicePage } from "./pages/Device/DevicePage";
import { KnowledgeBasePage } from "./pages/KnowledgeBase/KnowledgeBasePage";
import { MeetingPage } from "./pages/Meeting/MeetingPage";
import { SettingsPage } from "./pages/Settings/SettingsPage";
import { ToolsPage } from "./pages/Tools/ToolsPage";

export default function App() {
  const [activeNav, setActiveNav] = useState<NavKey>("chat");
  const [pendingChatSessionId, setPendingChatSessionId] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);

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

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  return (
    <DesktopShell
      activeNav={activeNav}
      onSelectNav={setActiveNav}
      health={health}
      loadingHealth={loadingHealth}
      onRefreshHealth={loadHealth}
    >
      {activeNav === "chat" ? (
        <ChatPage
          initialSessionId={pendingChatSessionId}
          onConsumedInitialSession={() => setPendingChatSessionId(null)}
        />
      ) : activeNav === "creation" ? (
        <CreationPage
          onOpenChatSession={(sessionId) => {
            setPendingChatSessionId(sessionId);
            setActiveNav("chat");
          }}
        />
      ) : activeNav === "kb" ? (
        <KnowledgeBasePage />
      ) : activeNav === "meeting" ? (
        <MeetingPage />
      ) : activeNav === "device" ? (
        <DevicePage />
      ) : activeNav === "tools" ? (
        <ToolsPage />
      ) : activeNav === "settings" ? (
        <SettingsPage health={health} onSettingsSaved={loadHealth} />
      ) : (
        <ComingSoon navKey={activeNav} health={health} />
      )}
    </DesktopShell>
  );
}
