function BrowseTab({ community, gameState, uiPrefs, busy, runTask, onRefresh, onUpdateUiPrefs }) {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;
  const profile = gameState?.activeProfile || "Default";
  const showThumbs = uiPrefs?.showThumbnails ?? true;
  const viewMode = uiPrefs?.viewMode || "list";
  const includeDeprecated = uiPrefs?.includeDeprecated ?? false;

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
      if (!community) return;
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
    [community, profile, sortBy, category, filterMode, showNsfw, includeDeprecated, viewMode, page, appliedQuery]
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
    loadCatalog(page, appliedQuery, false);
  }, [community, profile, sortBy, category, filterMode, showNsfw, includeDeprecated, viewMode, page, appliedQuery]);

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
      null,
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
    )
  );
}
