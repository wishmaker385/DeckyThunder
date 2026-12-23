function toast(title, body = "") {
  try {
    toaster.toast({ title, body });
  } catch (e) {
    console.warn("DeckyThunder toast error:", e);
  }
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below if CEF restricts clipboard outside gesture
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function formatSpeed(bps) {
  if (!bps || bps <= 0) return "";
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  if (bps >= 1024) return `${(bps / 1024).toFixed(0)} KB/s`;
  return `${Math.round(bps)} B/s`;
}

function formatDownloads(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n || 0);
}

function formatDate(isoStr) {
  if (!isoStr) return "";
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr.slice(0, 10);
    return d.toISOString().slice(0, 10);
  } catch {
    return String(isoStr).slice(0, 10);
  }
}

function formatBatchSummary(prefix, res) {
  const parts = [prefix];
  if (res?.missing?.length) {
    parts.push(`Missing: ${res.missing.slice(0, 3).join(", ")}${res.missing.length > 3 ? ` (+${res.missing.length - 3})` : ""}`);
  }
  if (res?.failed?.length) {
    parts.push(`Failed (${res.failed.length}): ${res.failed.slice(0, 2).map((f) => f.name).join(", ")}`);
  }
  return parts.join(" | ");
}

function ThunderIcon() {
  return h(
    "svg",
    {
      width: "1em",
      height: "1em",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 2,
      strokeLinecap: "round",
      strokeLinejoin: "round",
    },
    h("polygon", { points: "13 2 3 14 12 14 11 22 21 10 12 10 13 2" })
  );
}

function isModdedLaunchString(opts) {
  if (!opts || typeof opts !== "string") return false;
  return (
    opts.includes("--r2profile") ||
    opts.includes("--doorstop-") ||
    opts.includes("--melonloader.basedir") ||
    opts.includes("--rom_modding_root_folder") ||
    opts.includes("--pak-dir") ||
    opts.includes("--mod-dir") ||
    opts.includes("linux_wrapper.sh")
  );
}

async function applyModdedArgsToSteam(community, profileName, appid) {
  const currentOpts = getCurrentSteamLaunchOptions(appid) || null;
  const prep = await applySteamLaunch(community, profileName, currentOpts);
  if (!prep || !prep.ok) {
    throw new Error(prep?.error || "Failed to apply launch options");
  }
  setSteamLaunchOptions(appid, prep.launchOptions);
  return prep;
}
