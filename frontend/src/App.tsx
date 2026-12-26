import { useCallback, useEffect, useState } from "react";
import { fetchHealth, type HealthStatus } from "./api/health";
import { DesktopShell, type NavKey } from "./layout/DesktopShell";
import { ChatPage } from "./pages/Chat/ChatPage";
import { ComingSoon } from "./pages/ComingSoon";
import { KnowledgeBasePage } from "./pages/KnowledgeBase/KnowledgeBasePage";
import { SettingsPage } from "./pages/Settings/SettingsPage";

export default function App() {
  const [activeNav, setActiveNav] = useState<NavKey>("chat");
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
        <ChatPage />
      ) : activeNav === "kb" ? (
        <KnowledgeBasePage />
      ) : activeNav === "settings" ? (
        <SettingsPage health={health} onSettingsSaved={loadHealth} />
      ) : (
        <ComingSoon navKey={activeNav} health={health} />
      )}
    </DesktopShell>
  );
}
