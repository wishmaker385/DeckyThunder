function ModThumbnail({ src, alt, size = 48 }) {
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return h(
      "div",
      {
        style: {
          width: `${size}px`,
          height: `${size}px`,
          minWidth: `${size}px`,
          borderRadius: "6px",
          background: "rgba(255,255,255,0.08)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: `${Math.max(12, Math.round(size * 0.36))}px`,
          fontWeight: 700,
          color: "rgba(255,255,255,0.55)",
        },
      },
      (alt || "?").slice(0, 2).toUpperCase()
    );
  }

  return h("img", {
    src,
    alt: alt || "",
    loading: "lazy",
    onError: () => setFailed(true),
    style: {
      width: `${size}px`,
      height: `${size}px`,
      minWidth: `${size}px`,
      borderRadius: "6px",
      objectFit: "cover",
      background: "rgba(0,0,0,0.25)",
    },
  });
}

function TextInputModal({
  title,
  description,
  placeholder = "",
  defaultValue = "",
  okText = "Confirm",
  cancelText = "Cancel",
  onOK,
  closeModal,
}) {
  const [val, setVal] = React.useState(defaultValue);
  return h(
    window.DFL.ModalRoot,
    { onCancel: closeModal, closeModal },
    h("div", { style: { fontSize: "18px", fontWeight: 700, marginBottom: "8px" } }, title),
    description &&
      h(
        "div",
        { style: { fontSize: "13px", opacity: 0.85, marginBottom: "12px", lineHeight: 1.4 } },
        description
      ),
    h(window.DFL.TextField, {
      value: val,
      placeholder,
      onChange: (e) => setVal(e?.target?.value ?? ""),
      style: { width: "100%", marginBottom: "16px", boxSizing: "border-box" },
    }),
    h(
      window.DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "10px", justifyContent: "flex-end" },
      },
      h(window.DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, onClick: closeModal }, cancelText),
      h(
        window.DFL.DialogButton,
        {
          className: "dt-btn-auto",
          style: { width: "auto" },
          onClick: () => {
            closeModal?.();
            onOK?.(val);
          },
        },
        okText
      )
    )
  );
}

function CodeDisplayModal({ title, subtitle, value, warnings = [], closeModal }) {
  const [copied, setCopied] = React.useState(false);
  return h(
    window.DFL.ModalRoot,
    { onCancel: closeModal, onOK: closeModal, closeModal },
    h("div", { style: { fontSize: "18px", fontWeight: 700, marginBottom: "6px" } }, title),
    subtitle &&
      h("div", { style: { fontSize: "13px", opacity: 0.8, marginBottom: "10px" } }, subtitle),
    h("pre", { className: "dt-pre-box", style: { maxHeight: "220px", marginBottom: "10px" } }, value),
    warnings.length > 0 &&
      h(
        "div",
        { style: { color: "#e8b93a", fontSize: "12px", marginBottom: "10px", lineHeight: 1.4 } },
        warnings.map((w, i) => h("div", { key: i }, `Warning: ${w}`))
      ),
    h(
      window.DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "10px", justifyContent: "flex-end" },
      },
      h(
        window.DFL.DialogButton,
        {
          className: "dt-btn-auto",
          style: { width: "auto" },
          onClick: async () => {
            const ok = await copyText(value);
            setCopied(ok);
            toast(ok ? "Copied to clipboard" : "Copy manually from box above");
          },
        },
        copied ? "Copied!" : "Copy"
      ),
      h(window.DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, onClick: closeModal }, "Close")
    )
  );
}

