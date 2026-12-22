function ConfigEditorSection({ community, profile, busy, runTask }) {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;

  const [files, setFiles] = useState([]);
  const [selectedRel, setSelectedRel] = useState("");
  const [loaded, setLoaded] = useState(null);
  const [draftValues, setDraftValues] = useState({});
  const [rawText, setRawText] = useState("");
  const [rawMode, setRawMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [filterText, setFilterText] = useState("");

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listConfigFiles(community, profile);
      if (res?.ok) {
        const list = res.files || [];
        setFiles(list);
        if (list.length > 0 && !list.some((f) => f.relPath === selectedRel)) {
          setSelectedRel(list[0].relPath);
        } else if (list.length === 0) {
          setSelectedRel("");
          setLoaded(null);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [community, profile, selectedRel]);

  useEffect(() => {
    setSelectedRel("");
    setLoaded(null);
    loadList();
  }, [community, profile]);

  const loadFile = useCallback(async (relPath) => {
    if (!relPath) {
      setLoaded(null);
      return;
    }
    setLoading(true);
    try {
      const res = await readConfigFile(community, profile, relPath);
      if (!res?.ok) throw new Error(res?.error || "Failed to read config");
      setLoaded(res);
      setRawText(res.content || "");
      setRawMode(res.format !== "bepinex_cfg");
      const init = {};
      for (const sec of res.sections || []) {
        for (const ent of sec.entries || []) {
          init[`${sec.name}::${ent.key}`] = ent.value;
        }
      }
      setDraftValues(init);
    } catch (e) {
      toast("Config Load Error", String(e?.message || e));
      setLoaded(null);
    } finally {
      setLoading(false);
    }
  }, [community, profile]);

  useEffect(() => {
    if (selectedRel) loadFile(selectedRel);
  }, [selectedRel, loadFile]);

  const handleSave = () =>
    runTask("save-cfg", async () => {
      if (!selectedRel) return;
      if (rawMode || loaded?.format !== "bepinex_cfg") {
        const r = await saveConfigFile(community, profile, selectedRel, rawText, null);
        if (!r.ok) throw new Error(r.error);
      } else {
        const updates = [];
        for (const sec of loaded.sections || []) {
          for (const ent of sec.entries || []) {
            const k = `${sec.name}::${ent.key}`;
            if (draftValues[k] !== undefined && draftValues[k] !== ent.value) {
              updates.push({ section: sec.name, key: ent.key, value: String(draftValues[k]) });
            }
          }
        }
        if (updates.length === 0) {
          toast("No Changes", "Edit a setting before saving.");
          return;
        }
        const r = await saveConfigFile(community, profile, selectedRel, null, updates);
        if (!r.ok) throw new Error(r.error);
      }
      toast("Config Saved", selectedRel);
      await loadFile(selectedRel);
    });

  const q = filterText.trim().toLowerCase();

  return h(
    React.Fragment,
    null,
    h(
      DFL.DialogControlsSection,
      null,
      h(DFL.DialogControlsSectionHeader, null, `Mod Configs — ${profile}`),
      files.length === 0 && !loading
        ? h(DFL.Field, {
            label: "No config files found yet",
            description: "Launch the game once with your mods enabled so configs are generated.",
            focusable: true,
          })
        : [
            h(DFL.DropdownItem, {
              key: "cfg-pick",
              label: "Config File",
              rgOptions: files.map((f) => ({
                data: f.relPath,
                label: `${f.name} (${formatBytes(f.sizeBytes)})`,
              })),
              selectedOption: selectedRel,
              onChange: (o) => setSelectedRel(o.data),
            }),
            h(
              DFL.Field,
              { key: "cfg-actions", label: "Actions", childrenContainerWidth: "fixed" },
              h(
                DFL.Focusable,
                {
                  "flow-children": "horizontal",
                  style: { display: "flex", gap: "8px", flexWrap: "wrap" },
                },
                h(
                  DFL.DialogButton,
                  {
                    className: "dt-btn-auto",
                    style: { width: "auto" },
                    disabled: !!busy || loading,
                    onClick: loadList,
                  },
                  "Refresh"
                ),
                loaded?.format === "bepinex_cfg" &&
                  h(
                    DFL.DialogButton,
                    {
                      className: "dt-btn-auto",
                      style: { width: "auto" },
                      disabled: !!busy || !loaded,
                      onClick: () => setRawMode(!rawMode),
                    },
                    rawMode ? "Structured View" : "Raw Text"
                  ),
                h(
                  DFL.DialogButton,
                  {
                    className: "dt-btn-auto",
                    style: { width: "auto", color: "#a4d007" },
                    disabled: !!busy || !loaded,
                    onClick: handleSave,
                  },
                  busy === "save-cfg" ? "Saving..." : "Save Config"
                )
              )
            ),
            !rawMode &&
              loaded?.format === "bepinex_cfg" &&
              h(
                DFL.Field,
                { key: "cfg-filter", label: "Filter settings", childrenLayout: "below", childrenContainerWidth: "max" },
                h(DFL.TextField, {
                  value: filterText,
                  placeholder: "Filter by section, key, or description...",
                  onChange: (e) => setFilterText(e?.target?.value ?? ""),
                  style: { width: "100%", boxSizing: "border-box" },
                })
              ),
          ]
    ),

    loaded &&
      (rawMode || loaded.format !== "bepinex_cfg"
        ? h(
            DFL.DialogControlsSection,
            null,
            h(DFL.DialogControlsSectionHeader, null, `Raw Editor — ${selectedRel}`),
            h("textarea", {
              value: rawText,
              onChange: (e) => setRawText(e?.target?.value ?? ""),
              style: {
                width: "100%",
                minHeight: "340px",
                boxSizing: "border-box",
                background: "rgba(0,0,0,0.45)",
                color: "#eaeaea",
                border: "1px solid rgba(255,255,255,0.2)",
                borderRadius: "6px",
                padding: "10px",
                fontFamily: "monospace",
                fontSize: "12px",
                resize: "vertical",
              },
            })
          )
        : (loaded.sections || []).map((sec) => {
            const entries = (sec.entries || []).filter((ent) => {
              if (!q) return true;
              return (
                sec.name.toLowerCase().includes(q) ||
                ent.key.toLowerCase().includes(q) ||
                (ent.description || "").toLowerCase().includes(q)
              );
            });
            if (entries.length === 0) return null;
            return h(
              DFL.DialogControlsSection,
              { key: sec.name },
              h(DFL.DialogControlsSectionHeader, null, `[${sec.name}]`),
              entries.map((ent) => {
                const draftKey = `${sec.name}::${ent.key}`;
                const curVal = draftValues[draftKey] ?? ent.value;
                const desc = [
                  ent.description,
                  ent.defaultValue ? `(Default: ${ent.defaultValue})` : null,
                  ent.acceptableRange ? `[${ent.acceptableRange}]` : null,
                ]
                  .filter(Boolean)
                  .join(" ");

                if (ent.controlType === "bool") {
                  return h(DFL.ToggleField, {
                    key: draftKey,
                    label: ent.key,
                    description: desc,
                    checked: String(curVal).toLowerCase() === "true",
                    onChange: (checked) =>
                      setDraftValues((prev) => ({ ...prev, [draftKey]: checked ? "true" : "false" })),
                  });
                }
                if (ent.controlType === "enum" && ent.options?.length > 0) {
                  return h(DFL.DropdownItem, {
                    key: draftKey,
                    label: ent.key,
                    description: desc,
                    rgOptions: ent.options.map((opt) => ({ data: opt, label: opt })),
                    selectedOption: curVal,
                    onChange: (o) => setDraftValues((prev) => ({ ...prev, [draftKey]: o.data })),
                  });
                }
                return h(
                  DFL.Field,
                  {
                    key: draftKey,
                    label: ent.key,
                    description: desc,
                    childrenLayout: "below",
                    childrenContainerWidth: "max",
                  },
                  h(DFL.TextField, {
                    value: String(curVal),
                    onChange: (e) =>
                      setDraftValues((prev) => ({ ...prev, [draftKey]: e?.target?.value ?? "" })),
                    style: { width: "100%", boxSizing: "border-box" },
                  })
                );
              })
            );
          }))
  );
}

function LogViewerSection({ community, profile }) {
  const DFL = window.DFL;
  const { useState, useEffect, useCallback } = React;

  const [logs, setLogs] = useState([]);
  const [selectedPath, setSelectedPath] = useState("");
  const [levelFilter, setLevelFilter] = useState("all");
  const [maxLines, setMaxLines] = useState(300);
  const [logData, setLogData] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listLoaderLogs(community, profile);
      if (res?.ok) {
        const list = res.logs || [];
        setLogs(list);
        if (list.length > 0 && !list.some((l) => l.path === selectedPath)) {
          setSelectedPath(list[0].path);
        } else if (list.length === 0) {
          setSelectedPath("");
          setLogData(null);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [community, profile, selectedPath]);

  const loadLogContent = useCallback(async () => {
    if (!selectedPath) {
      setLogData(null);
      return;
    }
    setLoading(true);
    try {
      const res = await readLoaderLog(community, profile, selectedPath, maxLines, levelFilter);
      if (res?.ok) {
        setLogData(res);
      } else {
        toast("Log Read Error", res?.error || "Failed to read log");
      }
    } finally {
      setLoading(false);
    }
  }, [community, profile, selectedPath, maxLines, levelFilter]);

  useEffect(() => {
    setSelectedPath("");
    setLogData(null);
    loadList();
  }, [community, profile]);

  useEffect(() => {
    if (selectedPath) loadLogContent();
  }, [selectedPath, maxLines, levelFilter, loadLogContent]);

  return h(
    React.Fragment,
    null,
    h(
      DFL.DialogControlsSection,
      null,
      h(DFL.DialogControlsSectionHeader, null, `Loader Logs — ${profile}`),
      logs.length === 0 && !loading
        ? h(DFL.Field, {
            label: "No loader logs found",
            description: "Launch the modded game at least once to generate BepInEx, MelonLoader, UE4SS, or Lovely logs.",
            focusable: true,
          })
        : [
            h(DFL.DropdownItem, {
              key: "log-pick",
              label: "Log File",
              rgOptions: logs.map((l) => ({
                data: l.path,
                label: `${l.label} (${formatBytes(l.sizeBytes)})`,
              })),
              selectedOption: selectedPath,
              onChange: (o) => setSelectedPath(o.data),
            }),
            h(DFL.DropdownItem, {
              key: "log-level",
              label: "Severity Filter",
              rgOptions: [
                { data: "all", label: "All Lines" },
                { data: "warn", label: `Warnings & Errors (${(logData?.warnCount || 0) + (logData?.errorCount || 0)})` },
                { data: "error", label: `Errors Only (${logData?.errorCount || 0})` },
              ],
              selectedOption: levelFilter,
              onChange: (o) => setLevelFilter(o.data),
            }),
            h(DFL.DropdownItem, {
              key: "log-lines",
              label: "Tail Lines",
              rgOptions: [
                { data: 100, label: "Last 100 lines" },
                { data: 300, label: "Last 300 lines" },
                { data: 600, label: "Last 600 lines" },
                { data: 1200, label: "Last 1200 lines" },
              ],
              selectedOption: maxLines,
              onChange: (o) => setMaxLines(Number(o.data)),
            }),
            h(
              DFL.Field,
              {
                key: "log-actions",
                label: logData
                  ? `${logData.errorCount} errors, ${logData.warnCount} warnings in tail`
                  : "Actions",
                childrenContainerWidth: "fixed",
              },
              h(
                DFL.Focusable,
                {
                  "flow-children": "horizontal",
                  style: { display: "flex", gap: "8px" },
                },
                h(
                  DFL.DialogButton,
                  {
                    className: "dt-btn-auto",
                    style: { width: "auto" },
                    disabled: loading,
                    onClick: () => {
                      loadList();
                      loadLogContent();
                    },
                  },
                  loading ? "Loading..." : "Refresh"
                ),
                logData?.content &&
                  h(
                    DFL.DialogButton,
                    {
                      className: "dt-btn-auto",
                      style: { width: "auto" },
                      onClick: async () => {
                        const ok = await copyText(logData.content);
                        toast(ok ? "Log tail copied" : "Copy failed");
                      },
                    },
                    "Copy Tail"
                  )
              )
            ),
          ]
    ),
    logData &&
      h(
        DFL.DialogControlsSection,
        null,
        h(
          "pre",
          {
            className: "dt-pre-box",
            style: { maxHeight: "52vh", fontSize: "11px", lineHeight: 1.35 },
          },
          logData.content || "(No lines matched the selected filter)"
        )
      )
  );
}

function LogsTab({ community, gameState }) {
  const profile = gameState?.activeProfile || "Default";

  return h(
    ScrollBody,
    null,
    h(LogViewerSection, { community, profile })
  );
}
