// src/pages/end-user/ProductSelection.jsx
//
// Maker (Field Officer) version of the "Secondary Order Portal" —
// same layout as the customer-facing ProductCatalog.jsx, plus a Select
// Customer dropdown up top (scoped to the officer's own assigned area).
// Picking a customer fills in the Customer Information header; "Sales
// Officer Name" is the officer's own name.
//
// Each table row has its own qty stepper + "Add" button that pushes into
// the persistent, per-customer cart (utils/endUserCart.js). Reviewing,
// adjusting quantities and submitting all happen on Cart Checkout
// (CartCheckout.jsx), reached via "View Cart & Submit". The selected
// customer is carried in the URL (?customerId=) so that hand-off
// survives a refresh.
//
// ── Drafts flow ──
// "💾 Save as Draft" snapshots the cart into a draft, empties this
// customer's live cart, and hands off to My Drafts. Resuming a draft
// brings the officer back here with ?customerId= and &draftId= in the
// URL; the draft's items are restored into the live cart. Saving again
// updates that same draft in place.
//
// ── CHANGE (Blouse table space + full-name hover card) ──
// 1) The Blouse split tables used equal-width columns, so short columns
//    (S.No, UOM) wasted space while Product Name got truncated. They now
//    use a <colgroup> that gives Product Name the most room.
// 2) Hovering a Product Name cell (Blouse or single table) shows a small
//    fixed-position card with the full name, so truncated names can
//    still be read. The card hides on scroll.
//
// ── CHANGE (empty-selection alerts) ──
// "+ Add" with qty 0, "Save as Draft" with an empty cart, and
// "View Cart & Submit" with an empty cart now show an alert asking the
// officer to select at least one product.
//
// ── CHANGE (customer mode) ──
// Pass customerMode to reuse this page for a logged-in customer inside
// CustomerLayout: their own ERP customer is loaded from /my-customer, the
// area / customer pickers, Sales Officer, Tax / Payment / CD / Price /
// Delivery Point, Available quantities and Drafts buttons are hidden, and
// "View Cart & Submit" goes to /customer/enquiry.
//
// ── CHANGE (Product Name dropdown + Shade list) ──
// "Product Category" is now a dropdown of the client's product names
// (PRODUCT_NAME_OPTIONS). Picking one filters the ERP list server-side
// (name_terms). The Short No / Shade search box lists EVERY shade of the
// chosen product (GET /product-filter-options), ascending. The Blouse
// table shows the shade in full (wraps instead of being cut).
//
// ── CHANGE (typed product name) ──
// Product Category is both a dropdown and a free-text box. Typing a name
// that is not in the list (e.g. "strawberry") filters the table by product
// name (search=) and narrows the Shade list to those products too.
import { Fragment, useEffect, useMemo, useRef, useState, useLayoutEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import EndUserLayout from "../../components/EndUserLayout";
import CustomerLayout from "../../components/CustomerLayout";
import { useTheme } from "../../ThemeContext";
import { getG } from "../../theme";
import API from "../../services/api";
import { getCart, addToCart, subscribeToCart, clearCart, replaceCart } from "../../utils/endUserCart";
import { saveDraft, updateDraft, getDraft } from "../../utils/endUserDrafts";
import { getDraft as getCustomerDraft, saveDraft as saveCustomerDraft } from "../../utils/customerDrafts";
import { getDraftSession, setDraftSession, clearDraftSession } from "../../utils/draftSession";
import { OPTION_TYPES, TAX_TEMPLATES, taxRemark, PAYMENT_METHODS, paymentRemark, DEFAULT_PRICE_OPTIONS, optionTypeOf, MTR_PRESETS } from "../../utils/orderOptions";
import { getOrderOptions, saveOrderOptions, subscribeToOrderOptions } from "../../utils/endUserOrderOptions";
import { BRAND } from "../../brand";
import SuggestInput from "../../components/SuggestInput";
import AgentSelect from "../../components/AgentSelect";

const FONT = "'Inter', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const PAGE_SIZE = 100; // rows fetched + rendered per page

const TAB_COLORS = ["#1F5C99", "#2E7D32", "#6A3FA0", "#C9740B", "#0E7C86", "#B23A3A"];
const TAB_ICONS = { blouse: "👚", dhoti: "📜", uniform: "🎽", "uniform shirting": "🎽", "uniform suiting": "🧥", "premier shirting": "👔", pant: "👖", shirt: "👔", leggings: "🩳", bundle: "🧶", hank: "🧵", cone: "🧵", others: "📦" };

// Top-level "Type" -> the real SubType values that nest under it.
const TYPE_GROUPS = {
  "Blouse": ["Blouse"],
  "Dhoti": ["Dhoti", "BO Grey - Dhothies", "BO Fabric - Dhothies"],
  "Uniform Shirting": ["Uniform Shirting"],
  "Uniform Suiting": ["Uniform Suiting"],
  "Others": ["Others"], // intentionally empty - no data is loaded for this tab
};

// Counts cart LINES (not quantities) per top-level Type.
function typeCounts(cart) {
  const counts = {};
  cart.forEach((line) => {
    const subType = line.product?.SubType;
    let type = "Others";
    for (const [t, subs] of Object.entries(TYPE_GROUPS)) {
      if (subs.includes(subType)) { type = t; break; }
    }
    counts[type] = (counts[type] || 0) + 1;
  });
  return counts;
}

// Kept (unused) in case the UOM-driven quantity header comes back.
function qtyColumnLabel(uom) {
  if (uom === "Pieces") return "Pieces of Length";
  if (uom === "Meter") return "No. Of Meters";
  return "No. of Cases";
}
const DUMMY_SWATCHES = ["#8FD9A8", "#7FD1E0", "#E893C9", "#9A9AA5", "#F0A15C", "#B7A6E0"];

// Real Short No wins; auto-generated Code is only a last-resort fallback.
function sortNoFor(product) {
  return product.SortNo || product.Code || "—";
}

const DUMMY_TYPES = ["BLD & DYED", "Bld/Dyed", "R.Blue/G.Blue", "Fiber Dyed", "YD Dyed", "YD Slub", "3.7 & 7.4", "8*137 (Box)", "Spl Maroon"];
const DUMMY_DESCRIPTIONS = [
  "Premium quality fabric, soft handfeel, colourfast dyeing.",
  "Durable weave finished for daily wear and repeated washing.",
  "Fine count yarn, smooth texture, wrinkle-resistant finish.",
  "Classic weave with rich texture and superior tensile strength.",
  "Skin-friendly finish with consistent shade across the batch.",
];
const DUMMY_SHADE_NOS = ["SH-101", "SH-102", "SH-103", "SH-104", "SH-105", "SH-106"];

function dummyType(product, i) {
  return product.Type || DUMMY_TYPES[i % DUMMY_TYPES.length];
}
function dummyDescription(product, i) {
  const real = product.Description;
  const looksLikeType = real && (real === product.Type || DUMMY_TYPES.includes(real));
  return real && !looksLikeType ? real : DUMMY_DESCRIPTIONS[i % DUMMY_DESCRIPTIONS.length];
}
function dummyShadeNo(product, i) {
  return product.ShadeNo || DUMMY_SHADE_NOS[i % DUMMY_SHADE_NOS.length];
}

const UOM_OPTIONS = [
  { value: "Pieces", label: "Pieces" },
  { value: "Meter", label: "Mtr" },
  { value: "Box", label: "Cases" },
];
const uomLabel = (value) => UOM_OPTIONS.find((o) => o.value === value)?.label || value;

// Product Name dropdown (from Premier_Details.xlsx). `terms`: the words that must ALL appear in the
// ERP product description; with several terms, a product matching ANY one of them is listed.
// "All products" is always offered first, so no product can ever be hidden by a missing name.
const PRODUCT_NAME_OPTIONS = {
  "Blouse": [
    { label: "Ruby", terms: ["Ruby"] },
    { label: "Pratishta", terms: ["Pratishta", "Pratista"] },
    { label: "Top Star", terms: ["Top Star"] },
    // Regular = every Blouse product EXCEPT Ruby / Pratishta / Top Star
    { label: "Regular", terms: ["Ruby", "Pratishta", "Pratista", "Top Star"], exclude: true },
  ],
  "Dhoti": [
    { label: "Chakravarthy", terms: ["Chakravarthy"], group: "Dhoti" },
    { label: "Chakravarthy BB", terms: ["Chakravarthy BB"], group: "Dhoti" },
    { label: "Chakravarthy Premium", terms: ["Chakravarthy Premium"], group: "Dhoti" },
    { label: "Chakravarthy Supreme", terms: ["Chakravarthy Supreme"], group: "Dhoti" },
    { label: "Chakravarthy Super Dlx", terms: ["Chakravarthy Super"], group: "Dhoti" },
    { label: "Chalukya", terms: ["Chalukya"], group: "Dhoti" },
    { label: "Chalukya BB", terms: ["Chalukya BB"], group: "Dhoti" },
    { label: "Cool Touch", terms: ["Cool Touch"], group: "Dhoti" },
    { label: "Chatrapati Maharaj Super Delux", terms: ["Chatrapati Maharaj", "Chatrapathi Maharaj"], group: "Dhoti" },
    { label: "Ever Fresh - Anti Microbial", terms: ["Ever Fresh"], group: "Dhoti" },
    { label: "Kerala Express", terms: ["Kerala Express"], group: "Dhoti" },
    { label: "Mahasamrat 3.7 Box", terms: ["Mahasamrat 3.7"], group: "Dhoti" },
    { label: "Mahasamrat Supreme", terms: ["Mahasamrat Supreme"], group: "Dhoti" },
    { label: "Mahasamrat Super Dlx", terms: ["Mahasamrat Super"], group: "Dhoti" },
    { label: "Mourya Supreme", terms: ["Mourya Supreme"], group: "Dhoti" },
    { label: "Prime King", terms: ["Prime King"], group: "Dhoti" },
    { label: "Shahuji Maharaj Super Dlx", terms: ["Shahuji Maharaj"], group: "Dhoti" },
    { label: "Shivaji Supreme", terms: ["Shivaji Supreme"], group: "Dhoti" },
    { label: "Shivaji Super Dlx", terms: ["Shivaji Super"], group: "Dhoti" },
    { label: "Sugantham", terms: ["Sugantham"], group: "Dhoti" },
    { label: "Vasanth Utsav", terms: ["Vasanth Utsav"], group: "Dhoti" },
    { label: "Vasanth Utsav Deluxe", terms: ["Vasanth Utsav Delux", "Vasanth Utsav Dlx"], group: "Dhoti" },
    { label: "Vasantham", terms: ["Vasantham"], group: "Dhoti" },
    { label: "Governor Spl", terms: ["Governor Spl", "Governor Special"], group: "Cotton Dhoti - BO Grey" },
    { label: "Prime Minister Spl", terms: ["Prime Minister Spl", "Prime Minister Special"], group: "Cotton Dhoti - BO Grey" },
    { label: "Bharat Ratna Spl", terms: ["Bharat Ratna Spl", "Bharat Ratna Special"], group: "Cotton Dhoti - BO Grey" },
    { label: "Rastrapathy Super Dlx", terms: ["Rastrapathy"], group: "Cotton Dhoti - BO Grey" },
    { label: "Governor Super Dlx", terms: ["Governor Super"], group: "Cotton Dhoti - BO Grey" },
    { label: "Governor Supreme", terms: ["Governor Supreme"], group: "Cotton Dhoti - BO Grey" },
    { label: "Ashoka", terms: ["Ashoka"], group: "Cotton Dhoti - BO Fabric" },
    { label: "Real Diamond", terms: ["Real Diamond"], group: "Cotton Dhoti - BO Fabric" },
    { label: "Chiranjeevi 2 in 1", terms: ["Chiranjeevi 2"], group: "Cotton Dhoti - BO Fabric" },
    { label: "Chiranjeevi 3 in 1", terms: ["Chiranjeevi 3"], group: "Cotton Dhoti - BO Fabric" },
    { label: "Rajaraja", terms: ["Rajaraja"], group: "Cotton Dhoti - BO Fabric" },
  ],
  "Uniform Shirting": [
    { label: "Senator", terms: ["Senator"] },
    { label: "Grandslam", terms: ["Grandslam"] },
    { label: "Silver Touch / Super Touch", terms: ["Silver Touch", "Super Touch"] },
    { label: "Swiss Cotton", terms: ["Swiss Cotton"] },
    { label: "Swiss Cotton Spl", terms: ["Swiss Cotton Spl", "Swiss Cotton Special"] },
    { label: "ACC", terms: ["ACC"] },
  ],
  "Uniform Suiting": [
    { label: "Wimbledon Supreme", terms: ["Wimbledon"] },
    { label: "Windsor Supreme", terms: ["Windsor"] },
    { label: "Major", terms: ["Major"] },
    { label: "Champion (Matty)", terms: ["Champion"] },
    { label: "Victoria", terms: ["Victoria"] },
    { label: "Winchester Spl", terms: ["Winchester Spl", "Winchester Special"] },
  ],
};

// Dhoti-family SubTypes use "Border No" instead of "Shade No".
const DHOTI_SUBTYPES = new Set(["Dhoti", "dhoti", "Cotton Dhoti Grey", "cotton dhoti grey", "BO Grey - Dhothies", "Cotton Dhoti Fabric", "cotton dhoti fabric", "BO Fabric - Dhothies"]);
function isDhotiSubType(subType) {
  return DHOTI_SUBTYPES.has(subType);
}
function shadeOrBorderLabel(subType) {
  return isDhotiSubType(subType) ? "Border" : "Shade";
}

function formatDate(d) {
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).replace(/ /g, "-");
}