function ScrollableTextBox({ text, maxHeight = "260px", fontSize = "12px", label = "" }) {
  const DFL = window.DFL;
  const boxRef = React.useRef(null);

  const scrollBy = (delta) => {
    const el = boxRef.current;
    if (!el) return;
    el.scrollTop = Math.max(0, el.scrollTop + delta);
  };

  // Steam GamepadUI direction codes: 0=UP, 1=DOWN, 2=LEFT, 3=RIGHT
  const handleDirection = (e) => {
    const el = boxRef.current;
    if (!el || el.scrollHeight <= el.clientHeight + 2) return;
    const dir = e?.detail?.button;
    if (dir === 0 && el.scrollTop > 0) {
      scrollBy(-72);
      e.preventDefault?.();
      e.stopPropagation?.();
    } else if (dir === 1 && el.scrollTop + el.clientHeight < el.scrollHeight - 2) {
      scrollBy(72);
      e.preventDefault?.();
      e.stopPropagation?.();
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      scrollBy(56);
    } else if (e.key === "ArrowUp") {
      scrollBy(-56);
    } else if (e.key === "PageDown") {
      scrollBy(200);
    } else if (e.key === "PageUp") {
      scrollBy(-200);
    }
  };

  return h(
    "div",
    { style: { display: "flex", flexDirection: "column", gap: "4px" } },
    h(
      "div",
      { style: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" } },
      label && h("div", { style: { fontSize: "12px", fontWeight: 700, opacity: 0.85 } }, label),
      h(
        "div",
        { style: { fontSize: "11px", opacity: 0.6 } },
        "Focus box & use D-pad / buttons to scroll"
      )
    ),
    h(
      DFL.Focusable,
      {
        className: "dt-scroll-box",
        focusClassName: "dt-focused",
        tabIndex: 0,
        onGamepadDirection: handleDirection,
        onKeyDown: handleKeyDown,
        style: {
          border: "1px solid rgba(255, 255, 255, 0.16)",
          borderRadius: "6px",
          background: "rgba(0, 0, 0, 0.45)",
          outline: "none",
          overflow: "hidden",
        },
      },
      h(
        "pre",
        {
          ref: boxRef,
          style: {
            maxHeight,
            overflowY: "auto",
            padding: "10px",
            margin: 0,
            fontSize,
            fontFamily: "monospace",
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
            userSelect: "text",
            lineHeight: 1.45,
            boxSizing: "border-box",
          },
        },
        text
      )
    ),
    h(
      DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "8px", justifyContent: "flex-end" },
      },
      h(
        DFL.DialogButton,
        {
          className: "dt-btn-auto",
          style: { width: "auto", padding: "3px 12px", fontSize: "11px" },
          onClick: () => scrollBy(-180),
        },
        "Scroll Up"
      ),
      h(
        DFL.DialogButton,
        {
          className: "dt-btn-auto",
          style: { width: "auto", padding: "3px 12px", fontSize: "11px" },
          onClick: () => scrollBy(180),
        },
        "Scroll Down"
      )
    )
  );
}

