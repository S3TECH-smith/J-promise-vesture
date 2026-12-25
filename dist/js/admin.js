"use strict";
/* J Promise Vesture — admin dashboard */
const $ = (id) => document.getElementById(id);
const MAX_MEDIA = 6;
const MAX_FILE_BYTES = 4.5 * 1024 * 1024;

let products = [];
let settings = {};
let currentMedia = []; // [{id,type,contentType}] already uploaded / existing
let pendingFiles = []; // File objects chosen but not yet uploaded

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function formatPrice(price) {
  const symbol = settings.currency || "₦";
  const n = Number(price) || 0;
  return symbol + n.toLocaleString("en-NG", { maximumFractionDigits: 2 });
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { "x-jpv-admin": "1", ...(options.headers || {}) },
    ...options,
  });
  let data = {};
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) throw new Error(data.error || `Request failed (HTTP ${res.status})`);
  return data;
}

function setMsg(id, text, isError) {
  const el = $(id);
  el.textContent = text || "";
  el.classList.toggle("error", Boolean(isError));
}

/* ---------- Auth ---------- */
async function checkSession() {
  try {
    const data = await api("/api/auth/session");
    if (data.authenticated) { showDashboard(); await loadAll(); return; }
  } catch { /* not logged in */ }
  $("login-panel").hidden = false;
  $("dashboard").hidden = true;
  $("logout-btn").hidden = true;
}

function showDashboard() {
  $("login-panel").hidden = true;
  $("dashboard").hidden = false;
  $("logout-btn").hidden = false;
}

async function loadAll() {
  const data = await api("/api/bootstrap");
  products = data.products || [];
  settings = data.settings || {};
  renderProducts();
  fillSettings();
}

/* ---------- Products list ---------- */
function thumbTag(media) {
  if (!media) return "JPV";
  const url = `/api/media/${encodeURIComponent(media.id)}`;
  return media.type === "video"
    ? `<video src="${esc(url)}" muted playsinline preload="metadata"></video>`
    : `<img src="${esc(url)}" alt="">`;
}

function renderProducts() {
  $("product-count").textContent = String(products.length);
  const wrap = $("admin-products");
  if (!products.length) {
    wrap.innerHTML = `<p class="muted">No pieces yet. Add your first cloth, shoe or accessory above — it will appear in the gallery immediately.</p>`;
    return;
  }
  wrap.innerHTML = products.map((p) => `
    <div class="admin-row">
      <div class="thumb">${thumbTag((p.media || [])[0])}</div>
      <div class="meta">
        <strong>${esc(p.name)}</strong>
        <span>${esc(p.category)} · ${esc(formatPrice(p.price))}${p.featured ? " · Featured" : ""}${p.stock !== null && p.stock !== undefined ? ` · Stock: ${esc(p.stock)}` : ""} · ${(p.media || []).length} photo/video</span>
      </div>
      <div class="actions">
        <button type="button" class="btn btn-ghost btn-small" data-edit="${esc(p.id)}">Edit</button>
        <button type="button" class="btn btn-danger btn-small" data-delete="${esc(p.id)}">Delete</button>
      </div>
    </div>`).join("");

  wrap.querySelectorAll("[data-edit]").forEach((b) =>
    b.addEventListener("click", () => startEdit(b.getAttribute("data-edit"))));
  wrap.querySelectorAll("[data-delete]").forEach((b) =>
    b.addEventListener("click", () => deleteProduct(b.getAttribute("data-delete"))));
}

function startEdit(id) {
  const p = products.find((x) => x.id === id);
  if (!p) return;
  $("p-id").value = p.id;
  $("p-name").value = p.name;
  $("p-price").value = p.price;
  $("p-category").value = p.category;
  $("p-sizes").value = (p.sizes || []).join(", ");
  $("p-stock").value = p.stock ?? "";
  $("p-featured").checked = Boolean(p.featured);
  $("p-description").value = p.description || "";
  currentMedia = [...(p.media || [])];
  pendingFiles = [];
  $("p-files").value = "";
  $("product-form-title").textContent = `Edit: ${p.name}`;
  $("save-btn").textContent = "Save changes";
  renderMediaPreview();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function deleteProduct(id) {
  const p = products.find((x) => x.id === id);
  if (!window.confirm(`Delete "${p ? p.name : "this piece"}"? This cannot be undone.`)) return;
  try {
    await api(`/api/admin/products/${encodeURIComponent(id)}`, { method: "DELETE" });
    if ($("p-id").value === id) resetForm();
    await loadAll();
  } catch (err) {
    window.alert(err.message);
  }
}

function resetForm() {
  $("product-form").reset();
  $("p-id").value = "";
  currentMedia = [];
  pendingFiles = [];
  $("product-form-title").textContent = "Add a piece";
  $("save-btn").textContent = "Save piece";
  renderMediaPreview();
  setMsg("product-msg", "");
}

/* ---------- Media preview ---------- */
function renderMediaPreview() {
  const wrap = $("media-preview");
  const existing = currentMedia.map((m, i) => `
    <div class="media-item">
      ${thumbTag(m)}
      ${i === 0 ? `<span class="cover-tag">Cover</span>` : ""}
      <button type="button" data-remove-media="${i}" aria-label="Remove media">&times;</button>
    </div>`);
  const pending = pendingFiles.map((f, i) => {
    const url = URL.createObjectURL(f);
    const tag = f.type.startsWith("video/")
      ? `<video src="${url}" muted playsinline preload="metadata"></video>`
      : `<img src="${url}" alt="">`;
    const isCover = currentMedia.length === 0 && i === 0;
    return `
    <div class="media-item">
      ${tag}
      ${isCover ? `<span class="cover-tag">Cover</span>` : ""}
      <button type="button" data-remove-file="${i}" aria-label="Remove file">&times;</button>
    </div>`;
  });
  wrap.innerHTML = [...existing, ...pending].join("");
  wrap.querySelectorAll("[data-remove-media]").forEach((b) =>
    b.addEventListener("click", () => {
      currentMedia.splice(Number(b.getAttribute("data-remove-media")), 1);
      renderMediaPreview();
    }));
  wrap.querySelectorAll("[data-remove-file]").forEach((b) =>
    b.addEventListener("click", () => {
      pendingFiles.splice(Number(b.getAttribute("data-remove-file")), 1);
      renderMediaPreview();
    }));
}

function onFilesChosen(e) {
  const chosen = [...e.target.files];
  for (const file of chosen) {
    if (currentMedia.length + pendingFiles.length >= MAX_MEDIA) {
      setMsg("product-msg", `You can add up to ${MAX_MEDIA} photos/videos per piece.`, true);
      break;
    }
    if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
      setMsg("product-msg", `"${file.name}" is not an image or video and was skipped.`, true);
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      setMsg("product-msg", `"${file.name}" is larger than 4.5 MB and was skipped. Please compress it or use a shorter video.`, true);
      continue;
    }
    pendingFiles.push(file);
  }
  e.target.value = "";
  renderMediaPreview();
}

