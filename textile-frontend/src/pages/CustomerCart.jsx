// src/pages/CustomerCart.jsx
//
// Customer's cart. Everything added in Product Selection lands here. The customer only picks WHAT and HOW MUCH
// (+ a requested date / notes). Tax, Payment, CD Flag, Price and Delivery Point are NOT asked here — the sales
// officer (Maker) in charge of the customer's area code adds them and approves the order.
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import API from "../services/api";
import CustomerLayout from "../components/CustomerLayout";
import {
  getCart, updateCartQty, updateCartSplit, removeFromCart, clearCart, subscribeToCart, lineTotalMtr,
} from "../utils/endUserCart";

const FONT = "'Inter', sans-serif";
const card = { background: "#fff", borderRadius: 14, border: "1px solid rgba(15,33,56,0.10)", padding: 18, marginBottom: 16, boxShadow: "0 2px 10px rgba(15,33,56,0.05)" };
const th = { padding: "10px 12px", textAlign: "left", fontSize: 12, fontWeight: 700, color: "#fff", background: "#1F3A63", whiteSpace: "nowrap" };
const td = { padding: "10px 12px", fontSize: 13, color: "#0F2138", borderBottom: "1px solid rgba(15,33,56,0.08)", verticalAlign: "middle" };
const numInput = { width: 74, padding: "6px 8px", borderRadius: 8, border: "1px solid rgba(15,33,56,0.25)", fontSize: 13, fontFamily: FONT };
const label = { display: "block", fontSize: 12, fontWeight: 700, color: "#5B6B80", marginBottom: 6 };
const field = { width: "100%", padding: "9px 11px", borderRadius: 9, border: "1px solid rgba(15,33,56,0.25)", fontSize: 14, fontFamily: FONT, boxSizing: "border-box" };

const isSplit = (l) => l.qty50 != null || l.qty100 != null;