function ModDetailsModal({ community, profile, fullName, onInstallVersion, closeModal }) {
  const DFL = window.DFL;
  const [detail, setDetail] = React.useState(null);
  const [selectedVer, setSelectedVer] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [err, setErr] = React.useState("");
  const [installing, setInstalling] = React.useState(false);

  const loadDetail = React.useCallback(
    async (ver = null) => {
      setLoading(true);
      setErr("");
      try {
        const res = await getModDetails(community, profile, fullName, ver);
        if (!res || !res.ok) throw new Error(res?.error || "Failed to load details");
        setDetail(res);
        setSelectedVer(res.selectedVersion || "");
      } catch (e) {
        setErr(String(e?.message || e));
      } finally {
        setLoading(false);
      }
    },
    [community, profile, fullName]
  );

  React.useEffect(() => {
    loadDetail(null);
  }, [loadDetail]);

  const versions = detail?.versions || [];
  const deps = detail?.dependencies || [];
  const dependents = detail?.dependents || [];

  return h(
    DFL.ModalRoot,
    { onCancel: closeModal, closeModal },
    h(
      "div",
      { style: { minWidth: "520px", maxWidth: "740px", maxHeight: "75vh", display: "flex", flexDirection: "column", gap: "10px" } },
      loading && !detail
        ? h("div", { style: { padding: "16px", opacity: 0.85 } }, "Loading mod details...")
        : err
        ? h("div", { className: "dt-warning-banner" }, err)
        : detail && [
            h(
              "div",
              { key: "hdr", style: { display: "flex", gap: "12px", alignItems: "center" } },
              h(ModThumbnail, { src: detail.icon, alt: detail.name, size: 60 }),
              h(
                "div",
                { style: { flex: 1, minWidth: 0 } },
                h(
                  "div",
                  { style: { fontSize: "19px", fontWeight: 700, wordBreak: "break-word" } },
                  detail.name
                ),
                h(
                  "div",
                  { style: { fontSize: "12px", opacity: 0.78, marginTop: "2px" } },
                  `by ${detail.owner} • ${formatDownloads(detail.downloads)} DL • Rating ${detail.rating} • ${formatBytes(detail.fileSize)}`
                ),
                h(
                  "div",
                  { style: { fontSize: "12px", opacity: 0.72, marginTop: "2px" } },
                  [
                    detail.installed ? `Installed: v${detail.installedVersion}` : "Not installed",
                    detail.isDeprecated ? "DEPRECATED" : null,
                    (detail.categories || []).slice(0, 3).join(", ") || null,
                  ]
                    .filter(Boolean)
                    .join(" • ")
                )
              )
            ),
            h(
              "div",
              { key: "desc", style: { fontSize: "13px", opacity: 0.9, lineHeight: 1.4 } },
              detail.description
            ),
            versions.length > 0 &&
              h(DFL.DropdownItem, {
                key: "ver",
                label: "Version to Install",
                rgOptions: versions.map((v) => ({
                  data: v.version,
                  label: `v${v.version}${v.version === detail.latestVersion ? " (Latest)" : ""}${v.version === detail.installedVersion ? " (Installed)" : ""}${!v.isActive ? " [inactive]" : ""} — ${formatDate(v.dateCreated)}`,
                })),
                selectedOption: selectedVer,
                onChange: (o) => {
                  setSelectedVer(o.data);
                  loadDetail(o.data);
                },
              }),
            h(
              "div",
              { key: "body", style: { overflowY: "auto", maxHeight: "34vh", display: "flex", flexDirection: "column", gap: "8px" } },
              deps.length > 0 &&
                h(
                  "div",
                  { style: { fontSize: "12px", opacity: 0.85 } },
                  h("strong", null, `Dependencies (${deps.length}): `),
                  deps.join(", ")
                ),
              dependents.length > 0 &&
                h(
                  "div",
                  { style: { fontSize: "12px", color: "#f5d370" } },
                  h("strong", null, `Required by (${dependents.length} installed): `),
                  dependents.join(", ")
                ),
              detail.readme
                ? h(ScrollableTextBox, {
                    label: "README",
                    text: detail.readme,
                    maxHeight: "260px",
                    fontSize: "11px",
                  })
                : h(
                    "div",
                    { style: { fontSize: "12px", opacity: 0.65 } },
                    "No local README cached yet. Install this package to view its bundled README."
                  )
            ),
          ],
      h(
        DFL.Focusable,
        {
          "flow-children": "horizontal",
          style: { display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "6px", flexWrap: "wrap" },
        },
        detail?.packageUrl &&
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              style: { width: "auto" },
              onClick: async () => {
                const ok = await copyText(detail.packageUrl);
                toast(ok ? "Thunderstore URL copied" : detail.packageUrl);
              },
            },
            "Copy Link"
          ),
        detail &&
          selectedVer &&
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              disabled: installing,
              style: { width: "auto", color: "#66c0f4" },
              onClick: async () => {
                setInstalling(true);
                try {
                  closeModal?.();
                  await onInstallVersion?.(detail.fullName, selectedVer);
                } finally {
                  setInstalling(false);
                }
              },
            },
            detail.installedVersion === selectedVer
              ? `Reinstall v${selectedVer}`
              : detail.installed
              ? `Switch to v${selectedVer}`
              : `Install v${selectedVer}`
          ),
        h(DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, onClick: closeModal }, "Close")
      )
    )
  );
}

