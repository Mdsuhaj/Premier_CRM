// src/utils/endUserCart.js
//
// Persistent, per-customer cart for the maker (Field Officer) flow.
// Mirrors utils/customerCart.js's shape (array of {key, product, qty},
// addToCart / getCart / subscribeToCart) but keyed by customerId, since
// a single field officer places enquiries on behalf of many different
// customers and each customer needs their own independent cart.
//
// Storage shape (localStorage key ENDUSER_CART_KEY):
//   { [customerId]: [ { key, product, qty }, ... ] }
//
// "key" is just the product's own Id (stringified) — the end-user flow
// doesn't carry a color/size variant selector the way the customer
// catalog does, so one row per product is enough.

const ENDUSER_CART_KEY = "enduser_cart_v1";
const EVENT_NAME = "enduser-cart-changed";

function readAll() {
  try {
    const raw = localStorage.getItem(ENDUSER_CART_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeAll(all) {
  try {
    localStorage.setItem(ENDUSER_CART_KEY, JSON.stringify(all));
  } catch {
    // storage full / unavailable — fail silently, same as customerCart
  }
  window.dispatchEvent(new CustomEvent(EVENT_NAME));
}

export function getCart(customerId) {
  if (!customerId) return [];
  const all = readAll();
  return all[String(customerId)] || [];
}

// piecesOfLength: free-text value from the "Pieces of Length" column on
// Product Selection — carried on the cart line alongside qty so it
// survives through to Cart Checkout / order submission. Re-adding the
// same product updates it to whatever was just entered (same as qty
// accumulates), rather than being locked to whatever was typed first.
//
// uom: the UOM (Box / Pieces / Meter) picked on Product Selection's UOM
// dropdown at the moment this row was added — FIX: same bug as
// customerCart.js had. Product Selection was already calling
// addToCart(customerId, { product, qty, uom: uomFilter }), but this
// function never destructured a `uom` param at all, so it was silently
// dropped every time. That meant Cart Checkout's UOM column could never
// show the officer's real choice — see CartCheckout.jsx, which used to
// paper over the gap with a hardcoded dummyUom() always returning "Box".
// Now stored on the line, same as piecesOfLength.
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Total metres of a line: Blouse = qty × Mtr-per-Qty; Dhoti/Shirting/Suiting = 50-pcs cases × metres + 100-pcs cases × metres.
export function lineTotalMtr(l) {
  if (l.mtrPerQty != null && l.mtrPerQty !== "") return round2((Number(l.qty) || 0) * Number(l.mtrPerQty));
  return round2((Number(l.qty50) || 0) * (Number(l.mtr50) || 0) + (Number(l.qty100) || 0) * (Number(l.mtr100) || 0));
}

export function addToCart(customerId, { product, qty, piecesOfLength, uom, remarks, mtrPerQty, qty50, qty100, mtr50, mtr100, packingCode }) {
  if (!customerId || !product || !qty || qty <= 0) return;
  const all = readAll();
  const cid = String(customerId);
  const list = all[cid] || [];
  const key = String(product.RowKey ?? product.Id);
  const existing = list.find((l) => l.key === key);
  const isSplit = qty50 != null || qty100 != null;
  let next;
  if (existing) {
    next = list.map((l) => {
      if (l.key !== key) return l;
      let merged;
      if (isSplit) {
        const q50 = (l.qty50 || 0) + (qty50 || 0);
        const q100 = (l.qty100 || 0) + (qty100 || 0);
        merged = { ...l, qty50: q50, qty100: q100, mtr50: mtr50 ?? l.mtr50 ?? 0, mtr100: mtr100 ?? l.mtr100 ?? 0, qty: q50 + q100, packingCode: packingCode ?? l.packingCode ?? "",};
      } else {
        const cap = product.Quantity ?? l.qty + qty;
        merged = { ...l, qty: Math.min(l.qty + qty, cap), mtrPerQty: mtrPerQty ?? l.mtrPerQty };
      }
      merged = { ...merged, piecesOfLength: piecesOfLength ?? l.piecesOfLength ?? "", uom: uom || l.uom || "Box", remarks: remarks ?? l.remarks ?? "" };
      merged.totalMtr = lineTotalMtr(merged);
      return merged;
    });
  } else {
const line = isSplit
  ? { key, product, qty: (qty50 || 0) + (qty100 || 0), qty50: qty50 || 0, qty100: qty100 || 0, mtr50: mtr50 || 0, mtr100: mtr100 || 0, piecesOfLength: piecesOfLength ?? "", uom: uom || "Box", remarks: remarks || "", packingCode: packingCode || "" }
  : { key, product, qty: Math.min(qty, product.Quantity ?? qty), mtrPerQty: mtrPerQty ?? null, piecesOfLength: piecesOfLength ?? "", uom: uom || "Box", remarks: remarks || "" };
    line.totalMtr = lineTotalMtr(line);
    next = [...list, line];
  }
  all[cid] = next;
  writeAll(all);
}

export function updateCartQty(customerId, key, qty) {
  if (!customerId) return;
  const all = readAll();
  const cid = String(customerId);
  const list = all[cid] || [];
  if (qty <= 0) {
    all[cid] = list.filter((l) => l.key !== key);
  } else {
    all[cid] = list.map((l) => {
      if (l.key !== key) return l;
      const u = { ...l, qty };
      u.totalMtr = lineTotalMtr(u);
      return u;
    });
  }
  writeAll(all);
}

// Dhoti / Shirting / Suiting lines: edit the 50-pcs and 100-pcs quantities.
export function updateCartSplit(customerId, key, { qty50, qty100 }) {
  if (!customerId) return;
  const all = readAll();
  const cid = String(customerId);
  const list = all[cid] || [];
  const q50 = Math.max(0, qty50 || 0);
  const q100 = Math.max(0, qty100 || 0);
  // Not removed at 0/0 so clearing a box to retype doesn't delete the line (Submit checks for 0).
  all[cid] = list.map((l) => {
    if (l.key !== key) return l;
    const u = { ...l, qty50: q50, qty100: q100, qty: q50 + q100 };
    u.totalMtr = lineTotalMtr(u);
    return u;
  });
  writeAll(all);
}

export function removeFromCart(customerId, key) {
  if (!customerId) return;
  const all = readAll();
  const cid = String(customerId);
  all[cid] = (all[cid] || []).filter((l) => l.key !== key);
  writeAll(all);
}

export function clearCart(customerId) {
  if (!customerId) return;
  const all = readAll();
  delete all[String(customerId)];
  writeAll(all);
}

// Wholesale-replaces a customer's live cart with the given line items —
// used when resuming a saved draft (see utils/endUserDrafts.js), which
// hands back its frozen items snapshot to drop straight back into the
// cart the officer left off with.
export function replaceCart(customerId, items) {
  if (!customerId) return;
  const all = readAll();
  all[String(customerId)] = items || [];
  writeAll(all);
}

export function cartCount(customerId) {
  return getCart(customerId).reduce((sum, l) => sum + l.qty, 0);
}

// Total number of distinct customers that currently have at least one
// item sitting in a cart — handy for a badge count in the layout if
// wanted later.
export function activeCartCustomerCount() {
  const all = readAll();
  return Object.values(all).filter((list) => (list || []).length > 0).length;
}

export function subscribeToCart(callback) {
  const handler = () => callback();
  window.addEventListener(EVENT_NAME, handler);
  window.addEventListener("storage", handler); // cross-tab sync
  return () => {
    window.removeEventListener(EVENT_NAME, handler);
    window.removeEventListener("storage", handler);
  };
}