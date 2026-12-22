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
                ? h(
                    "div",
                    null,
                    h("div", { style: { fontSize: "12px", fontWeight: 700, marginBottom: "4px", opacity: 0.8 } }, "README"),
                    h("pre", { className: "dt-pre-box", style: { maxHeight: "220px", fontSize: "11px" } }, detail.readme)
                  )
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
