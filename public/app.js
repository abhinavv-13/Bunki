const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const TRANSPARENT_PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

let activeJobId = null;
let eventSource = null;
let currentView = "workspace";
let allJobsCache = [];
let historyStatusFilter = "all";
let historySearchQuery = "";
let proxyConfigured = false;
let routeMode = "local";
let downloadMode = "review";
let currentTheme = localStorage.getItem("bunki_theme") || "light";

const SVG_ATTRS =
  'class="icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

const ICONS = {
  download: `<svg ${SVG_ATTRS}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>`,
  check: `<svg ${SVG_ATTRS}><polyline points="20 6 9 17 4 12"/></svg>`,
  image: `<svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>`,
  camera: `<svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>`,
  alert: `<svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>`,
  external: `<svg ${SVG_ATTRS}><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>`,
  retry: `<svg ${SVG_ATTRS}><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>`,
  stop: `<svg ${SVG_ATTRS}><rect width="12" height="12" x="6" y="6" rx="2"/></svg>`,
};

const PLATFORM_LABELS = {
  bing: "Bing Images",
  duckduckgo: "DuckDuckGo",
  pinterest: "Pinterest",
  unsplash: "Unsplash",
  pixabay: "Pixabay",
};

const STATUS_LABELS = {
  awaiting_review: "Awaiting review",
  completed: "Completed",
  partial: "Partial",
  failed: "Failed",
  running: "Downloading",
  pending: "Queued",
  cancelled: "Stopped",
};

const countSlider = $("#count");
const countLabel = $("#countLabel");
const parallelSlider = $("#parallel");
const parallelLabel = $("#parallelLabel");
const stopBtn = $("#stopBtn");
const autoModeToggle = $("#autoMode");
const platformGrid = $("#platformGrid");
const platformInputs = () => $$("#platformGrid input[type=checkbox]");
const snapshotModeToggle = $("#snapshotMode");
const parallelRow = $("#parallelRow");
const countLabelText = $("#countLabelText");
const lightbox = $("#lightbox");
const lightboxImg = $("#lightboxImg");
const lightboxPlatform = $("#lightboxPlatform");
const lightboxFilename = $("#lightboxFilename");
const lightboxOpen = $("#lightboxOpen");
const lightboxClose = $("#lightboxClose");

function escapeHtml(s) {
  const d = document.createElement("div");
  d.textContent = s == null ? "" : String(s);
  return d.innerHTML;
}

function platformLabel(id) {
  return PLATFORM_LABELS[id] || id || "Unknown";
}

function platformPillClass(platform, extra = "") {
  const id = platform && platform !== "unknown" ? ` platform-${platform}` : "";
  return `platform-pill${id}${extra ? ` ${extra}` : ""}`;
}

function statusPillHtml(status) {
  const label = STATUS_LABELS[status] || status || "Unknown";
  return `<span class="status-pill ${escapeHtml(status)}"><span class="status-pill-dot"></span><span>${escapeHtml(label)}</span></span>`;
}

function formatTime(iso) {
  if (!iso) return "N/A";
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatBytes(bytes) {
  if (!bytes || !Number.isFinite(bytes)) return "Unknown size";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function showToast(message, tone = "info") {
  const stack = $("#toastStack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = `toast ${tone}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3400);
}

/* ==========================================================================
   Theme Switcher
   ========================================================================== */

function applyTheme(theme) {
  currentTheme = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", currentTheme);
  localStorage.setItem("bunki_theme", currentTheme);
  $("#themeIconSun")?.classList.toggle("hidden", currentTheme !== "dark");
  $("#themeIconMoon")?.classList.toggle("hidden", currentTheme === "dark");
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", currentTheme === "dark" ? "#12131D" : "#FAF8F5");
  }
}

$("#themeToggleBtn")?.addEventListener("click", () => {
  applyTheme(currentTheme === "dark" ? "light" : "dark");
});
applyTheme(currentTheme);

/* ==========================================================================
   Navigation & Mobile Drawer
   ========================================================================== */

const VIEW_TITLES = {
  workspace: "Downloads",
  history: "History",
  settings: "Proxy & Settings",
};

function openMobileSidebar() {
  $("#appSidebar")?.classList.add("open");
  $("#sidebarBackdrop")?.classList.remove("hidden");
  $("#mobileNavBtn")?.setAttribute("aria-expanded", "true");
}

function closeMobileSidebar() {
  $("#appSidebar")?.classList.remove("open");
  $("#sidebarBackdrop")?.classList.add("hidden");
  $("#mobileNavBtn")?.setAttribute("aria-expanded", "false");
}

$("#mobileNavBtn")?.addEventListener("click", () => {
  const open = $("#appSidebar")?.classList.contains("open");
  if (open) closeMobileSidebar();
  else openMobileSidebar();
});
$("#sidebarBackdrop")?.addEventListener("click", closeMobileSidebar);

function switchView(view) {
  currentView = VIEW_TITLES[view] ? view : "workspace";
  $$(".sidebar-nav .nav-item").forEach((btn) => {
    const active = btn.dataset.view === currentView;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  $("#viewWorkspace")?.classList.toggle("hidden", currentView !== "workspace");
  $("#viewHistory")?.classList.toggle("hidden", currentView !== "history");
  $("#viewSettings")?.classList.toggle("hidden", currentView !== "settings");
  if ($("#viewTitle")) $("#viewTitle").textContent = VIEW_TITLES[currentView];
  closeMobileSidebar();

  if (currentView === "history") loadHistory();
  if (currentView === "settings") loadSettingsView();
}

$$(".sidebar-nav .nav-item").forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.view));
});

