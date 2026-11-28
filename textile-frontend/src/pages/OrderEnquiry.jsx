// src/pages/OrderEnquiry.jsx
//
// CUSTOMER's cart ("Order Cart"). Separate page from the maker's cart (src/pages/end-user/CartCheckout.jsx),
// same look, but the customer only picks WHAT and HOW MUCH (+ requested date / reference / instructions).
// Tax, Payment, CD Flag, Price and Delivery Point are NOT asked here: the sales officer (Maker) in charge of
// the customer's area code adds them and approves the order, then it goes to the Checker and the Approver.
//
// The cart is filled by Product Selection (/customer/catalog) and lives in utils/endUserCart.js, keyed by the
// customer's own ERP customer number (GET /my-customer). Submit sends it to POST /orders/customer-cart.
// "Save as Draft" works as before: it saves to the Drafts list (/customer/drafts) and clears the cart.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import CustomerLayout from "../components/CustomerLayout";
import { useTheme } from "../ThemeContext";
import { getG } from "../theme";
import API from "../services/api";
import { getCart, updateCartQty, updateCartSplit, lineTotalMtr, removeFromCart, clearCart, replaceCart, subscribeToCart } from "../utils/endUserCart";
import { saveDraft as saveDraftEntry, deleteDraft as deleteDraftEntry } from "../utils/customerDrafts";
import { getDraftSession, clearDraftSession } from "../utils/draftSession";
import { BRAND } from "../brand";

const FONT = "'Inter', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const DUMMY_SHADE_NOS = ["101", "102", "103", "104", "105", "106"];

// Dhoti-family SubTypes use "Border No" instead of "Shade No".
const DHOTI_SUBTYPES = new Set(["Dhoti", "dhoti", "Cotton Dhoti Grey", "cotton dhoti grey", "BO Grey - Dhothies", "Cotton Dhoti Fabric", "cotton dhoti fabric", "BO Fabric - Dhothies"]);

// Label-only override — the cart line still stores/sends the real "Meter" value everywhere.
const UOM_LABEL_OVERRIDES = { Meter: "Mtr", Box: "Cases" };
function uomLabel(value) {
  return UOM_LABEL_OVERRIDES[value] || value;
}

function dummyShadeNo(product, i) {
  const num = product.ShadeNo || DUMMY_SHADE_NOS[i % DUMMY_SHADE_NOS.length];
  return ` ${num}`;
}

function dummyDescription(product, i) {
  return ` ${dummyShadeNo(product, i)}`;
}

function formatDate(d) {
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).replace(/ /g, "-");
}