// Dropdown you can type into: the list filters as you type.
function SearchSelect({ options, value, onChange, placeholder, disabled, inputStyle, menuStyle, itemStyle, emptyStyle }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => String(o.value) === String(value));
  const q = query.trim().toLowerCase();
  const filtered = (q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options).slice(0, 100);

  return (
    <div style={{ position: "relative" }}>
      <input
        style={inputStyle}
        disabled={disabled}
        placeholder={placeholder}
        value={open ? query : selected?.label || ""}
        onFocus={(e) => { setQuery(""); setOpen(true); e.target.select(); }}
        onBlur={() => setOpen(false)}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
      />
      {open && !disabled && (
        <div style={menuStyle}>
          {filtered.length === 0 ? (
            <div style={emptyStyle}>No match for "{query}".</div>
          ) : (
            filtered.map((o) => (
              <div
                key={o.value}
                style={itemStyle}
                onMouseDown={() => { onChange(String(o.value)); setOpen(false); }}
              >
                {o.label}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default function ProductSelection({ customerMode = false }) {
  const { isDark } = useTheme();
  const themeG = getG(isDark);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const Shell = customerMode ? CustomerLayout : EndUserLayout; // customers use the same page inside their own layout
  const user = JSON.parse(localStorage.getItem("user") || "{}");

  const [customers, setCustomers] = useState([]);
  const [myCustomerId, setMyCustomerId] = useState(""); // customers: their own ERP customer
  const customerId = customerMode ? myCustomerId : (params.get("customerId") || "");
  const areaCode = params.get("areaCode") || "";
  const [areas, setAreas] = useState([]);
  const [customersLoading, setCustomersLoading] = useState(false);
  // Customer search bar (code or name) — picking a result fills Area + Customer.
  const [custQuery, setCustQuery] = useState("");
  const [custResults, setCustResults] = useState([]);
  const [custMenuOpen, setCustMenuOpen] = useState(false);
  const [custSearching, setCustSearching] = useState(false);
  const draftId = params.get("draftId") || "";
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);

  const [activeType, setActiveType] = useState("Blouse");
  const activeSubType = activeType; // Oracle feed: SubType === Type name

  // Combined Product Name search + dropdown.
  const [nameQuery, setNameQuery] = useState("");
  const [nameMenuOpen, setNameMenuOpen] = useState(false);
  const [nameSel, setNameSel] = useState(null);          // chosen entry of PRODUCT_NAME_OPTIONS (null = all)
  const [filterOpts, setFilterOpts] = useState({ shades: [], sortNos: [] }); // full Shade / Short No lists for the search box
  const nameBoxRef = useRef(null);

  // ── Hover card that shows the full product name ──
  const [nameTip, setNameTip] = useState(null); // { text, x, y }
  const showNameTip = (e, text) => {
    if (!text) return;
    const z = e.currentTarget.currentCSSZoom || 1;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(Math.max((r.left + r.width / 2) / z, 170), window.innerWidth / z - 170);
    setNameTip({ text, x, y: r.bottom / z + 8 });
  };
  const hideNameTip = () => setNameTip(null);

  const showCodeTip = (e, p) => {
    if (!p) return;
    const sc = p.SubCodes || {};
    const rows = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => {
      const k = "SUBCODE" + String(n).padStart(2, "0");
      return [k, sc[k] != null && String(sc[k]).trim() !== "" ? String(sc[k]).trim() : "—"];
    });
    rows.push(["ITEM CODE", p.ItemCode ? String(p.ItemCode).replace(/\s+/g, " ").trim() : "—"]);
    const z = e.currentTarget.currentCSSZoom || 1;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.max(12, Math.min(r.left / z, window.innerWidth / z - 772));
    const above = r.top / z > 130; // go below only if there is no room above
    setNameTip({ rows, x, above, y: above ? r.top / z - 8 : r.bottom / z + 8 });
  };

  // The two Blouse split tables scroll separately (each has its own scrollbar).
  const leftScrollRef = useRef(null);
  const rightScrollRef = useRef(null);
  const singleScrollRef = useRef(null);   // the non-Blouse product table
  const handleSplitScroll = (which) => () => {
    setNameTip(null);   // only hide the product-name hover card while scrolling
  };

  // Secondary filter row: Short No / Shade search + UOM dropdown.
  const [secondaryQuery, setSecondaryQuery] = useState("");
  const [uomFilter, setUomFilter] = useState("Box");

  // Per-row quantities/remarks, keyed by product RowKey.
  const [rowQty, setRowQty] = useState({});
  const [rowRemarks, setRowRemarks] = useState({});
  const [justAddedId, setJustAddedId] = useState(null);
  const [rowMtr, setRowMtr] = useState({});       // Blouse: Mtr per Qty (editable), by RowKey
  const [rowQty50, setRowQty50] = useState({});   // Dhoti / Shirting / Suiting: 50 Pcs cases
  const [rowQty100, setRowQty100] = useState({}); // … 100 Pcs cases
  const [packing, setPacking] = useState({});     // RowKey -> { mtr50, mtr100 } from Oracle PACKINGSLIP
  const [availMtr, setAvailMtr] = useState({});   // Blouse: available metres per row (RowKey)
  const [mtrPreset, setMtrPreset] = useState(MTR_PRESETS[0]?.value || "");

  const [cart, setCart] = useState([]);
  // Tax / CD Flag / Price for each garment type + ONE Delivery Point for the order.
  const [orderOptions, setOrderOptionsState] = useState(() => getOrderOptions(""));
  // ERP customer code picked in the dropdown. Stored with the other order options, so it follows the
  // cart (drafts, Back to Catalog) and is sent with the order.
  const customerCode = orderOptions.customerCode || "";
  const [deliveryPoints, setDeliveryPoints] = useState([]);
  const [agents, setAgents] = useState([]);
  const [priceOptions, setPriceOptions] = useState(DEFAULT_PRICE_OPTIONS);
  const [optionsLoaded, setOptionsLoaded] = useState(false);

  const [viewportWidth, setViewportWidth] = useState(typeof window !== "undefined" ? window.innerWidth : 1200);
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const isNarrow = viewportWidth < 1100;

  // Customers for the chosen area code (ORDERPARTNER.AREACODE -> BUSINESSPARTNER.SHORTNAME).
  // If the page is opened with only a customerId (draft / back link), just that customer is loaded.
  // Debounced customer search (code / name) for the search bar.
  useEffect(() => {
    const q = custQuery.trim();
    if (!custMenuOpen || q === "") { setCustResults([]); return; }
    let cancelled = false;
    const t = setTimeout(async () => {
      setCustSearching(true);
      try {
        const res = await API.get("/customer-search", { params: { q } });
        if (!cancelled) setCustResults(Array.isArray(res.data) ? res.data : []);
      } catch {
        if (!cancelled) setCustResults([]);
      } finally {
        if (!cancelled) setCustSearching(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [custQuery, custMenuOpen]);

  useEffect(() => {
    let cancelled = false;
    if (!areaCode) {
      if (!customerId) { setCustomers([]); return; }
      API.get("/customers", { params: { source: "oracle", numberid: customerId, split_codes: customerMode ? undefined : 1 } })
        .then((r) => { if (!cancelled) setCustomers(r.data); })
        .catch(() => { });
      return () => { cancelled = true; };
    }
    setCustomersLoading(true);
    API.get("/customers", { params: { source: "oracle", area: areaCode, split_codes: 1 } })
      .then((r) => { if (!cancelled) setCustomers(r.data); })
      .catch(() => { if (!cancelled) setError("Failed to load customers for this area."); })
      .finally(() => { if (!cancelled) setCustomersLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line
  }, [areaCode, customerId]);


  useEffect(() => {
    const role = localStorage.getItem("role");
    if (role !== (customerMode ? "customer" : "maker")) { navigate("/login"); return; }
    (async () => {
      try {
        if (customerMode) {
          const me = await API.get("/my-customer");
          setMyCustomerId(String(me.data?.numberid || ""));
          return;
        }
        const areaRes = await API.get("/customer-areas");
        setAreas(areaRes.data);
      } catch (err) {
        setError(customerMode ? (err?.response?.data?.message || "Could not load your account details.") : "Failed to load area codes. Please refresh.");
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line
  }, []);

  // Keep the Cart Summary live for whichever customer is active.
  useEffect(() => {
    setCart(getCart(customerId));
    const unsub = subscribeToCart(() => setCart(getCart(customerId)));
    return unsub;
  }, [customerId]);

  // Keep the Tax / CD Flag / Price / Delivery Point choices live for the active customer.
  useEffect(() => {
    setOrderOptionsState(getOrderOptions(customerId));
    const unsub = subscribeToOrderOptions(() => setOrderOptionsState(getOrderOptions(customerId)));
    return unsub;
  }, [customerId]);

  // A customer with ONE code: pick it automatically. With several codes the officer chooses.
  useEffect(() => {
    if (customerMode || !customerId || customerCode) return;
    const rows = customers.filter((c) => String(c.numberid) === String(customerId));
    if (rows.length === 1 && rows[0].customerCode) {
      saveOrderOptions(customerId, { ...getOrderOptions(customerId), customerCode: String(rows[0].customerCode) });
    }
    // eslint-disable-next-line
  }, [customers, customerId, customerCode]);

  // Delivery points (Oracle) + Price codes for the chosen customer.
  useEffect(() => {
    if (!customerId || customerMode) return;   // customers have no delivery point / price choices
    let cancelled = false;
    setOptionsLoaded(false);
    (async () => {
      try {
        const res = await API.get(`/order-options/${encodeURIComponent(customerId)}`);
        if (cancelled) return;
        const dps = Array.isArray(res.data?.deliveryPoints) ? res.data.deliveryPoints : [];
        setDeliveryPoints(dps);
        setAgents(Array.isArray(res.data?.agents) ? res.data.agents : []);
        if (Array.isArray(res.data?.priceListCodes) && res.data.priceListCodes.length) {
          setPriceOptions(res.data.priceListCodes);
        }
        // Keep a saved choice if it still exists; a single address is pre-selected.
        const cur = getOrderOptions(customerId);
        let dp = cur.deliveryPoint;
        if (dp && !dps.includes(dp)) dp = "";
        if (!dp && dps.length === 1) dp = dps[0];
        if (dp !== cur.deliveryPoint) saveOrderOptions(customerId, { ...cur, deliveryPoint: dp });
      } catch {
        if (!cancelled) setDeliveryPoints([]);
      } finally {
        if (!cancelled) setOptionsLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [customerId]);

  // Resume-a-draft: restore the draft's items (and its Tax / CD Flag / Price /
  // Delivery Point choices) into this customer's cart.
  useEffect(() => {
    // Customer: restore the saved customer draft (same Drafts page as before) and hand its Additional
    // Details (date / ref / remarks) to the cart page.
    if (customerMode) {
      if (!draftId || !customerId) return;
      const cd = getCustomerDraft(draftId);
      if (cd) {
        const lines = (cd.items || []).map((it) => it.line).filter(Boolean);   // drafts saved before this change have no cart lines
        if (lines.length) replaceCart(customerId, lines);
        setDraftSession({ draftId, requestedDate: cd.requestedDate || "", refNo: cd.refNo || "", remarks: cd.remarks || "" });
      }
      return;
    }
    if (!draftId || !customerId) return;
    const d = getDraft(draftId);
    if (d && Array.isArray(d.items)) {
      replaceCart(customerId, d.items);
    }
    if (d && d.orderOptions) {
      saveOrderOptions(customerId, d.orderOptions);
    }
    // eslint-disable-next-line
  }, [draftId, customerId]);

  // Close the combined dropdown when clicking anywhere outside it.
  useEffect(() => {
    const onClick = (e) => {
      if (nameBoxRef.current && !nameBoxRef.current.contains(e.target)) setNameMenuOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  // The list now has one row per customer code, so match on id AND code.
  const rowsOfCustomer = customers.filter((c) => String(c.numberid) === String(customerId));
  const customer =
    rowsOfCustomer.find((c) => customerCode && String(c.customerCode) === String(customerCode)) ||
    rowsOfCustomer[0] || null;
  // A customer with several codes must have one chosen before ordering.
  const needsCode = !customerMode && !!customerId && !customerCode && rowsOfCustomer.length > 1;

  // Dropdown pick. The option value is "numberid|customerCode".
  const pickCustomerOption = (val) => {
    const [nid, code = ""] = String(val).split("|");
    const prev = getOrderOptions(nid).customerCode || "";
    if (String(nid) === String(customerId) && code === prev) return;
    // One cart = one customer code. Switching code with items in the cart starts a fresh cart.
    if (prev && code !== prev && getCart(nid).length > 0) {
      if (!window.confirm(`This customer's cart has items for code ${prev}. Switching to ${code} will clear the cart. Continue?`)) return;
      clearCart(nid);
      setRowQty({});
      setRowRemarks({});
    }
    saveOrderOptions(nid, { ...getOrderOptions(nid), customerCode: code });
    setParams(nid ? { areaCode, customerId: nid } : { areaCode });
  };

  const setCustomerId = (id) => {
    setParams(id ? { areaCode, customerId: id } : { areaCode });
  };
  // Picking a different area clears the customer.
  const setAreaCode = (code) => {
    setParams(code ? { areaCode: code } : {});
  };

  // Picking a search result sets BOTH the area code and the customer.
  const pickSearchedCustomer = (r) => {
    setParams({ areaCode: r.areacode, customerId: String(r.numberid) });
    setCustQuery(r.customerCode ? `${r.customerCode}-${r.shortname}` : r.shortname);
    setCustMenuOpen(false);
  };

  // Tabs are fixed - the Oracle feed only ever returns these types.
  const typeKeys = Object.keys(TYPE_GROUPS);

  // ── Server-side paging ──
  const [page, setPage] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [productsLoading, setProductsLoading] = useState(false);
  const [debouncedName, setDebouncedName] = useState("");
  const [debouncedSecondary, setDebouncedSecondary] = useState("");

  // Free text typed in Product Category (a name that is NOT in the dropdown, e.g. "strawberry")
  // filters the table by product name after a short pause. A name picked from the list uses name_terms instead.
  useEffect(() => {
    const t = setTimeout(() => { setDebouncedName(nameSel ? "" : nameQuery.trim()); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [nameQuery, nameSel]);

  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSecondary(secondaryQuery.trim()); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [secondaryQuery]);

  useEffect(() => {
    if (!customerId) return;
    // "Others" is a placeholder tab - never hit the server for it.
    if (activeSubType === "Others") {
      setProducts([]);
      setTotalRows(0);
      setProductsLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setProductsLoading(true);
    API.get("/products", {
      params: {
        source: "oracle",
        type: activeSubType,
        name_terms: nameSel ? nameSel.terms.join("|") : "",
        name_exclude: nameSel?.exclude ? 1 : 0,
        search: debouncedName,
        sort_shade: debouncedSecondary,
        page,
        per_page: PAGE_SIZE,
      },
      signal: ctrl.signal,
    })
      .then((res) => {
        const seen = new Set();
        setProducts((res.data.data || []).filter((p) => !seen.has(p.RowKey) && seen.add(p.RowKey)));
        setTotalRows(res.data.total || 0);
        setError("");
      })
      .catch((err) => {
        if (err?.code === "ERR_CANCELED" || err?.name === "CanceledError") return;
        setError("Failed to load products. Please try again.");
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setProductsLoading(false);
      });
    return () => ctrl.abort();
  }, [customerId, activeSubType, nameSel, debouncedName, debouncedSecondary, page]);

  // Full Short No / Shade lists for the selected product (not just the 100 rows on screen).
  useEffect(() => {
    if (!customerId || activeSubType === "Others") { setFilterOpts({ shades: [], sortNos: [] }); return; }
    const ctrl = new AbortController();
    API.get("/product-filter-options", {
      params: { type: activeSubType, name_terms: nameSel ? nameSel.terms.join("|") : "", name_exclude: nameSel?.exclude ? 1 : 0, search: debouncedName },
      signal: ctrl.signal,
    })
      .then((res) => setFilterOpts({ shades: res.data.shades || [], sortNos: res.data.sort_nos || [] }))
      .catch(() => { });
    return () => ctrl.abort();
  }, [customerId, activeSubType, nameSel, debouncedName]);

  const switchType = (t) => {
    setActiveType(t);
    setPage(1);
    setProducts([]);
    setTotalRows(0);
    setNameTip(null);
    setNameQuery(""); setNameSel(null); setDebouncedName(""); setNameMenuOpen(false);
    setSecondaryQuery(""); setDebouncedSecondary("");
  };

  const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
  const pageOffset = (page - 1) * PAGE_SIZE;
  const goToPage = (p) => {
    setPage(Math.min(Math.max(1, p), totalPages));
    leftScrollRef.current?.scrollTo({ top: 0 });
    rightScrollRef.current?.scrollTo({ top: 0 });
    singleScrollRef.current?.scrollTo({ top: 0 });
  };

  // Reset both table halves to the top whenever the rendered rows change.
  useLayoutEffect(() => {
    if (leftScrollRef.current) leftScrollRef.current.scrollTop = 0;
    if (rightScrollRef.current) rightScrollRef.current.scrollTop = 0;
    if (singleScrollRef.current) singleScrollRef.current.scrollTop = 0;
  }, [products]);

  // Fresh search per Type/SubType, not carried over.
  useEffect(() => {
    setNameQuery("");
    setNameSel(null);
    setNameMenuOpen(false);
    setSecondaryQuery("");
    // Blouse is always sold by Pieces; everything else defaults to Box.
    setUomFilter(activeSubType === "Blouse" ? "Pieces" : "Box");
  }, [activeSubType]);

  // Product Name dropdown: the names from the client's list for the open tab, typed text just narrows them.
  const nameOptions = useMemo(() => {
    const q = nameSel ? "" : nameQuery.trim().toLowerCase();   // a picked name shows the whole list again
    const all = PRODUCT_NAME_OPTIONS[activeSubType] || [];
    return q ? all.filter((o) => o.label.toLowerCase().includes(q)) : all;
  }, [activeSubType, nameQuery, nameSel]);

  // The list opens when nothing is typed, a name is picked, or the typed text matches a name.
  // Any other typed word (e.g. "strawberry") has no list entry: it just filters the table.
  const showNameMenu = nameMenuOpen && (!!nameSel || !nameQuery.trim() || nameOptions.length > 0);

  const pickName = (opt) => {
    setNameSel(opt);          // null = all products of the tab
    setNameQuery(opt ? opt.label : "");
    setNameMenuOpen(false);
    setSecondaryQuery("");    // a Shade typed for another product must not linger
    setPage(1);
  };

  // Short No / Shade suggestions: every Shade of the chosen product, ascending (1 to 650 first, then the
  // other shades), then the Short Nos. Falls back to the rows on screen if the list could not be loaded.
  const sortShadeOptions = useMemo(() => {
    if (filterOpts.shades.length || filterOpts.sortNos.length) return [...filterOpts.shades, ...filterOpts.sortNos];
    const vals = [];
    products.forEach((p) => {
      if (p.ShadeNo) vals.push(String(p.ShadeNo));
      if (p.SortNo) vals.push(String(p.SortNo));
    });
    return Array.from(new Set(vals));
  }, [filterOpts, products]);

  // Filtering happens on the server - `products` is already the filtered page.
  const tableProducts = products;

  const half = Math.ceil(tableProducts.length / 2);
  const leftRows = useMemo(() => tableProducts.slice(0, half).map((p, i) => ({ p, i: pageOffset + i })), [tableProducts, half, pageOffset]);
  const rightRows = useMemo(() => tableProducts.slice(half).map((p, i) => ({ p, i: pageOffset + i + half })), [tableProducts, half, pageOffset]);

  const inCartQty = (productId) => cart.find((l) => l.key === String(productId))?.qty || 0;

  // Rows start at 0, except products already in the cart, which show
  // the quantity actually added.
  const getRowQty = (id) => (rowQty[id] !== undefined ? rowQty[id] : inCartQty(id));
  const setRowQtyFor = (product, qty) => {
    const max = blouseMaxQty(product);                 // stock limit (Infinity when unknown)
    const n = Math.max(0, qty);
    if (n > max) {
      const avail = availMtr[product.RowKey];
      setNotice(max <= 0
        ? "No stock available for this shade."
        : `Only ${avail} Mtr available — maximum ${max} pcs at ${Number(getRowMtr(product.RowKey)) || 0} Mtr per Qty.`);
    }
    setRowQty((prev) => ({ ...prev, [product.RowKey]: Math.min(n, max) }));
  };

  const getRowRemarks = (id) => rowRemarks[id] ?? "";
  const setRowRemarksFor = (id, val) => setRowRemarks((prev) => ({ ...prev, [id]: val }));
  const isBlouseTab = activeSubType === "Blouse";
  // Default Mtr per Qty comes from the "Default Mtr" dropdown; typing a different value on a row overrides it.
  const blouseDefaultMtr = MTR_PRESETS.find((p) => p.value === mtrPreset)?.mtr || 0;

  const cartLine = (id) => cart.find((l) => l.key === String(id));
  const getRowMtr = (id) => (rowMtr[id] !== undefined ? rowMtr[id] : (cartLine(id)?.mtrPerQty ?? blouseDefaultMtr));
  const setRowMtrFor = (id, val) => setRowMtr((prev) => ({ ...prev, [id]: val }));
  const getQty50 = (id) => (rowQty50[id] !== undefined ? rowQty50[id] : (cartLine(id)?.qty50 || 0));
  const getQty100 = (id) => (rowQty100[id] !== undefined ? rowQty100[id] : (cartLine(id)?.qty100 || 0));
  // ── Stock limits (staff screens only — customers can't see stock) ──
  const isNum = (v) => typeof v === "number" && !isNaN(v);
  // Blouse: most pieces that fit in the available metres at this row's Mtr per Qty.
  const blouseMaxQty = (product) => {
    const avail = availMtr[product.RowKey];
    if (customerMode || !isNum(avail)) return Infinity;      // stock unknown → can't limit
    if (avail <= 0) return 0;
    const mtrPer = Number(getRowMtr(product.RowKey)) || 0;
    if (mtrPer <= 0) return Infinity;                        // Mtr per Qty not typed yet
    return Math.floor(avail / mtrPer);
  };
  // Dhoti: available cases per pack size (50 / 100 pcs).
  const caseMax = (id, size) => {
    if (customerMode) return Infinity;
    const v = packing[id]?.[size === 50 ? "avail50" : "avail100"];
    return isNum(v) ? Math.max(0, v) : Infinity;
  };

  const setQty50For = (id, v) => {
    const max = caseMax(id, 50);
    const n = Math.max(0, parseInt(v, 10) || 0);
    if (n > max) setNotice(max <= 0 ? "No stock available in 50 Pcs cases." : `Only ${max} case(s) of 50 Pcs available.`);
    setRowQty50((prev) => ({ ...prev, [id]: Math.min(n, max) }));
  };
  const setQty100For = (id, v) => {
    const max = caseMax(id, 100);
    const n = Math.max(0, parseInt(v, 10) || 0);
    if (n > max) setNotice(max <= 0 ? "No stock available in 100 Pcs cases." : `Only ${max} case(s) of 100 Pcs available.`);
    setRowQty100((prev) => ({ ...prev, [id]: Math.min(n, max) }));
  };

  // Metres + available cases per 50-pcs / 100-pcs case from Oracle PACKINGSLIP, for the rows on screen.
  useEffect(() => {
    if (!products.length || activeSubType === "Blouse" || activeSubType === "Others") return;
    const need = products.filter((p) => !packing[p.RowKey]);
    if (!need.length) return;
    let cancelled = false;
    API.post("/packing-meters", {
      items: need.map((p) => ({ rowKey: p.RowKey, id: p.Id, sortNo: p.SortNo, shadeNo: p.ShadeNo || "", name: p.Name || "" })),
    })
      .then((res) => { if (!cancelled) setPacking((prev) => ({ ...prev, ...res.data })); })
      .catch(() => { });
    return () => { cancelled = true; };
    // eslint-disable-next-line
  }, [products, activeSubType]);

  // Blouse: available metres for the rows on screen.
  useEffect(() => {
    if (customerMode || !products.length || activeSubType !== "Blouse") return;
    const need = products.filter((p) => availMtr[p.RowKey] === undefined);
    if (!need.length) return;
    let cancelled = false;
    API.post("/blouse-available", {
      items: need.map((p) => ({ rowKey: p.RowKey, sortNo: p.SortNo, shadeNo: p.ShadeNo || "" })),
    })
      .then((res) => { if (!cancelled) setAvailMtr((prev) => ({ ...prev, ...res.data })); })
      .catch(() => { });
    return () => { cancelled = true; };
    // eslint-disable-next-line
  }, [products, activeSubType]);

  // Change one type's Tax / CD Flag / Price (e.g. Dhoti) or the order's Delivery Point.
  const setTypeOpt = (type, patch) => {
    const cur = getOrderOptions(customerId);
    saveOrderOptions(customerId, { ...cur, types: { ...cur.types, [type]: { ...cur.types[type], ...patch } } });
  };

  const setDeliveryPointOpt = (dp) => saveOrderOptions(customerId, { ...getOrderOptions(customerId), deliveryPoint: dp });
  const setAgentOpt = (code) => saveOrderOptions(customerId, {
    ...getOrderOptions(customerId),
    agentCode: code,
    agentName: agents.find((a) => a.code === code)?.name || "",
  });

  // ONE Payment method for the whole order: the chosen code is copied onto every garment type.
  const setPaymentAll = (code) => {
    const cur = getOrderOptions(customerId);
    saveOrderOptions(customerId, {
      ...cur,
      types: Object.fromEntries(Object.entries(cur.types).map(([t, v]) => [t, { ...v, paymentMethod: code }])),
    });
  };

  // "+ Add": alerts if no quantity has been entered for the row.
  const addRowToCart = (product) => {
    if (!customerId) { setError("Select a customer first."); return; }
    if (needsCode) { window.alert("This customer has more than one customer code. Please select the code in the Customer dropdown."); return; }
    let qty, extra;
    if (isBlouseTab) {
      qty = getRowQty(product.RowKey);
      if (qty <= 0) { window.alert("Please select at least one product quantity."); return; }
      const mtrPer = Number(getRowMtr(product.RowKey)) || 0;
      if (mtrPer <= 0) { window.alert("Please enter the Mtr per Qty."); return; }
      const avail = availMtr[product.RowKey];
      if (!customerMode && isNum(avail)) {
        if (avail <= 0) { window.alert("No stock available for this shade."); return; }
        if (qty * mtrPer > avail) {
          window.alert(`Only ${avail} Mtr available.\nYou asked for ${qty} × ${mtrPer} = ${qty * mtrPer} Mtr.\nMaximum is ${Math.floor(avail / mtrPer)} pcs.`);
          return;
        }
      }
      extra = { mtrPerQty: mtrPer };   // total = qty × Mtr per Qty (e.g. 2 × 14 = 28 Mtr)
    } else {
      const q50 = getQty50(product.RowKey);
      const q100 = getQty100(product.RowKey);
      qty = q50 + q100;
      if (qty <= 0) { window.alert("Please enter a quantity in 50 Pcs and/or 100 Pcs."); return; }
      if (!customerMode) {
        const a50 = caseMax(product.RowKey, 50);
        const a100 = caseMax(product.RowKey, 100);
        if (q50 > a50) { window.alert(a50 <= 0 ? "No stock available in 50 Pcs cases." : `Only ${a50} case(s) of 50 Pcs available.`); return; }
        if (q100 > a100) { window.alert(a100 <= 0 ? "No stock available in 100 Pcs cases." : `Only ${a100} case(s) of 100 Pcs available.`); return; }
      }
      const pk = packing[product.RowKey] || {};
      if (!(pk.mtr50 > 0) && !(pk.mtr100 > 0)) {
        if (!window.confirm("No case meters were found for this product, so Total Mtr will be 0. Add anyway?")) return;
      }
      extra = { qty50: q50, qty100: q100, mtr50: pk.mtr50 || 0, mtr100: pk.mtr100 || 0, packingCode: pk.code || undefined };
    }
    // Delivery Point is still required when the customer has any.
    if (!customerMode && deliveryPoints.length > 0 && !orderOptions.deliveryPoint) {
      window.alert("Please select the Delivery Point in Customer Information first.");
      return;
    }
    addToCart(customerId, { product, qty, uom: uomFilter, remarks: getRowRemarks(product.RowKey), ...extra });
    setNotice(`Added ${qty} × ${product.Name} to cart.`);
    setJustAddedId(product.RowKey);
    setTimeout(() => setJustAddedId((cur) => (cur === product.RowKey ? null : cur)), 1400);
  };

  // Wipes this customer's cart (with a confirm prompt).
  const handleClearCart = () => {
    if (!customerId || cart.length === 0) return;
    if (!window.confirm("Clear all items from this customer's cart? This can't be undone.")) return;
    clearCart(customerId);
    setRowQty({});
    setRowRemarks({});
    setNotice("Cart cleared.");
  };

  // Snapshots the cart into a draft (updating in place if resumed), then
  // empties the live cart and hands off to My Drafts.
  const handleSaveDraft = () => {
    if (!customerId) { window.alert("Please select a customer first."); return; }
    if (cart.length === 0) { window.alert("Please select at least one product."); return; }
    setError("");
    setSavingDraft(true);
    try {
      // Customer: save into the customer's own Drafts list (/customer/drafts), keeping any Additional Details.
      if (customerMode) {
        const sess = getDraftSession() || {};
        saveCustomerDraft({
          id: draftId || sess.draftId || undefined,
          customerName: customer?.shortname || "Customer",
          requestedDate: sess.requestedDate || "",
          refNo: sess.refNo || "",
          remarks: sess.remarks || "",
          items: cart.map((l) => ({ productId: l.key, code: l.product?.Code, name: l.product?.Name, subType: l.product?.SubType, qty: l.qty, line: l })),
        });
        clearCart(customerId);
        clearDraftSession();
        setRowQty({});
        setRowRemarks({});
        navigate("/customer/drafts");
        return;
      }
      const existing = draftId ? getDraft(draftId) : null;
      if (existing) {
        updateDraft(draftId, { items: cart, orderOptions });
      } else {
        saveDraft({
          customerId,
          customerName: customer?.shortname,
          customerCode: customer?.customerCode || "",
          items: cart, orderOptions,
        });
      }
      clearCart(customerId);
      setRowQty({});
      setRowRemarks({});
      navigate("/end-user/drafts", {
        state: { notice: "Saved as a draft. Find it any time under My Drafts." },
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleViewCart = () => {
    // Customer: no Tax / Payment / CD / Price / Delivery Point — just review the cart and send it to the sales officer.
    if (customerMode) {
      if (cart.length === 0) { alert("Add at least one product to your cart first."); return; }
      navigate("/customer/enquiry");
      return;
    }
    if (!customerId) { window.alert("Please select a customer first."); return; }
    if (needsCode) { window.alert("This customer has more than one customer code. Please select the code in the Customer dropdown."); return; }
    if (cart.length === 0) {
      window.alert("Please select at least one product.");
      return;
    }
    // Every garment type in the cart needs a Tax.
    const missingTax = [...new Set(
      cart
        .filter((l) => !orderOptions.types[optionTypeOf(l.product?.SubType)]?.taxTemplate)
        .map((l) => optionTypeOf(l.product?.SubType))
    )];
    if (missingTax.length > 0) {
      window.alert(`Please select the Tax for ${missingTax.join(", ")} before continuing. Open that tab and choose the Tax in Customer Information.`);
      return;
    }
    // Every garment type in the cart also needs a Payment method.
    // ONE Payment method for the whole order.
    const hasPayment = cart.every((l) => orderOptions.types[optionTypeOf(l.product?.SubType)]?.paymentMethod);
    if (cart.length > 0 && !hasPayment) {
      window.alert("Please select the Payment method in Customer Information before continuing.");
      return;
    }
    navigate(`/end-user/order-cart?customerId=${customerId}${areaCode && areaCode !== "ALL" ? `&areaCode=${areaCode}` : ""}${draftId ? `&draftId=${draftId}` : ""}`);
  };

  const selectedCount = cart.length;
  const totalQty = cart.reduce((sum, l) => sum + l.qty, 0);

  const S = {
    pickerCard: { background: themeG.card, border: `1px solid ${themeG.border}`, borderRadius: 14, padding: "18px 22px", marginBottom: 20, boxShadow: "0 4px 16px rgba(15,33,56,0.06)" },
    pickerLabel: { fontSize: 10.5, fontWeight: 700, color: themeG.textLabel, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6, display: "block" },
    pickerSelect: { width: "100%", maxWidth: 420, padding: "10px 13px", borderRadius: 9, border: `1px solid ${themeG.border}`, fontSize: 14, fontFamily: FONT, color: themeG.textMain, background: themeG.bg, outline: "none" },
    pickerDivider: { borderTop: `1px solid ${themeG.border}`, margin: "18px 0" },

    infoCard: { background: themeG.card, border: `1px solid ${themeG.border}`, padding: "18px 22px", marginBottom: 20, boxShadow: "0 4px 16px rgba(15,33,56,0.06)", borderRadius: 14 },
    infoTitle: { display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 700, color: themeG.textMain, margin: "0 0 16px" },
    infoGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 16 },
    infoLabel: { fontSize: 10.5, fontWeight: 700, color: themeG.textLabel, textTransform: "uppercase", letterSpacing: "0.06em", margin: "0 0 4px" },
    infoValue: { fontSize: 14, fontWeight: 700, color: themeG.textMain, margin: 0, wordBreak: "break-word", overflowWrap: "anywhere" },

    tabRow: { display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 18 },
    tab: (active, color) => ({
      display: "flex", alignItems: "center", gap: 8, padding: "12px 22px", borderRadius: 10,
      border: "none", cursor: "pointer", fontFamily: FONT, fontSize: 13.5, fontWeight: 700,
      background: active ? color : themeG.card, color: active ? "#fff" : themeG.textMain,
      boxShadow: active ? `0 4px 14px ${color}55` : `0 2px 8px rgba(15,33,56,0.06)`,
    }),

    subTabRow: { display: "flex", gap: 8, flexWrap: "wrap", marginTop: -8, marginBottom: 18, paddingLeft: 4 },
    subTab: (active) => ({
      padding: "7px 16px", borderRadius: 16, border: "1.5px solid",
      cursor: "pointer", fontFamily: FONT, fontSize: 12.5, fontWeight: 600,
      background: active ? "rgba(31,92,153,0.10)" : "transparent",
      color: active ? themeG.accent : themeG.textSub,
      borderColor: active ? themeG.accent : themeG.border,
    }),

    // Combined Product Name search + dropdown
    comboWrap: { position: "relative", marginBottom: 14 },
    comboLabel: { fontSize: 11, fontWeight: 700, color: themeG.textLabel, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6, display: "block" },
    comboInput: { width: "100%", boxSizing: "border-box", padding: "11px 13px", borderRadius: 9, border: `1px solid ${themeG.border}`, fontSize: 14, fontFamily: FONT, color: themeG.textMain, background: themeG.card, outline: "none" },
    comboMenu: { position: "absolute", zIndex: 5, top: "calc(100% + 6px)", left: 0, right: 0, maxHeight: 220, overflowY: "auto", background: themeG.card, border: `1px solid ${themeG.border}`, borderRadius: 9, boxShadow: "0 8px 24px rgba(15,33,56,0.14)" },
    comboItem: { padding: "9px 14px", fontSize: 13.5, color: themeG.textMain, cursor: "pointer", fontFamily: FONT },
    comboEmpty: { padding: "10px 14px", fontSize: 12.5, color: themeG.textSub, fontStyle: "italic" },

    filterRow: { display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 },
    filterCol: { flex: "1 1 240px", minWidth: 200 },
    filterColNarrow: { flex: "0 1 160px", minWidth: 140 },
    filterLabel: { fontSize: 11, fontWeight: 700, color: themeG.textLabel, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6, display: "block" },
    filterInput: { width: "100%", boxSizing: "border-box", padding: "10px 13px", borderRadius: 9, border: `1px solid ${themeG.border}`, fontSize: 13.5, fontFamily: FONT, color: themeG.textMain, background: themeG.card, outline: "none" },
    filterSelect: { width: "100%", boxSizing: "border-box", padding: "10px 13px", borderRadius: 9, border: `1px solid ${themeG.border}`, fontSize: 13.5, fontFamily: FONT, color: themeG.textMain, background: themeG.card, outline: "none", maxWidth: 160 },

    tableCard: { background: themeG.card, border: `1px solid ${themeG.border}`, borderRadius: 14, overflow: "hidden", boxShadow: "0 4px 16px rgba(15,33,56,0.06)" },
    // alignItems: flex-start so a shorter half doesn't stretch into a blank block.
    tableSplitRow: { display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" },
    tableCardHalf: { background: themeG.card, border: `1px solid ${themeG.border}`, borderRadius: 14, overflow: "hidden", boxShadow: "0 4px 16px rgba(15,33,56,0.06)", flex: "1 1 360px", minWidth: 320 },
    tableScroll: { maxHeight: 420, overflowY: "auto", overflowX: "auto" },
    table: { width: "100%", minWidth: 1040, borderCollapse: "collapse" },
    th: { textAlign: "center", padding: "4px 12px", height: 30, lineHeight: 1.2, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "#FFFFFF", background: "#1F3A63", borderBottom: `1px solid ${themeG.border}`, position: "sticky", top: 0, zIndex: 1, whiteSpace: "nowrap" },
    thHead: { textAlign: "center", padding: "4px 12px", height: 30, lineHeight: 1.2, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "#FFFFFF", background: "#1F3A63", borderBottom: `1px solid ${themeG.border}`, whiteSpace: "nowrap" },
    td: { padding: "12px 16px", fontSize: 13.5, color: themeG.textMain, borderBottom: `1px solid ${themeG.border}`, whiteSpace: "nowrap", textAlign: "center" },
    tdWrap: { padding: "12px 16px", fontSize: 13, color: themeG.textSub, borderBottom: `1px solid ${themeG.border}`, whiteSpace: "normal", width: 300, minWidth: 260, maxWidth: 340, lineHeight: 1.4, textAlign: "center" },
    swatch: (c) => ({ width: 20, height: 20, borderRadius: "50%", background: c, border: "1.5px solid rgba(0,0,0,0.14)", display: "inline-block", verticalAlign: "middle" }),
    shadeNo: { fontSize: 13, fontWeight: 400, color: themeG.textMain },

    qtyBox: { display: "flex", alignItems: "center", justifyContent: "center", gap: 6 },
    qtyBtn: { width: 32, height: 32, borderRadius: 8, border: `1px solid ${themeG.border}`, background: themeG.bg, color: themeG.textMain, fontSize: 16, fontWeight: 700, cursor: "pointer" },
    qtyInput: { width: 72, textAlign: "center", padding: "8px 6px", borderRadius: 8, border: `1px solid ${themeG.border}`, fontSize: 15, fontFamily: FONT, color: themeG.textMain, background: themeG.card, outline: "none" },
    remarksInput: { width: 110, padding: "6px 8px", borderRadius: 7, border: `1px solid ${themeG.border}`, fontSize: 12.5, fontFamily: FONT, color: themeG.textMain, background: themeG.card, outline: "none", textAlign: "center" },
    addBtn: { padding: "7px 16px", borderRadius: 8, border: "none", background: themeG.accent, color: "#fff", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT },
    addedBtn: { padding: "7px 16px", borderRadius: 8, border: "none", background: "#16A34A", color: "#fff", fontSize: 12.5, fontWeight: 700, fontFamily: FONT },
    inCartNote: { fontSize: 10.5, color: themeG.textSub },

    // Compact variants for the Blouse split tables only.
    tableShade: { width: "100%", borderCollapse: "collapse", tableLayout: "fixed" },
    thShade: { textAlign: "center", padding: "10px 5px", fontSize: 9.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.02em", color: "#FFFFFF", background: "#1F3A63", borderBottom: `1px solid ${themeG.border}`, position: "sticky", top: 0, zIndex: 1 },
    tdShade: { padding: "8px 5px", fontSize: 12, color: themeG.textMain, borderBottom: `1px solid ${themeG.border}`, textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
    tdShadeFull: { padding: "8px 5px", fontSize: 12, color: themeG.textMain, borderBottom: `1px solid ${themeG.border}`, textAlign: "center", whiteSpace: "normal", overflowWrap: "anywhere", lineHeight: 1.25 },
    tableScrollShade: { maxHeight: 380, overflowY: "auto", overflowX: "hidden" },
    qtyBoxShade: { display: "flex", alignItems: "center", justifyContent: "center", gap: 3 },
    qtyBtnShade: { width: 20, height: 20, borderRadius: 6, border: `1px solid ${themeG.border}`, background: themeG.bg, color: themeG.textMain, fontSize: 12, fontWeight: 700, cursor: "pointer", flexShrink: 0 },
    qtyInputShade: { width: 32, textAlign: "center", padding: "3px 2px", borderRadius: 6, border: `1px solid ${themeG.border}`, fontSize: 11.5, fontFamily: FONT, color: themeG.textMain, background: themeG.card, outline: "none" },
    remarksInputShade: { width: "100%", boxSizing: "border-box", padding: "4px 5px", borderRadius: 6, border: `1px solid ${themeG.border}`, fontSize: 10.5, fontFamily: FONT, color: themeG.textMain, background: themeG.card, outline: "none", textAlign: "center" },
    addBtnShade: { padding: "5px 8px", borderRadius: 6, border: "none", background: themeG.accent, color: "#fff", fontSize: 10.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT, whiteSpace: "nowrap" },
    addedBtnShade: { padding: "5px 8px", borderRadius: 6, border: "none", background: "#16A34A", color: "#fff", fontSize: 10.5, fontWeight: 700, fontFamily: FONT, whiteSpace: "nowrap" },

    // Hover card showing the full product name
    nameTip: { position: "fixed", zIndex: 1000, transform: "translateX(-50%)", maxWidth: 320, padding: "10px 14px", borderRadius: 10, background: "#1F3A63", color: "#fff", fontSize: 13, fontWeight: 600, lineHeight: 1.4, boxShadow: "0 8px 24px rgba(15,33,56,0.28)", pointerEvents: "none", wordBreak: "break-word", textAlign: "center" },

    layout: { display: "block" },
    pagerRow: { display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginTop: 12, fontSize: 12.5, color: themeG.textSub },
    pagerBtns: { display: "flex", alignItems: "center", gap: 6 },
    pagerBtn: (disabled) => ({ padding: "6px 12px", borderRadius: 8, border: `1px solid ${themeG.border}`, background: themeG.card, color: themeG.textMain, fontSize: 12.5, fontWeight: 600, fontFamily: FONT, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.45 : 1 }),

    // Horizontal Cart Summary (below table)
    summaryCard: { background: themeG.card, border: `1px solid ${themeG.border}`, borderRadius: 14, padding: "20px 24px", marginTop: 20, boxShadow: "0 4px 16px rgba(15,33,56,0.06)" },
    summaryHeaderRow: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 },
    sidebarTitle: { display: "flex", alignItems: "center", gap: 8, fontSize: 14.5, fontWeight: 700, color: themeG.textMain, margin: 0 },
    clearCartLink: { border: "none", background: "transparent", color: "#B23A3A", fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT, padding: 0, opacity: cart.length === 0 ? 0.4 : 1, pointerEvents: cart.length === 0 ? "none" : "auto" },

    statsRow: { display: "flex", flexWrap: "wrap", borderTop: `1px solid ${themeG.border}`, borderBottom: `1px solid ${themeG.border}`, padding: "16px 0", marginBottom: 16 },
    statBlock: { flex: "1 1 160px", padding: "0 24px", borderRight: `1px solid ${themeG.border}` },
    statBlockLast: { flex: "2 1 320px", padding: "0 24px" },
    statLabel: { fontSize: 11.5, color: themeG.textSub, fontWeight: 600 },
    statValue: { fontSize: 18, fontWeight: 700, color: themeG.textMain },

    itemsWrap: { display: "flex", flexWrap: "wrap", gap: 8, maxHeight: 96, overflowY: "auto", marginTop: 4 },
    itemChip: { display: "inline-flex", alignItems: "center", gap: 4, padding: "5px 10px", borderRadius: 20, background: themeG.bg, border: `1px solid ${themeG.border}`, fontSize: 12, color: themeG.textMain, whiteSpace: "nowrap" },
    lineItemSub: { color: themeG.textSub, fontSize: 11 },
    emptyNote: { fontSize: 12.5, color: themeG.textSub, fontStyle: "italic" },

    categoryRow: { display: "flex", flexWrap: "wrap", gap: 6, marginTop: 9 },
    categoryChip: { display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 10px 3px 4px", borderRadius: 20, background: themeG.bg, border: `1px solid ${themeG.border}`, fontSize: 11, fontWeight: 600, color: themeG.textSub },
    categoryChipCount: { display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: 18, height: 18, padding: "0 5px", borderRadius: 20, background: themeG.accent, color: "#fff", fontSize: 10.5, fontWeight: 700 },

    actionsRow: { display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "flex-end" },
    draftsBtn: { padding: "10px 18px", borderRadius: 9, border: `1px solid ${themeG.border}`, background: "transparent", color: themeG.textSub, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: FONT },
    saveDraftBtn: { padding: "10px 18px", borderRadius: 9, border: `1px solid ${themeG.border}`, background: themeG.card, color: themeG.textMain, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: FONT },
    viewCartBtn: { padding: "10px 22px", borderRadius: 9, border: "none", background: BRAND.green, color: "#fff", fontSize: 13.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT },
  };

  // One of the two side-by-side Blouse tables. <colgroup> gives Product
  // Name the most room and shrinks S.No / UOM, so there's less dead space.
  const renderShadeTable = (rows, scrollRef, onScroll) => (
    <div style={S.tableCardHalf}>
      <div style={S.tableScrollShade} ref={scrollRef} onScroll={onScroll}>
        <table style={S.tableShade}>
          <colgroup>
            <col style={{ width: "6%" }} />
            <col style={{ width: "7%" }} />
            <col style={{ width: "14%" }} />
            <col style={{ width: "8%" }} />
            <col style={{ width: "8%" }} />
            {!customerMode && <col style={{ width: "9%" }} />}
            <col style={{ width: "8%" }} />
            <col style={{ width: "16%" }} />
            <col style={{ width: "13%" }} />
            <col style={{ width: "11%" }} />
          </colgroup>
          <thead>
            <tr>
              <th style={S.thShade}>S.No</th>
              <th style={S.thShade}>Short No</th>
              <th style={S.thShade}>{shadeOrBorderLabel(activeSubType)}</th>
              <th style={S.thShade}>Product Name</th>
              <th style={S.thShade}>UOM</th>
              {!customerMode && <th style={S.thShade}>Available Mtr</th>}
              <th style={S.thShade}>Mtr Per Qty</th>
              <th style={S.thShade}>Quantity</th>
              <th style={S.thShade}>Remarks</th>
              <th style={S.thShade}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, i }) => {
              const qty = getRowQty(p.RowKey);
              const already = inCartQty(p.RowKey);
              const outOfStock = !customerMode && isNum(availMtr[p.RowKey]) && availMtr[p.RowKey] <= 0;
              return (
                <tr key={p.RowKey}>
                  <td style={S.tdShade}>{i + 1}</td>
                  <td
                    style={{ ...S.tdShade, cursor: "default" }}
                    onMouseEnter={(e) => showCodeTip(e, p)}
                    onMouseLeave={hideNameTip}
                  >
                    {sortNoFor(p)}
                  </td>
                  <td style={S.tdShadeFull}><span style={S.shadeNo}>{dummyShadeNo(p, i)}</span></td>
                  <td
                    style={{ ...S.tdShade, cursor: "default" }}
                    onMouseEnter={(e) => showNameTip(e, p.Name)}
                    onMouseLeave={hideNameTip}
                  >
                    {p.Name}
                  </td>
                  <td style={S.tdShade}>{uomLabel(uomFilter)}</td>
                  {!customerMode && <td style={S.tdShade}>{availMtr[p.RowKey] ?? "—"}</td>}
                  <td style={S.tdShade}>
                    <input
                      style={{ ...S.qtyInputShade, width: "100%", maxWidth: 46, boxSizing: "border-box" }}
                      type="text"
                      inputMode="decimal"
                      value={getRowMtr(p.RowKey)}
                      onChange={(e) => setRowMtrFor(p.RowKey, e.target.value.replace(/[^\d.]/g, ""))}
                    />
                  </td>
                  <td style={S.tdShade}>
                    <div style={S.qtyBoxShade}>
                      <button style={S.qtyBtnShade} onClick={() => setRowQtyFor(p, qty - 1)}>−</button>
                      <input
                        style={S.qtyInputShade}
                        type="number"
                        min={0}
                        max={p.Quantity ?? undefined}
                        placeholder="0"
                        value={qty === 0 ? "" : qty}
                        onChange={(e) => setRowQtyFor(p, parseInt(e.target.value, 10) || 0)}
                      />
                      <button style={S.qtyBtnShade} onClick={() => setRowQtyFor(p, qty + 1)}>+</button>
                    </div>
                  </td>
                  <td style={S.tdShade}>
                    <input
                      type="text"
                      placeholder="Remarks"
                      value={getRowRemarks(p.RowKey)}
                      onChange={(e) => setRowRemarksFor(p.RowKey, e.target.value)}
                      style={S.remarksInputShade}
                    />
                  </td>
                  <td style={S.tdShade}>
                    <button
                      disabled={outOfStock}
                      style={{ ...(justAddedId === p.RowKey ? S.addedBtnShade : S.addBtnShade), ...(outOfStock ? { opacity: 0.45, cursor: "not-allowed" } : {}) }}
                      onClick={() => addRowToCart(p)}>
                      {outOfStock ? "No stock" : justAddedId === p.RowKey ? "✓ Added" : "+ Add"}
                    </button>
                    {already > 0 && <p style={S.inCartNote}>In cart: {already}</p>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  // Single, unsplit table — used for every Sub-type EXCEPT Blouse.
  const renderSingleTable = (rows) => (
    <div style={S.tableCard}>
      <div ref={singleScrollRef} style={S.tableScroll} onScroll={hideNameTip}>
        <table style={{ ...S.table, width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
          {/* The whole header sticks as ONE block, so both rows always stay together. */}
          <thead style={{ position: "sticky", top: 0, zIndex: 3 }}>
            <tr>
              <th style={S.thHead} rowSpan={2}>S.No</th>
              <th style={S.thHead} rowSpan={2}>Short No</th>
              <th style={S.thHead} rowSpan={2}>{shadeOrBorderLabel(activeSubType)}</th>
              <th style={S.thHead} rowSpan={2}>Product Name</th>
              <th style={S.thHead} rowSpan={2}>UOM</th>
              {!customerMode && <th style={S.thHead} colSpan={2}>Available Qty</th>}
              <th style={S.thHead} colSpan={2}>Requested Qty</th>
              <th style={S.thHead} rowSpan={2}>Remarks</th>
              <th style={S.thHead} rowSpan={2}>Actions</th>
            </tr>
            <tr>
              {!customerMode && (<>
                <th style={S.thHead}>50 Pcs</th>
                <th style={S.thHead}>100 Pcs</th>
              </>)}
              <th style={S.thHead}>50 Pcs</th>
              <th style={S.thHead}>100 Pcs</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => {
              const qty = getRowQty(p.RowKey);
              const already = inCartQty(p.RowKey);
              const outOfStock = !customerMode && caseMax(p.RowKey, 50) === 0 && caseMax(p.RowKey, 100) === 0;
              return (
                <tr key={p.RowKey}>
                  <td style={S.td}>{pageOffset + i + 1}</td>
                  <td
                    style={{ ...S.td, cursor: "default" }}
                    onMouseEnter={(e) => showCodeTip(e, p)}
                    onMouseLeave={hideNameTip}
                  >
                    {sortNoFor(p)}
                  </td>
                  <td style={S.td}><span style={S.shadeNo}>{dummyShadeNo(p, i)}</span></td>
                  <td
                    style={{ ...S.td, cursor: "default" }}
                    onMouseEnter={(e) => showNameTip(e, p.Name)}
                    onMouseLeave={hideNameTip}
                  >
                    {p.Name}
                  </td>
                  <td style={S.td}>{uomLabel(uomFilter)}</td>
                  {!customerMode && <td style={S.td}>{packing[p.RowKey]?.avail50 ?? "—"}</td>}
                  {!customerMode && <td style={S.td}>{packing[p.RowKey]?.avail100 ?? "—"}</td>}
                  {(() => {
                    {/* <td style={S.td}>{uomLabel(uomFilter)}</td>
                  <td style={S.td} colSpan={2}>{p.RowKey} | {Object.keys(packing).length}</td>
                  {(() => { */}
                    const pk = packing[p.RowKey] || {};
                    const q50 = getQty50(p.RowKey);
                    const q100 = getQty100(p.RowKey);
                    return (
                      <>
                        <td style={S.td}>
                          <div style={S.qtyBox}>
                            <button style={S.qtyBtn} onClick={() => setQty50For(p.RowKey, q50 - 1)}>−</button>
                            <input style={{ ...S.qtyInput, width: 56 }} type="number" min={0} placeholder="0"
                              value={q50 === 0 ? "" : q50} onChange={(e) => setQty50For(p.RowKey, e.target.value)} />
                            <button style={S.qtyBtn} onClick={() => setQty50For(p.RowKey, q50 + 1)}>+</button>
                          </div>
                          <p style={S.inCartNote}>{pk.mtr50 ? `${pk.source === "name" ? "~" : ""}${pk.mtr50} Mtr / case` : ""}</p>
                        </td>
                        <td style={S.td}>
                          <div style={S.qtyBox}>
                            <button style={S.qtyBtn} onClick={() => setQty100For(p.RowKey, q100 - 1)}>−</button>
                            <input style={{ ...S.qtyInput, width: 56 }} type="number" min={0} placeholder="0"
                              value={q100 === 0 ? "" : q100} onChange={(e) => setQty100For(p.RowKey, e.target.value)} />
                            <button style={S.qtyBtn} onClick={() => setQty100For(p.RowKey, q100 + 1)}>+</button>
                          </div>
                          <p style={S.inCartNote}>{pk.mtr100 ? `${pk.source === "name" ? "~" : ""}${pk.mtr100} Mtr / case` : ""}</p>
                        </td>
                      </>
                    );
                  })()}
                  <td style={S.td}>
                    <input
                      type="text"
                      placeholder="Remarks"
                      value={getRowRemarks(p.RowKey)}
                      onChange={(e) => setRowRemarksFor(p.RowKey, e.target.value)}
                      style={S.remarksInput}
                    />
                  </td>
                  <td style={S.td}>
                    <button
                      disabled={outOfStock}
                      style={{ ...(justAddedId === p.RowKey ? S.addedBtn : S.addBtn), ...(outOfStock ? { opacity: 0.45, cursor: "not-allowed" } : {}) }}
                      onClick={() => addRowToCart(p)}>
                      {outOfStock ? "No stock" : justAddedId === p.RowKey ? "✓ Added" : "+ Add"}
                    </button>
                    {already > 0 && <p style={S.inCartNote}>Already in cart: {already}</p>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  if (loading) {
    return (
      <Shell>
        <div style={{ padding: 40, textAlign: "center", color: themeG.textSub, fontSize: 13 }}>Loading…</div>
      </Shell>
    );
  }

  return (
    <Shell>
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
      <div style={{ maxWidth: "100%", overflowX: "hidden", boxSizing: "border-box" }}>

        {/* Select Customer + Customer Information */}
        <div style={S.pickerCard}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 16, flexWrap: "wrap" }}>
            <p style={{ ...S.infoTitle, margin: 0 }}>👤 Customer Information</p>
            {!customerMode && (<>

              <div style={{ width: 280 }}>
                <SearchSelect
                  inputStyle={{ ...S.pickerSelect, maxWidth: "none", padding: "8px 11px", fontSize: 13, boxSizing: "border-box" }}
                  menuStyle={S.comboMenu}
                  itemStyle={S.comboItem}
                  emptyStyle={S.comboEmpty}
                  placeholder="🔍 Search area code / name…"
                  // options={[
                  //   ...(areas.length > 1 ? [{ value: "ALL", label: "All Areas" }] : []),
                  //   ...areas.map((a) => ({ value: a.code, label: a.name ? `${a.code} - ${a.name}` : a.code })),
                  // ]}
                  options={areas.map((a) => ({ value: a.code, label: a.name ? `${a.code} - ${a.name}` : a.code }))}
                  value={areaCode}
                  onChange={setAreaCode}
                />
              </div>

              <div style={{ width: 280 }}>
                <SearchSelect
                  inputStyle={{ ...S.pickerSelect, maxWidth: "none", padding: "8px 11px", fontSize: 13, boxSizing: "border-box" }}
                  menuStyle={S.comboMenu}
                  itemStyle={S.comboItem}
                  emptyStyle={S.comboEmpty}
                  disabled={!areaCode && !customerId}
                  placeholder={!areaCode && !customerId ? "Choose an area code first…" : customersLoading ? "Loading customers…" : "🔍 Search customer code / name…"}
                  options={customers.map((c) => {
                    const code = c.customerCode || c.customerCodes?.[0] || "";
                    return { value: `${c.numberid}|${code}`, label: code ? `${code}-${c.shortname}` : c.shortname };
                  })}
                  value={customerId ? `${customerId}|${customerCode}` : ""}
                  onChange={pickCustomerOption}
                />
              </div>
            </>)}
          </div>

          <div style={S.infoGrid}>
            <div>
              <p style={S.infoLabel}>Customer Name</p>
              <p style={S.infoValue}>{customer?.shortname || "—"}</p>
            </div>
            <div>
              <p style={S.infoLabel}>{!customerCode && (customer?.customerCodes?.length || 0) > 1 ? "Customer Codes" : "Customer Code"}</p>
              <p style={S.infoValue}>{needsCode ? "Select a code" : (customerCode || (customer?.customerCodes?.length ? customer.customerCodes.join(", ") : (customer?.customerCode || "—")))}</p>
            </div>
            <div>
              <p style={S.infoLabel}>Mobile Number</p>
              <p style={S.infoValue}>{customer?.addressphonenumber || "—"}</p>
            </div>
            <div>
              <p style={S.infoLabel}>Email</p>
              <p style={S.infoValue}>{customer?.emailaddress || "—"}</p>
            </div>
            <div>
              <p style={S.infoLabel}>GST No</p>
              <p style={S.infoValue}>{customer?.taxregistrationnumber || "—"}</p>
            </div>
            <div>
              <p style={S.infoLabel}>Area / Region</p>
              <p style={S.infoValue}>{customer?.town ? `${customer.town} — ${customer.district || ""}` : "—"}</p>
            </div>
            {!customerMode && (
              <div>
                <p style={S.infoLabel}>Sales Officer Name</p>
                <p style={S.infoValue}>{customerId ? (user.name || "—") : "—"}</p>
              </div>
            )}
            <div>
              <p style={S.infoLabel}>Date</p>
              <p style={S.infoValue}>{customerId ? formatDate(new Date()) : "—"}</p>
            </div>
          </div>
          {/* Tax / CD Flag / Price — a separate choice for each garment type; ONE Delivery Point for the whole order. */}
          {/* Tax / CD Flag / Price — a separate choice for each garment type; ONE Payment and ONE Delivery Point for the whole order. */}
          {customerId && !customerMode && (() => {
            const type = OPTION_TYPES.find((t) => t === activeType); // "Others" has none
            const o = type ? orderOptions.types[type] : null;
            const sel = { ...S.pickerSelect, maxWidth: "none", padding: "8px 11px", fontSize: 13 };
            const chosen = Object.values(orderOptions.types).map((v) => v.paymentMethod).filter(Boolean);
            const orderPayment = orderOptions.types[activeType]?.paymentMethod || chosen[0] || "";

            return (
              <div style={{ marginTop: 18, paddingTop: 16, borderTop: `1px solid ${themeG.border}`, overflowX: "auto" }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(6, minmax(150px, 1fr))", gap: 12, alignItems: "start" }}>

                  {/* 1. Tax */}
                  <div>
                    <p style={S.infoLabel}>Tax <span style={{ color: BRAND.red }}>*</span></p>
                    {o ? (
                      <select style={sel} value={o.taxTemplate} title={taxRemark(o.taxTemplate)} onChange={(e) => setTypeOpt(type, { taxTemplate: e.target.value })}>
                        <option value="">Select Tax</option>
                        {TAX_TEMPLATES.map((t) => <option key={t.code} value={t.code}>{`${t.code} - ${t.remark}`}</option>)}
                      </select>
                    ) : <span style={S.infoValue}>-</span>}
                  </div>

                  {/* 2. Payment (one for the whole order) */}
                  <div>
                    <p style={S.infoLabel}>Payment <span style={{ color: BRAND.red }}>*</span></p>
                    <select style={sel} value={orderPayment} title={paymentRemark(orderPayment)} onChange={(e) => setPaymentAll(e.target.value)}>
                      <option value="">Select Payment</option>
                      {PAYMENT_METHODS.map((p) => <option key={p.code} value={p.code}>{`${p.code} - ${p.remark}`}</option>)}
                    </select>
                  </div>

                  {/* Agent (optional, one for the whole order) */}
                  <div>
                    <p style={S.infoLabel}>Agent</p>
                    <AgentSelect value={orderOptions.agentCode} agents={agents} onChange={setAgentOpt} style={sel} themeG={themeG} />
                  </div>

                  {/* 3. CD Flag */}
                  <div>
                    <p style={S.infoLabel}>CD Flag</p>
                    {o ? (
                      <select style={sel} value={o.cdFlag} onChange={(e) => setTypeOpt(type, { cdFlag: e.target.value })}>
                        <option value="No">No</option>
                        <option value="Yes">Yes</option>
                      </select>
                    ) : <span style={S.infoValue}>-</span>}
                  </div>

                  {/* 4. Price */}
                  <div>
                    <p style={S.infoLabel}>Price</p>
                    {o ? (
                      <select style={sel} value={o.priceListCode} onChange={(e) => setTypeOpt(type, { priceListCode: e.target.value })}>
                        {priceOptions.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    ) : <span style={S.infoValue}>-</span>}
                  </div>

                  {/* 5. Delivery Point */}
                  <div>
                    <p style={S.infoLabel}>Delivery Point {deliveryPoints.length > 0 && <span style={{ color: BRAND.red }}>*</span>}</p>
                    {!optionsLoaded ? (
                      <span style={{ fontSize: 13, color: themeG.textSub }}>Loading…</span>
                    ) : deliveryPoints.length === 0 ? (
                      <span style={S.infoValue}>-</span>
                    ) : (
                      <select style={sel} value={orderOptions.deliveryPoint} title={orderOptions.deliveryPoint} onChange={(e) => setDeliveryPointOpt(e.target.value)}>
                        <option value="">Select Delivery Point</option>
                        {deliveryPoints.map((dp) => <option key={dp} value={dp}>{dp}</option>)}
                      </select>
                    )}
                  </div>

                </div>
              </div>
            );
          })()}
        </div>

        {error && (
          <div style={{ marginBottom: 16, background: "rgba(178,58,58,0.08)", border: "1px solid rgba(178,58,58,0.25)", borderRadius: 10, padding: "10px 14px", fontSize: 13, color: "#B23A3A" }}>
            {error}
          </div>
        )}
        {notice && (
          <div style={{ marginBottom: 16, background: "rgba(15,33,56,0.08)", border: "1px solid rgba(15,33,56,0.25)", borderRadius: 10, padding: "10px 14px", fontSize: 13, color: themeG.accent }}>
            {notice}
          </div>
        )}

        {!customerId ? (
          <div style={{ padding: 40, textAlign: "center", color: themeG.textSub, fontSize: 13.5, background: themeG.card, border: `1px solid ${themeG.border}`, borderRadius: 14 }}>
            Pick a customer above to start a new order enquiry for them.
          </div>
        ) : (
          <>
            {/* Type tabs (top level) */}
            {typeKeys.length > 0 && (
              <div style={S.tabRow}>
                {typeKeys.map((t, i) => (
                  <button key={t} onClick={() => switchType(t)} style={S.tab(activeType === t, TAB_COLORS[i % TAB_COLORS.length])}>
                    <span>{TAB_ICONS[t.toLowerCase()] || "🧷"}</span> {t}
                  </button>
                ))}
              </div>
            )}

            <div style={S.layout}>
              {/* Combined search/dropdown + scrollable table */}
              <div>
                <div style={S.filterRow}>
                  <div ref={nameBoxRef} style={{ ...S.filterCol, position: "relative" }}>
                    <label style={S.filterLabel}>Product Category</label>
                    <input
                      style={S.filterInput}
                      autoComplete="off"
                      placeholder={`Choose a ${activeSubType || activeType} product or type a name…`}
                      value={nameQuery}
                      onFocus={() => setNameMenuOpen(true)}
                      onChange={(e) => { setNameQuery(e.target.value); setNameSel(null); setNameMenuOpen(true); }}
                    />
                    {showNameMenu && (
                      <div style={{ ...S.comboMenu, maxHeight: 340 }}>
                        {(nameSel || !nameQuery.trim()) && (
                          <div
                            style={{ ...S.comboItem, fontWeight: 700, background: !nameSel ? themeG.bg : "transparent" }}
                            onMouseDown={() => pickName(null)}
                          >
                            All {activeSubType || activeType} products
                          </div>
                        )}
                        {nameOptions.map((o, i) => (
                          <Fragment key={o.label}>
                            {o.group && o.group !== nameOptions[i - 1]?.group && (
                              <div style={{ padding: "7px 14px 3px", fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: themeG.textSub }}>
                                {o.group}
                              </div>
                            )}
                            <div
                              style={{ ...S.comboItem, background: nameSel?.label === o.label ? themeG.bg : "transparent" }}
                              onMouseDown={() => pickName(o)}
                            >
                              {o.label}
                            </div>
                          </Fragment>
                        ))}
                      </div>
                    )}
                  </div>
                  <div style={S.filterCol}>
                    <label style={S.filterLabel}>Search Short No / Shade</label>
                    <SuggestInput
                      inputStyle={S.filterInput}
                      menuStyle={S.comboMenu}
                      itemStyle={S.comboItem}
                      placeholder="e.g. 1481…"
                      value={secondaryQuery}
                      onChange={setSecondaryQuery}
                      options={sortShadeOptions}
                      maxItems={2000}
                    />
                  </div>
                  {isBlouseTab && (
                    <div style={S.filterColNarrow}>
                      <label style={S.filterLabel}>Default Mtr</label>
                      <select
                        style={S.filterSelect}
                        value={mtrPreset}
                        onChange={(e) => setMtrPreset(e.target.value)}
                      >
                        {MTR_PRESETS.filter((p) => p.type === "Blouse").map((p) => (
                          <option key={p.value} value={p.value}>{p.label}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div style={S.filterColNarrow}>
                    <label style={S.filterLabel}>UOM</label>
                    <select style={S.filterSelect} value={uomFilter} onChange={(e) => setUomFilter(e.target.value)}>
                      {UOM_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {productsLoading && tableProducts.length === 0 ? (
                  <div style={S.tableCard}>
                    <div style={{ padding: 30, textAlign: "center", color: themeG.textSub, fontSize: 13 }}>Loading products…</div>
                  </div>
                ) : tableProducts.length === 0 ? (
                  <div style={S.tableCard}>
                    <div style={{ padding: 30, textAlign: "center", color: themeG.textSub, fontSize: 13 }}>
                      {activeSubType === "Others" ? "No products in Others yet." : activeSubType ? `No ${activeSubType} products match the current filters.` : "No products available."}
                    </div>
                  </div>
                ) : activeSubType === "Blouse" ? (
                  <div style={S.tableSplitRow}>
                    {renderShadeTable(leftRows, leftScrollRef, handleSplitScroll("left"))}
                    {rightRows.length > 0 && renderShadeTable(rightRows, rightScrollRef, handleSplitScroll("right"))}
                  </div>
                ) : (
                  renderSingleTable(tableProducts)
                )}
                {totalRows > 0 && (
                  <div style={S.pagerRow}>
                    <span>
                      Showing {(pageOffset + 1).toLocaleString()}–{(pageOffset + products.length).toLocaleString()} of {totalRows.toLocaleString()}
                      {productsLoading ? " · Loading…" : ""}
                    </span>
                    <div style={S.pagerBtns}>
                      <button style={S.pagerBtn(page <= 1 || productsLoading)} disabled={page <= 1 || productsLoading} onClick={() => goToPage(1)}>« First</button>
                      <button style={S.pagerBtn(page <= 1 || productsLoading)} disabled={page <= 1 || productsLoading} onClick={() => goToPage(page - 1)}>‹ Prev</button>
                      <span>Page {page} / {totalPages}</span>
                      <button style={S.pagerBtn(page >= totalPages || productsLoading)} disabled={page >= totalPages || productsLoading} onClick={() => goToPage(page + 1)}>Next ›</button>
                      <button style={S.pagerBtn(page >= totalPages || productsLoading)} disabled={page >= totalPages || productsLoading} onClick={() => goToPage(totalPages)}>Last »</button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Cart Summary — horizontal, below the table */}
            <div style={S.summaryCard}>
              <div style={S.summaryHeaderRow}>
                <p style={S.sidebarTitle}>🛒 Cart Summary</p>
                <button style={S.clearCartLink} onClick={handleClearCart} disabled={cart.length === 0}>
                  🗑 Clear Cart
                </button>
              </div>

              <div style={S.statsRow}>
                <div style={S.statBlock}>
                  <p style={S.statLabel}>Total Quantity</p>
                  <p style={S.statValue}>{totalQty.toLocaleString()}</p>
                </div>
                <div style={S.statBlockLast}>
                  <p style={S.statLabel}>Selected Products</p>
                  <p style={S.statValue}>{selectedCount}</p>
                  {selectedCount > 0 && (
                    <div style={S.categoryRow}>
                      {Object.entries(typeCounts(cart)).map(([type, count]) => (
                        <span key={type} style={S.categoryChip}>
                          {type} <span style={S.categoryChipCount}>{count}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div style={S.actionsRow}>
                <button style={S.draftsBtn} onClick={() => { clearDraftSession(); navigate(customerMode ? "/customer/drafts" : "/end-user/drafts"); }}>📑 My Drafts</button>
                <button style={S.saveDraftBtn} disabled={savingDraft} onClick={handleSaveDraft}>
                  {savingDraft ? "Saving…" : "💾 Save as Draft"}
                </button>
                <button style={S.viewCartBtn} onClick={handleViewCart}>
                  View Cart &amp; Submit →
                </button>
              </div>
            </div>
          </>
        )}

        {/* Full product name hover card */}
        {nameTip && (
          <div
            style={{
              ...S.nameTip, left: nameTip.x, top: nameTip.y,
              ...(nameTip.rows ? { transform: nameTip.above ? "translateY(-100%)" : "none", textAlign: "left", width: 760, maxWidth: "calc(100vw - 24px)", fontWeight: 500 } : {}),
            }}
          >
            {nameTip.rows ? (
              <div>
                {/* SUBCODE01 … SUBCODE08 side by side */}
                <div style={{ display: "flex", flexWrap: "wrap", rowGap: 8 }}>
                  {nameTip.rows.slice(0, 8).map(([k, v], idx) => (
                    <div
                      key={k}
                      style={{
                        flex: "1 1 0", minWidth: 80, padding: "0 6px", textAlign: "center",
                        borderRight: idx < 7 ? "1px solid rgba(255,255,255,0.22)" : "none",
                      }}
                    >
                      <div style={{ opacity: 0.7, fontSize: 10.5, letterSpacing: "0.03em" }}>{k}</div>
                      <div style={{ fontWeight: 700, marginTop: 2 }}>{v}</div>
                    </div>
                  ))}
                </div>
                {/* ITEM CODE on its own line below */}
                <div style={{ marginTop: 10, paddingTop: 8, borderTop: "1px solid rgba(255,255,255,0.22)", textAlign: "center" }}>
                  <span style={{ opacity: 0.7, marginRight: 8 }}>ITEM CODE</span>
                  <span style={{ fontWeight: 700 }}>{nameTip.rows[8][1]}</span>
                </div>
              </div>
            ) : nameTip.text}
          </div>
        )}
      </div>
    </Shell>
  );
}