/* ==========================================================================
   Starter Chips, Platforms, Modes & Proxy Toggle
   ========================================================================== */

$$(".starter-chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    const qInput = $("#query");
    if (!qInput) return;
    qInput.value = btn.dataset.query || "";
    qInput.focus();
  });
});

function getSelectedSources() {
  return [...platformInputs()]
    .filter((el) => el.checked)
    .map((el) => el.value);
}

function syncPlatformUI() {
  const auto = autoModeToggle.checked;
  platformGrid?.classList.toggle("disabled", auto);
  platformInputs().forEach((el) => {
    el.disabled = auto;
    if (auto) el.checked = true;
  });
}

function syncDownloadModeUI() {
  const review = downloadMode === "review";
  const snapshotOn = snapshotModeToggle?.checked;

  parallelRow?.classList.toggle("hidden", review || snapshotOn);

  const hintEl = $("#downloadModeHint");
  if (hintEl) {
    if (snapshotOn) {
      hintEl.textContent =
        "Snapshots mode captures visible scrolled search panels per platform without individual image downloads.";
    } else if (review) {
      hintEl.textContent =
        "Review mode collects image URLs first so you can preview results and download only what you pick.";
    } else {
      hintEl.textContent =
        "Auto mode searches enabled platforms and saves matched images directly using the configured parallel workers.";
    }
  }

  if (countLabelText) {
    if (snapshotOn) countLabelText.textContent = "Scroll captures";
    else if (review) countLabelText.textContent = "URLs to preview";
    else countLabelText.textContent = "Number of images";
  }

  const submitBtn = $("#submitBtn");
  if (submitBtn) {
    submitBtn.textContent = snapshotOn
      ? "Capture page snapshots"
      : review
        ? "Search & preview"
        : "Launch download";
  }

  $$("#downloadModeToggle .route-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === downloadMode);
  });
}

function syncSnapshotUI() {
  const on = snapshotModeToggle?.checked;
  if (on && downloadMode === "review") {
    downloadMode = "auto";
  }
  syncDownloadModeUI();
}

function syncRouteUI() {
  $$("#routeToggle .route-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === routeMode);
    const unavailable = btn.dataset.mode === "proxy" && !proxyConfigured;
    btn.classList.toggle("is-disabled", unavailable);
    btn.setAttribute("aria-disabled", unavailable ? "true" : "false");
  });
  const proxyDot = $("#proxyHeaderDot");
  if (proxyDot) {
    proxyDot.className = `proxy-indicator ${proxyConfigured ? "ready" : "missing"}`;
  }
  const proxyBtn = $("#proxyRouteBtn");
  if (proxyBtn) {
    proxyBtn.title = proxyConfigured
      ? "Route through NodeMaven with fresh session IP per platform"
      : "Set NODEMAVEN_API_KEY in .env to enable";
  }
}

autoModeToggle?.addEventListener("change", syncPlatformUI);
platformInputs().forEach((el) => {
  el.addEventListener("change", () => {
    if (!autoModeToggle.checked && getSelectedSources().length === 0) {
      el.checked = true;
    }
  });
});

snapshotModeToggle?.addEventListener("change", syncSnapshotUI);

$$("#downloadModeToggle .route-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    downloadMode = btn.dataset.mode;
    if (downloadMode === "review" && snapshotModeToggle?.checked) {
      snapshotModeToggle.checked = false;
    }
    syncDownloadModeUI();
  });
});

function setCountValue(val) {
  const num = Math.min(100, Math.max(1, Number(val) || 5));
  countSlider.value = String(num);
  if (countLabel) countLabel.textContent = String(num);
  $$(".preset-btns button").forEach((b) => {
    b.classList.toggle("active", Number(b.dataset.count) === num);
  });
}

countSlider?.addEventListener("input", () => setCountValue(countSlider.value));
parallelSlider?.addEventListener("input", () => {
  if (parallelLabel) parallelLabel.textContent = parallelSlider.value;
});
$$(".preset-btns button").forEach((btn) => {
  btn.addEventListener("click", () => setCountValue(btn.dataset.count));
});

$$("#routeToggle .route-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (btn.dataset.mode === "proxy" && !proxyConfigured) {
      showToast("Set NODEMAVEN_API_KEY in .env and restart server to use Proxy.", "error");
      return;
    }
    routeMode = btn.dataset.mode;
    syncRouteUI();
  });
});

