/* Community Hero: feed and report form, backed by Supabase JS v2. */
const STATUSES = ["Reported", "In Progress", "Resolved"];
const BUCKET = "report-photos";
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const CONFIG_ERROR = "Supabase isn’t set up. Check js/config.js and the Supabase script tag.";

const $ = (id) => document.getElementById(id);

/* ---------- Supabase client ---------- */
// Guard: a missing CDN script or bad config would otherwise crash this file and freeze the tabs.
const appConfig = window.APP_CONFIG || {};
const db =
  window.supabase && /^https?:\/\//.test(appConfig.SUPABASE_URL || "") && appConfig.SUPABASE_ANON_KEY
    ? window.supabase.createClient(appConfig.SUPABASE_URL, appConfig.SUPABASE_ANON_KEY)
    : null;

/* ---------- State ---------- */
let reportRows = [];
let loadState = "loading"; // "loading" | "ready" | "error"
let stateMessage = "";
let latestLoad = 0;
let activeCategory = "All";

/* ---------- Helpers ---------- */
// Escape user text before it goes into innerHTML, so typed markup can't run as script (XSS).
const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const cls = (value) => escapeHtml(String(value ?? "").toLowerCase().replace(/\s+/g, "-"));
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
  const show = (id, n) => ($(id).textContent = loadState === "ready" ? n : "–");
  const count = (status) => reportRows.filter((r) => r.status === status).length;
  show("kpi-total", reportRows.length);
  show("kpi-reported", count("Reported"));
  show("kpi-progress", count("In Progress"));
  show("kpi-resolved", count("Resolved"));
}

function filteredReports() {
  const query = $("search-input").value.trim().toLowerCase();
  const status = $("filter-status").value;
  return reportRows.filter((r) =>
    (status === "All" || r.status === status) &&
    (activeCategory === "All" || r.category === activeCategory) &&
    `${r.title} ${r.description} ${r.location}`.toLowerCase().includes(query));
}

const cardHtml = (r) => `
  <article class="card report">
    <div class="photo">${r.photo_url ? `<img src="${escapeHtml(r.photo_url)}" alt="${escapeHtml(r.title)}">` : "<span>No photo</span>"}</div>
    <div class="body">
      <div class="badges">
        <span class="badge cat">${escapeHtml(r.category)}</span>
        <span class="badge sev-${cls(r.severity)}">${escapeHtml(r.severity)} severity</span>
        <span class="badge st-${cls(r.status)}">${escapeHtml(r.status)}</span>
      </div>
      <h3>${escapeHtml(r.title)}</h3>
      <p>${escapeHtml(r.description)}</p>
      <p>📍 ${escapeHtml(r.location)}</p>
      <button type="button" class="btn upvote" data-id="${escapeHtml(r.id)}">I noticed this too <b>${escapeHtml(r.upvotes)}</b></button>
    </div>
  </article>`;

const adminRowHtml = (r) => `
  <div class="admin-row">
    <div><strong>${escapeHtml(r.title)}</strong><small>${escapeHtml(r.location)}</small></div>
    <span class="badge cat">${escapeHtml(r.category)}</span>
    <small>${escapeHtml(r.upvotes)} upvotes · 🔒 Day 4</small>
    <select data-id="${escapeHtml(r.id)}" data-current="${escapeHtml(r.status)}" title="Status updates unlock on Day 4" aria-label="Status of ${escapeHtml(r.title)}">
      ${STATUSES.map((s) => `<option${s === r.status ? " selected" : ""}>${s}</option>`).join("")}
    </select>
  </div>`;

function renderFeed() {
  const grid = $("reports-grid");
  if (loadState !== "ready") grid.innerHTML = note(stateMessage);
  else if (!reportRows.length) grid.innerHTML = note("No reports yet. Use Report Issue to add the first one.");
  else grid.innerHTML = filteredReports().map(cardHtml).join("") || note("No reports match your filters.");
}

function renderAdmin() {
  $("admin-list").innerHTML =
    loadState !== "ready" ? note(stateMessage) : reportRows.map(adminRowHtml).join("") || note("No reports yet.");
}

function setLoadState(state, message = "") {
  loadState = state;
  stateMessage = message;
  renderKpis();
  renderFeed();
  renderAdmin();
}