function UninstallConfirmModal({ mod, profile, impact, onConfirm, closeModal }) {
  const DFL = window.DFL;
  const dependents = impact?.dependents || [];
  const orphans = impact?.removableOrphans || [];
  const [removeOrphans, setRemoveOrphans] = React.useState(false);

  return h(
    DFL.ModalRoot,
    { onCancel: closeModal, closeModal },
    h("div", { style: { fontSize: "18px", fontWeight: 700, marginBottom: "8px" } }, `Uninstall ${mod.displayName}?`),
    h(
      "div",
      { style: { fontSize: "13px", opacity: 0.88, marginBottom: "10px", lineHeight: 1.4 } },
      `Remove ${mod.name} from profile "${profile}". User config files will be preserved.`
    ),
    dependents.length > 0 &&
      h(
        "div",
        { className: "dt-warning-banner" },
        `Warning: ${dependents.length} installed mod(s) depend on this package: ${dependents.join(", ")}. Removing it may break them.`
      ),
    orphans.length > 0 &&
      h(DFL.ToggleField, {
        label: `Also remove ${orphans.length} unused dependenc${orphans.length === 1 ? "y" : "ies"}`,
        description: orphans.join(", "),
        checked: removeOrphans,
        onChange: setRemoveOrphans,
      }),
    h(
      DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "12px" },
      },
      h(DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, onClick: closeModal }, "Cancel"),
      h(
        DFL.DialogButton,
        {
          className: "dt-btn-auto",
          style: { width: "auto", color: dependents.length > 0 ? "#f5d370" : undefined },
          onClick: () => {
            closeModal?.();
            onConfirm?.(removeOrphans);
          },
        },
        dependents.length > 0 ? "Uninstall Anyway" : "Uninstall"
      )
    )
  );
}

function GameBananaGameLinkModal({ community, displayName, currentGame, onLinked, closeModal }) {
  const DFL = window.DFL;
  const [searchText, setSearchText] = React.useState(displayName || "");
  const [matches, setMatches] = React.useState([]);
  const [loading, setLoading] = React.useState(false);
  const [err, setErr] = React.useState("");

  const runSearch = React.useCallback(
    async (q = null) => {
      setLoading(true);
      setErr("");
      try {
        const res = await gbMatchGame(community, q);
        if (!res?.ok) throw new Error(res?.error || "Search failed");
        setMatches(res.matches || []);
      } catch (e) {
        setErr(String(e?.message || e));
      } finally {
        setLoading(false);
      }
    },
    [community]
  );

  React.useEffect(() => {
    runSearch(displayName || "");
  }, []);

  return h(
    DFL.ModalRoot,
    { onCancel: closeModal, closeModal },
    h(
      "div",
      { style: { minWidth: "460px", maxWidth: "680px", maxHeight: "72vh", display: "flex", flexDirection: "column", gap: "10px" } },
      h("div", { style: { fontSize: "18px", fontWeight: 700 } }, `Link GameBanana Game — ${displayName}`),
      currentGame &&
        h(
          "div",
          { style: { fontSize: "12px", opacity: 0.78 } },
          `Currently linked: ${currentGame.name} (ID ${currentGame.gameId})`
        ),
      h(
        DFL.Focusable,
        {
          "flow-children": "horizontal",
          style: { display: "flex", gap: "8px", alignItems: "center" },
        },
        h(
          "div",
          { className: "dt-search-wrap" },
          h(DFL.TextField, {
            value: searchText,
            placeholder: "Search GameBanana game name...",
            onChange: (e) => setSearchText(e?.target?.value ?? ""),
            style: { width: "100%", boxSizing: "border-box" },
          })
        ),
        h(
          DFL.DialogButton,
          {
            className: "dt-btn-auto",
            style: { width: "auto" },
            disabled: loading,
            onClick: () => runSearch(searchText),
          },
          loading ? "Searching..." : "Search"
        )
      ),
      err && h("div", { className: "dt-warning-banner" }, err),
      h(
        "div",
        { style: { overflowY: "auto", maxHeight: "40vh", display: "flex", flexDirection: "column", gap: "8px" } },
        !loading && matches.length === 0 && h("div", { style: { opacity: 0.75, fontSize: "13px" } }, "No matching GameBanana games found."),
        matches.map((m) =>
          h(
            DFL.Focusable,
            {
              key: m.gameId,
              className: "dt-card",
              focusClassName: "dt-focused",
              style: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: "8px 12px" },
            },
            h(
              "div",
              { style: { display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 } },
              m.iconUrl && h(ModThumbnail, { src: m.iconUrl, alt: m.name, size: 36 }),
              h(
                "div",
                { style: { minWidth: 0 } },
                h("div", { style: { fontWeight: 600, fontSize: "14px" } }, m.name),
                h("div", { style: { fontSize: "11px", opacity: 0.7 } }, `ID ${m.gameId}`)
              )
            ),
            h(
              DFL.DialogButton,
              {
                className: "dt-btn-auto",
                style: { width: "auto" },
                onClick: async () => {
                  const res = await gbSetGameMapping(community, m.gameId, m.name, m.iconUrl || "");
                  if (!res?.ok) {
                    toast("Link Failed", res?.error || "Unknown error");
                    return;
                  }
                  toast("GameBanana Linked", `${displayName} -> ${m.name}`);
                  closeModal?.();
                  onLinked?.(res.selected);
                },
              },
              currentGame?.gameId === m.gameId ? "Linked" : "Select"
            )
          )
        )
      ),
      h(
        DFL.Focusable,
        { "flow-children": "horizontal", style: { display: "flex", justifyContent: "flex-end", gap: "8px" } },
        h(DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, onClick: closeModal }, "Close")
      )
    )
  );
}