syncPlatformUI();
syncDownloadModeUI();
syncSnapshotUI();
syncRouteUI();

/* ==========================================================================
   Health & Proxy Config
   ========================================================================== */

async function checkHealth() {
  const dot = $("#serverDot");
  const statusEl = $("#serverStatus");
  try {
    const res = await fetch("/api/health");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    proxyConfigured = Boolean(data.proxy?.configured);
    if (routeMode === "proxy" && !proxyConfigured) routeMode = "local";
    syncRouteUI();

    if (dot) dot.className = "health-dot online";
    if (statusEl) {
      statusEl.textContent = proxyConfigured
        ? "Online: NodeMaven ready"
        : "Online: Local IP only";
    }
    renderHealthConfig(data);
  } catch {
    if (dot) dot.className = "health-dot offline";
    if (statusEl) statusEl.textContent = "Server offline";
  }
}

function renderHealthConfig(data) {
  if ($("#cfgPlatforms") && Array.isArray(data.platforms)) {
    $("#cfgPlatforms").textContent = data.platforms.map(platformLabel).join(", ");
  }
  if ($("#cfgMaxParallelJobs")) {
    $("#cfgMaxParallelJobs").textContent = String(data.maxParallelJobs ?? "3");
  }
  if ($("#cfgMaxDownloadConc")) {
    $("#cfgMaxDownloadConc").textContent = String(data.maxDownloadConcurrency ?? "5");
  }

  const p = data.proxy;
  if (!p) return;
  const pill = $("#settingsProxyPill");
  if (pill) {
    pill.className = `status-pill ${p.configured ? "completed" : "awaiting_review"}`;
    pill.innerHTML = `<span class="status-pill-dot"></span><span>${p.configured ? "Configured" : "Not configured"}</span>`;
  }
  if ($("#cfgProxyMode")) {
    $("#cfgProxyMode").textContent =
      p.credentialSource === "api"
        ? "API key (NODEMAVEN_API_KEY)"
        : p.credentialSource === "env"
          ? "Manual (.env proxy credentials)"
          : "Disabled (missing credentials)";
  }
  if ($("#cfgProxyGateway")) {
    $("#cfgProxyGateway").textContent = `${p.protocol ?? "http"}://${p.host ?? "gate.nodemaven.com"}:${p.port ?? 8080}`;
  }
  if ($("#cfgProxyFilter")) $("#cfgProxyFilter").textContent = p.filter ?? "medium";
  if ($("#cfgProxyCountry")) $("#cfgProxyCountry").textContent = p.country ?? "any (auto)";
  if ($("#cfgProxyRotate")) {
    $("#cfgProxyRotate").textContent = p.rotatePerPlatform ? "Enabled (-sid- per platform)" : "Disabled";
  }

  const noteEl = $("#proxyEnvNote");
  if (noteEl) {
    if (!p.configured) {
      noteEl.textContent = p.envHint || "Add NODEMAVEN_API_KEY to .env and restart the server.";
      noteEl.classList.remove("hidden");
    } else {
      noteEl.classList.add("hidden");
    }
  }

  const docsEl = $("#proxyDocsLinks");
  if (docsEl && p.docs) {
    docsEl.innerHTML = [
      p.docs.puppeteerGuide &&
        `<a href="${escapeHtml(p.docs.puppeteerGuide)}" target="_blank" rel="noopener">Puppeteer Integration Guide</a>`,
      p.docs.apiSwagger &&
        `<a href="${escapeHtml(p.docs.apiSwagger)}" target="_blank" rel="noopener">NodeMaven Swagger API</a>`,
      p.docs.proxySetup &&
        `<a href="${escapeHtml(p.docs.proxySetup)}" target="_blank" rel="noopener">Proxy Setup Docs</a>`,
    ]
      .filter(Boolean)
      .join("");
  }
}

async function loadSettingsView() {
  try {
    const [hRes, pRes] = await Promise.all([
      fetch("/api/health"),
      fetch("/api/proxy/status"),
    ]);
    if (hRes.ok) {
      const h = await hRes.json();
      if (pRes.ok) h.proxy = await pRes.json();
      renderHealthConfig(h);
    }
  } catch {
    /* handled by offline dot */
  }
}

/* ==========================================================================
   Lightbox
   ========================================================================== */

function openLightbox({ src, platform, filename, fileUrl, isSnapshot }) {
  lightboxImg.src = src;
  lightboxImg.alt = filename || "Image preview";
  if (lightboxPlatform) {
    lightboxPlatform.textContent = isSnapshot
      ? `Snapshot: ${platformLabel(platform)}`
      : platformLabel(platform);
    lightboxPlatform.className = platformPillClass(platform, isSnapshot ? "snapshot" : "");
  }
  if (lightboxFilename) lightboxFilename.textContent = filename || "";
  if (lightboxOpen) lightboxOpen.href = fileUrl || src;
  lightbox?.classList.remove("hidden");
  lightbox?.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
}

