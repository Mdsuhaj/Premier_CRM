import { useTheme } from "../../ThemeContext";
import { useState, useEffect, Fragment } from "react";
import Layout from "../../components/Layout";
import { getG, statusColor, G } from "../../theme";
import API from "../../services/api";

// helper: normalise DB value (string / JSON-string / array) → array
const toArr = (v) => {
  if (!v) return [];
  if (Array.isArray(v)) return v.filter(Boolean);
  try { const p = JSON.parse(v); return Array.isArray(p) ? p.filter(Boolean) : [v]; }
  catch { return [v]; }
};

const getThemeColors = () => getG(localStorage.getItem("premier_theme") === "dark");

const Badge = ({ text }) => {
  const s = statusColor(text);
  return (
    <span style={{ background: s.bg, color: s.color, border: `1px solid ${s.border}`, padding: "3px 12px", borderRadius: 20, fontSize: 12, fontWeight: 600 }}>
      {text.charAt(0).toUpperCase() + text.slice(1)}
    </span>
  );
};

/**
 * Read-only Employee view.
 * Used by: admin (fully view-only) and admin (view-only for employees;
 * admin manages END USERS they personally added via a separate flow, but
 * approval/area-assignment authority always belongs to approver).
 *
 * Only approver gets the editable/assignable version — see
 * SystemAdminEmployees.jsx — per the rule:
 *   admin = readable/viewable
 *   approver = editable/assignable
 */
export default function AllocationEmployeeDirectory({ embedded = false }) {
  const Wrapper = embedded ? Fragment : Layout;
  const wrapperProps = embedded ? {} : { pageTitle: "Employee Directory" };
  const { isDark } = useTheme();
  const themeG = getG(isDark);
  const role = localStorage.getItem("role") || "admin";

  const [filter, setFilter] = useState("all");
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await API.get("/employees", { params: filter !== "all" ? { status: filter } : {} });
      setEmployees(res.data);
    } catch (err) {
      setError("Failed to load employees.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [filter]);

  const td = { padding: "10px 12px", fontSize: 13, color: themeG.textMain };
  const th = { textAlign: "left", fontSize: 10.5, color: themeG.textLabel, padding: "9px 12px", borderBottom: "1px solid rgba(46,122,114,0.13)", textTransform: "uppercase", letterSpacing: "0.06em", fontWeight: 600, background: "rgba(91,155,217,0.04)" };

  return (
    <Wrapper {...wrapperProps}>

      <div style={{ display: "flex", gap: 8, marginBottom: 24 }}>
        {["pending", "approved", "inactive", "all"].map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            style={{ padding: "8px 18px", borderRadius: 20, border: "1.5px solid", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 600, textTransform: "capitalize", background: filter === f ? themeG.accent : themeG.card, color: filter === f ? themeG.card : themeG.textSub, borderColor: filter === f ? themeG.accent : themeG.border }}>
            {f}
          </button>
        ))}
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
              {["Employee", "Districts", "Taluks", "Joined", "Status"].map((h) => (
                <th key={h} style={th}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} style={{ ...td, textAlign: "center", padding: 30 }}>Loading…</td></tr>
            ) : employees.length === 0 ? (
              <tr><td colSpan={5} style={{ ...td, textAlign: "center", padding: 30, color: themeG.textSub }}>No employees in this filter.</td></tr>
            ) : employees.map((e) => (
              <tr key={e.Id} style={{ borderBottom: "1px solid rgba(46,122,114,0.08)" }}>
                <td style={{ ...td, cursor: "pointer" }} onClick={() => setSelected(e)}>
                  <div style={{ fontWeight: 700, color: themeG.accent }}>{e.Name}</div>
                  <div style={{ fontSize: 11, color: themeG.textSub, marginTop: 2 }}>
                    {e.Designation}{e.user?.email ? ` · ${e.user.email}` : ""}
                  </div>
                </td>
                <td style={td}>
                  {toArr(e.District).length > 0
                    ? <div style={{ display:"flex", flexWrap:"wrap", gap:4 }}>{toArr(e.District).map(d => <span key={d} style={districtPillHighlighted}>{d}</span>)}</div>
                    : "—"}
                </td>
                <td style={td}>
                  {toArr(e.Taluk).length > 0
                    ? <div style={{ display:"flex", flexWrap:"wrap", gap:4 }}>{toArr(e.Taluk).map(t => <span key={t} style={talukPillHighlighted}>{t}</span>)}</div>
                    : (e.AssignedArea || e.user?.AssignedArea || "—")}
                </td>
                <td style={td}>{e.JoinedAt?.substring(0, 10)}</td>
                <td style={td}><Badge text={e.Status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      <p style={{ marginTop: 14, fontSize: 13, color: themeG.textSub }}>
        Showing {employees.length} employee{employees.length !== 1 ? "s" : ""} ({filter}) · View only — approvals and area assignment are handled by Approver.
      </p>

      {/* View-only detail panel — no edit / status actions */}
      {selected && (
        <div style={overlay} onClick={() => setSelected(null)}>
          <div style={modal} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontFamily: "'Inter', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif", fontSize: 18, margin: "0 0 16px", color: themeG.textMain }}>
              {selected.Name}
            </h3>
            {[
              ["Designation", selected.Designation],
              ["District(s)", toArr(selected.District).join(", ") || "—"],
              ["Taluk(s)", toArr(selected.Taluk).join(", ") || "—"],
              ["Assigned Area", selected.AssignedArea || selected.user?.AssignedArea || "—"],
              ["Joined", selected.JoinedAt?.substring(0, 10)],
              ["Linked Login", selected.user?.email ?? "—"],
              ["Status", selected.Status],
            ].map(([k, v]) => (
              <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid rgba(46,122,114,0.08)" }}>
                <span style={{ fontSize: 13, color: themeG.textSub }}>{k}</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: themeG.textMain }}>{v}</span>
              </div>
            ))}
            <button onClick={() => setSelected(null)} style={{ marginTop: 18, width: "100%", padding: "10px", borderRadius: 9, border: `1px solid ${themeG.border}`, background: themeG.card, color: themeG.textSub, cursor: "pointer", fontFamily: "inherit", fontSize: 14 }}>
              Close
            </button>
          </div>
        </div>
      )}
    </Wrapper>
  );
}
const overlay = { position: "fixed", inset: 0, background: "rgba(8,20,34,0.35)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100 };
const modal = { background: "#ffffff", borderRadius: 16, padding: 28, width: 380, boxShadow: "0 12px 40px rgba(0,0,0,0.18)" };
const areaPill = { display: "inline-block", background: "rgba(46,122,114,0.12)", color: "#101B28", border: "1px solid rgba(46,122,114,0.25)", borderRadius: 12, padding: "2px 9px", fontSize: 11.5, fontWeight: 600 };
// Highlighted variants — the assigned District/Taluk are the point of this
// directory, so they get a stronger, unmistakable highlight.
const districtPillHighlighted = {
  display: "inline-block", background: "rgba(31,92,153,0.16)", color: "#0F3D66",
  border: "1.5px solid #1F5C99", borderRadius: 12, padding: "2px 9px",
  fontSize: 11.5, fontWeight: 700, boxShadow: "0 0 0 1px rgba(31,92,153,0.10)",
};
const talukPillHighlighted = {
  display: "inline-block", background: "rgba(214,148,38,0.16)", color: "#8A5A0E",
  border: "1.5px solid #D69426", borderRadius: 12, padding: "2px 9px",
  fontSize: 11.5, fontWeight: 700, boxShadow: "0 0 0 1px rgba(214,148,38,0.10)",
};