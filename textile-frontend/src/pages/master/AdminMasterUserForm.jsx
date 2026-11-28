// src/pages/master/AdminMasterUserForm.jsx
//
// Admin Master — Add New / Edit account form. Same component handles
// both: create mode (/master/admin-master/users/add) and edit mode
// (/master/admin-master/users/:id/edit).
//
// Now includes: State -> District cascading dropdowns (real data from
// src/data/indiaStatesDistricts.js) and a "Customer" option in the User Role Type dropdown.
import { useTheme } from "../../ThemeContext";
import { useState, useEffect, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Layout from "../../components/Layout";
import { getG } from "../../theme";
import API from "../../services/api";

const FONT = "'Inter', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const ROLE_OPTIONS = [
  { value: "maker", label: "Maker" },
  { value: "customer", label: "Customer" },
  { value: "checker", label: "Checker" },
  { value: "approver", label: "Approver" },
];

const DESIGNATION_OPTIONS = [
  "Manager", "Assistant Manager", "Supervisor", "Team Lead",
  "Executive", "Coordinator", "Officer", "Analyst", "Staff", "Other",
];

const emptyForm = {
  role: "maker",
  name: "",
  designation: "",
  designationOther: "",
  userId: "",
  password: "",
  confirmPassword: "",
  active: "yes",
  oracleId: "",        // BUSINESSPARTNER.NUMBERID — internal key, saved to Customers.OracleId (never shown)
  customerCode: "",    // ORDERPARTNER.CUSTOMERSUPPLIERCODE — the customer code that is shown
  customerInfo: null,
  customerArea: "",
  areaCodes: [],
};

const Field = ({ label, required, children }) => {
  const { isDark } = useTheme();
  const themeG = getG(isDark);
  return (
    <div style={{ marginBottom: 18 }}>
      <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: themeG.textLabel, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6, fontFamily: FONT }}>
        {label}{required && <span style={{ color: "#B23A3A" }}> *</span>}
      </label>
      {children}
    </div>
  );
};

const Input = (props) => (
  <input {...props} style={{ width: "100%", padding: "9px 13px", borderRadius: 9, border: "1px solid rgba(15,33,56,0.18)", fontSize: 14, fontFamily: FONT, color: "#0F2138", background: "#ffffff", outline: "none", boxSizing: "border-box", ...props.style }} />
);

const Select = ({ children, ...props }) => (
  <select {...props} style={{ width: "100%", padding: "9px 13px", borderRadius: 9, border: "1px solid rgba(15,33,56,0.18)", fontSize: 14, fontFamily: FONT, color: "#0F2138", background: "#ffffff", outline: "none", boxSizing: "border-box" }}>
    {children}
  </select>
);

