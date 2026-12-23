function DownloadsTab({ queueState, uiPrefs, onQueueAction, onUpdateUiPrefs }) {
  const DFL = window.DFL;
  const jobs = queueState?.jobs || [];
  const activeCount = queueState?.activeCount || 0;
  const queuedCount = queueState?.queuedCount || 0;
  const totalSpeed = formatSpeed(queueState?.totalSpeedBps);
  const finishedCount = jobs.filter(
    (j) => j.status === "completed" || j.status === "failed" || j.status === "cancelled"
  ).length;
  const maxConcurrent = uiPrefs?.gbMaxConcurrentDownloads ?? queueState?.maxConcurrency ?? 2;

  const statusColor = (status) => {
    if (status === "completed") return "#a4d007";
    if (status === "downloading" || status === "installing") return "#66c0f4";
    if (status === "failed") return "#ff7b72";
    if (status === "cancelled") return "#bbb";
    return "#f5d370";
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
        `Download Queue — ${activeCount} Active, ${queuedCount} Queued${totalSpeed ? ` (${totalSpeed})` : ""}`
      ),
      h(DFL.DropdownItem, {
        label: "Simultaneous GameBanana Downloads",
        description: "Higher values may trigger GameBanana rate limits (429). 2 is balanced.",
        rgOptions: [
          { data: 1, label: "1 at a time (Safest)" },
          { data: 2, label: "2 at a time (Balanced — Default)" },
          { data: 3, label: "3 at a time (Faster)" },
        ],
        selectedOption: maxConcurrent,
        onChange: (o) => onUpdateUiPrefs({ gbMaxConcurrentDownloads: Number(o.data) }),
      }),
      finishedCount > 0 &&
        h(
          DFL.Field,
          {
            label: `${finishedCount} Finished Job${finishedCount === 1 ? "" : "s"}`,
            description: "Remove completed, failed, and cancelled items from the queue view.",
            childrenContainerWidth: "fixed",
          },
          h(
            DFL.DialogButton,
            {
              className: "dt-btn-auto",
              style: { width: "auto" },
              onClick: async () => {
                await clearFinishedDownloads();
                await onQueueAction?.();
              },
            },
            "Clear Finished"
          )
        )
    ),

    h(
      DFL.DialogControlsSection,
      null,
      jobs.length === 0
        ? h(DFL.Field, {
            label: "Download queue is empty",
            description: "Queue GameBanana mods from Browse Mods -> Details / Files to download multiple files in the background.",
            focusable: true,
          })
        : jobs.map((job) => {
            const isPending = job.status === "queued" || job.status === "downloading" || job.status === "installing";
            const canRetry = job.status === "failed" || job.status === "cancelled";
            const speed = formatSpeed(job.speedBps);
            const pct = job.status === "completed" ? 100 : Math.max(0, Math.min(100, job.percent || 0));
            return h(
              DFL.Focusable,
              {
                key: job.jobId,
                className: "dt-card",
                focusClassName: "dt-focused",
                style: { marginBottom: "10px" },
              },
              h(
                "div",
                { style: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px" } },
                h(
                  "div",
                  { style: { minWidth: 0, flex: 1 } },
                  h("div", { style: { fontWeight: 700, fontSize: "14px", wordBreak: "break-word" } }, job.title),
                  h(
                    "div",
                    { style: { fontSize: "12px", opacity: 0.78, marginTop: "2px", wordBreak: "break-word" } },
                    [
                      job.source === "gamebanana" ? "GameBanana" : "Thunderstore",
                      job.profileName,
                      job.subtitle || null,
                    ]
                      .filter(Boolean)
                      .join(" • ")
                  ),
                  h(
                    "div",
                    { style: { fontSize: "12px", color: statusColor(job.status), marginTop: "4px" } },
                    `${job.status.toUpperCase()} — ${job.message}${speed ? ` • ${speed}` : ""}`
                  )
                ),
                h(
                  DFL.Focusable,
                  {
                    "flow-children": "horizontal",
                    style: { display: "flex", gap: "8px", flexShrink: 0 },
                  },
                  isPending &&
                    h(
                      DFL.DialogButton,
                      {
                        className: "dt-btn-auto",
                        style: { width: "auto" },
                        onClick: async () => {
                          await cancelDownloadJob(job.jobId);
                          await onQueueAction?.();
                        },
                      },
                      "Cancel"
                    ),
                  canRetry &&
                    h(
                      DFL.DialogButton,
                      {
                        className: "dt-btn-auto",
                        style: { width: "auto", color: "#66c0f4" },
                        onClick: async () => {
                          await retryDownloadJob(job.jobId);
                          await onQueueAction?.();
                        },
                      },
                      "Retry"
                    )
                )
              ),
              (isPending || job.status === "completed") &&
                h(
                  "div",
                  { className: "dt-progress-track", style: { marginTop: "6px" } },
                  h("div", {
                    className: "dt-progress-fill",
                    style: {
                      width: `${job.status === "queued" ? 0 : Math.max(3, pct)}%`,
                      background: job.status === "completed" ? "#a4d007" : "#66c0f4",
                    },
                  })
                )
            );
          })
    )
  );
}