// Today as YYYY-MM-DD in LOCAL time. (toISOString() is UTC, which returns
// yesterday's date early in the morning in India.)
const todayLocalISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export default function OrderEnquiry() {
  const { isDark } = useTheme();
  const themeG = getG(isDark);
  const navigate = useNavigate();

  const [customerId, setCustomerId] = useState("");   // the customer's own ERP customer number
  const [customer, setCustomer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [cart, setCart] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftId, setDraftId] = useState(null);   // set when the customer resumed a saved draft

  const [requestedDate, setRequestedDate] = useState("");
  const [refNo, setRefNo] = useState("");
  const [remarks, setRemarks] = useState("");

  // Which cart line key is currently in "edit qty" mode (null = none)
  const [editingKey, setEditingKey] = useState(null);

  useEffect(() => {
    const role = localStorage.getItem("role");
    if (role !== "customer") { navigate("/login"); return; }
    (async () => {
      try {
        const me = await API.get("/my-customer");
        const id = String(me.data?.numberid || "");
        setCustomerId(id);
        const custRes = await API.get("/customers", { params: { source: "oracle", numberid: id } });
        setCustomer(custRes.data.find((c) => String(c.numberid) === id) || null);
      } catch (err) {
        setError(err?.response?.data?.message || "Could not load your account details.");
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line
  }, []);

  // One-time pickup of Additional Details handed off by Product Selection when a draft was resumed there.
  useEffect(() => {
    const session = getDraftSession();
    if (!session) return;
    setDraftId(session.draftId || null);
    // A resumed draft may carry a date that has since passed — drop it so the customer picks a valid one.
    if (session.requestedDate && session.requestedDate >= todayLocalISO()) setRequestedDate(session.requestedDate);
    if (session.refNo) setRefNo(session.refNo);
    if (session.remarks) setRemarks(session.remarks);
    clearDraftSession();
    // eslint-disable-next-line
  }, []);

  useEffect(() => {
    setCart(getCart(customerId));
    const unsub = subscribeToCart(() => setCart(getCart(customerId)));
    return unsub;
  }, [customerId]);

  // Fill in case metres for Dhoti / Shirting / Suiting lines that have none (once per line; retries if the request fails).
  const triedMtrRef = useRef(new Set());
  useEffect(() => {
    if (!cart.length || !customerId) return;
    const need = cart.filter((l) => (l.qty50 != null || l.qty100 != null) && !(l.mtr50 > 0) && !(l.mtr100 > 0) && !triedMtrRef.current.has(l.key));
    if (!need.length) return;
    need.forEach((l) => triedMtrRef.current.add(l.key));
    API.post("/packing-meters", {
      items: need.map((l) => ({
        rowKey: l.key,
        id: l.product?.Id,
        sortNo: l.product?.SortNo || l.product?.Code || "",
        shadeNo: l.product?.ShadeNo || "",
        name: l.product?.Name || "",
      })),
    })
      .then((res) => {
        const fresh = getCart(customerId);
        let changed = false;
        const updated = fresh.map((l) => {
          const pk = res.data?.[l.key];
          if (!pk || !(pk.mtr50 > 0 || pk.mtr100 > 0)) return l;
          changed = true;
          const n = { ...l, mtr50: pk.mtr50 || 0, mtr100: pk.mtr100 || 0, packingCode: pk.code || l.packingCode || "" };
          n.totalMtr = lineTotalMtr(n);
          return n;
        });
        if (changed) replaceCart(customerId, updated);
      })
      .catch(() => { need.forEach((l) => triedMtrRef.current.delete(l.key)); });
    // eslint-disable-next-line
  }, [customerId, cart]);

  const totalQty = cart.reduce((sum, l) => sum + l.qty, 0);
  const totalMtr = Math.round(cart.reduce((sum, l) => sum + (Number(l.totalMtr) || lineTotalMtr(l)), 0) * 100) / 100;

  const setQty = (line, qty) => {
    const clamped = Math.max(0, qty);
    if (clamped <= 0) {
      removeFromCart(customerId, line.key);
      setEditingKey(null);
    } else {
      updateCartQty(customerId, line.key, clamped);
    }
  };

  const buildNotes = () => {
    const parts = [];
    if (refNo.trim()) parts.push(`Ref/PO: ${refNo.trim()}`);
    if (remarks.trim()) parts.push(remarks.trim());
    return parts.join(" — ") || null;
  };

  const submitEnquiry = async () => {
    if (cart.length === 0) { setError("Your cart is empty."); return; }
    if (cart.some((l) => !(l.qty > 0))) { setError("A product has zero quantity — enter a quantity or Remove it."); return; }
    if (!requestedDate) { setError("Please pick a Requested Date."); return; }
    if (requestedDate < todayLocalISO()) { setError("Requested Date can't be in the past."); return; }
    if (cart.some((l) => !l.product?.RowKey)) { setError("Some cart items are out of date. Please remove them and add them again from the catalog."); return; }
    setSubmitting(true);
    setError("");
    try {
      // One ref for the whole cart.
      const cartRef = `CART-${Date.now()}-${customerId}`;
      const res = await API.post("/orders/customer-cart", {
        deliveryDate: requestedDate,
        notes: buildNotes(),
        cartRef,
        items: cart.map((l) => ({
          oracleProduct: {
            id: l.product.Id,
            rowKey: l.product.RowKey,
            sortNo: l.product.SortNo,
            shadeNo: l.product.ShadeNo,
            name: l.product.Name,
          },
          qty: l.qty,
          piecesOfLength: l.piecesOfLength || undefined,
          uom: l.uom || undefined,
          remarks: l.remarks || undefined,
          mtrPerQty: l.mtrPerQty ?? undefined,
          qty50: l.qty50 ?? undefined,
          packingCode: l.packingCode || undefined,
          qty100: l.qty100 ?? undefined,
          mtr50: l.mtr50 ?? undefined,
          mtr100: l.mtr100 ?? undefined,
        })),
      }, { timeout: 180000 });
      clearCart(customerId);
      if (draftId) { deleteDraftEntry(draftId); setDraftId(null); }
      alert(res.data?.message || "Your order was sent to your sales officer.");
      navigate("/customer/orders");
    } catch (err) {
      setError(err.response?.data?.message || "Failed to submit enquiry.");
    } finally {
      setSubmitting(false);
    }
  };

  // Saves the cart + details as a draft, clears the cart, and moves on to the Drafts list (same as before).
  const saveDraft = () => {
    if (cart.length === 0) { setError("Add something to the cart before saving a draft."); return; }
    setSavingDraft(true);
    try {
      saveDraftEntry({
        id: draftId || undefined,
        customerName: customer?.shortname || "Customer",
        requestedDate, refNo, remarks,
        items: cart.map((l) => ({ productId: l.key, code: l.product?.Code, name: l.product?.Name, subType: l.product?.SubType, qty: l.qty, line: l })),
      });
      clearCart(customerId);
      setEditingKey(null);
      setDraftId(null);
      navigate("/customer/drafts");
    } finally {
      setSavingDraft(false);
    }
  };

  const S = {
    infoCard: { background: themeG.card, border: `1px solid ${themeG.border}`, borderRadius: 14, padding: "18px 22px", marginBottom: 20, boxShadow: "0 4px 16px rgba(15,33,56,0.06)" },
    infoTitle: { display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 700, color: themeG.textMain, margin: "0 0 16px" },
    infoGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 16 },
    infoLabel: { fontSize: 10.5, fontWeight: 700, color: themeG.textLabel, textTransform: "uppercase", letterSpacing: "0.06em", margin: "0 0 4px" },
    infoValue: { fontSize: 14, fontWeight: 700, color: themeG.textMain, margin: 0 },

    tableCard: { background: themeG.card, border: `1px solid ${themeG.border}`, borderRadius: 14, overflow: "hidden", boxShadow: "0 4px 16px rgba(15,33,56,0.06)", marginBottom: 20 },
    tableScroll: { overflowX: "auto" },
    table: { width: "100%", minWidth: 1100, borderCollapse: "collapse" },
    th: { textAlign: "center", padding: "12px 16px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "#FFFFFF", background: "#1F3A63", borderBottom: `1px solid ${themeG.border}`, whiteSpace: "nowrap" },
    td: { padding: "12px 16px", fontSize: 13.5, color: themeG.textMain, borderBottom: `1px solid ${themeG.border}`, whiteSpace: "nowrap", fontFamily: FONT, textAlign: "center" },
    tdWrap: { padding: "12px 16px", fontSize: 13, color: themeG.textSub, borderBottom: `1px solid ${themeG.border}`, whiteSpace: "normal", maxWidth: 220, fontFamily: FONT, textAlign: "center" },
    shadeNo: { fontSize: 13, fontWeight: 600, color: themeG.textMain },

    qtyBox: { display: "flex", alignItems: "center", gap: 8 },
    qtyBtn: { width: 26, height: 26, borderRadius: 7, border: `1px solid ${themeG.border}`, background: themeG.bg, color: themeG.textMain, fontSize: 15, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" },
    qtyInput: { width: 56, textAlign: "center", padding: "5px 4px", borderRadius: 7, border: `1px solid ${themeG.border}`, fontSize: 13, fontFamily: FONT, color: themeG.textMain, background: themeG.card, outline: "none" },
    qtyReadOnly: { fontSize: 14, fontWeight: 700, color: themeG.textMain, fontFamily: FONT },

    actionsCell: { display: "flex", alignItems: "center", gap: 8, justifyContent: "center" },
    editBtn: { padding: "6px 14px", borderRadius: 7, border: `1.5px solid ${themeG.accent}`, background: isDark ? "rgba(91,155,217,0.10)" : "#fff", color: themeG.accent, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT },
    doneBtn: { padding: "6px 14px", borderRadius: 7, border: "1.5px solid #16A34A", background: isDark ? "rgba(22,163,74,0.10)" : "#fff", color: "#16A34A", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT },
    removeBtn: { padding: "6px 14px", borderRadius: 7, border: "1.5px solid #B23A3A", background: isDark ? "rgba(178,58,58,0.10)" : "#fff", color: "#B23A3A", fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT },

    totalBlock: { display: "flex", alignItems: "center", justifyContent: "flex-end", padding: "18px 22px", background: themeG.bg },
    totalLabel: { fontSize: 13, color: themeG.textSub, textAlign: "right", margin: 0 },
    totalValue: { fontSize: 20, fontWeight: 700, color: "#1E9E5A", textAlign: "right", margin: 0 },

    detailsCard: { background: themeG.card, border: `1px solid ${themeG.border}`, borderRadius: 14, padding: 20, marginBottom: 20, boxShadow: "0 4px 16px rgba(15,33,56,0.06)" },
    detailsTitle: { fontSize: 14, fontWeight: 700, color: themeG.textMain, margin: "0 0 16px" },
    detailsGrid: { display: "grid", gridTemplateColumns: "1fr 1fr 2fr", gap: 16 },
    label: { fontSize: 11, fontWeight: 700, color: themeG.textLabel, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6, display: "block" },
    input: { width: "100%", boxSizing: "border-box", padding: "9px 13px", borderRadius: 9, border: `1px solid ${themeG.border}`, fontSize: 13.5, fontFamily: FONT, color: themeG.textMain, background: themeG.bg, outline: "none" },
    textarea: { width: "100%", boxSizing: "border-box", padding: "9px 13px", borderRadius: 9, border: `1px solid ${themeG.border}`, fontSize: 13.5, fontFamily: FONT, color: themeG.textMain, background: themeG.bg, outline: "none", resize: "vertical", minHeight: 40 },
    charCount: { fontSize: 10.5, color: themeG.textSub, textAlign: "right", marginTop: 3 },

    bottomRow: { display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 },
    backBtn: { padding: "10px 20px", borderRadius: 9, border: `1px solid ${themeG.border}`, background: "transparent", color: themeG.textSub, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: FONT },
    draftBtn: { padding: "10px 22px", borderRadius: 9, border: `1.5px solid ${themeG.accent}`, background: "rgba(91,155,217,0.08)", color: themeG.accent, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: FONT },
    actionsRight: { display: "flex", gap: 10 },
    finalSubmitBtn: { padding: "10px 26px", borderRadius: 9, border: "none", background: BRAND.green, color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: FONT },
  };

  if (loading) {
    return (
      <CustomerLayout pageTitle="Order Cart">
        <div style={{ padding: 40, textAlign: "center", color: themeG.textSub, fontSize: 13 }}>Loading…</div>
      </CustomerLayout>
    );
  }

  return (
    <CustomerLayout pageTitle="Order Cart">
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />

      {error && (
        <div style={{ marginBottom: 16, background: "rgba(178,58,58,0.08)", border: "1px solid rgba(178,58,58,0.25)", borderRadius: 10, padding: "10px 14px", fontSize: 13, color: "#B23A3A" }}>
          {error}
        </div>
      )}

      <div style={S.infoCard}>
        <p style={S.infoTitle}>👤 Customer Information</p>
        <div style={S.infoGrid}>
          <div><p style={S.infoLabel}>Customer Name</p><p style={S.infoValue}>{customer?.shortname || "—"}</p></div>
          <div><p style={S.infoLabel}>Customer Code</p><p style={S.infoValue}>{customer?.customerCode || "—"}</p></div>
          <div><p style={S.infoLabel}>Area / Region</p><p style={S.infoValue}>{customer?.town ? `${customer.town} — ${customer.district || ""}` : "—"}</p></div>
          <div><p style={S.infoLabel}>Date</p><p style={S.infoValue}>{formatDate(new Date())}</p></div>
        </div>
      </div>

      <div style={S.tableCard}>
        {cart.length === 0 ? (
          <div style={{ padding: 30, textAlign: "center", color: themeG.textSub, fontSize: 13 }}>
            Your cart is empty. Go back to the catalog to add products.
          </div>
        ) : (
          <>
            <div style={S.tableScroll}>
              <table style={S.table}>
                <thead>
                  <tr>
                    <th style={S.th}>S.No</th>
                    <th style={S.th}>Short No</th>
                    <th style={S.th}>{
                      cart.length > 0 && cart.every((l) => DHOTI_SUBTYPES.has(l.product.SubType)) ? "Border No" : "Shade"
                    }</th>
                    <th style={S.th}>Product Name</th>
                    <th style={S.th}>UOM</th>
                    <th style={S.th}>Quantity</th>
                    <th style={S.th}>Mtr</th>
                    <th style={S.th}>Remarks</th>
                    <th style={S.th}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {cart.map((l, i) => {
                    const p = l.product;
                    const isEditing = editingKey === l.key;
                    return (
                      <tr key={l.key}>
                        <td style={S.td}>{i + 1}</td>
                        <td style={S.td}>{p.SortNo || p.Code || "—"}</td>
                        <td style={S.td}><span style={S.shadeNo}>{dummyShadeNo(p, i)}</span></td>
                        <td style={S.tdWrap}>{p.Name || dummyDescription(p, i)}</td>
                        <td style={S.td}>{uomLabel(l.uom || "Box")}</td>
                        <td style={S.td}>
                          {l.qty50 != null || l.qty100 != null ? (
                            isEditing ? (
                              <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
                                {[["qty50", "50 Pcs"], ["qty100", "100 Pcs"]].map(([f, label]) => (
                                  <div key={f} style={{ textAlign: "center" }}>
                                    <div style={{ fontSize: 10, fontWeight: 700, color: themeG.textSub }}>{label}</div>
                                    <input
                                      style={S.qtyInput}
                                      type="number"
                                      min={0}
                                      value={l[f] || 0}
                                      onChange={(e) => {
                                        const v = parseInt(e.target.value, 10) || 0;
                                        updateCartSplit(customerId, l.key, { qty50: f === "qty50" ? v : l.qty50, qty100: f === "qty100" ? v : l.qty100 });
                                      }}
                                    />
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div style={{ display: "flex", alignItems: "stretch", justifyContent: "center", minWidth: 170 }}>
                                <div style={{ flex: 1, padding: "0 14px", borderRight: `1px solid ${themeG.border}` }}>
                                  <div style={{ fontSize: 10, fontWeight: 700, color: themeG.textSub }}>50 Pcs</div>
                                  <div style={S.qtyReadOnly}>{l.qty50 || 0}</div>
                                </div>
                                <div style={{ flex: 1, padding: "0 14px" }}>
                                  <div style={{ fontSize: 10, fontWeight: 700, color: themeG.textSub }}>100 Pcs</div>
                                  <div style={S.qtyReadOnly}>{l.qty100 || 0}</div>
                                </div>
                              </div>
                            )
                          ) : isEditing ? (
                            <div style={S.qtyBox}>
                              <button style={S.qtyBtn} onClick={() => setQty(l, l.qty - 1)}>−</button>
                              <input
                                style={S.qtyInput}
                                type="number"
                                min={0}
                                value={l.qty}
                                onChange={(e) => setQty(l, parseInt(e.target.value, 10) || 0)}
                              />
                              <button style={S.qtyBtn} onClick={() => setQty(l, l.qty + 1)}>+</button>
                            </div>
                          ) : (
                            <span style={S.qtyReadOnly}>{l.qty}</span>
                          )}
                        </td>
                        <td
                          style={S.td}
                          title={l.qty50 != null || l.qty100 != null
                            ? `50 Pcs: ${l.qty50 || 0} × ${l.mtr50 || 0}  +  100 Pcs: ${l.qty100 || 0} × ${l.mtr100 || 0}`
                            : `${l.qty} × ${l.mtrPerQty ?? 0} Mtr`}
                        >
                          {(l.qty50 != null || l.qty100 != null) && !(l.mtr50 > 0) && !(l.mtr100 > 0)
                            ? "—"
                            : Number(l.totalMtr ?? lineTotalMtr(l)).toLocaleString()}
                        </td>
                        <td style={S.td}>{l.remarks || "—"}</td>
                        <td style={S.td}>
                          <div style={S.actionsCell}>
                            {isEditing ? (
                              <button style={S.doneBtn} onClick={() => setEditingKey(null)}>
                                Done
                              </button>
                            ) : (
                              <button style={S.editBtn} onClick={() => setEditingKey(l.key)}>
                                Edit
                              </button>
                            )}
                            <button
                              style={S.removeBtn}
                              onClick={() => {
                                removeFromCart(customerId, l.key);
                                if (editingKey === l.key) setEditingKey(null);
                              }}
                            >
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div style={{ ...S.totalBlock, gap: 36 }}>
              <div>
                <p style={S.totalLabel}>Total Quantity</p>
                <p style={S.totalValue}>{totalQty.toLocaleString()}</p>
              </div>
              <div>
                <p style={S.totalLabel}>Total Mtr</p>
                <p style={S.totalValue}>{totalMtr.toLocaleString()}</p>
              </div>
            </div>
          </>
        )}
      </div>

      <div style={S.detailsCard}>
        <p style={S.detailsTitle}>Additional Details</p>
        <div style={S.detailsGrid}>
          <div>
            <label style={S.label}>Requested Date <span style={{ color: BRAND.red }}>*</span></label>
            <input type="date" min={todayLocalISO()} style={S.input} value={requestedDate} onChange={(e) => setRequestedDate(e.target.value)} />
          </div>
          <div>
            <label style={S.label}>Reference / PO No.</label>
            <input style={S.input} placeholder="Enter Reference / PO No." value={refNo} onChange={(e) => setRefNo(e.target.value)} />
          </div>
          <div>
            <label style={S.label}>Dispatch Instruction</label>
            <textarea
              style={S.textarea}
              placeholder="Enter any additional remarks (if any)"
              maxLength={500}
              rows={2}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
            />
            <p style={S.charCount}>{remarks.length} / 500</p>
          </div>
        </div>
      </div>

      <div style={S.bottomRow}>
        <button style={S.backBtn} onClick={() => navigate("/customer/catalog")}>
          ← Back to Catalog
        </button>
        <div style={S.actionsRight}>
          <button style={S.draftBtn} disabled={savingDraft || cart.length === 0} onClick={saveDraft}>
            {savingDraft ? "Saving…" : "💾 Save as Draft"}
          </button>
          <button style={S.finalSubmitBtn} disabled={submitting || cart.length === 0} onClick={submitEnquiry} data-confirm="Submit this order? It will be sent to your sales officer for review." data-confirm-title="Submit Enquiry">
            {submitting ? "Submitting…" : "📨 Submit Enquiry"}
          </button>
        </div>
      </div>
    </CustomerLayout>
  );
}