function ManualExtractModal({ community, profile, staged, onInstalled, closeModal }) {
  const DFL = window.DFL;
  const presets = staged?.presets || [{ label: "Profile Root", targetMode: "profile", targetRelPath: "" }];
  const [presetIdx, setPresetIdx] = React.useState(0);
  const [customRel, setCustomRel] = React.useState(presets[0]?.targetRelPath || "");
  const [unwrapTop, setUnwrapTop] = React.useState(true);
  const [committing, setCommitting] = React.useState(false);
  const committedRef = React.useRef(false);

  const selectedPreset = presets[presetIdx] || presets[0];

  const handleCancel = () => {
    if (!committedRef.current && staged?.token) {
      gbDiscardStaged(staged.token).catch(() => {});
    }
    closeModal?.();
  };

  const handleInstall = async () => {
    setCommitting(true);
    try {
      const res = await gbCommitManualInstall(
        community,
        profile,
        staged.token,
        selectedPreset.targetMode || "profile",
        customRel,
        unwrapTop
      );
      if (!res?.ok) throw new Error(res?.error || "Manual extraction failed");
      committedRef.current = true;
      toast("Installed Manually", `${staged.modName} (${res.filesInstalled} files)`);
      closeModal?.();
      await onInstalled?.(res);
    } catch (e) {
      toast("Extract Failed", String(e?.message || e));
    } finally {
      setCommitting(false);
    }
  };

  const entries = staged?.entries || [];

  return h(
    DFL.ModalRoot,
    { onCancel: handleCancel, closeModal: handleCancel },
    h(
      "div",
      { style: { minWidth: "540px", maxWidth: "760px", maxHeight: "78vh", display: "flex", flexDirection: "column", gap: "10px" } },
      h("div", { style: { fontSize: "18px", fontWeight: 700 } }, `Manual Extract — ${staged?.modName || staged?.filename}`),
      h(
        "div",
        { style: { fontSize: "12px", opacity: 0.78 } },
        `${staged?.filename} • ${staged?.totalFiles || 0} files (${formatBytes(staged?.totalBytes || 0)})`
      ),
      staged?.matchedRule
        ? h(
            "div",
            { className: "dt-info-banner", style: { margin: 0 } },
            `Matched rule: ${staged.matchedRule.label} -> ${staged.matchedRule.targetDir}`
          )
        : h(
            "div",
            { className: "dt-warning-banner", style: { margin: 0 } },
            "No JSON routing rule matched this archive. Choose the destination folder below (check the README if included)."
          ),
      h(DFL.DropdownItem, {
        label: "Destination Preset",
        rgOptions: presets.map((p, idx) => ({ data: idx, label: p.label })),
        selectedOption: presetIdx,
        onChange: (o) => {
          const i = Number(o.data);
          setPresetIdx(i);
          setCustomRel(presets[i]?.targetRelPath || "");
        },
      }),
      h(
        DFL.Field,
        {
          label: `Target Subfolder (relative to ${selectedPreset.targetMode === "game" ? "Game Dir" : "Profile Dir"})`,
          childrenLayout: "below",
          childrenContainerWidth: "max",
        },
        h(DFL.TextField, {
          value: customRel,
          placeholder: "e.g. BepInEx/config/CrewBoom (leave blank for root)",
          onChange: (e) => setCustomRel(e?.target?.value ?? ""),
          style: { width: "100%", boxSizing: "border-box" },
        })
      ),
      h(DFL.ToggleField, {
        label: "Strip single top-level wrapper folder",
        description: "Unwraps archives like MyMod_v1/... into the destination directly.",
        checked: unwrapTop,
        onChange: setUnwrapTop,
      }),
      h(
        "div",
        { style: { overflowY: "auto", maxHeight: "34vh", display: "flex", flexDirection: "column", gap: "8px" } },
        h(ScrollableTextBox, {
          label: `Archive Contents (${entries.length}${staged?.totalFiles > entries.length ? ` of ${staged.totalFiles}` : ""})`,
          text: entries.join("\n") || "(empty)",
          maxHeight: "140px",
          fontSize: "11px",
        }),
        staged?.readme &&
          h(ScrollableTextBox, {
            label: "Bundled README",
            text: staged.readme,
            maxHeight: "160px",
            fontSize: "11px",
          })
      ),
      h(
        DFL.Focusable,
        { "flow-children": "horizontal", style: { display: "flex", gap: "10px", justifyContent: "flex-end" } },
        h(DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, disabled: committing, onClick: handleCancel }, "Cancel"),
        h(
          DFL.DialogButton,
          { className: "dt-btn-auto", style: { width: "auto", color: "#a4d007" }, disabled: committing, onClick: handleInstall },
          committing ? "Extracting..." : "Extract & Install"
        )
      )
    )
  );
}