function closeLightbox() {
  lightbox?.classList.add("hidden");
  lightbox?.setAttribute("aria-hidden", "true");
  if (lightboxImg) lightboxImg.src = TRANSPARENT_PIXEL;
  document.body.style.overflow = "";
}

lightboxClose?.addEventListener("click", closeLightbox);
lightbox?.addEventListener("click", (e) => {
  if (e.target === lightbox) closeLightbox();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!lightbox?.classList.contains("hidden")) closeLightbox();
  else if ($("#appSidebar")?.classList.contains("open")) closeMobileSidebar();
});

/* ==========================================================================
   Workspace Tabs & Render
   ========================================================================== */

function switchTab(name) {
  $$(".container-tabs .tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.tab === name);
  });
  $("#tabGallery")?.classList.toggle("hidden", name !== "gallery");
  $("#tabReview")?.classList.toggle("hidden", name !== "review");
  $("#tabFiles")?.classList.toggle("hidden", name !== "files");
  $("#tabLogs")?.classList.toggle("hidden", name !== "logs");
}

$$(".container-tabs .tab").forEach((tab) => {
  tab.addEventListener("click", () => switchTab(tab.dataset.tab));
});

function renderLogLine(log) {
  const line = document.createElement("div");
  line.className = `log-line ${log.level}`;
  const time = new Date(log.created_at).toLocaleTimeString();
  line.innerHTML = `
    <span class="time">${escapeHtml(time)}</span>
    <span class="lvl">[${escapeHtml(String(log.level || "info").toUpperCase())}]</span>
    <span>${escapeHtml(log.message)}</span>
    ${log.detail ? `<span class="detail">${escapeHtml(log.detail)}</span>` : ""}
  `;
  return line;
}

function appendLog(log) {
  const panel = $("#logPanel");
  if (!panel) return;
  panel.appendChild(renderLogLine(log));
  panel.scrollTop = panel.scrollHeight;
  const countEl = $("#tabLogsCount");
  if (countEl) countEl.textContent = String(panel.children.length);
}

$("#copyLogsBtn")?.addEventListener("click", () => {
  const panel = $("#logPanel");
  if (!panel?.innerText.trim()) return;
  navigator.clipboard?.writeText(panel.innerText.trim());
  showToast("Activity log copied to clipboard.", "success");
});

function updateProgressBar(job) {
  const fill = $("#jobProgressFill");
  const track = $("#jobProgressTrack");
  if (!fill || !track) return;

  const isActive = job.status === "running" || job.status === "pending";
  const doneCount = (job.success_count ?? 0) + (job.failed_count ?? 0);
  const target = Math.max(1, job.requested_count ?? 1);

  fill.classList.remove("indeterminate", "completed", "failed");

  if (job.status === "completed") {
    fill.style.width = "100%";
    fill.classList.add("completed");
    track.setAttribute("aria-valuenow", "100");
    return;
  }

  if (job.status === "failed") {
    const pct = Math.min(100, Math.round((doneCount / target) * 100));
    fill.style.width = `${pct}%`;
    fill.classList.add("failed");
    track.setAttribute("aria-valuenow", String(pct));
    return;
  }

  if (isActive && doneCount === 0) {
    fill.classList.add("indeterminate");
    track.removeAttribute("aria-valuenow");
    return;
  }

  const pct = Math.min(100, Math.round((doneCount / target) * 100));
  fill.style.width = `${pct}%`;
  track.setAttribute("aria-valuenow", String(pct));
}

function renderFileRows(job) {
  const list = $("#fileRowsList");
  if (!list) return;
  list.innerHTML = "";

  const files = job.files || [];
  if ($("#tabFilesCount")) $("#tabFilesCount").textContent = String(files.length);

  if (!files.length) {
    const isActive = job.status === "running" || job.status === "pending";
    list.innerHTML = `<div class="empty-rows">${
      isActive
        ? "Waiting for first downloaded file or snapshot."
        : job.status === "awaiting_review"
          ? "Preview URLs are ready in the Review Picks tab."
          : "No files saved for this session."
    }</div>`;
    return;
  }

  for (const f of files) {
    const isOk = f.status === "success";
    const isSnapshot = f.file_kind === "snapshot" || String(f.filename || "").startsWith("snapshot-");
    const platform =
      f.source_platform ||
      String(f.filename || "").match(/^snapshot-([a-z]+)-/)?.[1] ||
      (job.sources?.length === 1 ? job.sources[0] : null) ||
      "unknown";
    const fileUrl = `/api/files/${job.id}/${f.filename}`;
    const sizeLabel = formatBytes(f.file_size);

    const row = document.createElement("div");
    row.className = "download-row";

    const badgeIcon = !isOk ? ICONS.alert : isSnapshot ? ICONS.camera : ICONS.image;
    const badgeTone = isOk ? "completed" : "failed";
    const rowStatus = isOk ? "completed" : "failed";
    const displayTitle = isOk
      ? f.filename
      : f.source_url
        ? f.source_url
        : "Failed transfer";

    const actionHtml = isOk
      ? `<button type="button" class="btn-secondary-sm row-open-btn">${ICONS.external}<span>Open</span></button>`
      : "";

    row.innerHTML = `
      <div class="row-type-badge ${badgeTone}">${badgeIcon}</div>
      <div class="row-main">
        <div class="row-header">
          <span class="row-filename" title="${escapeHtml(displayTitle)}">${escapeHtml(displayTitle)}</span>
          ${statusPillHtml(rowStatus)}
          <span class="${platformPillClass(platform)}">${escapeHtml(platformLabel(platform))}</span>
        </div>
        <div class="progress-track row-progress">
          <div class="progress-fill ${badgeTone}" style="width: 100%"></div>
        </div>
        <div class="row-telemetry mono tabular">
          <span>${isSnapshot ? "Snapshot" : "Image"}</span>
          <span>${isOk ? sizeLabel : escapeHtml(f.failure_reason || "Transfer failed")}</span>
          ${f.created_at ? `<span>${escapeHtml(formatTime(f.created_at))}</span>` : ""}
        </div>
      </div>
      <div class="row-actions">${actionHtml}</div>
    `;

    row.querySelector(".row-open-btn")?.addEventListener("click", () => {
      openLightbox({
        src: fileUrl,
        platform,
        filename: f.filename,
        fileUrl,
        isSnapshot,
      });
    });

    list.appendChild(row);
  }
}

