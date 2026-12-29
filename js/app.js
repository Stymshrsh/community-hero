/* Community Hero: feed and report form, backed by Supabase JS v2. */
const STATUSES = ["Reported", "In Progress", "Resolved"];
const BUCKET = "report-photos";
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const CONFIG_ERROR = "Supabase isn’t set up. Check js/config.js and the Supabase script tag.";

const $ = (id) => document.getElementById(id);

/* ---------- Client identity ---------- */
// A persistent ID lets Supabase recognize this browser's previous support votes.
function getClientId() {
  const storageKey = "community_hero_client_id";

  const generateId = () => {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }

    return `client-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  };

  try {
    const savedId = window.localStorage.getItem(storageKey);
    if (savedId) return savedId;

    const newId = generateId();
    window.localStorage.setItem(storageKey, newId);
    return newId;
  } catch (err) {
    // Storage may be blocked by browser privacy settings, so keep the app usable.
    console.warn("Could not access localStorage for client ID:", err);
    return generateId();
  }
}

const clientId = getClientId();

/* ---------- Supabase client ---------- */
// A missing CDN script or bad config would otherwise crash this file and freeze the tabs.
const appConfig = window.APP_CONFIG || {};
const db =
  window.supabase &&
  /^https?:\/\//.test(appConfig.SUPABASE_URL || "") &&
  appConfig.SUPABASE_ANON_KEY
    ? window.supabase.createClient(
        appConfig.SUPABASE_URL,
        appConfig.SUPABASE_ANON_KEY
      )
    : null;

/* ---------- State ---------- */
let reportRows = [];
let loadState = "loading"; // "loading" | "ready" | "error"
let stateMessage = "";
let latestLoad = 0;
let activeCategory = "All";

// Keep support information in memory so re-rendered cards retain their state.
const supportedIds = new Set();

// These sets prevent duplicate requests even if another action causes a re-render.
const pendingSupportIds = new Set();
const pendingStatusIds = new Set();

/* ---------- Helpers ---------- */
// Escape user text before it goes into innerHTML, so typed markup can't run as script (XSS).
const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );

const cls = (value) =>
  escapeHtml(String(value ?? "").toLowerCase().replace(/\s+/g, "-"));

const note = (text) => `<p class="note">${escapeHtml(text)}</p>`;

let toastTimer;

function showToast(message, type = "success") {
  const toast = $("toast");
  toast.textContent = message;
  toast.className = type;
  toast.hidden = false;

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.hidden = true), 3000);
}

/* ---------- Rendering ---------- */
function renderKpis() {
  // Show a dash until data arrives, so a failed load doesn't look like "0 issues".
  const show = (id, n) =>
    ($(id).textContent = loadState === "ready" ? n : "–");

  const count = (status) =>
    reportRows.filter((r) => r.status === status).length;

  show("kpi-total", reportRows.length);
  show("kpi-reported", count("Reported"));
  show("kpi-progress", count("In Progress"));
  show("kpi-resolved", count("Resolved"));
}

function filteredReports() {
  const query = $("search-input").value.trim().toLowerCase();
  const status = $("filter-status").value;

  return reportRows.filter(
    (r) =>
      (status === "All" || r.status === status) &&
      (activeCategory === "All" || r.category === activeCategory) &&
      `${r.title} ${r.description} ${r.location}`
        .toLowerCase()
        .includes(query)
  );
}

const cardHtml = (r) => {
  const reportId = String(r.id);
  const count = Number(r.upvotes) || 0;
  const isSupported = supportedIds.has(reportId);
  const isPending = pendingSupportIds.has(reportId);

  const buttonLabel = isSupported
    ? `Supported (${count})`
    : isPending
      ? "Adding support..."
      : `I noticed this too (${count})`;

  return `
    <article class="card report">
      <div class="photo">
        ${
          r.photo_url
            ? `<img src="${escapeHtml(r.photo_url)}" alt="${escapeHtml(r.title)}">`
            : "<span>No photo</span>"
        }
      </div>

      <div class="body">
        <div class="badges">
          <span class="badge cat">${escapeHtml(r.category)}</span>
          <span class="badge sev-${cls(r.severity)}">${escapeHtml(r.severity)} severity</span>
          <span class="badge st-${cls(r.status)}">${escapeHtml(r.status)}</span>
        </div>

        <h3>${escapeHtml(r.title)}</h3>
        <p>${escapeHtml(r.description)}</p>
        <p>📍 ${escapeHtml(r.location)}</p>

        <button
          type="button"
          class="btn upvote${isSupported ? " is-supported" : ""}"
          data-report-id="${escapeHtml(reportId)}"
          aria-pressed="${isSupported ? "true" : "false"}"
          ${isSupported || isPending ? "disabled" : ""}
        >
          ${escapeHtml(buttonLabel)}
        </button>
      </div>
    </article>
  `;
};

const adminRowHtml = (r) => {
  const reportId = String(r.id);
  const isPending = pendingStatusIds.has(reportId);
  const count = Number(r.upvotes) || 0;

  return `
    <div class="admin-row">
      <div>
        <strong>${escapeHtml(r.title)}</strong>
        <small>${escapeHtml(r.location)}</small>
      </div>

      <span class="badge cat">${escapeHtml(r.category)}</span>

      <small>${escapeHtml(count)} upvotes</small>

      <select
        data-report-id="${escapeHtml(reportId)}"
        data-prev-status="${escapeHtml(r.status)}"
        title="Update report status"
        aria-label="Status of ${escapeHtml(r.title)}"
        ${isPending ? "disabled" : ""}
      >
        ${STATUSES.map(
          (s) =>
            `<option value="${escapeHtml(s)}"${
              s === r.status ? " selected" : ""
            }>${escapeHtml(s)}</option>`
        ).join("")}
      </select>
    </div>
  `;
};

function renderFeed() {
  const grid = $("reports-grid");

  if (loadState !== "ready") {
    grid.innerHTML = note(stateMessage);
  } else if (!reportRows.length) {
    grid.innerHTML = note(
      "No reports yet. Use Report Issue to add the first one."
    );
  } else {
    grid.innerHTML =
      filteredReports().map(cardHtml).join("") ||
      note("No reports match your filters.");
  }
}

function renderAdmin() {
  $("admin-list").innerHTML =
    loadState !== "ready"
      ? note(stateMessage)
      : reportRows.map(adminRowHtml).join("") || note("No reports yet.");
}

function setLoadState(state, message = "") {
  loadState = state;
  stateMessage = message;
  renderKpis();
  renderFeed();
  renderAdmin();
}

/* ---------- Load reports and previous support votes ---------- */
async function loadReports() {
  if (!db) {
    setLoadState("error", CONFIG_ERROR);
    showToast(CONFIG_ERROR, "error");
    return;
  }

  // Numbering requests stops a slow, older response from overwriting a newer one.
  const requestId = ++latestLoad;
  setLoadState("loading", "Loading reports…");

  try {
    // Fetch reports and this browser's previous support votes together.
    const [reportsResult, supportsResult] = await Promise.all([
      db
        .from("reports")
        .select("*, report_supports(count)")
        .order("created_at", { ascending: false }),

      db
        .from("report_supports")
        .select("report_id")
        .eq("client_id", clientId),
    ]);

    // Supabase returns query failures in `error` instead of throwing.
    if (reportsResult.error) throw reportsResult.error;
    if (supportsResult.error) throw supportsResult.error;

    if (requestId !== latestLoad) return;

    reportRows = (reportsResult.data || []).map((row) => ({
      ...row,
      upvotes: row.report_supports?.[0]?.count ?? 0,
    }));

    // String IDs keep Set lookups consistent with IDs read from HTML attributes.
    supportedIds.clear();

    (supportsResult.data || []).forEach((row) => {
      supportedIds.add(String(row.report_id));
    });

    setLoadState("ready");
  } catch (err) {
    if (requestId !== latestLoad) return;

    console.error("loadReports failed:", err);
    reportRows = [];
    supportedIds.clear();

    setLoadState(
      "error",
      "Couldn’t load reports. Check your connection and refresh the page."
    );

    showToast("Couldn’t load reports.", "error");
  }
}

/* ---------- Persistent upvoting ---------- */
async function addSupport(reportId) {
  const id = String(reportId || "");

  // These guards prevent repeat votes and overlapping requests for the same report.
  if (!id || supportedIds.has(id) || pendingSupportIds.has(id)) return;

  if (!db) {
    showToast(CONFIG_ERROR, "error");
    return;
  }

  const report = reportRows.find((r) => String(r.id) === id);

  // Ignore stale buttons that no longer correspond to a loaded report.
  if (!report) return;

  pendingSupportIds.add(id);

  let refreshFeed = false;

  try {
    const { error } = await db
      .from("report_supports")
      .insert({
        report_id: report.id,
        client_id: clientId,
      });

    if (error?.code === "23505") {
      // A unique-constraint response means the vote already exists; don't count it again.
      supportedIds.add(id);
      refreshFeed = true;
      showToast("You've already supported this report.", "info");
      return;
    }

    if (error) throw error;

    supportedIds.add(id);
    report.upvotes = (Number(report.upvotes) || 0) + 1;

    refreshFeed = true;

    // Admin displays the same upvote count, so update it as well.
    renderAdmin();

    showToast("Thanks — support recorded!");
  } catch (err) {
    console.error("Upvote failed:", err);
    refreshFeed = true;
    showToast("Could not record support. Please try again.", "error");
  } finally {
    pendingSupportIds.delete(id);

    // Re-rendering restores the correct button state after success or failure.
    if (refreshFeed) renderFeed();
  }
}

/* ---------- Live Admin status updates ---------- */
async function updateReportStatus(select) {
  const reportId = String(select.dataset.reportId || "");
  const prevStatus = select.dataset.prevStatus;
  const newStatus = select.value;

  if (!reportId) return;

  // Avoid unnecessary database calls when the selected status has not changed.
  if (newStatus === prevStatus) return;

  // Reject unexpected values and restore the last known valid status.
  if (!STATUSES.includes(prevStatus) || !STATUSES.includes(newStatus)) {
    select.value = prevStatus || "Reported";
    return;
  }

  // A second change for the same report must not race the request already in progress.
  if (pendingStatusIds.has(reportId)) {
    select.value = prevStatus;
    return;
  }

  if (!db) {
    select.value = prevStatus;
    showToast(CONFIG_ERROR, "error");
    return;
  }

  pendingStatusIds.add(reportId);
  select.disabled = true;

  try {
    const { data, error } = await db
      .from("reports")
      .update({ status: newStatus })
      .eq("id", reportId)
      .select("id, status")
      .single();

    // .select().single() also detects updates that affect zero rows under RLS.
    if (error || !data) {
      console.error("Status update failed:", error || "No updated row returned.");
      select.value = prevStatus;
      showToast("Could not update status. Please try again.", "error");
      return;
    }

    const savedStatus = data.status || newStatus;

    // Keep the DOM's previous value and the local report data in sync.
    select.dataset.prevStatus = savedStatus;

    const report = reportRows.find((r) => String(r.id) === reportId);
    if (report) report.status = savedStatus;

    showToast(`Status updated to "${newStatus}"`);
  } catch (err) {
    console.error("Status update failed:", err);
    select.value = prevStatus;
    showToast("Could not update status. Please try again.", "error");
  } finally {
    pendingStatusIds.delete(reportId);

    // Re-render after clearing the pending flag, so even replaced selects become enabled.
    renderKpis();
    renderFeed();
    renderAdmin();
  }
}

/* ---------- Tabs ---------- */
const tabs = document.querySelectorAll(".tab");

tabs.forEach((tab) =>
  tab.addEventListener("click", () => {
    tabs.forEach((t) => {
      const active = t === tab;

      t.classList.toggle("active", active);

      if (active) t.setAttribute("aria-current", "page");
      else t.removeAttribute("aria-current");

      $(t.dataset.view).hidden = !active;
    });

    window.scrollTo(0, 0);
  })
);

/* ---------- Filters ---------- */
$("search-input").addEventListener("input", renderFeed);
$("filter-status").addEventListener("change", renderFeed);

const pills = document.querySelectorAll(".pill");

pills.forEach((pill) =>
  pill.addEventListener("click", () => {
    activeCategory = pill.dataset.category;

    pills.forEach((p) => p.classList.toggle("active", p === pill));

    renderFeed();
  })
);

/* ---------- Delegated upvote handler ---------- */
// One listener on the container continues working when Feed cards are re-rendered.
$("reports-grid").addEventListener("click", (event) => {
  const button = event.target.closest?.(".upvote[data-report-id]");

  if (!button || !event.currentTarget.contains(button)) return;

  addSupport(button.dataset.reportId);
});

/* ---------- Delegated Admin status handler ---------- */
// One listener handles every Admin select, including selects created by later re-renders.
$("admin-list").addEventListener("change", (event) => {
  const select = event.target.closest?.("select[data-report-id]");

  if (!select || !event.currentTarget.contains(select)) return;

  updateReportStatus(select);
});

/* ---------- AI category suggestion ---------- */
let categoryPickedByUser = false;

const VALID_AI_CATEGORIES = [
  "Roads",
  "Water",
  "Waste",
  "Streetlights",
  "Other",
];

const setAiStatus = (text) => {
  $("ai-status").textContent = text;
};

// User override always wins.
$("input-category").addEventListener("change", (event) => {
  categoryPickedByUser = true;
  setAiStatus(`Using your selected category: ${event.target.value}`);
});

// Clear status after successful form reset.
$("report-form").addEventListener("reset", () => {
  categoryPickedByUser = false;
  setAiStatus("");
});

$("btn-ai-suggest").addEventListener("click", async (event) => {
  // Prevent accidental form submission if button type isn't set.
  event.preventDefault();

  const description = $("input-description").value.trim();

  if (description.length < 5) {
    setAiStatus(
      "Add a short description first, e.g. 'Broken streetlight near Central Library'."
    );
    $("input-description").focus();
    return;
  }

  const button = $("btn-ai-suggest");
  const originalLabel = button.textContent;

  button.disabled = true;
  button.textContent = "Analyzing...";
  setAiStatus("Asking AI...");
  categoryPickedByUser = false;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch("/api/suggest-category", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ description }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();

    if (!VALID_AI_CATEGORIES.includes(data.category)) {
      throw new Error("Invalid category returned by API");
    }

    // Don't overwrite if user changed it while AI was thinking.
    if (!categoryPickedByUser) {
      $("input-category").value = data.category;
      setAiStatus(
        `AI suggested: ${data.category} — you can keep or change it.`
      );
    }
  } catch (err) {
    console.warn("AI suggestion failed:", err);

    if (!categoryPickedByUser) {
      setAiStatus(
        "AI unavailable right now — please select a category manually."
      );
      $("input-category").focus();
    }
  } finally {
    clearTimeout(timeoutId);
    button.disabled = false;
    button.textContent = originalLabel;
  }
});

/* ---------- Photo validation and preview ---------- */
function photoProblem(file) {
  if (!file.type.startsWith("image/")) return "Choose an image file.";
  if (file.size > MAX_PHOTO_BYTES) return "Photo must be 5 MB or smaller.";
  return "";
}

let previewUrl = null;

function clearPreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  $("photo-preview").hidden = true;
  $("photo-preview").removeAttribute("src");
}

$("input-photo").addEventListener("change", (event) => {
  clearPreview();

  const file = event.target.files[0];
  if (!file) return;

  const problem = photoProblem(file);

  if (problem) {
    event.target.value = "";
    showToast(problem, "error");
    return;
  }

  previewUrl = URL.createObjectURL(file);
  $("photo-preview").src = previewUrl;
  $("photo-preview").hidden = false;
});

/* ---------- Storage ---------- */
async function uploadPhoto(file) {
  const rawExt = file.name.includes(".")
    ? file.name.split(".").pop()
    : file.type.split("/")[1];

  const ext =
    rawExt.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";

  // randomUUID exists only on HTTPS/localhost, so keep a fallback for LAN testing.
  const unique = window.crypto?.randomUUID
    ? window.crypto.randomUUID()
    : Math.random().toString(36).slice(2, 12);

  const filePath = `${Date.now()}-${unique}.${ext}`;

  const { error } = await db.storage
    .from(BUCKET)
    .upload(filePath, file, {
      cacheControl: "3600",
      upsert: false,
    });

  if (error) throw error;

  const { data } = db.storage.from(BUCKET).getPublicUrl(filePath);

  return {
    filePath,
    publicUrl: data.publicUrl,
  };
}

// Best effort: a failed cleanup must not hide the original insert error.
async function removeOrphan(filePath) {
  try {
    const { data, error } = await db.storage
      .from(BUCKET)
      .remove([filePath]);

    // A blocked delete can return no error and an empty list, so check both.
    if (error || !data?.length) {
      console.warn("Orphan photo not removed:", filePath, error);
    }
  } catch (err) {
    console.warn("Orphan photo not removed:", filePath, err);
  }
}

/* ---------- Submit ---------- */
$("report-form").addEventListener("submit", async (event) => {
  event.preventDefault();

  const button = $("btn-submit");

  if (button.disabled) return;
  if (!db) return showToast(CONFIG_ERROR, "error");

  const report = {
    title: $("input-title").value.trim(),
    description: $("input-description").value.trim(),
    location: $("input-location").value.trim(),
    category: $("input-category").value,
    severity: $("input-severity").value,
    photo_url: null,
  };

  // HTML `required` accepts a field full of spaces, so check the trimmed values.
  if (!report.title || !report.description || !report.location) {
    return showToast(
      "Fill in the title, description and location.",
      "error"
    );
  }

  const file = $("input-photo").files[0];
  const problem = file ? photoProblem(file) : "";

  if (problem) return showToast(problem, "error");

  // Lock the button before the first await to prevent double submissions.
  const label = button.textContent;

  button.disabled = true;
  button.textContent = file ? "Uploading..." : "Saving...";

  let filePath = null;

  try {
    if (file) {
      const photo = await uploadPhoto(file);

      filePath = photo.filePath;
      report.photo_url = photo.publicUrl;

      button.textContent = "Saving...";
    }

    const { error } = await db.from("reports").insert(report);

    if (error) throw error;

    // The row now uses the photo, so it must never be cleaned up.
    filePath = null;

    $("report-form").reset();
    clearPreview();

    showToast("Report submitted.");

    $("tab-feed").click();

    loadReports();
  } catch (err) {
    console.error("Submit failed:", err);

    if (filePath) await removeOrphan(filePath);

    showToast("Couldn’t submit the report. Please try again.", "error");
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
});

/* ---------- Initial load ---------- */
loadReports();