// Customer name typeahead (admin creating a CUSTOMER login): type a name or code, pick the ERP customer,
// and the code / area code / contact details are filled in automatically.
function CustomerNamePicker({ value, onChangeText, onPick, themeG }) {
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const skip = useRef(false);

  useEffect(() => {
    if (skip.current) { skip.current = false; return; }
    const q = value.trim();
    if (q.length < 2) { setResults([]); return; }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await API.get("/customer-search", { params: { q } });
        setResults(Array.isArray(r.data) ? r.data : []);
        setOpen(true);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [value]);

  const pick = (r) => { skip.current = true; setOpen(false); onPick(r); };

  return (
    <div style={{ position: "relative" }}>
      <Input
        placeholder="Type customer name or code…"
        value={value}
        onChange={(e) => { onChangeText(e.target.value); setOpen(true); }}
        onFocus={() => results.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 180)}
        autoComplete="off"
      />
      {open && value.trim().length >= 2 && (
        <div style={{ position: "absolute", zIndex: 30, left: 0, right: 0, top: "calc(100% + 4px)", maxHeight: 260, overflowY: "auto", background: "#fff", border: "1px solid rgba(15,33,56,0.18)", borderRadius: 9, boxShadow: "0 8px 22px rgba(15,33,56,0.15)" }}>
          {searching && <div style={{ padding: "9px 13px", fontSize: 13, color: themeG.textSub, fontFamily: FONT }}>Searching…</div>}
          {!searching && results.length === 0 && <div style={{ padding: "9px 13px", fontSize: 13, color: themeG.textSub, fontFamily: FONT }}>No customer found.</div>}
          {results.map((r) => (
            <div key={`${r.numberid}-${r.areacode}`} onMouseDown={(e) => { e.preventDefault(); pick(r); }}
              style={{ padding: "8px 13px", fontSize: 13, fontFamily: FONT, color: "#0F2138", cursor: "pointer", borderBottom: "1px solid rgba(15,33,56,0.06)" }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(31,58,99,0.07)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}>
              <strong>{r.shortname}</strong>
              <span style={{ color: "#5B6B80" }}> — {r.customerCode || "no code"} · Area {r.areacode}{r.town ? ` · ${r.town}` : ""}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Area-code picker for Makers: tick "All" or pick one or more codes.
function AreaCodePicker({ options, value, onChange, themeG }) {
  const [q, setQ] = useState("");
  const all = value.includes("ALL");
  const selected = all ? [] : value;
  const needle = q.trim().toLowerCase();
  const shown = options.filter((o) => !needle || `${o.code} ${o.name}`.toLowerCase().includes(needle));
  const toggle = (code) => onChange(selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code]);
  const chip = { display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 10px", borderRadius: 20, background: "rgba(31,58,99,0.10)", color: "#1F3A63", fontSize: 12, fontWeight: 600, fontFamily: FONT };

  return (
    <div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: themeG.textMain, fontFamily: FONT, cursor: "pointer", marginBottom: 10 }}>
        <input type="checkbox" checked={all} onChange={(e) => onChange(e.target.checked ? ["ALL"] : [])} />
        All area codes
      </label>
      {!all && (
        <>
          {selected.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
              {selected.map((c) => (
                <span key={c} style={chip}>
                  {c}
                  <button type="button" onClick={() => toggle(c)} style={{ border: "none", background: "transparent", cursor: "pointer", color: "#1F3A63", fontSize: 14, lineHeight: 1, padding: 0 }}>×</button>
                </span>
              ))}
            </div>
          )}
          <Input placeholder="Search area code / name…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div style={{ maxHeight: 190, overflowY: "auto", marginTop: 8, border: "1px solid rgba(15,33,56,0.18)", borderRadius: 9, padding: "6px 10px" }}>
            {options.length === 0 ? (
              <p style={{ margin: "8px 0", fontSize: 13, color: themeG.textSub, fontFamily: FONT }}>Loading area codes…</p>
            ) : shown.length === 0 ? (
              <p style={{ margin: "8px 0", fontSize: 13, color: themeG.textSub, fontFamily: FONT }}>No match.</p>
            ) : shown.map((o) => (
              <label key={o.code} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", fontSize: 13, color: themeG.textMain, fontFamily: FONT, cursor: "pointer" }}>
                <input type="checkbox" checked={selected.includes(o.code)} onChange={() => toggle(o.code)} />
                {o.name ? `${o.code} - ${o.name}` : o.code}
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function AdminMasterUserForm() {
  const { isDark } = useTheme();
  const themeG = getG(isDark);
  const navigate = useNavigate();
  const { id } = useParams();
  const isEdit = Boolean(id);

  const card = { background: themeG.card, border: `1px solid ${themeG.border}`, borderRadius: 14, padding: 24, boxShadow: "0 4px 16px rgba(46,122,114,0.05)" };
  const cardTitle = { fontFamily: FONT, fontSize: 16, fontWeight: 600, margin: "0 0 20px", color: themeG.textMain };

  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Area codes offered to a Maker (Admin sees the full list).
  const [areaOptions, setAreaOptions] = useState([]);
  useEffect(() => {
    if (form.role !== "maker" || areaOptions.length) return;
    API.get("/customer-areas")
      .then((r) => setAreaOptions(Array.isArray(r.data) ? r.data : []))
      .catch(() => { });
    // eslint-disable-next-line
  }, [form.role]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!isEdit) return;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const res = await API.get(`/accounts/${id}`);
        const a = res.data;
        const knownDesignation = DESIGNATION_OPTIONS.includes(a.Designation) ? a.Designation : "Other";
        setForm({
          role: a.role || "maker",
          name: a.name || "",
          designation: knownDesignation,
          designationOther: knownDesignation === "Other" ? (a.Designation || "") : "",
          userId: a.email || "",
          password: "",
          confirmPassword: "",
          active: (a.Status || "active").toLowerCase() === "active" ? "yes" : "no",
          oracleId: a.oracleId || "",
          customerCode: a.customerCode || "",
          customerArea: a.role === "customer" ? (a.AreaCodes || "") : "",
          customerInfo: null,
          areaCodes: a.AreaCodes ? String(a.AreaCodes).split(",").map((c) => c.trim()).filter(Boolean) : [],
        });
      } catch (err) {
        setError(err.response?.data?.message || "Failed to load account.");
      } finally {
        setLoading(false);
      }
    })();
    /* eslint-disable-next-line */
  }, [id]);

  // Customer picked from the ERP list -> fill everything that is needed.
  const pickCustomer = (r) =>
    setForm((f) => ({
      ...f,
      name: r.shortname,
      oracleId: String(r.numberid),
      customerCode: String(r.customerCode || ""),
      userId: f.userId.trim() ? f.userId : String(r.customerCode || r.numberid),
      customerArea: r.areacode || "",
      customerInfo: { district: r.district || "", town: r.town || "", phone: r.phone || "", email: r.email || "", areaCode: r.areacode || "" },
    }));

  const handleClear = () => setForm(emptyForm);

  const handleSubmit = async () => {
    setError("");

    const designationValue = form.role === "customer" ? "Customer" : (form.designation === "Other" ? form.designationOther.trim() : form.designation);

    if (!form.name.trim() || !form.userId.trim() || !designationValue) {
      setError("Please fill in username, user ID and designation.");
      return;
    }
    if (!isEdit && !form.password) {
      setError("Please set a password for the new account.");
      return;
    }
    if (form.password && form.password !== form.confirmPassword) {
      setError("Password and Confirm Password do not match.");
      return;
    }
    if (form.role === "customer" && !isEdit && !form.oracleId.trim()) {
      setError("Type the customer name and pick the customer from the list (this fills the ERP customer code).");
      return;
    }
    if (form.role === "maker" && form.areaCodes.length === 0) {
      setError("Select at least one area code (or All) for a maker.");
      return;
    }

    const payload = {
      name: form.name.trim(),
      userId: form.userId.trim(),
      designation: designationValue,
      ...(form.role === "maker"
        ? { areaCodes: form.areaCodes }
        : form.role === "customer"
          ? {}
          : { state: null, district: null }),
      role: form.role,
      active: form.active === "yes",
    };
    if (form.password) {
      payload.password = form.password;
      payload.password_confirmation = form.confirmPassword;
    }
    if (form.role === "customer" && form.oracleId.trim()) {
      payload.oracleId = form.oracleId.trim();
    }
    if (form.role === "customer" && form.customerInfo) {
      payload.customerInfo = form.customerInfo;
    }

    setSaving(true);
    try {
      if (isEdit) {
        await API.put(`/accounts/${id}`, payload);
      } else {
        await API.post("/accounts", payload);
      }
      navigate("/master/admin-master/users");
    } catch (err) {
      setError(err.response?.data?.message || `Failed to ${isEdit ? "update" : "save"} account.`);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Layout pageTitle={isEdit ? "Edit User" : "Add New User"}>
        <p style={{ color: themeG.textSub }}>Loading…</p>
      </Layout>
    );
  }

  return (
    <Layout pageTitle={isEdit ? "Edit User" : "Add New User"} pageSubtitle="Admin Master — account details">
      {error && (
        <div style={{ marginBottom: 16, background: "rgba(178,58,58,0.08)", border: "1px solid rgba(178,58,58,0.25)", borderRadius: 10, padding: "10px 14px", fontSize: 13, color: "#B23A3A", fontFamily: FONT }}>
          {error}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
        {/* ── Left card: Identity ── */}
        <div style={card}>
          <h3 style={cardTitle}>Account Details</h3>

          <Field label="User Role Type" required>
            <Select value={form.role} onChange={(e) => set("role", e.target.value)}>
              {ROLE_OPTIONS.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </Select>
          </Field>

          <Field label={form.role === "customer" && !isEdit ? "Customer Name (search the ERP)" : "User Name"} required>
            {form.role === "customer" && !isEdit ? (
              <CustomerNamePicker value={form.name} onChangeText={(v) => set("name", v)} onPick={pickCustomer} themeG={themeG} />
            ) : (
              <Input placeholder="e.g. Ramesh Kumar" value={form.name} onChange={(e) => set("name", e.target.value)} />
            )}
          </Field>
          {form.role === "customer" ? null : form.role === "maker" ? (
            <Field label="Area Codes" required>
              <AreaCodePicker options={areaOptions} value={form.areaCodes} onChange={(v) => set("areaCodes", v)} themeG={themeG} />
            </Field>
          ) : null}

          {form.role !== "customer" && (<>
            <Field label="Designation" required>
              <Select value={form.designation} onChange={(e) => set("designation", e.target.value)}>
                <option value="">Select designation…</option>
                {DESIGNATION_OPTIONS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </Select>
            </Field>

            {form.designation === "Other" && (
              <Field label="Specify Designation" required>
                <Input placeholder="Enter designation" value={form.designationOther} onChange={(e) => set("designationOther", e.target.value)} />
              </Field>
            )}
          </>)}

          <Field label="User ID" required>

            <Input placeholder="Login ID used to sign in" value={form.userId} onChange={(e) => set("userId", e.target.value)} />
          </Field>
          {form.role === "customer" && (
            <>
              <Field label="Customer Code (ERP)">
                <Input
                  readOnly
                  placeholder={form.oracleId ? "No customer code found in the ERP for this customer" : "Filled automatically when you pick the customer"}
                  value={form.customerCode}
                />
              </Field>
              <Field label="Area Code">
                <Input value={form.customerArea} readOnly placeholder="Filled automatically from the ERP" />
              </Field>
            </>
          )}

        </div>

        {/* ── Right card: Credentials + Status ── */}
        <div style={card}>
          <h3 style={cardTitle}>Login & Status</h3>

          <Field label={isEdit ? "New Password (leave blank to keep current)" : "Password"} required={!isEdit}>
            <Input type="password" placeholder={isEdit ? "••••••••" : "Set a password"} value={form.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" />
          </Field>

          <Field label="Confirm Password" required={!isEdit || Boolean(form.password)}>
            <Input type="password" placeholder="Re-enter password" value={form.confirmPassword} onChange={(e) => set("confirmPassword", e.target.value)} autoComplete="new-password" />
          </Field>

          <Field label="Active Status" required>
            <div style={{ display: "flex", gap: 20, paddingTop: 4 }}>
              {[["yes", "Yes"], ["no", "No"]].map(([val, label]) => (
                <label key={val} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 14, color: themeG.textMain, fontFamily: FONT, cursor: "pointer" }}>
                  <input type="radio" name="active" value={val} checked={form.active === val} onChange={(e) => set("active", e.target.value)} />
                  {label}
                </label>
              ))}
            </div>
          </Field>

          {/* Live preview strip */}
          <div style={{ marginTop: 8, padding: "12px 16px", borderRadius: 10, border: `1.5px solid ${themeG.border}`, background: themeG.bg }}>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: themeG.textMain, fontFamily: FONT }}>{form.name || "Username preview"}</p>
            <p style={{ margin: "2px 0 0", fontSize: 12, color: themeG.textSub, fontFamily: FONT }}>
              {ROLE_OPTIONS.find((r) => r.value === form.role)?.label} {form.role !== "customer" && <> · {form.designation === "Other" ? (form.designationOther || "Designation") : (form.designation || "Designation")}</>} · {form.active === "yes" ? "Active" : "Inactive"}
            </p>
            {form.role === "maker" && form.areaCodes.length > 0 && (
              <p style={{ margin: "2px 0 0", fontSize: 12, color: themeG.textSub, fontFamily: FONT }}>
                Areas: {form.areaCodes.join(", ")}
              </p>
            )}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 12, marginTop: 28, justifyContent: "flex-end" }}>
        {isEdit ? (
          <>
            <button onClick={() => navigate("/master/admin-master/users")}
              style={{ padding: "10px 24px", borderRadius: 9, border: `1px solid ${themeG.border}`, background: themeG.card, color: themeG.textSub, cursor: "pointer", fontFamily: FONT, fontSize: 14, fontWeight: 500 }}>
              Cancel
            </button>
            <button onClick={handleSubmit} disabled={saving}
              style={{ padding: "10px 28px", borderRadius: 9, border: "none", background: "#16A34A", color: "#fff", cursor: saving ? "not-allowed" : "pointer", fontFamily: FONT, fontSize: 14, fontWeight: 700, boxShadow: "0 2px 10px rgba(22,163,74,0.32)", opacity: saving ? 0.6 : 1 }}>
              {saving ? "Updating…" : "Update"}
            </button>
          </>
        ) : (
          <>
            <button onClick={handleClear}
              style={{ padding: "10px 24px", borderRadius: 9, border: `1px solid ${themeG.border}`, background: themeG.card, color: themeG.textSub, cursor: "pointer", fontFamily: FONT, fontSize: 14, fontWeight: 500 }}>
              Clear
            </button>
            <button onClick={handleSubmit} disabled={saving}
              style={{ padding: "10px 28px", borderRadius: 9, border: "none", background: "#16A34A", color: "#fff", cursor: saving ? "not-allowed" : "pointer", fontFamily: FONT, fontSize: 14, fontWeight: 700, boxShadow: "0 2px 10px rgba(22,163,74,0.32)", opacity: saving ? 0.6 : 1 }}>
              {saving ? "Saving…" : "Save"}
            </button>
          </>
        )}
      </div>
    </Layout>
  );
}