function showManualExtract(opts) {
  window.DFL.showModal(h(ManualExtractModal, opts));
}

function GameBananaDetailsModal({ community, profile, modId, onInstallFile, onManualExtract, closeModal }) {
  const DFL = window.DFL;
  const [detail, setDetail] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [err, setErr] = React.useState("");

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr("");
    gbGetModDetails(community, profile, modId)
      .then((res) => {
        if (cancelled) return;
        if (!res?.ok) throw new Error(res?.error || "Failed to load GameBanana mod");
        setDetail(res);
      })
      .catch((e) => {
        if (!cancelled) setErr(String(e?.message || e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [community, profile, modId]);

  const files = detail?.files || [];

  return h(
    DFL.ModalRoot,
    { onCancel: closeModal, closeModal },
    h(
      "div",
      { style: { minWidth: "520px", maxWidth: "740px", maxHeight: "76vh", display: "flex", flexDirection: "column", gap: "10px" } },
      loading
        ? h("div", { style: { padding: "16px", opacity: 0.85 } }, "Loading GameBanana mod...")
        : err
        ? h("div", { className: "dt-warning-banner" }, err)
        : detail && [
            h(
              "div",
              { key: "hdr", style: { display: "flex", gap: "12px", alignItems: "center" } },
              h(ModThumbnail, { src: detail.icon, alt: detail.name, size: 60 }),
              h(
                "div",
                { style: { flex: 1, minWidth: 0 } },
                h("div", { style: { fontSize: "19px", fontWeight: 700, wordBreak: "break-word" } }, detail.name),
                h(
                  "div",
                  { style: { fontSize: "12px", opacity: 0.78, marginTop: "2px" } },
                  `GameBanana • by ${detail.owner}${detail.version ? ` • v${detail.version}` : ""} • ${formatDownloads(detail.downloads)} DL • ${detail.likes} likes`
                ),
                h(
                  "div",
                  { style: { fontSize: "12px", opacity: 0.72, marginTop: "2px" } },
                  [
                    detail.category || null,
                    detail.installed ? `Installed: ${detail.installedFile}` : "Not installed",
                    detail.isObsolete ? "OBSOLETE" : null,
                  ]
                    .filter(Boolean)
                    .join(" • ")
                )
              )
            ),
            h(
              "div",
              { key: "body", style: { overflowY: "auto", maxHeight: "48vh", display: "flex", flexDirection: "column", gap: "10px" } },
              h(
                "div",
                null,
                h("div", { style: { fontSize: "12px", fontWeight: 700, marginBottom: "6px", opacity: 0.85 } }, `Downloadable Files (${files.length})`),
                files.length === 0
                  ? h("div", { style: { fontSize: "12px", opacity: 0.7 } }, "No files attached to this submission.")
                  : files.map((f) =>
                      h(
                        DFL.Focusable,
                        {
                          key: f.fileId,
                          className: "dt-card",
                          focusClassName: "dt-focused",
                          style: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: "8px 10px", marginBottom: "6px" },
                        },
                        h(
                          "div",
                          { style: { minWidth: 0, flex: 1 } },
                          h("div", { style: { fontWeight: 600, fontSize: "13px", wordBreak: "break-word" } }, f.filename),
                          h(
                            "div",
                            { style: { fontSize: "11px", opacity: 0.75, marginTop: "2px" } },
                            [
                              formatBytes(f.fileSize),
                              f.version ? `v${f.version}` : null,
                              f.isArchived ? "Archived" : null,
                              !f.isZip ? "Unsupported (.7z/.rar — .zip only in MVP)" : null,
                            ]
                              .filter(Boolean)
                              .join(" • ")
                          ),
                          f.description && h("div", { style: { fontSize: "11px", opacity: 0.7, marginTop: "2px" } }, f.description)
                        ),
                        h(
                          DFL.Focusable,
                          {
                            "flow-children": "horizontal",
                            style: { display: "flex", gap: "6px", flexShrink: 0 },
                          },
                          f.isZip &&
                            onManualExtract &&
                            h(
                              DFL.DialogButton,
                              {
                                className: "dt-btn-auto",
                                style: { width: "auto" },
                                onClick: () => {
                                  closeModal?.();
                                  onManualExtract(detail.modId, f.fileId, detail.name, f.filename);
                                },
                              },
                              "Manual..."
                            ),
                          h(
                            DFL.DialogButton,
                            {
                              className: "dt-btn-auto",
                              disabled: !f.isZip,
                              style: { width: "auto", color: f.isZip ? "#66c0f4" : undefined },
                              onClick: () => {
                                closeModal?.();
                                onInstallFile?.(detail.modId, f.fileId, detail.name, f.filename, f.fileSize || 0);
                              },
                            },
                            !f.isZip
                              ? "Non-ZIP"
                              : detail.installedFileId === f.fileId
                              ? "Re-queue"
                              : "Add to Queue"
                          )
                        )
                      )
                    )
              ),
              detail.bodyText &&
                h(ScrollableTextBox, {
                  label: "Description",
                  text: detail.bodyText,
                  maxHeight: "240px",
                  fontSize: "11px",
                }),
            ),
          ],
      h(
        DFL.Focusable,
        { "flow-children": "horizontal", style: { display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "4px" } },
        detail?.profileUrl &&
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              style: { width: "auto" },
              onClick: async () => {
                const ok = await copyText(detail.profileUrl);
                toast(ok ? "GameBanana URL copied" : detail.profileUrl);
              },
            },
            "Copy Link"
          ),
        h(DFL.DialogButton, { className: "dt-btn-auto", style: { width: "auto" }, onClick: closeModal }, "Close")
      )
    )
  );
}

