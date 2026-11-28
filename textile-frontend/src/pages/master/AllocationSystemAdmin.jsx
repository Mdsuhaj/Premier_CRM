import { useTheme } from "../../ThemeContext";
import { useState, useEffect, Fragment } from "react";
import Layout from "../../components/Layout";
import { getG, statusColor } from "../../theme";
import API from "../../services/api";
import MultiSelect from "../../components/MultiSelect";

// helper: normalise DB value (string / JSON-string / array) → array
const toArr = (v) => {
  if (!v) return [];
  if (Array.isArray(v)) return v.filter(Boolean);
  try { const p = JSON.parse(v); return Array.isArray(p) ? p.filter(Boolean) : [v]; }
  catch { return [v]; }
};

const Badge = ({ text }) => {
  const s = statusColor(text);
  return (
    <span style={{ background: s.bg, color: s.color, border: `1px solid ${s.border}`, padding: "3px 12px", borderRadius: 20, fontSize: 12, fontWeight: 600 }}>
      {text.charAt(0).toUpperCase() + text.slice(1)}
    </span>
  );
};

const actionBtn = (bg, color, border) => ({
  padding: "5px 10px", borderRadius: 7, border: `1px solid ${border}`, background: bg, color,
  cursor: "pointer", fontFamily: "inherit", fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap",
});

const inputStyle = {
  width: "100%", boxSizing: "border-box", background: "#F5F7FA",
  border: "1px solid rgba(46,122,114,0.22)", borderRadius: 8,
  padding: "9px 12px", fontSize: 13, color: "#0F2138",
  fontFamily: "inherit", outline: "none",
};

const fieldWrap = { marginBottom: 14 };
const labelStyle = { display: "block", fontSize: 11, fontWeight: 600, color: "#526073", textTransform: "uppercase", letterSpacing: "0.07em", marginBottom: 5 };

