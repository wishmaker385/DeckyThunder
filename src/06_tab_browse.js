function GameBananaBrowseSection({ community, gameState, uiPrefs, busy, runTask, onRefresh, onUpdateUiPrefs, onQueueChanged }) {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;
  const profile = gameState?.activeProfile || "Default";
  const showThumbs = uiPrefs?.showThumbnails ?? true;
  const viewMode = uiPrefs?.viewMode || "list";

  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [sortBy, setSortBy] = useState("downloads");
  const [categoryId, setCategoryId] = useState("");
  const [showNsfw, setShowNsfw] = useState(false);
  const [page, setPage] = useState(1);
  const [gbGame, setGbGame] = useState(gameState?.gbGame || null);
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setGbGame(gameState?.gbGame || null);
    setPage(1);
    setCategoryId("");
  }, [community, gameState?.gbGame?.gameId]);

  const loadCatalog = useCallback(
    async (targetPage = page, targetQuery = appliedQuery) => {
      if (!community) return;
      setLoading(true);
      try {
        const res = await gbBrowseMods(
          community,
          profile,
          targetQuery,
          sortBy,
          categoryId,
          targetPage,
          viewMode === "grid" ? 18 : 15,
          showNsfw
        );
        if (res?.ok && res.gbGame) setGbGame(res.gbGame);
        setCatalog(res);
      } catch (e) {
        setCatalog({ ok: false, error: String(e) });
      } finally {
        setLoading(false);
      }
    },
    [community, profile, sortBy, categoryId, showNsfw, viewMode, page, appliedQuery]
  );

  // Auto-match once when switching to GameBanana on an unlinked game
  useEffect(() => {
    if (!community || gbGame?.gameId) return;
    let cancelled = false;
    setLoading(true);
    gbMatchGame(community, null)
      .then((res) => {
        if (cancelled) return;
        if (res?.ok && res.selected) {
          setGbGame(res.selected);
        } else {
          setCatalog({ ok: true, needsLink: true, items: [], categories: [], total: 0, page: 1, totalPages: 1 });
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [community, gbGame?.gameId]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (query !== appliedQuery) {
        setPage(1);
        setAppliedQuery(query);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [query, appliedQuery]);

  useEffect(() => {
    if (gbGame?.gameId) {
      loadCatalog(page, appliedQuery);
    }
  }, [community, profile, gbGame?.gameId, sortBy, categoryId, showNsfw, viewMode, page, appliedQuery]);

  const openLinkModal = () => {
    showGameBananaGameLink({
      community,
      displayName: gameState?.displayName || community,
      currentGame: gbGame,
      onLinked: (selected) => {
        setGbGame(selected);
        setCategoryId("");
        setPage(1);
        onRefresh();
      },
    });
  };

  const openDetails = (item) => {
    showGameBananaDetails({
      community,
      profile,
      modId: item.modId,
      onInstallFile: async (mid, fid, name, fname, fsize) => {
        const r = await gbQueueInstall(community, profile, mid, fid, name, fname, fsize || 0);
        if (!r?.ok) {
          toast("Queue Failed", r?.error || "Unknown error");
          return;
        }
        toast(
          r.alreadyQueued ? "Already in Queue" : "Added to Download Queue",
          `${name} (${fname})`
        );
        await onQueueChanged?.();
      },
      onManualExtract: (mid, fid, name, fname) =>
        runTask(`gb-stage-${mid}`, async () => {
          toast("Downloading to Inspect...", fname);
          const staged = await gbStageInspect(community, profile, mid, fid);
          if (!staged?.ok) throw new Error(staged?.error || "Failed to inspect archive");
          showManualExtract({
            community,
            profile,
            staged,
            onInstalled: async () => {
              await onRefresh();
              await loadCatalog(page, appliedQuery);
            },
          });
        }),
    });
  };

  const items = catalog?.items || [];
  const categories = catalog?.categories || [];

  const renderActions = (item, compact = false) =>
    h(
      DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "8px", alignItems: "center", width: compact ? "100%" : "auto" },
      },
      h(
        DFL.DialogButton,
        {
          className: compact ? undefined : "dt-btn-auto",
          disabled: !!busy,
          style: compact ? { flex: "1 1 0", color: "#66c0f4" } : { width: "auto", minWidth: "128px", color: "#66c0f4" },
          onClick: () => openDetails(item),
        },
        busy === `gb-inst-${item.modId}`
          ? "Installing..."
          : item.installed
          ? "Files / Reinstall"
          : "Details / Files"
      )
    );

  return h(
    React.Fragment,
    null,
    h(
      DFL.DialogControlsSection,
      null,
      h(
        DFL.Field,
        {
          label: gbGame ? `GameBanana Game: ${gbGame.name}` : "GameBanana Game Not Linked",
          description: gbGame
            ? `ID ${gbGame.gameId} — .zip installs are supported in MVP (.7z/.rar flagged in file picker)`
            : "Link this Steam game to its GameBanana page to browse and install mods.",
          childrenContainerWidth: "fixed",
        },
        h(
          DFL.DialogButton,
          {
            className: "dt-btn-auto",
            style: { width: "auto" },
            disabled: !!busy,
            onClick: openLinkModal,
          },
          gbGame ? "Change Game" : "Link Game"
        )
      ),
      gbGame && [
        h(
          DFL.Field,
          {
            key: "gb-search",
            label: "Search GameBanana",
            childrenLayout: "below",
            childrenContainerWidth: "max",
          },
          h(
            DFL.Focusable,
            {
              "flow-children": "horizontal",
              style: { display: "flex", gap: "8px", width: "100%", alignItems: "center" },
            },
            h(
              "div",
              { className: "dt-search-wrap", style: { flex: "1 1 0%", minWidth: "180px" } },
              h(DFL.TextField, {
                value: query,
                placeholder: "Search GameBanana mods...",
                onChange: (e) => setQuery(e?.target?.value ?? ""),
                onKeyDown: (e) => {
                  if (e.key === "Enter") {
                    setPage(1);
                    setAppliedQuery(query);
                  }
                },
                style: { width: "100%", boxSizing: "border-box" },
              })
            ),
            h(
              DFL.DialogButton,
              {
                className: "dt-btn-auto",
                style: { width: "auto", minWidth: "96px" },
                onClick: () => {
                  setPage(1);
                  setAppliedQuery(query);
                },
              },
              "Search"
            ),
            (appliedQuery || query) &&
              h(
                DFL.DialogButton,
                {
                  className: "dt-btn-auto",
                  style: { width: "auto", minWidth: "84px" },
                  onClick: () => {
                    setQuery("");
                    setPage(1);
                    setAppliedQuery("");
                  },
                },
                "Clear"
              )
          )
        ),
        !appliedQuery &&
          h(DFL.DropdownItem, {
            key: "gb-cat",
            label: "Category",
            rgOptions: [
              { data: "", label: "All Categories" },
              ...categories.map((c) => ({ data: c.id, label: `${c.name} (${c.count})` })),
            ],
            selectedOption: categoryId,
            onChange: (o) => {
              setPage(1);
              setCategoryId(o.data);
            },
          }),
        !appliedQuery &&
          h(DFL.DropdownItem, {
            key: "gb-sort",
            label: "Sort By",
            rgOptions: [
              { data: "downloads", label: "Most Downloaded" },
              { data: "rating", label: "Most Liked" },
              { data: "updated", label: "Recently Updated" },
              { data: "newest", label: "Newest" },
              { data: "views", label: "Most Viewed" },
            ],
            selectedOption: sortBy,
            onChange: (o) => {
              setPage(1);
              setSortBy(o.data);
            },
          }),
        h(DFL.DropdownItem, {
          key: "gb-layout",
          label: "Layout",
          rgOptions: [
            { data: "list", label: "List View" },
            { data: "grid", label: "Grid View" },
          ],
          selectedOption: viewMode,
          onChange: (o) => {
            setPage(1);
            onUpdateUiPrefs({ viewMode: o.data });
          },
        }),
        h(DFL.ToggleField, {
          key: "gb-thumbs",
          label: "Show Mod Thumbnails",
          checked: showThumbs,
          onChange: (val) => onUpdateUiPrefs({ showThumbnails: val }),
        }),
        h(DFL.ToggleField, {
          key: "gb-nsfw",
          label: "Show Rated / NSFW Submissions",
          checked: showNsfw,
          onChange: (val) => {
            setPage(1);
            setShowNsfw(val);
          },
        }),
      ]
    ),

    gbGame &&
      h(
        DFL.DialogControlsSection,
        null,
        h(
          DFL.DialogControlsSectionHeader,
          null,
          loading
            ? "Fetching GameBanana mods..."
            : catalog?.ok
            ? `${catalog.total} submissions (Page ${catalog.page} of ${catalog.totalPages})`
            : "GameBanana Catalog"
        ),
        catalog && !catalog.ok && h(DFL.Field, { label: "Failed to load GameBanana", description: catalog.error }),
        catalog?.ok &&
          h(PaginationRow, {
            page: catalog.page,
            totalPages: catalog.totalPages,
            loading,
            onPageChange: (p) => setPage(p),
          }),
        items.length === 0 &&
          !loading &&
          catalog?.ok &&
          h(DFL.Field, {
            label: "No mods matched your filters",
            description: "Try clearing search or enabling rated/NSFW submissions.",
            focusable: true,
          }),
        viewMode === "grid"
          ? h(
              DFL.Focusable,
              {
                style: {
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                  gap: "12px",
                  margin: "8px 0",
                },
              },
              items.map((item) =>
                h(
                  DFL.Focusable,
                  { key: item.modId, className: "dt-card", focusClassName: "dt-focused" },
                  h(
                    "div",
                    { style: { display: "flex", gap: "10px", alignItems: "flex-start" } },
                    showThumbs && h(ModThumbnail, { src: item.icon, alt: item.name, size: 56 }),
                    h(
                      "div",
                      { style: { minWidth: 0, flex: 1 } },
                      h("div", { style: { fontWeight: 700, fontSize: "14px", wordBreak: "break-word" } }, item.name),
                      h(
                        "div",
                        { style: { fontSize: "12px", opacity: 0.72, marginTop: "2px" } },
                        `${item.version ? `v${item.version} • ` : ""}${item.owner}`
                      ),
                      h(
                        "div",
                        { style: { fontSize: "11px", opacity: 0.65, marginTop: "2px" } },
                        `${formatDownloads(item.downloads)} DL • ${item.likes} likes${item.category ? ` • ${item.category}` : ""}`
                      )
                    )
                  ),
                  item.installed &&
                    h(
                      "div",
                      { style: { fontSize: "11px", color: "#a4d007" } },
                      `Installed: ${item.installedFile}`
                    ),
                  renderActions(item, true)
                )
              )
            )
          : items.map((item) =>
              h(
                DFL.Field,
                {
                  key: item.modId,
                  label: h(
                    "div",
                    { style: { display: "flex", alignItems: "center", gap: "10px" } },
                    showThumbs && h(ModThumbnail, { src: item.icon, alt: item.name, size: 48 }),
                    h(
                      "div",
                      null,
                      h("div", { style: { fontWeight: 600 } }, item.name),
                      h(
                        "div",
                        { style: { fontSize: "12px", opacity: 0.72 } },
                        `${item.version ? `v${item.version} • ` : ""}by ${item.owner} • ${formatDownloads(item.downloads)} DL • ${item.likes} likes${item.category ? ` • ${item.category}` : ""}`
                      )
                    )
                  ),
                  description: item.installed
                    ? `[Installed: ${item.installedFile}] ${item.description || item.profileUrl}`
                    : item.description || item.profileUrl,
                  childrenContainerWidth: "fixed",
                },
                renderActions(item, false)
              )
            ),
        catalog?.ok &&
          h(PaginationRow, {
            page: catalog.page,
            totalPages: catalog.totalPages,
            loading,
            onPageChange: (p) => setPage(p),
          })
      )
  );
}

function BrowseTab({ community, gameState, uiPrefs, busy, runTask, onRefresh, onUpdateUiPrefs, onQueueChanged }) {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;
  const profile = gameState?.activeProfile || "Default";
  const showThumbs = uiPrefs?.showThumbnails ?? true;
  const viewMode = uiPrefs?.viewMode || "list";
  const includeDeprecated = uiPrefs?.includeDeprecated ?? false;

  const [source, setSource] = useState("thunderstore");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [sortBy, setSortBy] = useState("downloads");
  const [category, setCategory] = useState("");
  const [filterMode, setFilterMode] = useState("all");
  const [showNsfw, setShowNsfw] = useState(false);
  const [page, setPage] = useState(1);
  const [catalog, setCatalog] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadCatalog = useCallback(
    async (targetPage = page, targetQuery = appliedQuery, force = false) => {
      if (!community || source !== "thunderstore") return;
      setLoading(true);
      try {
        const res = await browseMods(
          community,
          profile,
          targetQuery,
          sortBy,
          category,
          filterMode,
          targetPage,
          viewMode === "grid" ? 18 : 15,
          showNsfw,
          force,
          includeDeprecated
        );
        setCatalog(res);
      } catch (e) {
        setCatalog({ ok: false, error: String(e) });
      } finally {
        setLoading(false);
      }
    },
    [community, profile, source, sortBy, category, filterMode, showNsfw, includeDeprecated, viewMode, page, appliedQuery]
  );

  useEffect(() => {
    setPage(1);
    setCategory("");
  }, [community]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (query !== appliedQuery) {
        setPage(1);
        setAppliedQuery(query);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [query, appliedQuery]);

  useEffect(() => {
    if (source === "thunderstore") {
      loadCatalog(page, appliedQuery, false);
    }
  }, [community, profile, source, sortBy, category, filterMode, showNsfw, includeDeprecated, viewMode, page, appliedQuery]);

  const items = catalog?.items || [];
  const categories = catalog?.categories || [];

  const triggerSearch = () => {
    setPage(1);
    setAppliedQuery(query);
  };

  const installSpecificVersion = (fullName, version, labelName = null) =>
    runTask(`inst-${fullName}`, async () => {
      const r = await installMod(community, profile, fullName, version);
      if (!r.ok) throw new Error(r.error);
      const count = r.installed?.length || 0;
      toast(
        "Installed",
        formatBatchSummary(`${labelName || fullName} v${version} (+${Math.max(0, count - 1)} deps)`, r)
      );
      await onRefresh();
      await loadCatalog(page, appliedQuery, false);
    });

  const openDetails = (item) => {
    showModDetails({
      community,
      profile,
      fullName: item.fullName,
      onInstallVersion: (fn, ver) => installSpecificVersion(fn, ver, item.name),
    });
  };

  const renderActions = (item, compact = false) => {
    const btnLabel =
      busy === `inst-${item.fullName}`
        ? "Installing..."
        : item.hasUpdate
        ? `Update (${item.latestVersion})`
        : item.installed
        ? "Reinstall"
        : "Install";

    return h(
      DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "8px", alignItems: "center", width: compact ? "100%" : "auto" },
      },
      h(
        DFL.DialogButton,
        {
          className: compact ? undefined : "dt-btn-auto",
          disabled: !!busy,
          style: compact ? { flex: "1 1 0" } : { width: "auto", minWidth: "82px" },
          onClick: () => openDetails(item),
        },
        "Details"
      ),
      h(
        DFL.DialogButton,
        {
          className: compact ? undefined : "dt-btn-auto",
          disabled: !!busy,
          style: compact ? { flex: "1 1 0", color: "#66c0f4" } : { width: "auto", minWidth: "120px", color: "#66c0f4" },
          onClick: () => installSpecificVersion(item.fullName, item.latestVersion, item.name),
        },
        btnLabel
      )
    );
  };

  return h(
    ScrollBody,
    null,
    h(
      DFL.DialogControlsSection,
      null,
      h(DFL.DropdownItem, {
        label: "Mod Source",
        rgOptions: [
          { data: "thunderstore", label: "Thunderstore (r2modman-compatible)" },
          { data: "gamebanana", label: "GameBanana (Beta, .zip only)" },
        ],
        selectedOption: source,
        onChange: (o) => setSource(o.data),
      })
    ),

    source === "gamebanana"
      ? h(GameBananaBrowseSection, {
          community,
          gameState,
          uiPrefs,
          busy,
          runTask,
          onRefresh,
          onUpdateUiPrefs,
          onQueueChanged,
        })
      : [
          h(
            DFL.DialogControlsSection,
            { key: "ts-filters" },
            h(
              DFL.DialogControlsSectionHeader,
              null,
              `Thunderstore Catalog — ${gameState?.displayName || community}`
            ),
            h(
              DFL.Field,
              {
                label: "Search Packages",
                childrenLayout: "below",
                childrenContainerWidth: "max",
              },
              h(
                DFL.Focusable,
                {
                  "flow-children": "horizontal",
                  style: { display: "flex", gap: "8px", width: "100%", alignItems: "center" },
                },
                h(
                  "div",
                  { className: "dt-search-wrap", style: { flex: "1 1 0%", minWidth: "180px" } },
                  h(DFL.TextField, {
                    value: query,
                    placeholder: "Search mods, authors, categories...",
                    onChange: (e) => setQuery(e?.target?.value ?? ""),
                    onKeyDown: (e) => {
                      if (e.key === "Enter") triggerSearch();
                    },
                    style: { width: "100%", boxSizing: "border-box" },
                  })
                ),
                h(
                  DFL.DialogButton,
                  {
                    className: "dt-btn-auto",
                    style: { width: "auto", flex: "0 0 auto", minWidth: "96px" },
                    onClick: triggerSearch,
                  },
                  "Search"
                ),
                (appliedQuery || query) &&
                  h(
                    DFL.DialogButton,
                    {
                      className: "dt-btn-auto",
                      style: { width: "auto", flex: "0 0 auto", minWidth: "84px" },
                      onClick: () => {
                        setQuery("");
                        setPage(1);
                        setAppliedQuery("");
                      },
                    },
                    "Clear"
                  )
              )
            ),
            h(DFL.DropdownItem, {
              label: "Category",
              rgOptions: [
                { data: "", label: "All Categories" },
                ...categories.map((c) => ({ data: c, label: c })),
              ],
              selectedOption: category,
              onChange: (o) => {
                setPage(1);
                setCategory(o.data);
              },
            }),
            h(DFL.DropdownItem, {
              label: "Filter",
              rgOptions: [
                { data: "all", label: "All Packages" },
                { data: "installed", label: "Installed in Profile" },
                { data: "updates", label: "Updates Available" },
                { data: "pinned", label: "Pinned / Featured" },
              ],
              selectedOption: filterMode,
              onChange: (o) => {
                setPage(1);
                setFilterMode(o.data);
              },
            }),
            h(DFL.DropdownItem, {
              label: "Sort By",
              rgOptions: [
                { data: "downloads", label: "Most Downloaded" },
                { data: "rating", label: "Highest Rated" },
                { data: "updated", label: "Recently Updated" },
                { data: "name", label: "Name (A-Z)" },
              ],
              selectedOption: sortBy,
              onChange: (o) => {
                setPage(1);
                setSortBy(o.data);
              },
            }),
            h(DFL.DropdownItem, {
              label: "Layout",
              rgOptions: [
                { data: "list", label: "List View" },
                { data: "grid", label: "Grid View" },
              ],
              selectedOption: viewMode,
              onChange: (o) => {
                setPage(1);
                onUpdateUiPrefs({ viewMode: o.data });
              },
            }),
            h(DFL.ToggleField, {
              label: "Show Mod Thumbnails",
              checked: showThumbs,
              onChange: (val) => onUpdateUiPrefs({ showThumbnails: val }),
            }),
            h(DFL.ToggleField, {
              label: "Include Deprecated Packages",
              checked: includeDeprecated,
              onChange: (val) => {
                setPage(1);
                onUpdateUiPrefs({ includeDeprecated: val });
              },
            }),
            h(DFL.ToggleField, {
              label: "Show NSFW Packages",
              checked: showNsfw,
              onChange: (val) => {
                setPage(1);
                setShowNsfw(val);
              },
            })
          ),

          h(
            DFL.DialogControlsSection,
            { key: "ts-results" },
            h(
              DFL.DialogControlsSectionHeader,
              null,
              loading
                ? "Fetching Thunderstore packages..."
                : catalog?.ok
                ? `${catalog.total} packages (Page ${catalog.page} of ${catalog.totalPages})`
                : "Catalog"
            ),
            catalog &&
              !catalog.ok &&
              h(DFL.Field, { label: "Failed to load catalog", description: catalog.error }),

            catalog?.ok &&
              h(PaginationRow, {
                page: catalog.page,
                totalPages: catalog.totalPages,
                loading,
                onPageChange: (p) => setPage(p),
              }),

            items.length === 0 &&
              !loading &&
              catalog?.ok &&
              h(DFL.Field, {
                label: "No packages matched your filters",
                description: "Try clearing search, category, or filter options.",
                focusable: true,
              }),

            viewMode === "grid"
              ? h(
                  DFL.Focusable,
                  {
                    style: {
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
                      gap: "12px",
                      margin: "8px 0",
                    },
                  },
                  items.map((item) => {
                    const depCount = item.dependencies?.length || 0;
                    const catBadge = (item.categories || []).slice(0, 2).join(", ");
                    return h(
                      DFL.Focusable,
                      {
                        key: item.fullName,
                        className: "dt-card",
                        focusClassName: "dt-focused",
                      },
                      h(
                        "div",
                        { style: { display: "flex", gap: "10px", alignItems: "flex-start" } },
                        showThumbs && h(ModThumbnail, { src: item.icon, alt: item.name, size: 56 }),
                        h(
                          "div",
                          { style: { minWidth: 0, flex: 1 } },
                          h(
                            "div",
                            { style: { fontWeight: 700, fontSize: "14px", wordBreak: "break-word" } },
                            item.name
                          ),
                          h(
                            "div",
                            { style: { fontSize: "12px", opacity: 0.72, marginTop: "2px" } },
                            `v${item.latestVersion} • ${item.owner}`
                          ),
                          h(
                            "div",
                            { style: { fontSize: "11px", opacity: 0.65, marginTop: "2px" } },
                            `${formatDownloads(item.downloads)} DL • ${formatBytes(item.fileSize)}${
                              depCount ? ` • ${depCount} deps` : ""
                            }`
                          )
                        )
                      ),
                      h(
                        "div",
                        {
                          style: {
                            fontSize: "12px",
                            opacity: 0.85,
                            lineHeight: 1.35,
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                          },
                        },
                        item.description || item.fullName
                      ),
                      (item.installed || catBadge) &&
                        h(
                          "div",
                          { style: { fontSize: "11px", opacity: 0.8, color: item.installed ? "#a4d007" : "#9bb4d4" } },
                          [
                            item.installed
                              ? `Installed v${item.installedVersion}${item.hasUpdate ? " (Update)" : ""}`
                              : null,
                            catBadge || null,
                          ]
                            .filter(Boolean)
                            .join(" • ")
                        ),
                      renderActions(item, true)
                    );
                  })
                )
              : items.map((item) => {
                  const depCount = item.dependencies?.length || 0;
                  const catText = (item.categories || []).slice(0, 3).join(", ");
                  const metaLine = `v${item.latestVersion} • by ${item.owner} • ${formatDownloads(
                    item.downloads
                  )} DL • ${formatBytes(item.fileSize)}${
                    depCount ? ` • ${depCount} dep${depCount === 1 ? "" : "s"}` : ""
                  }${catText ? ` • ${catText}` : ""}`;
                  const statusDesc = item.installed
                    ? `[Installed v${item.installedVersion}${item.hasUpdate ? " -> Update available" : ""}] ${item.description}`
                    : item.description;

                  return h(
                    DFL.Field,
                    {
                      key: item.fullName,
                      label: h(
                        "div",
                        { style: { display: "flex", alignItems: "center", gap: "10px" } },
                        showThumbs && h(ModThumbnail, { src: item.icon, alt: item.name, size: 48 }),
                        h(
                          "div",
                          null,
                          h("div", { style: { fontWeight: 600 } }, item.name),
                          h("div", { style: { fontSize: "12px", opacity: 0.72 } }, metaLine)
                        )
                      ),
                      description: statusDesc,
                      childrenContainerWidth: "fixed",
                    },
                    renderActions(item, false)
                  );
                }),

            catalog?.ok &&
              h(PaginationRow, {
                page: catalog.page,
                totalPages: catalog.totalPages,
                loading,
                onPageChange: (p) => setPage(p),
              })
          ),
        ]
  );
}
