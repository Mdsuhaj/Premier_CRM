import { OPTION_TYPES, blankTypeOptions } from "./orderOptions";

const KEY = "enduser_order_options_v1";
const EVENT_NAME = "enduser-order-options-changed";

function readAll() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeAll(all) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // storage full / unavailable — fail silently
  }
  window.dispatchEvent(new CustomEvent(EVENT_NAME));
}

// Always returns a COMPLETE object: all four types present, CD Flag "No" and Price "DOMESTIC" by default.
export function getOrderOptions(customerId) {
  const saved = (customerId && readAll()[String(customerId)]) || {};
  return {
    deliveryPoint: saved.deliveryPoint || "",
    customerCode: saved.customerCode || "",
    agentCode: saved.agentCode || "",
    agentName: saved.agentName || "",
    types: Object.fromEntries(
      OPTION_TYPES.map((t) => [t, { ...blankTypeOptions(), ...(saved.types?.[t] || {}) }])
    ),
  };
}

export function saveOrderOptions(customerId, options) {
  if (!customerId) return;
  const all = readAll();
  all[String(customerId)] = options;
  writeAll(all);
}

export function clearOrderOptions(customerId) {
  if (!customerId) return;
  const all = readAll();
  delete all[String(customerId)];
  writeAll(all);
}

export function subscribeToOrderOptions(callback) {
  const handler = () => callback();
  window.addEventListener(EVENT_NAME, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(EVENT_NAME, handler);
    window.removeEventListener("storage", handler);
  };
}