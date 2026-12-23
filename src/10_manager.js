function FullManagerPage() {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;

  const [boot, setBoot] = useState(null);
  const [community, setCommunity] = useState("");
  const [gameState, setGameState] = useState(null);
  const [uiPrefs, setUiPrefsState] = useState({
    showThumbnails: true,
    viewMode: "list",
    autoSyncOnProfileSwitch: false,
    includeDeprecated: false,
    showConfigEditor: false,
    gbMaxConcurrentDownloads: 2,
  });
  const [tab, setTab] = useState("installed");
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState(null);
  const [queueState, setQueueState] = useState({ jobs: [], activeCount: 0, queuedCount: 0, totalSpeedBps: 0, maxConcurrency: 2 });
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const prevCompletedCountRef = React.useRef(0);

  const loadAll = useCallback(async (requestedCommunity = null) => {
    const b = await getBootstrap();
    setBoot(b);
    if (!b || !b.ok) return;
    if (b.uiPrefs) setUiPrefsState((prev) => ({ ...prev, ...b.uiPrefs }));
    const chosen = requestedCommunity || b.activeCommunity || (b.games[0]?.community ?? "");
    setCommunity(chosen);
    if (chosen) {
      const gs = await getGameState(chosen, false);
      setGameState(gs);
    } else {
      setGameState(null);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const refreshQueue = useCallback(async () => {
    try {
      const res = await getDownloadQueue();
      if (res?.ok) {
        setQueueState(res);
        const completed = (res.jobs || []).filter((j) => j.status === "completed").length;
        if (completed > prevCompletedCountRef.current && community) {
          prevCompletedCountRef.current = completed;
          const gs = await getGameState(community, false);
          if (gs?.ok) setGameState(gs);
        } else if (completed < prevCompletedCountRef.current) {
          prevCompletedCountRef.current = completed;
        }
      }
    } catch {
      // ignore transient queue poll errors
    }
  }, [community]);

  useEffect(() => {
    refreshQueue();
  }, [refreshQueue]);

  useEffect(() => {
    const hasPending = (queueState?.activeCount || 0) > 0 || (queueState?.queuedCount || 0) > 0;
    if (!hasPending && tab !== "downloads") return;
    const timer = setInterval(refreshQueue, hasPending ? 1000 : 3000);
    return () => clearInterval(timer);
  }, [queueState?.activeCount, queueState?.queuedCount, tab, refreshQueue]);

  // Poll backend operation progress while a long-running task is active
  useEffect(() => {
    if (!busy) {
      setProgress(null);
      return;
    }
    const isLongOp =
      busy.startsWith("inst-") ||
      busy.startsWith("gb-inst-") ||
      busy.startsWith("gb-stage-") ||
      busy.startsWith("upd-") ||
      busy === "update-all" ||
      busy === "import-code" ||
      busy === "import-file" ||
      busy === "install-loader-pack";
    if (!isLongOp) return;

    let cancelled = false;
    const poll = async () => {
      try {
        const res = await getOperationProgress();
        if (!cancelled && res?.ok && (res.active || res.message)) {
          setProgress(res);
        }
      } catch {
        // ignore transient poll errors
      }
    };
    poll();
    const timer = setInterval(poll, 450);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [busy]);

  const handleCheckUpdates = useCallback(
    async (forceRefresh = false) => {
      if (!community) return;
      setCheckingUpdates(true);
      try {
        const res = await checkGameUpdates(community, forceRefresh);
        if (res?.ok) {
          setGameState((prev) => {
            if (!prev || prev.community !== community) return prev;
            const updMap = res.updates || {};
            const nextMods = (prev.mods || []).map((m) => ({
              ...m,
              latestVersion: updMap[m.name] || m.latestVersion,
              hasUpdate: Boolean(updMap[m.name]),
            }));
            return {
              ...prev,
              mods: nextMods,
              updatesCount: res.updatesCount ?? Object.keys(updMap).length,
              updatesChecked: res.checked ?? true,
              recommendedLoaderPack: res.recommendedLoaderPack || prev.recommendedLoaderPack,
            };
          });
          if (forceRefresh) {
            toast(
              "Update Check Complete",
              res.updatesCount ? `${res.updatesCount} update(s) available` : "All mods up to date"
            );
          }
        }
      } finally {
        setCheckingUpdates(false);
      }
    },
    [community]
  );

  // Run one non-blocking update check automatically when gameState loads without cached index
  useEffect(() => {
    if (gameState?.ok && !gameState.updatesChecked && !checkingUpdates) {
      handleCheckUpdates(false);
    }
  }, [gameState?.community, gameState?.updatesChecked]);

  const runTask = async (tag, fn) => {
    setBusy(tag);
    try {
      await fn();
    } catch (e) {
      toast("DeckyThunder Error", String(e?.message || e));
    } finally {
      setBusy("");
      setProgress(null);
    }
  };

  const handleUpdateUiPrefs = async (patch) => {
    const next = { ...uiPrefs, ...patch };
    setUiPrefsState(next);
    try {
      const res = await setUiPrefs(
        patch.showThumbnails !== undefined ? patch.showThumbnails : null,
        patch.viewMode !== undefined ? patch.viewMode : null,
        patch.autoSyncOnProfileSwitch !== undefined ? patch.autoSyncOnProfileSwitch : null,
        patch.includeDeprecated !== undefined ? patch.includeDeprecated : null,
        patch.showConfigEditor !== undefined ? patch.showConfigEditor : null,
        patch.gbMaxConcurrentDownloads !== undefined ? patch.gbMaxConcurrentDownloads : null
      );
      if (res?.ok && res.uiPrefs) setUiPrefsState((prev) => ({ ...prev, ...res.uiPrefs }));
    } catch {
      // keep optimistic UI state
    }
  };

  if (!boot) {
    return h(
      Screen,
      null,
      h(ScrollBody, null, h(DFL.Field, { label: "Loading DeckyThunder..." }))
    );
  }

  const games = boot.games || [];
  const headerBar =
    games.length > 0 &&
    h(
      "div",
      {
        style: {
          flexShrink: 0,
          display: "flex",
          gap: "12px",
          alignItems: "center",
          padding: "8px 2.8vw 4px",
          borderBottom: "1px solid rgba(255,255,255,0.08)",
        },
      },
      h(
        "div",
        { style: { flex: 2, minWidth: 0 } },
        h(DFL.DropdownItem, {
          label: "Game",
          rgOptions: games.map((g) => ({ data: g.community, label: g.displayName })),
          selectedOption: community,
          onChange: (o) =>
            runTask("hdr-game", async () => {
              await setLastCommunity(o.data);
              await loadAll(o.data);
            }),
        })
      ),
      h(
        "div",
        { style: { flex: 1, minWidth: 0 } },
        h(DFL.DropdownItem, {
          label: "Profile",
          rgOptions: (gameState?.profiles || ["Default"]).map((p) => ({ data: p, label: p })),
          selectedOption: gameState?.activeProfile || "Default",
          onChange: (o) =>
            runTask("hdr-prof", async () => {
              const r = await selectProfile(community, o.data);
              if (!r.ok) throw new Error(r.error);
              if (r.syncedLaunchOptions && r.appid) {
                setSteamLaunchOptions(r.appid, r.syncedLaunchOptions);
              }
              await loadAll(community);
            }),
        })
      )
    );

  if (games.length === 0) {
    return h(
      Screen,
      null,
      h(SettingsTab, {
        boot,
        community: "",
        uiPrefs,
        busy,
        runTask,
        onFullReload: () => loadAll(),
        onUpdateUiPrefs: handleUpdateUiPrefs,
      })
    );
  }

  return h(
    Screen,
    null,
    headerBar,
    h(ProgressBanner, { progress }),
    h(QueueSummaryBar, {
      queueState,
      onOpenDownloads: () => setTab("downloads"),
    }),
    h(
      "div",
      {
        className: "dt-tabs-wrap",
        style: {
          flex: 1,
          minHeight: 0,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
        },
      },
      h(DFL.Tabs, {
        activeTab: tab,
        onShowTab: setTab,
        tabs: [
          {
            id: "installed",
            title: `Installed (${(gameState?.mods?.length || 0) + (gameState?.gbMods?.length || 0)})`,
            content: h(InstalledModsTab, {
              community,
              gameState,
              uiPrefs,
              busy,
              runTask,
              onRefresh: () => loadAll(community),
              onUpdateUiPrefs: handleUpdateUiPrefs,
              checkingUpdates,
              onCheckUpdates: handleCheckUpdates,
              onQueueChanged: refreshQueue,
            }),
          },
          {
            id: "browse",
            title: "Browse Mods",
            content: h(BrowseTab, {
              community,
              gameState,
              uiPrefs,
              busy,
              runTask,
              onRefresh: () => loadAll(community),
              onUpdateUiPrefs: handleUpdateUiPrefs,
              onQueueChanged: refreshQueue,
            }),
          },
          {
            id: "downloads",
            title:
              (queueState?.activeCount || 0) + (queueState?.queuedCount || 0) > 0
                ? `Downloads (${(queueState.activeCount || 0) + (queueState.queuedCount || 0)})`
                : "Downloads",
            content: h(DownloadsTab, {
              queueState,
              uiPrefs,
              onQueueAction: refreshQueue,
              onUpdateUiPrefs: handleUpdateUiPrefs,
            }),
          },
          {
            id: "profiles",
            title: "Profiles & Codes",
            content: h(ProfilesTab, {
              boot,
              community,
              gameState,
              busy,
              runTask,
              onRefresh: () => loadAll(community),
            }),
          },
          {
            id: "logs",
            title: "Logs",
            content: h(LogsTab, {
              community,
              gameState,
            }),
          },
          {
            id: "settings",
            title: "Settings",
            content: h(SettingsTab, {
              boot,
              community,
              gameState,
              uiPrefs,
              busy,
              runTask,
              onFullReload: () => loadAll(community),
              onUpdateUiPrefs: handleUpdateUiPrefs,
            }),
          },
        ],
      })
    )
  );
}