async function downloadCandidates(jobId, ids, triggerBtn) {
  if (!ids.length) return;
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.classList.add("loading");
    if (triggerBtn.id === "downloadAllPendingBtn") {
      triggerBtn.textContent = `Downloading ${ids.length}...`;
    } else {
      triggerBtn.innerHTML = `<span class="dl-spinner"></span>`;
    }
  }
  try {
    const res = await fetch(`/api/jobs/${jobId}/download`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ candidateIds: ids }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.reason || data.error || "Download failed", "error");
      if (triggerBtn && triggerBtn.id !== "downloadAllPendingBtn") {
        triggerBtn.disabled = false;
        triggerBtn.classList.remove("loading");
        triggerBtn.innerHTML = ICONS.download;
      }
      return;
    }
    showToast(`Saved ${data.success_count ?? ids.length} file(s).`, "success");
    if (data.job) renderJob(data.job);
    else await selectJob(jobId);
  } catch (err) {
    showToast(`Server error: ${err.message}`, "error");
    if (triggerBtn && triggerBtn.id !== "downloadAllPendingBtn") {
      triggerBtn.disabled = false;
      triggerBtn.classList.remove("loading");
      triggerBtn.innerHTML = ICONS.download;
    }
  }
}

function renderReviewGrid(job) {
  const grid = $("#reviewGrid");
  const allBtn = $("#downloadAllPendingBtn");
  if (!grid) return;

  const candidates = job.candidates || [];
  if ($("#tabReviewCount")) $("#tabReviewCount").textContent = String(candidates.length);
  grid.innerHTML = "";

  if (!candidates.length) {
    allBtn?.classList.add("hidden");
    grid.innerHTML = `<div class="empty-rows">Searching platforms for preview URLs.</div>`;
    return;
  }

  const actionableIds = candidates
    .filter((c) => c.status === "pending" || c.status === "failed")
    .map((c) => c.id);

  if (allBtn) {
    allBtn.classList.toggle("hidden", actionableIds.length === 0);
    allBtn.disabled = false;
    allBtn.innerHTML = `${ICONS.download}<span>Download all (${actionableIds.length})</span>`;
    allBtn.onclick = () => downloadCandidates(job.id, actionableIds, allBtn);
  }

  const pending = candidates.filter((c) => c.status === "pending").length;
  if ($("#reviewIntro")) {
    $("#reviewIntro").textContent =
      pending > 0
        ? `${pending} preview(s) ready. Pick individual images or download all pending.`
        : "All candidate previews have been processed.";
  }

  for (const c of candidates) {
    const card = document.createElement("div");
    const done = c.status === "downloaded";
    const failed = c.status === "failed";
    card.className = `review-card${done ? " downloaded" : ""}${failed ? " failed" : ""}`;
    const previewUrl = `/api/jobs/${job.id}/candidates/${c.id}/preview`;

    const actionHtml = done
      ? `<div class="review-saved-badge">${ICONS.check}<span>Saved</span></div>`
      : `<button type="button" class="review-dl-btn" title="${failed ? "Retry download" : "Download image"}" aria-label="${failed ? "Retry download" : "Download image"}">${failed ? ICONS.retry : ICONS.download}</button>`;

    card.innerHTML = `
      <img src="${previewUrl}" alt="" loading="lazy" referrerpolicy="no-referrer"
        onerror="this.style.display='none';this.nextElementSibling?.classList.add('visible')" />
      <div class="review-status${done || failed ? " visible" : ""}">
        ${done ? `${ICONS.check}<span>Saved</span>` : failed ? "Failed. Click retry" : "Preview unavailable"}
      </div>
      <span class="${platformPillClass(c.platform)}">${escapeHtml(platformLabel(c.platform))}</span>
      ${actionHtml}
    `;

    card.querySelector("img")?.addEventListener("click", () =>
      openLightbox({
        src: previewUrl,
        platform: c.platform,
        filename: c.url,
        fileUrl: c.url,
        isSnapshot: false,
      })
    );

    const dlBtn = card.querySelector(".review-dl-btn");
    if (dlBtn && !done) {
      dlBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        downloadCandidates(job.id, [c.id], dlBtn);
      });
    }

    grid.appendChild(card);
  }
}

