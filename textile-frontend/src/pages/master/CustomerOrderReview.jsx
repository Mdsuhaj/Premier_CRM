// src/pages/master/CustomerOrderReview.jsx
//
// Shown at the top of the Maker's "Customer Orders" tab (Order List).
// Customer orders for THIS maker's area codes wait here. The maker adds Tax / Payment / CD Flag / Price per garment
// type plus the Delivery Point, then approves — only then the order moves on to the Checker, and then the Approver.
//
// UI CHANGE: the items table now looks like the customer's Order Cart table — centred headers and data,
// same navy header, same row spacing, and the Quantity column shows "50 Pcs | 100 Pcs" side by side for
// Dhoti / Shirting / Suiting lines.
import { useCallback, useEffect, useState } from "react";
import API from "../../services/api";
import {
  TAX_TEMPLATES, PAYMENT_METHODS, DEFAULT_PRICE_OPTIONS, DEFAULT_CD_FLAG, DEFAULT_PRICE, optionTypeOf, paymentRemark, taxRemark,
} from "../../utils/orderOptions";

const FONT = "'Inter', sans-serif";
const NAVY = "#1F3A63";
const BORDER = "rgba(15,33,56,0.12)";
const box = { background: "#fff", border: "1px solid rgba(15,33,56,0.12)", borderRadius: 14, marginBottom: 18, overflow: "hidden", boxShadow: "0 2px 10px rgba(15,33,56,0.05)", fontFamily: FONT };
const lbl = { display: "block", fontSize: 11, fontWeight: 700, color: "#5B6B80", marginBottom: 5, textTransform: "uppercase", letterSpacing: 0.3 };
const sel = { width: "100%", padding: "8px 10px", borderRadius: 8, border: "1px solid rgba(15,33,56,0.25)", fontSize: 13, fontFamily: FONT, background: "#fff", boxSizing: "border-box" };