function showGameBananaGameLink(opts) {
  window.DFL.showModal(h(GameBananaGameLinkModal, opts));
}

function showGameBananaDetails(opts) {
  window.DFL.showModal(h(GameBananaDetailsModal, opts));
}

function showTextInput(opts) {
  window.DFL.showModal(h(TextInputModal, opts));
}

function showCodeModal(opts) {
  window.DFL.showModal(h(CodeDisplayModal, opts));
}

function showModDetails(opts) {
  window.DFL.showModal(h(ModDetailsModal, opts));
}

function showUninstallConfirm(opts) {
  window.DFL.showModal(h(UninstallConfirmModal, opts));
}

function confirmAction(title, text, okText, onOK) {
  window.DFL.showModal(
    h(window.DFL.ConfirmModal, {
      strTitle: title,
      strDescription: text,
      strOKButtonText: okText,
      strCancelButtonText: "Cancel",
      onOK,
    })
  );
}

// Always reserves space for both the Steam top bar and the Big Picture bottom footer bar.
const Screen = ({ children }) =>
  h(
    "div",
    {
      style: {
        marginTop: "var(--basicui-header-height, 40px)",
        height:
          "calc(100% - var(--basicui-header-height, 40px) - var(--gamepadui-current-footer-height, 42px))",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      },
    },
    h("style", null, FOCUS_STYLE_CSS),
    children
  );

