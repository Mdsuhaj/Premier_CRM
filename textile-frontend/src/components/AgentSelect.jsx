import { useEffect, useRef, useState } from "react";

// Dropdown with a limited list height (a native <select> list can't be resized).
export default function AgentSelect({ value, agents, onChange, style, themeG }) {
  const [pos, setPos] = useState(null); // null = closed
  const btnRef = useRef(null);
  const listRef = useRef(null);
  const label = (a) => `${a.code} - ${a.name}`;
  const selected = agents.find((a) => a.code === value);

  const toggle = () => {
    if (pos) { setPos(null); return; }
    const el = btnRef.current;
    const z = el.currentCSSZoom || 1; // the app is zoomed to 80% in index.css
    const r = el.getBoundingClientRect();
    setPos({ left: r.left / z, top: r.bottom / z + 4, width: r.width / z });
  };

  useEffect(() => {
    if (!pos) return;
    const inside = (t) => btnRef.current?.contains(t) || listRef.current?.contains(t);
    const onDown = (e) => { if (!inside(e.target)) setPos(null); };
    const onScroll = (e) => { if (!listRef.current?.contains(e.target)) setPos(null); };
    const onKey = (e) => { if (e.key === "Escape") setPos(null); };
    const onResize = () => setPos(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [pos]);

  const item = (code, text) => (
    <button
      key={code || "none"}
      type="button"
      onClick={() => { onChange(code); setPos(null); }}
      style={{
        display: "block", width: "100%", textAlign: "left", border: "none", cursor: "pointer",
        padding: "6px 12px", fontSize: 13, fontFamily: "inherit",
        background: code === value ? "#1F5C99" : "transparent",
        color: code === value ? "#fff" : themeG.textMain,
      }}
    >
      {text}
    </button>
  );

  return (
    <>
      <button ref={btnRef} type="button" onClick={toggle} style={{ ...style, width: "100%", textAlign: "left", cursor: "pointer" }}>
        <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {selected ? label(selected) : value || "Select Agent"}
          </span>
          <span>▾</span>
        </span>
      </button>
      {pos && (
        <div
          ref={listRef}
          style={{
            position: "fixed", zIndex: 1000, left: pos.left, top: pos.top, minWidth: pos.width,
            maxHeight: 360, overflowY: "auto", background: themeG.card,
            border: `1px solid ${themeG.border}`, borderRadius: 9, boxShadow: "0 8px 24px rgba(15,33,56,0.18)",
          }}
        >
          {item("", "Select Agent")}
          {agents.map((a) => item(a.code, label(a)))}
        </div>
      )}
    </>
  );
}