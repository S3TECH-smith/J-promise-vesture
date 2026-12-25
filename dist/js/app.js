"use strict";
/* J Promise Vesture — public storefront */
const state = {
  products: [],
  settings: { whatsapp: "2349025997183", currency: "₦", storeAddress: "", openingHours: "", mapsUrl: "" },
  category: "All",
  search: "",
  current: null,
  mediaIndex: 0,
  quantity: 1,
};

const $ = (id) => document.getElementById(id);

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function formatPrice(price) {
  const symbol = state.settings.currency || "₦";
  const n = Number(price) || 0;
  const formatted = n.toLocaleString("en-NG", {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${symbol}${formatted}`;
}

function mediaUrl(media) {
  return `/api/media/${encodeURIComponent(media.id)}`;
}
function absoluteMediaUrl(media) {
  return `${window.location.origin}${mediaUrl(media)}`;
}

function waNumber() {
  return String(state.settings.whatsapp || "2349025997183").replace(/\D/g, "");
}

function waLink(message) {
  return `https://wa.me/${waNumber()}?text=${encodeURIComponent(message)}`;
}

function generalWaMessage() {
  return "Hello J Promise Vesture! I would like to ask about your collection.";
}

function productWaMessage(product, size, quantity, media) {
  const lines = [
    "Hello J Promise Vesture! I want to buy this piece:",
    "",
    `Item: ${product.name}`,
    `Category: ${product.category}`,
    `Price: ${formatPrice(product.price)}`,
  ];
  if (size) lines.push(`Size: ${size}`);
  lines.push(`Quantity: ${quantity}`);
  if (media) lines.push(`Photo/Video: ${absoluteMediaUrl(media)}`);
  lines.push("", "Please confirm availability. Thank you!");
  return lines.join("\n");
}

function mediaTag(media, alt, controls) {
  if (!media) return `<div class="card-no-media" aria-hidden="true">JPV</div>`;
  if (media.type === "video") {
    return `<video src="${esc(mediaUrl(media))}" ${controls ? "controls playsinline" : 'muted playsinline preload="metadata"'}></video>`;
  }
  return `<img src="${esc(mediaUrl(media))}" alt="${esc(alt)}" loading="lazy">`;
}

function stockLabel(product) {
  if (product.stock === null || product.stock === undefined) return "";
  if (product.stock <= 0) return "Sold out";
  if (product.stock <= 3) return `Only ${product.stock} left`;
  return "In stock";
}

function renderGallery() {
  const gallery = $("gallery");
  const status = $("gallery-status");
  const q = state.search.trim().toLowerCase();
  const visible = state.products.filter((p) => {
    const inCategory = state.category === "All" || p.category === state.category;
    const inSearch = !q || `${p.name} ${p.category} ${p.description || ""}`.toLowerCase().includes(q);
    return inCategory && inSearch;
  });

  if (state.products.length === 0) {
    status.textContent = "";
    gallery.innerHTML = `
      <div class="empty-state">
        <h3>The collection is being prepared</h3>
        <p>New pieces are on their way. Message us on WhatsApp to ask what is available in store today.</p>
        <a class="btn btn-wa" href="${esc(waLink(generalWaMessage()))}" target="_blank" rel="noopener">Ask on WhatsApp</a>
      </div>`;
    return;
  }
  if (visible.length === 0) {
    status.textContent = "";
    gallery.innerHTML = `
      <div class="empty-state">
        <h3>No pieces found</h3>
        <p>Try another search or category — or ask us on WhatsApp, we may have it in store.</p>
        <a class="btn btn-wa" href="${esc(waLink(generalWaMessage()))}" target="_blank" rel="noopener">Ask on WhatsApp</a>
      </div>`;
    return;
  }

  status.textContent = `${visible.length} piece${visible.length === 1 ? "" : "s"}`;
  gallery.innerHTML = visible.map((p) => {
    const cover = (p.media || [])[0];
    const soldOut = p.stock !== null && p.stock !== undefined && p.stock <= 0;
    const badge = soldOut
      ? `<span class="badge out">Sold out</span>`
      : p.featured ? `<span class="badge">Featured</span>` : "";
    const buyMsg = productWaMessage(p, (p.sizes || [])[0] || "", 1, cover);
    return `
    <article class="card">
      <button type="button" class="card-media" data-open="${esc(p.id)}" aria-label="View ${esc(p.name)}">
        ${mediaTag(cover, p.name, false)}${badge}
      </button>
      <div class="card-body">
        <p class="card-cat">${esc(p.category)}</p>
        <button type="button" class="card-name" data-open="${esc(p.id)}">${esc(p.name)}</button>
        <p class="card-price">${esc(formatPrice(p.price))}</p>
        ${stockLabel(p) ? `<p class="card-stock">${esc(stockLabel(p))}</p>` : ""}
        <a class="btn btn-wa" href="${esc(waLink(buyMsg))}" target="_blank" rel="noopener">Buy on WhatsApp</a>
      </div>
    </article>`;
  }).join("");

  gallery.querySelectorAll("[data-open]").forEach((el) => {
    el.addEventListener("click", () => openProduct(el.getAttribute("data-open")));
  });
}

function renderVisit() {
  const card = $("visit-card");
  const { storeAddress, openingHours, mapsUrl } = state.settings;
  if (!storeAddress && !mapsUrl) {
    card.innerHTML = `
      <p class="visit-placeholder">Our physical store address and opening hours will be announced here soon.
      In the meantime, message us on WhatsApp and we will gladly direct you.</p>
      <a class="btn btn-wa" href="${esc(waLink("Hello J Promise Vesture! Please direct me to your physical store."))}" target="_blank" rel="noopener">Ask for directions on WhatsApp</a>`;
    return;
  }
  const directions = mapsUrl
    ? mapsUrl
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(storeAddress)}`;
  card.innerHTML = `
    ${storeAddress ? `<p class="visit-address">${esc(storeAddress)}</p>` : ""}
    ${openingHours ? `<p>Opening hours: ${esc(openingHours)}</p>` : ""}
    <a class="btn btn-gold" href="${esc(directions)}" target="_blank" rel="noopener">Get Directions</a>`;
}

function applyWhatsAppLinks() {
  const link = waLink(generalWaMessage());
  $("nav-wa").href = link;
  $("wa-float").href = link;
}

/* ---------- Product modal ---------- */
function openProduct(id) {
  const product = state.products.find((p) => p.id === id);
  if (!product) return;
  state.current = product;
  state.mediaIndex = 0;
  state.quantity = 1;
  $("qty-value").textContent = "1";
  $("modal-category").textContent = product.category;
  $("modal-title").textContent = product.name;
  $("modal-price").textContent = formatPrice(product.price);
  $("modal-desc").textContent = product.description || "";
  $("modal-stock").textContent = stockLabel(product);

  const sizeField = $("size-field");
  const sizeSelect = $("modal-size");
  const sizes = product.sizes || [];
  sizeField.hidden = sizes.length === 0;
  sizeSelect.innerHTML = sizes.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");

  renderModalMedia();
  updateBuyLink();
  $("modal-backdrop").hidden = false;
  document.body.style.overflow = "hidden";
}

function renderModalMedia() {
  const product = state.current;
  const media = product.media || [];
  const stage = $("modal-stage");
  const thumbs = $("modal-thumbs");
  const current = media[state.mediaIndex];
  stage.innerHTML = current
    ? mediaTag(current, product.name, true)
    : `<div class="card-no-media" aria-hidden="true">JPV</div>`;
  thumbs.innerHTML = media.map((m, i) => `
    <button type="button" data-thumb="${i}" class="${i === state.mediaIndex ? "is-active" : ""}" aria-label="View media ${i + 1}">
      ${mediaTag(m, "", false)}
    </button>`).join("");
  thumbs.querySelectorAll("[data-thumb]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.mediaIndex = Number(btn.getAttribute("data-thumb"));
      renderModalMedia();
      updateBuyLink();
    });
  });
}

function updateBuyLink() {
  const product = state.current;
  if (!product) return;
  const size = (product.sizes || []).length ? $("modal-size").value : "";
  const media = (product.media || [])[state.mediaIndex] || (product.media || [])[0];
  $("modal-buy").href = waLink(productWaMessage(product, size, state.quantity, media));
}

function closeModal() {
  $("modal-backdrop").hidden = true;
  $("modal-stage").innerHTML = "";
  document.body.style.overflow = "";
  state.current = null;
}

/* ---------- Init ---------- */
async function init() {
  $("filters").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-category]");
    if (!btn) return;
    state.category = btn.getAttribute("data-category");
    document.querySelectorAll("#filters .chip").forEach((c) =>
      c.classList.toggle("is-active", c === btn));
    renderGallery();
  });
  $("search").addEventListener("input", (e) => {
    state.search = e.target.value;
    renderGallery();
  });
  $("modal-close").addEventListener("click", closeModal);
  $("modal-backdrop").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("modal-backdrop").hidden) closeModal();
  });
  $("modal-size").addEventListener("change", updateBuyLink);
  $("qty-minus").addEventListener("click", () => {
    state.quantity = Math.max(1, state.quantity - 1);
    $("qty-value").textContent = String(state.quantity);
    updateBuyLink();
  });
  $("qty-plus").addEventListener("click", () => {
    state.quantity = Math.min(99, state.quantity + 1);
    $("qty-value").textContent = String(state.quantity);
    updateBuyLink();
  });

  applyWhatsAppLinks();
  try {
    const res = await fetch("/api/bootstrap");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.products = Array.isArray(data.products) ? data.products : [];
    state.settings = { ...state.settings, ...(data.settings || {}) };
  } catch (err) {
    $("gallery-status").textContent =
      "We could not load the collection just now. Please refresh, or message us on WhatsApp.";
  }
  applyWhatsAppLinks();
  renderGallery();
  renderVisit();
}

document.addEventListener("DOMContentLoaded", init);