// ── Items table: same look as the customer's Order Cart table (OrderEnquiry.jsx) ──
const tableCard = { overflow: "hidden", border: `1px solid ${BORDER}`, borderRadius: 14, boxShadow: "0 4px 16px rgba(15,33,56,0.06)" };
const th = { textAlign: "center", padding: "12px 16px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "#FFFFFF", background: NAVY, borderBottom: `1px solid ${BORDER}`, whiteSpace: "nowrap", fontFamily: FONT };
const td = { padding: "12px 16px", fontSize: 13.5, color: "#0F2138", borderBottom: `1px solid ${BORDER}`, whiteSpace: "nowrap", textAlign: "center", fontFamily: FONT };
const tdWrap = { ...td, whiteSpace: "normal", maxWidth: 280 };
const qtyLabel = { fontSize: 10, fontWeight: 700, color: "#5B6B80", textTransform: "uppercase" };
const qtyValue = { fontSize: 14, fontWeight: 700, color: "#0F2138", fontFamily: FONT };

// Label-only override, same as the customer cart: Meter -> Mtr, Box -> Cases.
const UOM_LABEL_OVERRIDES = { Meter: "Mtr", Box: "Cases" };
const uomLabel = (v) => UOM_LABEL_OVERRIDES[v] || v || "—";

const fmtDate = (v) => (v ? String(v).slice(0, 10) : "—");
const fmtNum = (v) => (v == null || v === "" || isNaN(Number(v)) ? "—" : Number(v).toLocaleString());

// Quantity cell — identical to the cart: Blouse shows one number, case lines show "50 Pcs | 100 Pcs".
const qtyInput = { width: 70, padding: "5px 6px", textAlign: "center", borderRadius: 7, border: "1px solid rgba(15,33,56,0.30)", fontSize: 13, fontFamily: FONT, boxSizing: "border-box" };

function QtyCell({ it, edit, onChange }) {
  // Edit mode (Maker clicked Edit on this row): the Requested Qty becomes an input.
  if (edit) {
    if (it.qty50 != null || it.qty100 != null) {
      return (
        <div style={{ display: "flex", alignItems: "stretch", justifyContent: "center", gap: 8 }}>
          {[["qty50", "50 Pcs"], ["qty100", "100 Pcs"]].map(([k, label]) => (
            <label key={k} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <span style={qtyLabel}>{label}</span>
              <input type="number" min={0} style={qtyInput} value={edit[k]} onChange={(e) => onChange({ ...edit, [k]: e.target.value })} />
            </label>
          ))}
        </div>
      );
    }
    return <input type="number" min={1} style={qtyInput} value={edit.qty} onChange={(e) => onChange({ ...edit, qty: e.target.value })} />;
  }
  if (it.qty50 != null || it.qty100 != null) {
    return (
      <div style={{ display: "flex", alignItems: "stretch", justifyContent: "center", minWidth: 170 }}>
        <div style={{ flex: 1, padding: "0 14px", borderRight: `1px solid ${BORDER}` }}>
          <div style={qtyLabel}>50 Pcs</div>
          <div style={qtyValue}>{it.qty50 ?? 0}</div>
        </div>
        <div style={{ flex: 1, padding: "0 14px" }}>
          <div style={qtyLabel}>100 Pcs</div>
          <div style={qtyValue}>{it.qty100 ?? 0}</div>
        </div>
      </div>
    );
  }
  return <span style={qtyValue}>{it.qty}</span>;
}

export default function CustomerOrderReview({ onApproved }) {
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [open, setOpen] = useState({});          // groupRef -> expanded
  const [forms, setForms] = useState({});        // groupRef -> { types:{type:{taxTemplate,cdFlag,priceListCode}}, paymentMethod, deliveryPoint }
  const [opts, setOpts] = useState({});          // customerCode -> { deliveryPoints, priceOptions, loaded }
  const [busy, setBusy] = useState("");
  const [qtyEdits, setQtyEdits] = useState({});    // item id -> { qty, qty50, qty100 } while the row is in Edit mode
  const [qtyDone, setQtyDone] = useState({});      // item id -> saved (Done) edited qty values, sent on Approve

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await API.get("/customer-orders");
      const list = Array.isArray(res.data) ? res.data : [];
      setGroups(list);
      setForms((prev) => {
        const next = { ...prev };
        list.forEach((g) => {
          if (next[g.groupRef]) return;
          const types = {};
          g.items.forEach((it) => {
            const t = optionTypeOf(it.subType);
            if (!types[t]) types[t] = { taxTemplate: "", cdFlag: DEFAULT_CD_FLAG, priceListCode: DEFAULT_PRICE };
          });
          next[g.groupRef] = { types, paymentMethod: "", deliveryPoint: "" };
        });
        return next;
      });
      // Delivery points + price codes per customer (Oracle)
      const codes = [...new Set(list.map((g) => g.customerNumberId).filter(Boolean))];
      codes.forEach(async (code) => {
        try {
          const r = await API.get(`/order-options/${encodeURIComponent(code)}`);
          setOpts((p) => ({
            ...p,
            [code]: {
              loaded: true,
              deliveryPoints: Array.isArray(r.data?.deliveryPoints) ? r.data.deliveryPoints : [],
              priceOptions: Array.isArray(r.data?.priceListCodes) && r.data.priceListCodes.length ? r.data.priceListCodes : DEFAULT_PRICE_OPTIONS,
            },
          }));
        } catch {
          setOpts((p) => ({ ...p, [code]: { loaded: true, deliveryPoints: [], priceOptions: DEFAULT_PRICE_OPTIONS } }));
        }
      });
    } catch (err) {
      setError(err?.response?.data?.message || "Could not load customer orders waiting for your review.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const setType = (ref, type, patch) =>
    setForms((p) => ({ ...p, [ref]: { ...p[ref], types: { ...p[ref].types, [type]: { ...p[ref].types[type], ...patch } } } }));
  const setTop = (ref, patch) => setForms((p) => ({ ...p, [ref]: { ...p[ref], ...patch } }));

  const isSplitItem = (it) => it.qty50 != null || it.qty100 != null;
  // The qty that will move to the Checker for a row: the edited value if the maker changed it, else the original.
  const currentQty = (it) => qtyDone[it.id] || (isSplitItem(it) ? { qty50: it.qty50 ?? 0, qty100: it.qty100 ?? 0 } : { qty: it.qty });
  const mtrOf = (it) => {
    const q = qtyDone[it.id];
    if (!q) return it.requestedMtr;
    if (isSplitItem(it)) return Math.round(((Number(q.qty50) || 0) * (Number(it.mtr50) || 0) + (Number(q.qty100) || 0) * (Number(it.mtr100) || 0)) * 100) / 100;
    return it.mtrPerQty != null ? Math.round((Number(q.qty) || 0) * Number(it.mtrPerQty) * 100) / 100 : it.requestedMtr;
  };
  const startEdit = (it) => setQtyEdits((p) => ({ ...p, [it.id]: { ...(isSplitItem(it) ? { qty50: String(currentQty(it).qty50), qty100: String(currentQty(it).qty100) } : { qty: String(currentQty(it).qty) }) } }));
  const finishEdit = (it) => {
    const e = qtyEdits[it.id];
    const total = isSplitItem(it) ? (parseInt(e.qty50, 10) || 0) + (parseInt(e.qty100, 10) || 0) : (parseInt(e.qty, 10) || 0);
    if (total < 1) { setError(`Quantity must be at least 1 for ${it.productName}.`); return; }
    setError("");
    setQtyDone((p) => ({ ...p, [it.id]: isSplitItem(it) ? { qty50: parseInt(e.qty50, 10) || 0, qty100: parseInt(e.qty100, 10) || 0 } : { qty: parseInt(e.qty, 10) } }));
    setQtyEdits((p) => { const n = { ...p }; delete n[it.id]; return n; });
  };

  const approve = async (g) => {
    setError(""); setMsg("");
    const f = forms[g.groupRef];
    const o = opts[g.customerNumberId] || { deliveryPoints: [], priceOptions: DEFAULT_PRICE_OPTIONS };
    if (g.items.some((it) => qtyEdits[it.id])) { setError("Click Done on the row you are editing before approving."); return; }
    const missingTax = Object.entries(f.types).find(([, v]) => !v.taxTemplate);
    if (missingTax) { setError(`Select the Tax for ${missingTax[0]} (${g.customerName}).`); return; }
    if (!f.paymentMethod) { setError(`Select the Payment for ${g.customerName}.`); return; }
    if (o.deliveryPoints.length > 0 && !f.deliveryPoint) { setError(`Select the Delivery Point for ${g.customerName}.`); return; }

    setBusy(g.groupRef);
    try {
      const res = await API.post("/customer-orders/approve", {
        deliveryPoint: f.deliveryPoint || undefined,
        items: g.items.map((it) => {
          const t = f.types[optionTypeOf(it.subType)];
          return { id: it.id, taxTemplate: t.taxTemplate, paymentMethod: f.paymentMethod, cdFlag: t.cdFlag === "Yes", priceListCode: t.priceListCode, ...(qtyDone[it.id] || {}) };
        }),
      }, { timeout: 180000 });
      setMsg(res.data?.message || "Approved.");
      setGroups((p) => p.filter((x) => x.groupRef !== g.groupRef));
      if (onApproved) onApproved();
      window.dispatchEvent(new Event("customer-orders-changed"));   // sidebar red number updates at once
    } catch (err) {
      setError(err?.response?.data?.message || "Could not approve these orders. Please try again.");
      load();
    } finally {
      setBusy("");
    }
  };

  if (loading) return null;
  if (!error && !msg && groups.length === 0) return null;   // nothing waiting — keep the page clean

  return (
    <div style={box}>
      <div style={{ padding: "14px 18px", background: "rgba(31,58,99,0.06)", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontWeight: 800, color: NAVY, fontSize: 15 }}>📥 Customer orders waiting for your review</span>
        <span style={{ background: "#E5484D", color: "#fff", borderRadius: 20, padding: "1px 10px", fontSize: 12, fontWeight: 700 }}>{groups.length}</span>
        <span style={{ fontSize: 12, color: "#5B6B80" }}>Add Tax, Payment, CD Flag, Price and Delivery Point, then approve — it then goes to the Checker.</span>
      </div>

      {error && <div style={{ margin: "12px 18px 0", padding: 10, borderRadius: 8, background: "#FEF3F2", color: "#B42318", fontSize: 13 }}>{error}</div>}
      {msg && <div style={{ margin: "12px 18px 0", padding: 10, borderRadius: 8, background: "#ECFDF3", color: "#067647", fontSize: 13 }}>{msg}</div>}

      {groups.map((g) => {
        const f = forms[g.groupRef];
        const o = opts[g.customerNumberId] || { loaded: false, deliveryPoints: [], priceOptions: DEFAULT_PRICE_OPTIONS };
        const isOpen = !!open[g.groupRef];
        return (
          <div key={g.groupRef} style={{ borderTop: "1px solid rgba(15,33,56,0.10)" }}>
            <div style={{ padding: "12px 18px", display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap", cursor: "pointer" }}
              onClick={() => setOpen((p) => ({ ...p, [g.groupRef]: !p[g.groupRef] }))}>
              <span style={{ fontWeight: 700, color: "#0F2138" }}>{g.customerName}</span>
              <span style={{ fontSize: 12, color: "#5B6B80" }}>Code {g.customerCode || "—"}</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: NAVY, background: "rgba(31,58,99,0.10)", borderRadius: 20, padding: "2px 10px" }}>{g.areaCode}</span>
              <span style={{ fontSize: 12, color: "#5B6B80" }}>{g.items.length} item(s)</span>
              <span style={{ fontSize: 12, color: "#5B6B80" }}>Placed {fmtDate(g.placedAt)}</span>
              {g.requestedDate && <span style={{ fontSize: 12, color: "#5B6B80" }}>Needed by {g.requestedDate}</span>}
              <span style={{ marginLeft: "auto", color: NAVY, fontWeight: 700, fontSize: 13 }}>{isOpen ? "▲ Hide" : "▼ Review"}</span>
            </div>

            {isOpen && f && (
              <div style={{ padding: "0 18px 18px" }}>
                {g.notes && <p style={{ margin: "0 0 10px", fontSize: 12.5, color: "#5B6B80" }}>Customer notes: {g.notes}</p>}

                {/* Items — same table look as the customer's Order Cart */}
                <div style={tableCard}>
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 820 }}>
                      <thead>
                        <tr>
                          <th style={th}>S.No</th>
                          <th style={th}>Product Name</th>
                          <th style={th}>Type</th>
                          <th style={th}>UOM</th>
                          <th style={th}>Quantity</th>
                          <th style={th}>Mtr</th>
                          <th style={th}>Remarks</th>
                          <th style={th}>Edit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.items.map((it, i) => (
                          <tr key={it.id}>
                            <td style={td}>{i + 1}</td>
                            <td style={tdWrap}>{it.productName}</td>
                            <td style={td}>{it.subType || "—"}</td>
                            <td style={td}>{uomLabel(it.uom)}</td>
                            <td style={td}>
                              <QtyCell it={qtyDone[it.id] ? { ...it, ...qtyDone[it.id] } : it} edit={qtyEdits[it.id]} onChange={(v) => setQtyEdits((p) => ({ ...p, [it.id]: v }))} />
                              {qtyDone[it.id] && !qtyEdits[it.id] && <div style={{ fontSize: 10.5, color: "#C2571A", fontWeight: 700 }}>edited</div>}
                            </td>
                            <td style={td}>{fmtNum(mtrOf(it))}</td>
                            <td style={tdWrap}>{it.remarks || "—"}</td>
                            <td style={td}>
                              {qtyEdits[it.id] ? (
                                <button type="button" onClick={() => finishEdit(it)}
                                  style={{ padding: "5px 14px", borderRadius: 7, border: "1px solid rgba(31,138,59,0.45)", background: "rgba(31,138,59,0.10)", color: "#1F8A3B", cursor: "pointer", fontSize: 12, fontWeight: 700, fontFamily: FONT }}>
                                  Done
                                </button>
                              ) : (
                                <button type="button" onClick={() => startEdit(it)}
                                  style={{ padding: "5px 14px", borderRadius: 7, border: "1px solid rgba(31,58,99,0.35)", background: "rgba(31,58,99,0.08)", color: NAVY, cursor: "pointer", fontSize: 12, fontWeight: 700, fontFamily: FONT }}>
                                  Edit
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Tax / CD Flag / Price per garment type */}
                <div style={{ marginTop: 14, display: "grid", gap: 12 }}>
                  {Object.entries(f.types).map(([type, v]) => (
                    <div key={type} style={{ display: "grid", gridTemplateColumns: "60px repeat(3, minmax(150px, 1fr))", gap: 12, alignItems: "end" }}>
                      <div style={{ fontWeight: 700, color: NAVY, fontSize: 13, paddingBottom: 8 }}>{type}</div>
                      <div>
                        <span style={lbl}>Tax *</span>
                        <select style={sel} value={v.taxTemplate} title={taxRemark(v.taxTemplate)} onChange={(e) => setType(g.groupRef, type, { taxTemplate: e.target.value })}>
                          <option value="">Select Tax</option>
                          {TAX_TEMPLATES.map((t) => <option key={t.code} value={t.code}>{`${t.code} - ${t.remark}`}</option>)}
                        </select>
                      </div>
                      <div>
                        <span style={lbl}>CD Flag</span>
                        <select style={sel} value={v.cdFlag} onChange={(e) => setType(g.groupRef, type, { cdFlag: e.target.value })}>
                          <option value="No">No</option>
                          <option value="Yes">Yes</option>
                        </select>
                      </div>
                      <div>
                        <span style={lbl}>Price</span>
                        <select style={sel} value={v.priceListCode} onChange={(e) => setType(g.groupRef, type, { priceListCode: e.target.value })}>
                          {o.priceOptions.map((p) => <option key={p} value={p}>{p}</option>)}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>

                {/* One Payment + one Delivery Point for the whole order */}
                <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
                  <div>
                    <span style={lbl}>Payment *</span>
                    <select style={sel} value={f.paymentMethod} title={paymentRemark(f.paymentMethod)} onChange={(e) => setTop(g.groupRef, { paymentMethod: e.target.value })}>
                      <option value="">Select Payment</option>
                      {PAYMENT_METHODS.map((p) => <option key={p.code} value={p.code}>{`${p.code} - ${p.remark}`}</option>)}
                    </select>
                  </div>
                  <div>
                    <span style={lbl}>Delivery Point {o.deliveryPoints.length > 0 ? "*" : ""}</span>
                    {!o.loaded ? <span style={{ fontSize: 13, color: "#5B6B80" }}>Loading…</span>
                      : o.deliveryPoints.length === 0 ? <span style={{ fontSize: 13 }}>-</span> : (
                        <select style={sel} value={f.deliveryPoint} title={f.deliveryPoint} onChange={(e) => setTop(g.groupRef, { deliveryPoint: e.target.value })}>
                          <option value="">Select Delivery Point</option>
                          {o.deliveryPoints.map((dp) => <option key={dp} value={dp}>{dp}</option>)}
                        </select>
                      )}
                  </div>
                </div>

                <div style={{ marginTop: 16 }}>
                  <button type="button" disabled={busy === g.groupRef} onClick={() => approve(g)}
                    style={{ padding: "10px 24px", borderRadius: 10, border: "none", background: busy === g.groupRef ? "#7C8FAA" : "#1F8A3B", color: "#fff", fontWeight: 700, cursor: busy === g.groupRef ? "default" : "pointer", fontFamily: FONT }}>
                    {busy === g.groupRef ? "Approving…" : "✔ Approve & send to Checker"}
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}