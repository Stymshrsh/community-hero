// Mock data. Use the same field names for your Supabase "reports" table.
const reports = [
  { id: 1, title: "Deep pothole at the gate", description: "Two-wheelers are swerving into oncoming traffic to avoid it.", location: "Hyderabad Gate, BHU", category: "Roads", severity: "High", status: "Reported", upvotes: 24, photo_url: null },
  { id: 2, title: "Water pipe leaking", description: "Clean water has been flowing onto the path for two days.", location: "Limbdi Corner, IIT (BHU)", category: "Water", severity: "Medium", status: "In Progress", upvotes: 17, photo_url: null },
  { id: 3, title: "Overflowing garbage bins", description: "Bins are full and waste is spreading onto the footpath.", location: "Lanka Market, Varanasi", category: "Waste", severity: "Medium", status: "Reported", upvotes: 31, photo_url: null },
  { id: 4, title: "Streetlight not working", description: "The stretch stays completely dark after 7 pm.", location: "Vishwakarma Hostel road", category: "Streetlights", severity: "Low", status: "Resolved", upvotes: 9, photo_url: null },
];
const STATUSES = ["Reported", "In Progress", "Resolved"];

const $ = (id) => document.getElementById(id);

// Escape user-entered text before it goes into innerHTML.
const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const cls = (value) => esc(String(value).toLowerCase().replace(/\s+/g, "-"));

/* ---------- Rendering ---------- */
function renderKpis(list) {
  const count = (status) => list.filter((r) => r.status === status).length;
  $("kpi-total").textContent = list.length;
  $("kpi-reported").textContent = count("Reported");
  $("kpi-progress").textContent = count("In Progress");
  $("kpi-resolved").textContent = count("Resolved");
}

function renderFeed(list) {
  $("reports-grid").innerHTML = list.map((r) => `
    <article class="card report">
      <div class="photo">${r.photo_url ? `<img src="${esc(r.photo_url)}" alt="${esc(r.title)}">` : "<span>No photo</span>"}</div>
      <div class="body">
        <div class="badges">
          <span class="badge cat">${esc(r.category)}</span>
          <span class="badge sev-${cls(r.severity)}">${esc(r.severity)} severity</span>
          <span class="badge st-${cls(r.status)}">${esc(r.status)}</span>
        </div>
        <h3>${esc(r.title)}</h3>
        <p>${esc(r.description)}</p>
        <p>📍 ${esc(r.location)}</p>
        <button type="button" class="btn upvote" data-id="${esc(r.id)}">I noticed this too <b>${esc(r.upvotes)}</b></button>
      </div>
    </article>`).join("") || '<p class="note">No reports to show.</p>';
}

function renderAdmin(list) {
  $("admin-list").innerHTML = list.map((r) => `
    <div class="admin-row">
      <div><strong>${esc(r.title)}</strong><small>${esc(r.location)}</small></div>
      <span class="badge cat">${esc(r.category)}</span>
      <small>${esc(r.upvotes)} upvotes</small>
      <select data-id="${esc(r.id)}" aria-label="Status of ${esc(r.title)}">
        ${STATUSES.map((s) => `<option${s === r.status ? " selected" : ""}>${s}</option>`).join("")}
      </select>
    </div>`).join("");
}

function renderAll() {
  renderKpis(reports);
  renderFeed(reports);
  renderAdmin(reports);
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

/* ---------- Toast (type: "success" or "error") ---------- */
let toastTimer;
function showToast(message, type = "success") {
  const toast = $("toast");
  toast.textContent = message;
  toast.className = type;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.hidden = true), 3000);
}

/* ---------- Photo preview ---------- */
let previewUrl;
$("input-photo").addEventListener("change", (event) => {
  const file = event.target.files[0];
  const preview = $("photo-preview");
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  preview.hidden = true;
  preview.removeAttribute("src");
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    event.target.value = "";
    showToast("Choose an image file.", "error");
    return;
  }
  previewUrl = URL.createObjectURL(file);
  preview.src = previewUrl;
  preview.hidden = false;
});

// Stops the page reloading until the backend is connected.
$("report-form").addEventListener("submit", (event) => {
  event.preventDefault();
  showToast("Submitting isn’t connected yet.", "error");
});

renderAll();