function renderGallery(job) {
  const gallery = $("#gallery");
  if (!gallery) return;
  gallery.innerHTML = "";

  const successFiles = (job.files || []).filter((f) => f.status === "success");
  const failedFiles = (job.files || []).filter((f) => f.status === "failed");
  if ($("#tabGalleryCount")) $("#tabGalleryCount").textContent = String(successFiles.length);

  if (!successFiles.length && !failedFiles.length) {
    const waitLabel = job.snapshot_mode ? "snapshots" : "downloads";
    gallery.innerHTML = `<div class="empty-rows">Waiting for ${waitLabel}.</div>`;
    return;
  }

  for (const f of successFiles) {
    const isSnapshot = f.file_kind === "snapshot" || String(f.filename || "").startsWith("snapshot-");
    const platform =
      f.source_platform ||
      String(f.filename || "").match(/^snapshot-([a-z]+)-/)?.[1] ||
      (job.sources?.length === 1 ? job.sources[0] : null) ||
      "unknown";
    const fileUrl = `/api/files/${job.id}/${f.filename}`;
    const sizeNote = formatBytes(f.file_size);

    const item = document.createElement("button");
    item.type = "button";
    item.className = `gallery-item${isSnapshot ? " snapshot-card" : ""}`;
    item.innerHTML = `
      <img src="${fileUrl}" alt="${escapeHtml(f.filename)}" loading="lazy" />
      <div class="overlay">
        <span class="${platformPillClass(platform, isSnapshot ? "snapshot" : "")}">${escapeHtml(isSnapshot ? "Snapshot" : platformLabel(platform))}</span>
        <div class="overlay-meta mono tabular">${escapeHtml(f.filename)} (${escapeHtml(sizeNote)})</div>
      </div>
    `;
    item.addEventListener("click", () =>
      openLightbox({
        src: fileUrl,
        platform,
        filename: f.filename,
        fileUrl,
        isSnapshot,
      })
    );
    gallery.appendChild(item);
  }

  for (const f of failedFiles) {
    const item = document.createElement("div");
    item.className = "gallery-item failed-card";
    item.innerHTML = `
      ${ICONS.alert}
      <strong>Transfer failed</strong>
      <div style="font-size:0.7rem;margin-top:4px;">${escapeHtml(f.failure_reason || "Unknown error")}</div>
    `;
    gallery.appendChild(item);
  }
}

function renderFeedbackBanner(job) {
  const banner = $("#feedbackBanner");
  const titleEl = $("#feedbackTitle");
  const msgEl = $("#feedbackMessage");
  if (!banner || !titleEl || !msgEl) return;

  banner.classList.remove("hidden", "error", "success", "warning");

  if (job.failure_reason) {
    banner.classList.add(job.status === "cancelled" ? "warning" : "error");
    titleEl.textContent = job.status === "cancelled" ? "Task stopped" : "Attention required";
    msgEl.textContent = job.failure_reason;
    return;
  }

  if (job.status === "completed") {
    banner.classList.add("success");
    titleEl.textContent = "All transfers complete";
    msgEl.textContent = `${job.success_count ?? 0} file(s) saved locally in storage/downloads/${job.id}/`;
    return;
  }

  banner.classList.add("hidden");
}

function renderJob(job) {
  $("#workspaceSkeleton")?.classList.add("hidden");
  $("#welcomeView")?.classList.add("hidden");
  $("#jobView")?.classList.remove("hidden");

  if ($("#jobTitle")) $("#jobTitle").textContent = `"${job.query}"`;
  if ($("#jobStatusPill")) $("#jobStatusPill").innerHTML = statusPillHtml(job.status);

  const sourcesNote = job.auto_mode
    ? "Auto (5 engines)"
    : (job.sources || []).join(", ") || "bing, duckduckgo";
  const routeNote = job.proxy_mode ? "NodeMaven proxy" : "Local IP";
  const modeNote = job.snapshot_mode
    ? "Page snapshots"
    : job.review_mode
      ? "Review mode"
      : `${job.parallel_downloads || 1} parallel`;

  if ($("#jobMeta")) {
    $("#jobMeta").textContent = `${sourcesNote}, ${routeNote}, ${modeNote}, started ${formatTime(job.started_at || job.created_at)}`;
  }

  const hasReview = job.review_mode && (job.candidates?.length > 0);
  $("#reviewTab")?.classList.toggle("hidden", !hasReview);
  if (hasReview) renderReviewGrid(job);
  if (job.status === "awaiting_review" && hasReview) switchTab("review");

  const isActive = job.status === "running" || job.status === "pending";
  stopBtn?.classList.toggle("hidden", !isActive);
  if (stopBtn) {
    stopBtn.disabled = false;
    stopBtn.innerHTML = `${ICONS.stop}<span>Stop task</span>`;
  }

  if ($("#statRequested")) $("#statRequested").textContent = job.requested_count ?? 0;
  if ($("#statFound")) $("#statFound").textContent = job.found_count ?? 0;
  if ($("#statSuccess")) $("#statSuccess").textContent = job.success_count ?? 0;
  if ($("#statFailed")) $("#statFailed").textContent = job.failed_count ?? 0;

  updateProgressBar(job);
  renderFeedbackBanner(job);

  const logPanel = $("#logPanel");
  if (logPanel) {
    logPanel.innerHTML = "";
    for (const log of job.logs || []) appendLog(log);
    if ($("#tabLogsCount")) $("#tabLogsCount").textContent = String(logPanel.children.length);
  }

  renderFileRows(job);
  renderGallery(job);
}