/* ---------- Load reports ---------- */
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
    const { data, error } = await db
      .from("reports")
      .select("*, report_supports(count)")
      .order("created_at", { ascending: false });
    // Supabase returns query failures in `error` instead of throwing, so rethrow into one catch.
    if (error) throw error;
    if (requestId !== latestLoad) return;
    reportRows = data.map((row) => ({ ...row, upvotes: row.report_supports?.[0]?.count ?? 0 }));
    setLoadState("ready");
  } catch (err) {
    if (requestId !== latestLoad) return;
    console.error("loadReports failed:", err); // real reason, for debugging
    reportRows = [];
    setLoadState("error", "Couldn’t load reports. Check your connection and refresh the page.");
    showToast("Couldn’t load reports.", "error");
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
  }));

/* ---------- Filters ---------- */
$("search-input").addEventListener("input", renderFeed);
$("filter-status").addEventListener("change", renderFeed);
const pills = document.querySelectorAll(".pill");
pills.forEach((pill) =>
  pill.addEventListener("click", () => {
    activeCategory = pill.dataset.category;
    pills.forEach((p) => p.classList.toggle("active", p === pill));
    renderFeed();
  }));

/* ---------- Placeholders for Day 3 and Day 4 ---------- */
// Listeners sit on the containers, so they keep working after every re-render.
$("reports-grid").addEventListener("click", (event) => {
  if (event.target.closest(".upvote")) showToast("Upvoting unlocks on Day 4");
});
$("admin-list").addEventListener("change", (event) => {
  const select = event.target.closest("select");
  if (!select) return;
  select.value = select.dataset.current; // snap back: nothing was saved
  showToast("Status updates unlock on Day 4");
});

/* ---------- AI category suggestion ---------- */
let categoryPickedByUser = false;
const VALID_AI_CATEGORIES = [
  "Roads",
  "Water",
  "Waste",
  "Streetlights",
  "Other"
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
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ description }),
      signal: controller.signal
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
  if (previewUrl) URL.revokeObjectURL(previewUrl); // free the memory held by the old preview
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
  const rawExt = file.name.includes(".") ? file.name.split(".").pop() : file.type.split("/")[1];
  const ext = rawExt.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  // randomUUID exists only on HTTPS/localhost, so keep a fallback for testing over a LAN IP.
  const unique = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2, 12);
  const filePath = `${Date.now()}-${unique}.${ext}`;

  const { error } = await db.storage.from(BUCKET).upload(filePath, file, { cacheControl: "3600", upsert: false });
  if (error) throw error;
  const { data } = db.storage.from(BUCKET).getPublicUrl(filePath);
  return { filePath, publicUrl: data.publicUrl };
}

// Best effort: a failed cleanup must not hide the original insert error.
async function removeOrphan(filePath) {
  try {
    const { data, error } = await db.storage.from(BUCKET).remove([filePath]);
    // A blocked delete can return no error and an empty list, so check both.
    if (error || !data?.length) console.warn("Orphan photo not removed:", filePath, error);
  } catch (err) {
    console.warn("Orphan photo not removed:", filePath, err);
  }
}

/* ---------- Submit ---------- */
$("report-form").addEventListener("submit", async (event) => {
  event.preventDefault(); // we save with JS, so stop the page reload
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
    return showToast("Fill in the title, description and location.", "error");
  }
  const file = $("input-photo").files[0];
  const problem = file ? photoProblem(file) : "";
  if (problem) return showToast(problem, "error");

  // Lock the button before the first await so a slow network can't cause a double submit.
  const label = button.textContent;
  button.disabled = true;
  button.textContent = file ? "Uploading..." : "Saving...";
  let filePath = null; // set only after an upload succeeds

  try {
    if (file) {
      const photo = await uploadPhoto(file);
      filePath = photo.filePath;
      report.photo_url = photo.publicUrl;
      button.textContent = "Saving...";
    }
    const { error } = await db.from("reports").insert(report);
    if (error) throw error;
    filePath = null; // the row now uses the photo, so it must never be cleaned up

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
    // Runs on success and failure, so the button can't stay stuck.
    button.disabled = false;
    button.textContent = label;
  }
});

loadReports();