export default function CustomerCart() {
  const navigate = useNavigate();
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [cart, setCart] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [requestedDate, setRequestedDate] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (localStorage.getItem("role") !== "customer") { navigate("/login"); return; }
    (async () => {
      try {
        const me = await API.get("/my-customer");
        setCustomerId(String(me.data?.numberid || ""));
        setCustomerName(me.data?.name || "");
      } catch (err) {
        setError(err?.response?.data?.message || "Could not load your account details.");
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line
  }, []);

  useEffect(() => {
    setCart(getCart(customerId));
    return subscribeToCart(() => setCart(getCart(customerId)));
  }, [customerId]);

  const totalMtr = useMemo(() => cart.reduce((s, l) => s + (lineTotalMtr(l) || 0), 0), [cart]);
  const totalQty = useMemo(() => cart.reduce((s, l) => s + (Number(l.qty) || 0), 0), [cart]);

  const submit = async () => {
    setError("");
    if (cart.length === 0) { setError("Your cart is empty."); return; }
    if (cart.some((l) => !(Number(l.qty) > 0))) { setError("Every product needs a quantity greater than 0 (or remove it)."); return; }
    if (cart.some((l) => !l.product?.RowKey)) { setError("Some cart items are out of date. Please clear the cart and add them again."); return; }
    setSubmitting(true);
    try {
      const res = await API.post("/orders/customer-cart", {
        deliveryDate: requestedDate || undefined,
        notes: notes.trim() || undefined,
        cartRef: `CART-${Date.now()}-${customerId}`,
        items: cart.map((l) => ({
          oracleProduct: { id: l.product.Id, rowKey: l.product.RowKey, sortNo: l.product.SortNo, shadeNo: l.product.ShadeNo, name: l.product.Name },
          qty: l.qty,
          piecesOfLength: l.piecesOfLength || undefined,
          uom: l.uom || undefined,
          remarks: l.remarks || undefined,
          mtrPerQty: l.mtrPerQty ?? undefined,
          qty50: l.qty50 ?? undefined,
          qty100: l.qty100 ?? undefined,
          mtr50: l.mtr50 ?? undefined,
          mtr100: l.mtr100 ?? undefined,
          packingCode: l.packingCode || undefined,
        })),
      }, { timeout: 180000 });
      clearCart(customerId);
      alert(res.data?.message || "Your order was sent to your sales officer.");
      navigate("/customer/orders");
    } catch (err) {
      setError(err?.response?.data?.message || "Could not submit your order. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <CustomerLayout pageTitle="My Cart">
      <div style={{ fontFamily: FONT }}>
        {error && <div style={{ ...card, borderColor: "#E5484D", color: "#B42318", background: "#FEF3F2", padding: 12 }}>{error}</div>}

        <div style={card}>
          <p style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 700, color: "#0F2138" }}>
            🛒 Cart {customerName ? `— ${customerName}` : ""}
          </p>
          {loading ? <p>Loading…</p> : cart.length === 0 ? (
            <div style={{ padding: "26px 0", textAlign: "center", color: "#5B6B80" }}>
              Your cart is empty.{" "}
              <button type="button" onClick={() => navigate("/customer/catalog")} style={{ border: "none", background: "none", color: "#1F3A63", fontWeight: 700, cursor: "pointer", textDecoration: "underline" }}>
                Go to Product Selection
              </button>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
                <thead>
                  <tr>
                    <th style={th}>S.No</th><th style={th}>Product Name</th><th style={th}>Type</th><th style={th}>UOM</th>
                    <th style={th}>Quantity</th><th style={th}>Total Mtr</th><th style={th}>Remarks</th><th style={th}></th>
                  </tr>
                </thead>
                <tbody>
                  {cart.map((l, i) => (
                    <tr key={l.key}>
                      <td style={td}>{i + 1}</td>
                      <td style={td}>{l.product?.Name}</td>
                      <td style={td}>{l.product?.SubType || "—"}</td>
                      <td style={td}>{l.uom || "—"}</td>
                      <td style={td}>
                        {isSplit(l) ? (
                          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                            <label style={{ fontSize: 12 }}>50 Pcs{" "}
                              <input type="number" min="0" style={numInput} value={l.qty50 ?? 0}
                                onChange={(e) => updateCartSplit(customerId, l.key, { qty50: parseInt(e.target.value, 10) || 0, qty100: l.qty100 || 0 })} />
                            </label>
                            <label style={{ fontSize: 12 }}>100 Pcs{" "}
                              <input type="number" min="0" style={numInput} value={l.qty100 ?? 0}
                                onChange={(e) => updateCartSplit(customerId, l.key, { qty50: l.qty50 || 0, qty100: parseInt(e.target.value, 10) || 0 })} />
                            </label>
                          </div>
                        ) : (
                          <input type="number" min="1" style={numInput} value={l.qty}
                            onChange={(e) => updateCartQty(customerId, l.key, parseInt(e.target.value, 10) || 0)} />
                        )}
                      </td>
                      <td style={td}>{lineTotalMtr(l) || "—"}</td>
                      <td style={td}>{l.remarks || "—"}</td>
                      <td style={td}>
                        <button type="button" onClick={() => removeFromCart(customerId, l.key)} title="Remove"
                          style={{ border: "1px solid #E5484D", color: "#E5484D", background: "#fff", borderRadius: 8, padding: "5px 9px", cursor: "pointer" }}>🗑</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {cart.length > 0 && (
            <p style={{ margin: "12px 0 0", fontSize: 13, color: "#5B6B80" }}>
              {cart.length} product(s) · Total quantity {totalQty.toLocaleString()} · Total metres {totalMtr.toLocaleString()}
            </p>
          )}
        </div>

        {cart.length > 0 && (
          <div style={card}>
            <p style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 700, color: "#0F2138" }}>Additional Details</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
              <div>
                <label style={label}>Requested Delivery Date</label>
                <input type="date" style={field} value={requestedDate} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setRequestedDate(e.target.value)} />
              </div>
              <div>
                <label style={label}>Notes (optional)</label>
                <input type="text" style={field} value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} placeholder="Anything your sales officer should know" />
              </div>
            </div>
            <p style={{ margin: "14px 0 0", fontSize: 12, color: "#5B6B80" }}>
              Your sales officer will add the tax, payment, CD flag, price and delivery point and approve your order.
            </p>
            <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
              <button type="button" onClick={() => navigate("/customer/catalog")}
                style={{ padding: "10px 18px", borderRadius: 10, border: "1px solid #1F3A63", background: "#fff", color: "#1F3A63", fontWeight: 700, cursor: "pointer" }}>
                ← Add more products
              </button>
              <button type="button" onClick={submit} disabled={submitting}
                style={{ padding: "10px 22px", borderRadius: 10, border: "none", background: submitting ? "#7C8FAA" : "#1F3A63", color: "#fff", fontWeight: 700, cursor: submitting ? "default" : "pointer" }}>
                {submitting ? "Submitting…" : "Submit Order"}
              </button>
            </div>
          </div>
        )}
      </div>
    </CustomerLayout>
  );
}