/* ==========================================================================
   History View
   ========================================================================== */

function updateSidebarCounts(jobs) {
  const activeCount = jobs.filter((j) => j.status === "running" || j.status === "pending").length;
  const activeBadge = $("#navActiveBadge");
  if (activeBadge) {
    activeBadge.textContent = String(activeCount);
    activeBadge.classList.toggle("hidden", activeCount === 0);
  }
  if ($("#navHistoryBadge")) $("#navHistoryBadge").textContent = String(jobs.length);
}

function renderFullHistory() {
  const list = $("#historyList");
  if (!list) return;

  const totalSaved = allJobsCache.reduce((sum, j) => sum + (j.success_count || 0), 0);
  const totalFailed = allJobsCache.reduce((sum, j) => sum + (j.failed_count || 0), 0);
  const activeOrReview = allJobsCache.filter((j) =>
    ["running", "pending", "awaiting_review"].includes(j.status)
  ).length;

  if ($("#histStatTotal")) $("#histStatTotal").textContent = String(allJobsCache.length);
  if ($("#histStatSaved")) $("#histStatSaved").textContent = String(totalSaved);
  if ($("#histStatActive")) $("#histStatActive").textContent = String(activeOrReview);
  if ($("#histStatFailed")) $("#histStatFailed").textContent = String(totalFailed);

  const q = historySearchQuery.trim().toLowerCase();
  const filtered = allJobsCache.filter((j) => {
    if (historyStatusFilter === "failed") {
      if (!["failed", "cancelled", "partial"].includes(j.status)) return false;
    } else if (historyStatusFilter !== "all" && j.status !== historyStatusFilter) {
      return false;
    }
    if (q && !String(j.query || "").toLowerCase().includes(q)) return false;
    return true;
  });

  if (!filtered.length) {
    list.innerHTML = `<div class="empty-rows">No matching download sessions.</div>`;
    return;
  }

  list.innerHTML = "";
  for (const j of filtered) {
    const isActive = j.status === "running" || j.status === "pending";
    const pct =
      j.status === "completed"
        ? 100
        : Math.min(100, Math.round(((j.success_count || 0) / Math.max(1, j.requested_count || 1)) * 100));

    const row = document.createElement("div");
    row.className = "download-row clickable";
    row.innerHTML = `
      <div class="row-type-badge ${j.status === "completed" ? "completed" : j.status === "failed" ? "failed" : ""}">
        ${j.snapshot_mode ? ICONS.camera : ICONS.image}
      </div>
      <div class="row-main">
        <div class="row-header">
          <span class="row-filename">${escapeHtml(j.query)}</span>
          ${statusPillHtml(j.status)}
        </div>
        <div class="progress-track row-progress">
          <div class="progress-fill ${j.status === "completed" ? "completed" : j.status === "failed" ? "failed" : ""} ${isActive && !j.success_count ? "indeterminate" : ""}" style="width: ${pct}%"></div>
        </div>
        <div class="row-telemetry mono tabular">
          <span>${j.success_count ?? 0}/${j.requested_count ?? 0} ${j.snapshot_mode ? "snapshots" : "saved"}</span>
          <span>${j.proxy_mode ? "Proxy" : "Local"}</span>
          <span>${escapeHtml(formatTime(j.created_at))}</span>
        </div>
      </div>
      <div class="row-actions">
        ${
          isActive
            ? `<button type="button" class="btn-danger-sm hist-stop-btn">${ICONS.stop}<span>Stop</span></button>`
            : `<button type="button" class="btn-secondary-sm hist-open-btn">${ICONS.external}<span>View</span></button>`
        }
      </div>
    `;

    row.addEventListener("click", () => {
      switchView("workspace");
      selectJob(j.id);
    });

    row.querySelector(".hist-stop-btn")?.addEventListener("click", async (e) => {
      e.stopPropagation();
      await fetch(`/api/jobs/${j.id}/cancel`, { method: "POST" });
      showToast("Stop requested.", "info");
      loadHistory();
    });

    list.appendChild(row);
  }
}