const ScrollBody = ({ children }) =>
  h(
    "div",
    {
      style: {
        height: "100%",
        overflowY: "auto",
        padding: "4px 2.8vw 112px",
        boxSizing: "border-box",
      },
    },
    h(window.DFL.DialogBody, null, children)
  );

function ProgressBanner({ progress }) {
  if (!progress?.active && !progress?.message) return null;
  const pct =
    progress.total > 0 ? Math.min(100, Math.round((progress.current / progress.total) * 100)) : 20;
  return h(
    "div",
    { className: "dt-progress-bar" },
    h("div", null, progress.message || "Working..."),
    h(
      "div",
      { className: "dt-progress-track" },
      h("div", { className: "dt-progress-fill", style: { width: `${pct}%` } })
    )
  );
}

function QueueSummaryBar({ queueState, onOpenDownloads }) {
  if (!queueState) return null;
  const active = queueState.activeCount || 0;
  const queued = queueState.queuedCount || 0;
  if (active === 0 && queued === 0) return null;
  const speedStr = formatSpeed(queueState.totalSpeedBps);
  const activeJobs = (queueState.jobs || []).filter(
    (j) => j.status === "downloading" || j.status === "installing"
  );
  const avgPct =
    activeJobs.length > 0
      ? Math.round(activeJobs.reduce((acc, j) => acc + (j.percent || 0), 0) / activeJobs.length)
      : 0;
  const summary = [
    `${active} active`,
    queued > 0 ? `${queued} queued` : null,
    speedStr || null,
    activeJobs.length === 1 ? `${activeJobs[0].title}: ${activeJobs[0].message}` : null,
  ]
    .filter(Boolean)
    .join(" • ");

  return h(
    "div",
    {
      className: "dt-progress-bar",
      style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", cursor: "pointer" },
      onClick: onOpenDownloads,
    },
    h(
      "div",
      { style: { flex: 1, minWidth: 0 } },
      h(
        "div",
        { style: { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } },
        `Downloads: ${summary}`
      ),
      h(
        "div",
        { className: "dt-progress-track" },
        h("div", { className: "dt-progress-fill", style: { width: `${Math.max(4, avgPct)}%` } })
      )
    ),
    h(
      window.DFL.DialogButton,
      {
        className: "dt-btn-auto",
        style: { width: "auto", padding: "4px 12px", fontSize: "12px" },
        onClick: (e) => {
          e?.stopPropagation?.();
          onOpenDownloads?.();
        },
      },
      "View Queue"
    )
  );
}

function WarningBanner({ text }) {
  if (!text) return null;
  return h("div", { className: "dt-warning-banner" }, text);
}

function PaginationRow({ page, totalPages, loading, onPageChange }) {
  const DFL = window.DFL;
  if (!totalPages || totalPages <= 1) return null;
  return h(
    DFL.Field,
    {
      label: `Page ${page} of ${totalPages}`,
      childrenContainerWidth: "fixed",
    },
    h(
      DFL.Focusable,
      {
        "flow-children": "horizontal",
        style: { display: "flex", gap: "10px", alignItems: "center" },
      },
      h(
        DFL.DialogButton,
        {
          className: "dt-btn-auto",
          disabled: page <= 1 || loading,
          style: { width: "auto", minWidth: "100px" },
          onClick: () => onPageChange(Math.max(1, page - 1)),
        },
        "Previous"
      ),
      h(
        DFL.DialogButton,
        {
          className: "dt-btn-auto",
          disabled: page >= totalPages || loading,
          style: { width: "auto", minWidth: "100px" },
          onClick: () => onPageChange(Math.min(totalPages, page + 1)),
        },
        "Next"
      )
    )
  );
}