async function uploadPending() {
  const uploaded = [];
  for (const file of pendingFiles) {
    const form = new FormData();
    form.append("file", file);
    const data = await api("/api/admin/upload", { method: "POST", body: form });
    uploaded.push(data.media);
  }
  return uploaded;
}

/* ---------- Save product ---------- */
async function saveProduct(e) {
  e.preventDefault();
  const btn = $("save-btn");
  btn.disabled = true;
  setMsg("product-msg", pendingFiles.length ? "Uploading photos/videos…" : "Saving…");
  let newlyUploaded = [];
  try {
    newlyUploaded = await uploadPending();
    const media = [...currentMedia, ...newlyUploaded].slice(0, MAX_MEDIA);
    const stockRaw = $("p-stock").value.trim();
    const payload = {
      name: $("p-name").value.trim(),
      price: Number($("p-price").value),
      category: $("p-category").value,
      sizes: $("p-sizes").value.split(",").map((s) => s.trim()).filter(Boolean),
      stock: stockRaw === "" ? null : Number(stockRaw),
      featured: $("p-featured").checked,
      description: $("p-description").value.trim(),
      media,
    };
    const id = $("p-id").value;
    if (id) {
      await api(`/api/admin/products/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
    } else {
      await api("/api/admin/products", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
    }
    resetForm();
    await loadAll();
    setMsg("product-msg", "Saved. It is now live in the gallery.");
  } catch (err) {
    // Clean up media uploaded in this attempt so it is not orphaned.
    for (const m of newlyUploaded) {
      try { await api(`/api/admin/media/${encodeURIComponent(m.id)}`, { method: "DELETE" }); } catch { /* ignore */ }
    }
    setMsg("product-msg", err.message, true);
  } finally {
    btn.disabled = false;
  }
}

/* ---------- Settings ---------- */
function fillSettings() {
  $("s-whatsapp").value = settings.whatsapp ? `+${String(settings.whatsapp).replace(/\D/g, "")}` : "";
  $("s-currency").value = settings.currency || "₦";
  $("s-address").value = settings.storeAddress || "";
  $("s-hours").value = settings.openingHours || "";
  $("s-maps").value = settings.mapsUrl || "";
}

async function saveSettings(e) {
  e.preventDefault();
  try {
    const data = await api("/api/admin/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        whatsapp: $("s-whatsapp").value.trim(),
        currency: $("s-currency").value.trim() || "₦",
        storeAddress: $("s-address").value.trim(),
        openingHours: $("s-hours").value.trim(),
        mapsUrl: $("s-maps").value.trim(),
      }),
    });
    settings = data.settings;
    fillSettings();
    renderProducts();
    setMsg("settings-msg", "Settings saved.");
  } catch (err) {
    setMsg("settings-msg", err.message, true);
  }
}

/* ---------- Init ---------- */
document.addEventListener("DOMContentLoaded", () => {
  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    setMsg("login-msg", "Checking…");
    try {
      await api("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: $("login-password").value }),
      });
      $("login-password").value = "";
      setMsg("login-msg", "");
      showDashboard();
      await loadAll();
    } catch (err) {
      setMsg("login-msg", err.message, true);
    }
  });

  $("logout-btn").addEventListener("click", async () => {
    try { await api("/api/auth/logout", { method: "POST" }); } catch { /* ignore */ }
    window.location.reload();
  });

  $("product-form").addEventListener("submit", saveProduct);
  $("reset-btn").addEventListener("click", resetForm);
  $("p-files").addEventListener("change", onFilesChosen);
  $("settings-form").addEventListener("submit", saveSettings);

  checkSession();
});