$("#historySearch")?.addEventListener("input", (e) => {
  historySearchQuery = e.target.value;
  renderFullHistory();
});

$$("#historyFilterGroup .route-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    historyStatusFilter = btn.dataset.filter;
    $$("#historyFilterGroup .route-btn").forEach((b) =>
      b.classList.toggle("active", b === btn)
    );
    renderFullHistory();
  });
});

async function loadHistory() {
  try {
    const res = await fetch("/api/jobs");
    if (!res.ok) return;
    allJobsCache = await res.json();
    updateSidebarCounts(allJobsCache);
    renderFullHistory();
  } catch {
    /* ignore */
  }
}

/* ==========================================================================
   Job Selection & Live SSE Stream
   ========================================================================== */

async function selectJob(id) {
  activeJobId = id;
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }

  $("#welcomeView")?.classList.add("hidden");
  $("#jobView")?.classList.add("hidden");
  $("#workspaceSkeleton")?.classList.remove("hidden");

  try {
    const res = await fetch(`/api/jobs/${id}`);
    if (!res.ok) throw new Error("Job not found");
    const job = await res.json();
    renderJob(job);

    if (job.status === "running" || job.status === "pending") {
      connectStream(id);
    }
  } catch (err) {
    $("#workspaceSkeleton")?.classList.add("hidden");
    $("#welcomeView")?.classList.remove("hidden");
    showToast(err.message || "Failed to load session.", "error");
  }
}

function connectStream(id) {
  eventSource = new EventSource(`/api/jobs/${id}/stream`);

  eventSource.onmessage = (ev) => {
    const data = JSON.parse(ev.data);
    if (data.type === "log" && data.log) appendLog(data.log);
    if (data.type === "status" && data.status && $("#jobStatusPill")) {
      $("#jobStatusPill").innerHTML = statusPillHtml(data.status);
    }
    if (data.type === "progress") {
      if (data.found_count != null && $("#statFound")) {
        $("#statFound").textContent = data.found_count;
      }
      if (data.success_count != null) {
        if ($("#statSuccess")) $("#statSuccess").textContent = data.success_count;
        if ($("#statFailed")) $("#statFailed").textContent = data.failed_count;
        updateProgressBar({
          status: "running",
          requested_count: Number($("#statRequested")?.textContent || 1),
          success_count: data.success_count,
          failed_count: data.failed_count,
        });
      }
    }
    if (data.type === "file" || data.type === "candidates" || data.type === "candidate") {
      fetch(`/api/jobs/${id}`)
        .then((r) => r.json())
        .then(renderJob)
        .catch(() => {});
    }
    if (data.type === "done") {
      eventSource?.close();
      eventSource = null;
      selectJob(id);
      loadHistory();
      showToast(
        data.status === "completed"
          ? "Download session complete."
          : `Session ended (${STATUS_LABELS[data.status] || data.status}).`,
        data.status === "completed" ? "success" : "info"
      );
    }
  };
}

stopBtn?.addEventListener("click", async () => {
  if (!activeJobId) return;
  stopBtn.disabled = true;
  stopBtn.textContent = "Stopping...";
  try {
    const res = await fetch(`/api/jobs/${activeJobId}/cancel`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.reason || data.error || "Could not stop task", "error");
      stopBtn.disabled = false;
      stopBtn.innerHTML = `${ICONS.stop}<span>Stop task</span>`;
    } else {
      showToast("Stopping task cleanly.", "info");
    }
  } catch (err) {
    showToast(`Could not reach server: ${err.message}`, "error");
    stopBtn.disabled = false;
    stopBtn.innerHTML = `${ICONS.stop}<span>Stop task</span>`;
  }
});

$("#searchForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const query = $("#query").value.trim();
  const count = Number(countSlider.value);
  const autoMode = autoModeToggle.checked;
  const proxyMode = routeMode === "proxy";
  const snapshotMode = Boolean(snapshotModeToggle?.checked);
  const reviewMode = downloadMode === "review" && !snapshotMode;
  const parallelDownloads = Number(parallelSlider?.value ?? 3);
  const sources = getSelectedSources();

  if (!autoMode && !sources.length) {
    showToast("Select at least one platform, or turn on Auto all engines.", "error");
    return;
  }

  try {
    const res = await fetch("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query,
        count,
        autoMode,
        proxyMode,
        parallelDownloads,
        snapshotMode,
        reviewMode,
        sources,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      showToast(data.reason || data.error || "Failed to start task", "error");
      return;
    }

    activeJobId = data.id;
    switchView("workspace");
    switchTab(reviewMode ? "files" : "gallery");
    renderJob(data);
    connectStream(data.id);
    await loadHistory();
    showToast("Task queued.", "info");
  } catch (err) {
    showToast(`Could not reach server: ${err.message}`, "error");
  }
});

checkHealth();
loadHistory();