export default function AllocationSystemAdmin({ embedded = false }) {
  const { isDark } = useTheme();
  const themeG = getG(isDark);
  const Wrapper = embedded ? Fragment : Layout;
  const wrapperProps = embedded ? {} : { pageTitle: "Employee Allocation" };

  // Which record type Approver is currently managing. Approver is
  // the only role that manages BOTH Checkers and Makers:
  //   - "checker"    → District only (Taluk is never assignable here)
  //   - "maker" → both District and Taluk are assignable
  const [manageRole, setManageRole] = useState("checker");

  const [filter, setFilter] = useState("approved");
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actingId, setActingId] = useState(null);

  const [districts, setDistricts] = useState([]);

  const [selected, setSelected] = useState(null);
  const [editMode, setEditMode] = useState(false);
  const [editData, setEditData] = useState({});
  const [saving, setSaving] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [newAdmin, setNewAdmin] = useState({ Name: "", Districts: [], Taluks: [], JoinedAt: "", phone: "", dob: "" });
  const [addError, setAddError] = useState("");
  const [addLoading, setAddLoading] = useState(false);
  const [addAvailableTaluks, setAddAvailableTaluks] = useState([]);

  // Assign District + Taluk modal.
  // For "checker" → only District is shown/sent (Approver never assigns
  // a Taluk to a Checker — that's a maker-only concept).
  // For "maker" → both District and Taluk are shown/sent.
  const [assignTarget, setAssignTarget] = useState(null);
  const [districtValues, setDistrictValues] = useState([]);
  const [talukValues, setTalukValues] = useState([]);
  const [availableTaluks, setAvailableTaluks] = useState([]);
  const [noteValue, setNoteValue] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const params = { role: manageRole };
      if (filter !== "all") params.status = filter;
      const res = await API.get("/employees", { params });
      setAdmins(res.data);
    } catch {
      setError(`Failed to load ${manageRole === "checker" ? "admins" : "end users"}.`);
    } finally {
      setLoading(false);
    }
  };

  const loadDistricts = async () => {
    try {
      const res = await API.get("/locations/districts");
      setDistricts(res.data);
    } catch { /* silently ignore */ }
  };

  const loadTaluks = async (dists) => {
    if (!dists || dists.length === 0) { setAvailableTaluks([]); return; }
    try {
      const params = new URLSearchParams();
      dists.forEach((d) => params.append("district[]", d));
      const res = await API.get(`/locations/taluks?${params.toString()}`);
      setAvailableTaluks(res.data);
    } catch { setAvailableTaluks([]); }
  };

  useEffect(() => { load(); loadDistricts(); /* eslint-disable-next-line */ }, [filter, manageRole]);
  useEffect(() => { loadTaluks(districtValues); }, [districtValues]);

  // Taluk options for the "Add New" modal, scoped to whatever Districts
  // have been picked so far — only relevant when adding a Maker.
  useEffect(() => {
    if (manageRole !== "maker") { setAddAvailableTaluks([]); return; }
    if (!newAdmin.Districts || newAdmin.Districts.length === 0) { setAddAvailableTaluks([]); return; }
    (async () => {
      try {
        const params = new URLSearchParams();
        newAdmin.Districts.forEach((d) => params.append("district[]", d));
        const res = await API.get(`/locations/taluks?${params.toString()}`);
        setAddAvailableTaluks(res.data);
      } catch { setAddAvailableTaluks([]); }
    })();
    /* eslint-disable-next-line */
  }, [newAdmin.Districts, manageRole]);

  // Switching tabs: close any open modals / clear stale selections so an
  // Checker's District-only assignment can't bleed into Maker mode (or
  // vice versa).
  const switchManageRole = (role) => {
    setManageRole(role);
    setFilter("approved");
    setAssignTarget(null);
    setSelected(null);
    setShowAdd(false);
    setNewAdmin({ Name: "", Districts: [], Taluks: [], JoinedAt: "", phone: "", dob: "" });
    setError("");
  };

  const td = { padding: "10px 12px", fontSize: 13, color: themeG.textMain };
  const th = { textAlign: "left", fontSize: 10.5, color: themeG.textLabel, padding: "9px 12px", borderBottom: "1px solid rgba(46,122,114,0.13)", textTransform: "uppercase", letterSpacing: "0.06em", fontWeight: 600, background: "rgba(91,155,217,0.04)" };

  const openAssign = (emp) => {
    setAssignTarget(emp);
    setDistrictValues(toArr(emp.District));
    // Checkers never carry a Taluk — only District applies to them.
    setTalukValues(manageRole === "maker" ? toArr(emp.Taluk) : []);
    setNoteValue("");
  };

  const approveWithDistrict = async () => {
    if (districtValues.length === 0) {
      setError("Please select at least one District before approving.");
      return;
    }
    if (manageRole === "maker" && talukValues.length === 0) {
      setError("Please select at least one Taluk before approving.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await API.patch(`/employees/${assignTarget.Id}/status`, {
        status: "approved",
        District: districtValues,
        Taluk: manageRole === "maker" && talukValues.length > 0 ? talukValues : undefined,
        ApprovalNote: noteValue.trim() || null,
      });
      setAssignTarget(null);
      load();
    } catch (err) {
      setError(err.response?.data?.message || `Failed to approve ${manageRole === "checker" ? "checker" : "end user"}.`);
    } finally {
      setSaving(false);
    }
  };

  const saveAreaOnly = async () => {
    setSaving(true);
    setError("");
    try {
      await API.put(`/employees/${assignTarget.Id}`, {
        District: districtValues,
        ...(manageRole === "maker" ? { Taluk: talukValues.length > 0 ? talukValues : [] } : {}),
        ApprovalNote: noteValue.trim() || null,
      });
      setAssignTarget(null);
      load();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (id, status) => {
    setActingId(id);
    setError("");
    try {
      await API.patch(`/employees/${id}/status`, { status });
      load();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to update status.");
    } finally {
      setActingId(null);
    }
  };

  const openEdit = (e) => {
    setSelected(e);
    setEditData({ Name: e.Name, JoinedAt: e.JoinedAt?.substring(0, 10) || "", Status: e.Status });
    setEditMode(false);
  };

  const saveEdit = async () => {
    setSaving(true);
    try {
      await API.put(`/employees/${selected.Id}`, editData);
      setSelected(null);
      setEditMode(false);
      load();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  const handleAdd = async () => {
    setAddError("");
    if (!newAdmin.Name || !newAdmin.phone || !newAdmin.dob) {
      setAddError("Name, Phone, and Date of Birth are required.");
      return;
    }
    setAddLoading(true);
    try {
      await API.post("/employees", {
        ...newAdmin,
        District: newAdmin.Districts,
        Taluk: manageRole === "maker" ? newAdmin.Taluks : undefined,
        Designation: manageRole,
      });
      setShowAdd(false);
      setNewAdmin({ Name: "", Districts: [], Taluks: [], JoinedAt: "", phone: "", dob: "" });
      setFilter("pending");
      load();
    } catch (err) {
      setAddError(err.response?.data?.message || `Failed to add ${manageRole === "checker" ? "checker" : "end user"}.`);
    } finally {
      setAddLoading(false);
    }
  };

  const isAdminMode = manageRole === "checker";

  return (
    <Wrapper {...wrapperProps}>

      

      {/* ── Checkers / Makers tabs ── */}
      <div style={{ display: "flex", gap: 8, marginBottom: 18 }}>
        {[["checker", "Checkers"], ["maker", "Makers"]].map(([role, label]) => (
          <button key={role} onClick={() => switchManageRole(role)}
            style={{
              padding: "9px 20px", borderRadius: 10, border: "1.5px solid",
              cursor: "pointer", fontFamily: "inherit", fontSize: 13.5, fontWeight: 700,
              background: manageRole === role ? themeG.accent : "transparent",
              color: manageRole === role ? themeG.card : themeG.textSub,
              borderColor: manageRole === role ? themeG.accent : themeG.border,
            }}>
            {label}
          </button>
        ))}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 24, flexWrap: "wrap" }}>
        {["pending", "approved", "inactive", "all"].map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            style={{ padding: "8px 18px", borderRadius: 20, border: "1.5px solid", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 600, textTransform: "capitalize", background: filter === f ? themeG.accent : themeG.card, color: filter === f ? themeG.card : themeG.textSub, borderColor: filter === f ? themeG.accent : themeG.border }}>
            {f}
          </button>
        ))}
        <div style={{ flex: 1 }} />
        <button onClick={() => setShowAdd(true)}
          style={{ padding: "9px 20px", borderRadius: 10, border: "none", background: themeG.accent, color: themeG.card, fontFamily: "inherit", fontSize: 13, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", gap: 7 }}>
          <PlusIcon /> {isAdminMode ? "Add Checker" : "Add Maker"}
        </button>
      </div>

      {error && (
        <div style={{ marginBottom: 16, background: "rgba(178,58,58,0.08)", border: "1px solid rgba(178,58,58,0.25)", borderRadius: 10, padding: "10px 14px", fontSize: 13, color: "#B23A3A" }}>
          {error}
        </div>
      )}

      <div style={{ background: themeG.card, border: `1px solid ${themeG.border}`, borderRadius: 14, overflow: "hidden", boxShadow: "0 4px 16px rgba(46,122,114,0.05)" }}>
        <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", tableLayout: "auto", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              {(isAdminMode
                ? ["Employee", "Districts", "Joined", "Status", "Actions"]
                : ["Employee", "Districts", "Taluks", "Joined", "Status", "Actions"]
              ).map((h) => (
                <th key={h} style={th}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={isAdminMode ? 5 : 6} style={{ ...td, textAlign: "center", padding: 30 }}>Loading…</td></tr>
            ) : admins.length === 0 ? (
              <tr><td colSpan={isAdminMode ? 5 : 6} style={{ ...td, textAlign: "center", padding: 30, color: themeG.textSub }}>No {isAdminMode ? "admins" : "end users"} in this filter.</td></tr>
            ) : admins.map((e) => {
              const dists = toArr(e.District);
              const taluks = toArr(e.Taluk);
              return (
                <tr key={e.Id} style={{ borderBottom: "1px solid rgba(46,122,114,0.08)" }}>
                  <td style={{ ...td, cursor: "pointer" }} onClick={() => openEdit(e)}>
                    <div style={{ fontWeight: 700, color: themeG.accent }}>{e.Name}</div>
                    <div style={{ fontSize: 11, color: themeG.textSub, marginTop: 2 }}>
                      {e.user?.phone || "—"}{e.user?.email ? ` · ${e.user.email}` : ""}
                    </div>
                  </td>
                  <td style={td}>
                    {dists.length > 0
                      ? <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>{dists.map(d => <span key={d} style={districtPillHighlighted}>{d}</span>)}</div>
                      : <span style={{ color: "#B23A3A" }}>Not assigned</span>}
                  </td>
                  {!isAdminMode && (
                    <td style={td}>
                      {taluks.length > 0
                        ? <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>{taluks.map(t => <span key={t} style={talukPillHighlighted}>{t}</span>)}</div>
                        : <span style={{ color: themeG.textSub, fontSize: 12 }}>—</span>}
                    </td>
                  )}
                  <td style={td}>{e.JoinedAt?.substring(0, 10)}</td>
                  <td style={td}><Badge text={e.Status} /></td>
                  <td style={td}>
                    <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                      <button onClick={() => openAssign(e)} style={actionBtn("rgba(58,92,140,0.10)", "#3A5C8C", "rgba(58,92,140,0.26)")}>
                        {isAdminMode
                          ? (dists.length > 0 ? "Reassign" : "Assign & Approve")
                          : (dists.length > 0 || taluks.length > 0 ? "Reassign" : "Assign & Approve")}
                      </button>
                      {e.Status !== "inactive" && (
                        <button disabled={actingId === e.Id} onClick={() => setStatus(e.Id, "inactive")} style={actionBtn("rgba(150,150,150,0.10)", "#526073", "rgba(150,150,150,0.26)")}>Deactivate</button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>

      <p style={{ marginTop: 14, fontSize: 13, color: themeG.textSub }}>
        Showing {admins.length} {isAdminMode ? "checker" : "end user"}{admins.length !== 1 ? "s" : ""} ({filter})
      </p>

      {/* ── Assign District(s) + Taluk(s) + Approve Modal ── */}
      {assignTarget && (
        <div style={overlay} onClick={() => setAssignTarget(null)}>
          <div style={{ ...modal, width: 460 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontFamily: "'Inter', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif", fontSize: 18, margin: "0 0 6px", color: themeG.textMain }}>
              {assignTarget.Name}
            </h3>
            <p style={{ fontSize: 12, color: themeG.textSub, margin: "0 0 18px" }}>
              Phone: {assignTarget.user?.phone || "—"} · Email: {assignTarget.user?.email || "—"}
            </p>

            <div style={fieldWrap}>
              <label style={labelStyle}>Districts * <span style={{ fontWeight: 400, textTransform: "none", color: themeG.textSub }}>(select one or more)</span></label>
              <MultiSelect
                value={districtValues}
                options={districts}
                onChange={setDistrictValues}
                placeholder="Search districts…"
                emptyText="No districts loaded."
              />
            </div>

            {!isAdminMode && districtValues.length > 0 && (
              <div style={fieldWrap}>
                <label style={labelStyle}>Taluks * <span style={{ fontWeight: 400, textTransform: "none", color: themeG.textSub }}>(select one or more)</span></label>
                <MultiSelect
                  value={talukValues}
                  options={availableTaluks}
                  onChange={setTalukValues}
                  placeholder="Search taluks…"
                  emptyText="Loading taluks…"
                />
              </div>
            )}

            <div style={fieldWrap}>
              <label style={labelStyle}>Approval Note (optional)</label>
              <input type="text" value={noteValue} onChange={(ev) => setNoteValue(ev.target.value)}
                placeholder="Internal note" style={inputStyle} />
            </div>

            <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
              {assignTarget.Status !== "approved" && (
                <button onClick={approveWithDistrict} disabled={saving}
                  style={{ flex: 1, padding: "10px", borderRadius: 9, border: "none", background: themeG.accent, color: themeG.card, cursor: saving ? "not-allowed" : "pointer", fontFamily: "inherit", fontSize: 13.5, fontWeight: 700, opacity: saving ? 0.6 : 1 }}>
                  {saving ? "Saving…" : "Approve + Assign"}
                </button>
              )}
              <button onClick={saveAreaOnly} disabled={saving}
                style={{ flex: 1, padding: "10px", borderRadius: 9, border: `1px solid ${themeG.border}`, background: themeG.card, color: themeG.textMain, cursor: saving ? "not-allowed" : "pointer", fontFamily: "inherit", fontSize: 13.5, fontWeight: 600 }}>
                Save Area Only
              </button>
            </div>
            <button onClick={() => setAssignTarget(null)}
              style={{ marginTop: 10, width: "100%", padding: "9px", borderRadius: 9, border: "none", background: "transparent", color: themeG.textSub, cursor: "pointer", fontFamily: "inherit", fontSize: 13 }}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* ── Edit Modal ── */}
      {selected && (
        <div style={overlay} onClick={() => { setSelected(null); setEditMode(false); }}>
          <div style={modal} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
              <h3 style={{ fontFamily: "'Inter', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif", fontSize: 18, margin: 0, color: themeG.textMain }}>
                {editMode ? (isAdminMode ? "Edit Checker" : "Edit Maker") : selected.Name}
              </h3>
              <button onClick={() => setEditMode(!editMode)}
                style={{ padding: "6px 14px", borderRadius: 8, border: `1px solid ${themeG.border}`, background: editMode ? "rgba(214,148,38,0.10)" : "rgba(91,155,217,0.10)", color: editMode ? "#8A5A0E" : themeG.accent, cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 600 }}>
                {editMode ? "Cancel Edit" : "Edit"}
              </button>
            </div>

            {editMode ? (
              <>
                <div style={fieldWrap}>
                  <label style={labelStyle}>Name</label>
                  <input type="text" value={editData.Name || ""} onChange={(ev) => setEditData({ ...editData, Name: ev.target.value })} style={inputStyle} />
                </div>
                <div style={fieldWrap}>
                  <label style={labelStyle}>Joined Date</label>
                  <input type="date" value={editData.JoinedAt || ""} onChange={(ev) => setEditData({ ...editData, JoinedAt: ev.target.value })} style={inputStyle} />
                </div>
                <div style={fieldWrap}>
                  <label style={labelStyle}>Status</label>
                  <select value={editData.Status} onChange={(ev) => setEditData({ ...editData, Status: ev.target.value })} style={inputStyle}>
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
                <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
                  <button onClick={saveEdit} disabled={saving}
                    style={{ flex: 1, padding: "10px", borderRadius: 9, border: "none", background: themeG.accent, color: themeG.card, cursor: saving ? "not-allowed" : "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 700, opacity: saving ? 0.6 : 1 }}>
                    {saving ? "Saving…" : "Save Changes"}
                  </button>
                  <button onClick={() => { setSelected(null); setEditMode(false); }}
                    style={{ flex: 1, padding: "10px", borderRadius: 9, border: `1px solid ${themeG.border}`, background: themeG.card, color: themeG.textSub, cursor: "pointer", fontFamily: "inherit", fontSize: 14 }}>
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                {[
                  ["Districts", toArr(selected.District).join(", ") || "Not assigned"],
                  ...(isAdminMode ? [] : [["Taluks", toArr(selected.Taluk).join(", ") || "—"]]),
                  ["Joined", selected.JoinedAt?.substring(0, 10)],
                  ["Phone", selected.user?.phone ?? "—"],
                  ["Email", selected.user?.email ?? "—"],
                  ["Status", selected.Status],
                ].map(([k, v]) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid rgba(46,122,114,0.08)" }}>
                    <span style={{ fontSize: 13, color: themeG.textSub }}>{k}</span>
                    <span style={{ fontSize: 13, fontWeight: 600, color: themeG.textMain, textAlign: "right", maxWidth: "60%" }}>{v}</span>
                  </div>
                ))}
                <button onClick={() => { setSelected(null); setEditMode(false); }}
                  style={{ marginTop: 18, width: "100%", padding: "10px", borderRadius: 9, border: `1px solid ${themeG.border}`, background: themeG.card, color: themeG.textSub, cursor: "pointer", fontFamily: "inherit", fontSize: 14 }}>
                  Close
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Add Checker Modal ── */}
      {showAdd && (
        <div style={overlay} onClick={() => setShowAdd(false)}>
          <div style={{ ...modal, width: 460 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontFamily: "'Inter', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif", fontSize: 18, margin: "0 0 18px", color: themeG.textMain }}>
              {isAdminMode ? "Add New Checker" : "Add New Maker"}
            </h3>
            <p style={{ fontSize: 12, color: themeG.textSub, margin: "0 0 16px", background: "rgba(91,155,217,0.07)", borderRadius: 8, padding: "8px 12px", border: "1px solid rgba(91,155,217,0.18)" }}>
              Login: phone number + date of birth (ddmmyy). You can assign {isAdminMode ? "District(s)" : "District(s) and Taluk(s)"} now or during the approval step.
            </p>

            {addError && (
              <div style={{ background: "rgba(178,58,58,0.08)", border: "1px solid rgba(178,58,58,0.25)", borderRadius: 8, padding: "9px 12px", marginBottom: 14, fontSize: 12, color: "#B23A3A" }}>
                {addError}
              </div>
            )}

            {[
              ["Name", "Name *", "text"],
              ["JoinedAt", "Joined Date", "date"],
              ["phone", "Phone Number *", "text"],
              ["dob", "Date of Birth (ddmmyy) *", "text"],
            ].map(([key, label, type]) => (
              <div key={key} style={fieldWrap}>
                <label style={labelStyle}>{label}</label>
                <input
                  type={type}
                  placeholder={key === "dob" ? "e.g. 150190" : ""}
                  value={newAdmin[key] ?? ""}
                  onChange={(ev) => setNewAdmin({ ...newAdmin, [key]: ev.target.value })}
                  style={inputStyle}
                />
              </div>
            ))}

            <div style={fieldWrap}>
              <label style={labelStyle}>Districts <span style={{ fontWeight: 400, textTransform: "none", color: themeG.textSub }}>(optional — assign later)</span></label>
              <MultiSelect
                value={newAdmin.Districts}
                options={districts}
                onChange={(v) => setNewAdmin({ ...newAdmin, Districts: v, Taluks: [] })}
                placeholder="Search districts…"
                emptyText="No districts loaded."
              />
            </div>

            {!isAdminMode && newAdmin.Districts.length > 0 && (
              <div style={fieldWrap}>
                <label style={labelStyle}>Taluks <span style={{ fontWeight: 400, textTransform: "none", color: themeG.textSub }}>(optional — assign later)</span></label>
                <MultiSelect
                  value={newAdmin.Taluks}
                  options={addAvailableTaluks}
                  onChange={(v) => setNewAdmin({ ...newAdmin, Taluks: v })}
                  placeholder="Search taluks…"
                  emptyText="Loading taluks…"
                />
              </div>
            )}

            <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
              <button onClick={handleAdd} disabled={addLoading}
                style={{ flex: 1, padding: "10px", borderRadius: 9, border: "none", background: themeG.accent, color: themeG.card, cursor: addLoading ? "not-allowed" : "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 700, opacity: addLoading ? 0.6 : 1 }}>
                {addLoading ? "Adding…" : (isAdminMode ? "Add Checker" : "Add Maker")}
              </button>
              <button onClick={() => setShowAdd(false)}
                style={{ flex: 1, padding: "10px", borderRadius: 9, border: `1px solid ${themeG.border}`, background: themeG.card, color: themeG.textSub, cursor: "pointer", fontFamily: "inherit", fontSize: 14 }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </Wrapper>
  );
}

function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}
const overlay = { position: "fixed", inset: 0, background: "rgba(8,20,34,0.35)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100 };
const modal = { background: "#ffffff", borderRadius: 16, padding: 28, width: 400, boxShadow: "0 12px 40px rgba(0,0,0,0.18)", maxHeight: "90vh", overflowY: "auto" };
const areaPill = { display: "inline-block", background: "rgba(46,122,114,0.12)", color: "#101B28", border: "1px solid rgba(46,122,114,0.25)", borderRadius: 12, padding: "2px 10px", fontSize: 11.5, fontWeight: 600 };
// Highlighted variants — the assigned District/Taluk are the whole point of
// this screen, so they get a stronger, unmistakable highlight instead of a
// faint neutral pill.
const districtPillHighlighted = {
  display: "inline-block", background: "rgba(31,92,153,0.16)", color: "#0F3D66",
  border: "1.5px solid #1F5C99", borderRadius: 12, padding: "2px 10px",
  fontSize: 11.5, fontWeight: 700, boxShadow: "0 0 0 1px rgba(31,92,153,0.10)",
};
const talukPillHighlighted = {
  display: "inline-block", background: "rgba(214,148,38,0.16)", color: "#8A5A0E",
  border: "1.5px solid #D69426", borderRadius: 12, padding: "2px 10px",
  fontSize: 11.5, fontWeight: 700, boxShadow: "0 0 0 1px rgba(214,148,38,0.10)",
};