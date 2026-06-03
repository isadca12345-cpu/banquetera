import { useState, useMemo, useEffect } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from "recharts";

const SHEET_URL = "https://script.google.com/macros/s/AKfycbydFn66BfYJPOC6SoPpmLzHjdWcsHcwmSFiMgh6AoObirI4gRtAtsuRsfH6Cm-bag38Ww/exec";
const LOCAL_CITIES = ["puebla", "atlixco"];
const DELETE_PIN = "2332";

function isOutOfTown(ciudad) {
  if (!ciudad) return false;
  return !LOCAL_CITIES.some(c => ciudad.toLowerCase().includes(c));
}

// Fecha asegurada = anticipo1 pagado
function isFechaAsegurada(ev) {
  return !!(ev.anticipo1_fecha_pago);
}

const STATUS_CONFIG = {
  cerrado: { label: "Cerrado", color: "#16a34a", bg: "#dcfce7", dot: "#16a34a" },
  por_confirmar: { label: "Por Confirmar", color: "#d97706", bg: "#fef3c7", dot: "#d97706" },
  cancelado: { label: "Cancelado", color: "#dc2626", bg: "#fee2e2", dot: "#dc2626" },
  prospecto: { label: "Prospecto", color: "#7c3aed", bg: "#ede9fe", dot: "#7c3aed" },
};

const EMPTY_EVENT = {
  id: null,
  novios: "",
  contacto_novios: "",
  wedding_planner: "",
  contacto_planner: "",
  turno: "dia",
  fecha_evento: "",
  salon: "",
  ciudad: "",
  invitados: "",
  vendedor: "",
  status: "prospecto",
  fecha_cotizacion: "",
  fecha_contrato: "",
  monto_total: "",
  anticipo1_fecha_pago: "",
  anticipo2_fecha_pago: "",
  anticipo3_fecha_pago: "",
  fecha_prueba_menu: "",
  notas: "",
};

function formatDate(d) {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function formatMoney(n) {
  if (!n) return "—";
  return "$" + Number(n).toLocaleString("es-MX", { minimumFractionDigits: 0 });
}

function calcAnticipos(montoTotal) {
  const total = parseFloat(montoTotal) || 0;
  return {
    a1: Math.round(total * 0.20),
    a2: Math.round(total * 0.40),
    a3: Math.round(total * 0.40),
  };
}

function validateFecha(fecha, invitados, ciudad, allEvents, currentId) {
  if (!fecha) return null;
  const mismodia = allEvents.filter(e => e.fecha_evento === fecha && e.id !== currentId);
  const esForaneo = isOutOfTown(ciudad);

  if (esForaneo) {
    const foraneosMismodia = mismodia.filter(e => isOutOfTown(e.ciudad));
    if (foraneosMismodia.length >= 2)
      return `Ya hay 2 eventos foráneos el ${formatDate(fecha)}. No se puede agregar más foráneos ese día.`;
  }

  if (mismodia.length >= 3)
    return `Ya hay 3 eventos el ${formatDate(fecha)}. No se puede agregar más en ese día.`;

  const totalPax = mismodia.reduce((sum, e) => sum + (parseInt(e.invitados) || 0), 0) + (parseInt(invitados) || 0);
  if (totalPax > 800)
    return `Los invitados del ${formatDate(fecha)} sumarían ${totalPax} pax (límite 800).`;

  return null;
}

// ─── ALERT SYSTEM ─────────────────────────────────────────────────────────────
function calcAlertas(events) {
  const today = new Date();
  today.setHours(0,0,0,0);
  const alerts = [];

  events.forEach(ev => {
    if (ev.status === "cancelado") return;
    const nombre = ev.novios || "Sin nombre";

    // Anticipo 1: se cobra al firmar contrato
    if (!ev.anticipo1_fecha_pago && ev.fecha_contrato) {
      const contrato = new Date(ev.fecha_contrato);
      contrato.setHours(0,0,0,0);
      const diasDesde = Math.floor((today - contrato) / 86400000);
      if (diasDesde >= -5) {
        const urgente = diasDesde >= 0;
        alerts.push({
          id: ev.id,
          novios: nombre,
          tipo: "1er Anticipo (20%)",
          msg: urgente
            ? `Venció hace ${diasDesde === 0 ? "hoy" : diasDesde + " días"} — se cobró al firmar contrato`
            : `Vence en ${Math.abs(diasDesde)} días — se cobra al firmar contrato`,
          level: urgente ? "red" : "orange",
          monto: calcAnticipos(ev.monto_total).a1,
        });
      }
    }

    // Anticipo 2: 4 meses antes del evento, avisar 5 días antes
    if (!ev.anticipo2_fecha_pago && ev.fecha_evento) {
      const evento = new Date(ev.fecha_evento);
      evento.setHours(0,0,0,0);
      const limiteA2 = new Date(evento);
      limiteA2.setMonth(limiteA2.getMonth() - 4);
      const diasParaLimite = Math.floor((limiteA2 - today) / 86400000);
      if (diasParaLimite <= 5 && diasParaLimite >= -30) {
        const urgente = diasParaLimite <= 0;
        alerts.push({
          id: ev.id,
          novios: nombre,
          tipo: "2do Anticipo (40%)",
          msg: urgente
            ? `Venció hace ${diasParaLimite === 0 ? "hoy" : Math.abs(diasParaLimite) + " días"} — 4 meses antes del evento`
            : `Vence en ${diasParaLimite} días — 4 meses antes del evento`,
          level: urgente ? "red" : "orange",
          monto: calcAnticipos(ev.monto_total).a2,
        });
      }
    }

    // Anticipo 3: 10 días antes del evento, avisar 5 días antes (o sea a los 15 días)
    if (!ev.anticipo3_fecha_pago && ev.fecha_evento) {
      const evento = new Date(ev.fecha_evento);
      evento.setHours(0,0,0,0);
      const limiteA3 = new Date(evento);
      limiteA3.setDate(limiteA3.getDate() - 10);
      const diasParaLimite = Math.floor((limiteA3 - today) / 86400000);
      if (diasParaLimite <= 5 && diasParaLimite >= -10) {
        const urgente = diasParaLimite <= 0;
        alerts.push({
          id: ev.id,
          novios: nombre,
          tipo: "3er Anticipo — Liquidación (40%)",
          msg: urgente
            ? `⚠️ Venció hace ${diasParaLimite === 0 ? "hoy" : Math.abs(diasParaLimite) + " días"} — 10 días antes del evento`
            : `Vence en ${diasParaLimite} días — liquidación previa al evento`,
          level: "red",
          monto: calcAnticipos(ev.monto_total).a3,
        });
      }
    }
  });

  return alerts;
}

function AlertasPanel({ alerts, onClose }) {
  if (alerts.length === 0) return null;
  return (
    <div style={{
      position: "fixed", top: 20, right: 20, zIndex: 300,
      width: 340, maxHeight: "80vh", overflowY: "auto",
      background: "#fffdf9", borderRadius: 16,
      boxShadow: "0 20px 60px rgba(0,0,0,0.2)",
      border: "1px solid #f0e6d8",
    }}>
      <div style={{
        padding: "16px 18px 12px",
        borderBottom: "1px solid #f0e6d8",
        display: "flex", justifyContent: "space-between", alignItems: "center",
        background: "linear-gradient(135deg, #fdf6ef, #fff9f5)",
        borderRadius: "16px 16px 0 0",
      }}>
        <div>
          <div style={{ fontSize: 10, fontWeight: 800, color: "#c4865a", letterSpacing: "0.1em", textTransform: "uppercase" }}>Alertas de Cobro</div>
          <div style={{ fontSize: 16, fontWeight: 800, color: "#2d2016", fontFamily: "'Playfair Display', serif" }}>
            🔔 {alerts.length} aviso{alerts.length > 1 ? "s" : ""}
          </div>
        </div>
        <button onClick={onClose} style={{ background: "none", border: "none", fontSize: 18, cursor: "pointer", color: "#9c8a7a" }}>✕</button>
      </div>
      <div style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
        {alerts.map((a, i) => (
          <div key={i} style={{
            borderRadius: 12, padding: "12px 14px",
            background: a.level === "red" ? "#fff5f5" : "#fff9ed",
            border: `1.5px solid ${a.level === "red" ? "#fca5a5" : "#fcd34d"}`,
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#2d2016" }}>{a.novios}</div>
              {a.monto > 0 && <div style={{ fontSize: 12, fontWeight: 800, color: a.level === "red" ? "#dc2626" : "#d97706" }}>{formatMoney(a.monto)}</div>}
            </div>
            <div style={{ fontSize: 11, fontWeight: 700, color: a.level === "red" ? "#dc2626" : "#d97706", marginTop: 3 }}>{a.tipo}</div>
            <div style={{ fontSize: 11, color: "#7c6f64", marginTop: 2 }}>{a.msg}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── BADGES ───────────────────────────────────────────────────────────────────
function Badge({ status }) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.prospecto;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 5, padding: "3px 10px",
      borderRadius: 20, fontSize: 11, fontWeight: 700, letterSpacing: "0.04em",
      background: cfg.bg, color: cfg.color, textTransform: "uppercase",
    }}>
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: cfg.dot }} />
      {cfg.label}
    </span>
  );
}

function TurnoBadge({ turno }) {
  const isNoche = turno === "noche";
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 8px",
      borderRadius: 20, fontSize: 11, fontWeight: 700,
      background: isNoche ? "#1e1b4b" : "#fef9c3",
      color: isNoche ? "#c7d2fe" : "#854d0e",
    }}>
      {isNoche ? "🌙 Noche" : "☀️ Día"}
    </span>
  );
}

function FechaAseguradaBadge({ asegurada }) {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 9px",
      borderRadius: 20, fontSize: 11, fontWeight: 700,
      background: asegurada ? "#ecfdf5" : "#fff7ed",
      color: asegurada ? "#059669" : "#c2410c",
      border: asegurada ? "1px solid #6ee7b7" : "1px solid #fed7aa",
    }}>
      {asegurada ? "✅ Fecha asegurada" : "⚠️ Fecha en riesgo"}
    </span>
  );
}

function CiudadBadge({ ciudad }) {
  if (!ciudad || !isOutOfTown(ciudad)) return null;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 8px",
      borderRadius: 20, fontSize: 11, fontWeight: 700,
      background: "#fff7ed", color: "#c2410c", border: "1px solid #fed7aa",
    }}>
      ✈️ Foráneo
    </span>
  );
}

// ─── FORM COMPONENTS ──────────────────────────────────────────────────────────
function Input({ label, type = "text", value, onChange, placeholder, hint }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <label style={{ fontSize: 11, fontWeight: 700, color: "#7c6f64", letterSpacing: "0.06em", textTransform: "uppercase" }}>{label}</label>
      <input
        type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        style={{
          padding: "8px 12px", borderRadius: 8, border: "1.5px solid #e5ddd5",
          fontSize: 13, background: "#fffaf7", outline: "none", color: "#2d2016",
          fontFamily: "inherit", transition: "border-color 0.15s",
        }}
        onFocus={e => e.target.style.borderColor = "#c4865a"}
        onBlur={e => e.target.style.borderColor = "#e5ddd5"}
      />
      {hint && <span style={{ fontSize: 11, color: "#9c8a7a" }}>{hint}</span>}
    </div>
  );
}

function SelectField({ label, value, onChange, options }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <label style={{ fontSize: 11, fontWeight: 700, color: "#7c6f64", letterSpacing: "0.06em", textTransform: "uppercase" }}>{label}</label>
      <select
        value={value} onChange={e => onChange(e.target.value)}
        style={{
          padding: "8px 12px", borderRadius: 8, border: "1.5px solid #e5ddd5",
          fontSize: 13, background: "#fffaf7", outline: "none", color: "#2d2016",
          fontFamily: "inherit", cursor: "pointer",
        }}
        onFocus={e => e.target.style.borderColor = "#c4865a"}
        onBlur={e => e.target.style.borderColor = "#e5ddd5"}
      >
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 800, color: "#c4865a", letterSpacing: "0.05em", marginBottom: 10, textTransform: "uppercase" }}>{title}</div>
      {children}
    </div>
  );
}

function Grid2({ children }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px 16px" }}>
      {children}
    </div>
  );
}

function DetailRow({ label, value, highlight }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={{ fontSize: 10, fontWeight: 700, color: "#a89080", textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</span>
      <span style={{
        fontSize: 13,
        color: highlight ? "#c4865a" : (value && value !== "—" ? "#2d2016" : "#c8b8ac"),
        fontWeight: highlight ? 700 : (value && value !== "—" ? 500 : 400)
      }}>{value || "—"}</span>
    </div>
  );
}

function Block({ title, children, warning }) {
  return (
    <div style={{
      background: warning ? "#fff7ed" : "#fdf6ef",
      borderRadius: 12, padding: "14px 16px",
      border: warning ? "1.5px solid #fed7aa" : "none",
    }}>
      <div style={{ fontSize: 10, fontWeight: 800, color: warning ? "#c2410c" : "#c4865a", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 10 }}>{title}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{children}</div>
    </div>
  );
}

// ─── ANTICIPO SECTION IN MODAL ────────────────────────────────────────────────
function AnticiposSection({ form, set }) {
  const montoTotal = parseFloat(form.monto_total) || 0;
  const { a1, a2, a3 } = calcAnticipos(montoTotal);

  // Calc fecha límite anticipo 3 (10 días antes del evento)
  let fechaLimiteA3 = null;
  if (form.fecha_evento) {
    const d = new Date(form.fecha_evento);
    d.setDate(d.getDate() - 10);
    fechaLimiteA3 = d.toISOString().split("T")[0];
  }

  const anticipos = [
    {
      key: "anticipo1_fecha_pago",
      label: "1er Anticipo — 20%",
      monto: a1,
      emoji: "💰",
      color: "#16a34a",
      bg: "#f0fdf4",
      note: "Requerido para asegurar la fecha",
    },
    {
      key: "anticipo2_fecha_pago",
      label: "2do Anticipo — 40%",
      monto: a2,
      emoji: "💰",
      color: "#d97706",
      bg: "#fffbeb",
      note: null,
    },
    {
      key: "anticipo3_fecha_pago",
      label: "3er Anticipo — 40%",
      monto: a3,
      emoji: "💰",
      color: "#7c3aed",
      bg: "#faf5ff",
      note: fechaLimiteA3 ? `Pagar antes del ${formatDate(fechaLimiteA3)} (10 días antes del evento)` : "10 días antes del evento",
    },
  ];

  return (
    <Section title="💳 Anticipos">
      <div style={{ marginBottom: 12 }}>
        <Input
          label="Monto total del contrato ($)"
          type="number"
          value={form.monto_total}
          onChange={set("monto_total")}
          placeholder="Ej: 120000"
        />
      </div>

      {montoTotal > 0 && (
        <div style={{
          background: "linear-gradient(135deg, #fdf6ef, #fff9f4)",
          borderRadius: 10, padding: "10px 14px", marginBottom: 14,
          border: "1px solid #f0e6d8", fontSize: 12, color: "#7c6f64",
          display: "flex", gap: 16,
        }}>
          <span>20% = <strong style={{ color: "#2d2016" }}>{formatMoney(a1)}</strong></span>
          <span>40% = <strong style={{ color: "#2d2016" }}>{formatMoney(a2)}</strong></span>
          <span>40% = <strong style={{ color: "#2d2016" }}>{formatMoney(a3)}</strong></span>
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {anticipos.map((ant) => (
          <div key={ant.key} style={{
            background: ant.bg, borderRadius: 10, padding: "12px 14px",
            border: `1px solid ${ant.color}22`,
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <div>
                <span style={{ fontSize: 12, fontWeight: 800, color: ant.color }}>{ant.emoji} {ant.label}</span>
                {montoTotal > 0 && <span style={{ fontSize: 12, color: ant.color, fontWeight: 700, marginLeft: 8 }}>{formatMoney(ant.monto)}</span>}
              </div>
              {form[ant.key]
                ? <span style={{ fontSize: 11, fontWeight: 700, color: "#16a34a", background: "#dcfce7", padding: "2px 8px", borderRadius: 20 }}>✓ Pagado</span>
                : <span style={{ fontSize: 11, fontWeight: 700, color: "#9c8a7a", background: "#f3f4f6", padding: "2px 8px", borderRadius: 20 }}>Pendiente</span>
              }
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
              <label style={{ fontSize: 10, fontWeight: 700, color: "#7c6f64", textTransform: "uppercase", letterSpacing: "0.06em" }}>Fecha de Pago</label>
              <input
                type="date"
                value={form[ant.key] || ""}
                onChange={e => set(ant.key)(e.target.value)}
                style={{
                  padding: "7px 10px", borderRadius: 7, border: "1.5px solid #e5ddd5",
                  fontSize: 13, background: "#fffaf7", outline: "none", fontFamily: "inherit", color: "#2d2016",
                }}
                onFocus={e => e.target.style.borderColor = ant.color}
                onBlur={e => e.target.style.borderColor = "#e5ddd5"}
              />
              {ant.note && <span style={{ fontSize: 11, color: ant.color, fontWeight: 600 }}>{ant.note}</span>}
            </div>
          </div>
        ))}
      </div>

      {/* Alerta fecha en riesgo */}
      {!form.anticipo1_fecha_pago && form.status === "cerrado" && (
        <div style={{
          background: "#fff7ed", border: "1.5px solid #fed7aa", borderRadius: 10,
          padding: "10px 14px", fontSize: 12, color: "#c2410c", fontWeight: 700, marginTop: 8,
        }}>
          ⚠️ El evento está cerrado pero la fecha no está asegurada. Se requiere el 1er anticipo (20%).
        </div>
      )}
    </Section>
  );
}

// ─── PIN MODAL ────────────────────────────────────────────────────────────────
function PinModal({ onSuccess, onClose }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState(false);

  function handleKey(digit) {
    if (pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    setError(false);
    if (next.length === 4) {
      setTimeout(() => {
        if (next === DELETE_PIN) {
          onSuccess();
        } else {
          setError(true);
          setPin("");
        }
      }, 150);
    }
  }

  function handleDelete() { setPin(p => p.slice(0, -1)); setError(false); }

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(30,20,10,0.65)", zIndex: 200,
      display: "flex", alignItems: "center", justifyContent: "center",
      backdropFilter: "blur(4px)",
    }} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{
        background: "#fffdf9", borderRadius: 24, padding: "32px 28px",
        width: 300, boxShadow: "0 30px 80px rgba(0,0,0,0.3)",
        border: "1px solid #f0e6d8", textAlign: "center",
      }}>
        <div style={{ fontSize: 28, marginBottom: 8 }}>🔒</div>
        <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 18, fontWeight: 800, color: "#2d2016", marginBottom: 4 }}>
          PIN requerido
        </div>
        <div style={{ fontSize: 12, color: "#9c8a7a", marginBottom: 24 }}>
          Solo administradores pueden eliminar eventos
        </div>

        {/* Dots */}
        <div style={{ display: "flex", justifyContent: "center", gap: 12, marginBottom: 24 }}>
          {[0,1,2,3].map(i => (
            <div key={i} style={{
              width: 14, height: 14, borderRadius: "50%",
              background: i < pin.length ? (error ? "#ef4444" : "#c4865a") : "#e5ddd5",
              transition: "background 0.15s",
            }} />
          ))}
        </div>

        {error && (
          <div style={{ fontSize: 12, color: "#dc2626", fontWeight: 700, marginBottom: 12 }}>
            PIN incorrecto. Intenta de nuevo.
          </div>
        )}

        {/* Keypad */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
          {[1,2,3,4,5,6,7,8,9].map(n => (
            <button key={n} onClick={() => handleKey(String(n))} style={{
              padding: "14px", borderRadius: 12, border: "1.5px solid #e5ddd5",
              background: "#fffaf7", fontSize: 18, fontWeight: 700, color: "#2d2016",
              cursor: "pointer", fontFamily: "inherit",
              transition: "background 0.1s",
            }}
              onMouseEnter={e => e.target.style.background = "#fdf0e4"}
              onMouseLeave={e => e.target.style.background = "#fffaf7"}
            >{n}</button>
          ))}
          <button onClick={onClose} style={{
            padding: "14px", borderRadius: 12, border: "1.5px solid #fecaca",
            background: "#fff", fontSize: 13, fontWeight: 700, color: "#dc2626",
            cursor: "pointer", fontFamily: "inherit",
          }}>✕</button>
          <button onClick={() => handleKey("0")} style={{
            padding: "14px", borderRadius: 12, border: "1.5px solid #e5ddd5",
            background: "#fffaf7", fontSize: 18, fontWeight: 700, color: "#2d2016",
            cursor: "pointer", fontFamily: "inherit",
            transition: "background 0.1s",
          }}
            onMouseEnter={e => e.target.style.background = "#fdf0e4"}
            onMouseLeave={e => e.target.style.background = "#fffaf7"}
          >0</button>
          <button onClick={handleDelete} style={{
            padding: "14px", borderRadius: 12, border: "1.5px solid #e5ddd5",
            background: "#fffaf7", fontSize: 18, fontWeight: 700, color: "#7c6f64",
            cursor: "pointer", fontFamily: "inherit",
          }}>⌫</button>
        </div>
      </div>
    </div>
  );
}

// ─── MODAL ────────────────────────────────────────────────────────────────────
function Modal({ event, onClose, onSave, allEvents }) {
  const [form, setForm] = useState({ ...event });
  const [error, setError] = useState(null);
  const set = (k) => (v) => { setForm(f => ({ ...f, [k]: v })); setError(null); };

  const fechaWarning = useMemo(() => {
    if (!form.fecha_evento) return null;
    const mismodia = allEvents.filter(e => e.fecha_evento === form.fecha_evento && e.id !== form.id);
    const esForaneo = isOutOfTown(form.ciudad);
    const foraneosMismodia = mismodia.filter(e => isOutOfTown(e.ciudad));
    const totalPax = mismodia.reduce((sum, e) => sum + (parseInt(e.invitados) || 0), 0) + (parseInt(form.invitados) || 0);

    if (esForaneo && foraneosMismodia.length >= 2)
      return { type: "block", msg: `Ya hay 2 eventos foráneos el ${formatDate(form.fecha_evento)}. No se pueden agregar más foráneos ese día.` };
    if (mismodia.length >= 3)
      return { type: "block", msg: `Ya hay 3 eventos el ${formatDate(form.fecha_evento)}. Fecha no disponible.` };
    if (totalPax > 800)
      return { type: "block", msg: `Invitados del día: ${totalPax} pax (límite 800).` };
    if (esForaneo && foraneosMismodia.length === 1)
      return { type: "warn", msg: `⚠️ Este sería el 2do evento foráneo del ${formatDate(form.fecha_evento)}. No podrás agregar más foráneos después.` };
    if (mismodia.length === 2)
      return { type: "warn", msg: `⚠️ Este sería el 3er evento del ${formatDate(form.fecha_evento)}. No podrás agregar más después.` };
    const paxRestantes = 800 - totalPax;
    if (paxRestantes < 200)
      return { type: "warn", msg: `⚠️ Quedan solo ${paxRestantes} pax disponibles ese día.` };
    return null;
  }, [form.fecha_evento, form.invitados, form.ciudad, form.id, allEvents]);

  function handleSave() {
    const err = validateFecha(form.fecha_evento, form.invitados, form.ciudad, allEvents, form.id);
    if (err) { setError(err); return; }
    onSave(form);
  }

  return (
    <div style={{
      position: "fixed", inset: 0, background: "rgba(30,20,10,0.55)", zIndex: 100,
      display: "flex", alignItems: "center", justifyContent: "center", padding: 16,
      backdropFilter: "blur(3px)",
    }} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{
        background: "#fffdf9", borderRadius: 20, width: "100%", maxWidth: 680,
        maxHeight: "90vh", overflowY: "auto", boxShadow: "0 30px 80px rgba(0,0,0,0.25)",
        border: "1px solid #f0e6d8",
      }}>
        <div style={{
          padding: "24px 28px 16px", borderBottom: "1px solid #f0e6d8",
          display: "flex", justifyContent: "space-between", alignItems: "center",
          background: "linear-gradient(135deg, #fdf6ef 0%, #fff9f5 100%)",
          borderRadius: "20px 20px 0 0",
        }}>
          <div>
            <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.12em", color: "#c4865a", textTransform: "uppercase", marginBottom: 4 }}>
              {form.id ? "Editar Evento" : "Nuevo Evento"}
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, color: "#2d2016", fontFamily: "'Playfair Display', serif" }}>
              {form.novios || "Novios"}
            </div>
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 22, color: "#9c8a7a" }}>✕</button>
        </div>

        <div style={{ padding: "24px 28px", display: "flex", flexDirection: "column", gap: 20 }}>
          {error && (
            <div style={{ background: "#fee2e2", border: "1.5px solid #fca5a5", borderRadius: 10, padding: "12px 16px", fontSize: 13, color: "#b91c1c", fontWeight: 600 }}>
              ❌ {error}
            </div>
          )}
          {!error && fechaWarning && (
            <div style={{
              background: fechaWarning.type === "block" ? "#fee2e2" : "#fef3c7",
              border: `1.5px solid ${fechaWarning.type === "block" ? "#fca5a5" : "#fcd34d"}`,
              borderRadius: 10, padding: "12px 16px", fontSize: 13,
              color: fechaWarning.type === "block" ? "#b91c1c" : "#92400e", fontWeight: 600,
            }}>
              {fechaWarning.type === "block" ? "❌" : "⚠️"} {fechaWarning.msg}
            </div>
          )}

          <Section title="👰 Datos Generales">
            <Grid2>
              <Input label="Nombre de los novios" value={form.novios} onChange={set("novios")} placeholder="Ana & Luis" />
              <Input label="Contacto novios (tel/email)" value={form.contacto_novios || ""} onChange={set("contacto_novios")} placeholder="55 1234 5678" />
              <Input label="Wedding Planner" value={form.wedding_planner} onChange={set("wedding_planner")} placeholder="Nombre del wedding planner" />
              <Input label="Contacto Planner (tel/email)" value={form.contacto_planner || ""} onChange={set("contacto_planner")} placeholder="55 9876 5432" />
              <Input label="Salón / Venue" value={form.salon} onChange={set("salon")} placeholder="Salón Imperial" />
              <Input label="Ciudad" value={form.ciudad} onChange={set("ciudad")} placeholder="Puebla, Atlixco, CDMX..." />
              <Input label="No. de Invitados" type="number" value={form.invitados} onChange={set("invitados")} placeholder="200" />
              <Input label="Vendedor responsable" value={form.vendedor} onChange={set("vendedor")} placeholder="Nombre del vendedor" />
              <SelectField label="Status" value={form.status} onChange={set("status")} options={[
                { value: "prospecto", label: "Prospecto" },
                { value: "por_confirmar", label: "Por Confirmar" },
                { value: "cerrado", label: "Cerrado" },
                { value: "cancelado", label: "Cancelado" },
              ]} />
            </Grid2>
            {form.ciudad && isOutOfTown(form.ciudad) && (
              <div style={{ marginTop: 8, padding: "8px 12px", background: "#fff7ed", borderRadius: 8, border: "1px solid #fed7aa", fontSize: 12, color: "#c2410c", fontWeight: 600 }}>
                ✈️ Este evento es foráneo (fuera de Puebla / Atlixco)
              </div>
            )}
          </Section>

          <Section title="🕐 Fecha y Turno">
            <Grid2>
              <Input label="Fecha del Evento" type="date" value={form.fecha_evento} onChange={set("fecha_evento")} />
              <SelectField label="Turno" value={form.turno} onChange={set("turno")} options={[
                { value: "dia", label: "☀️ Día" },
                { value: "noche", label: "🌙 Noche" },
              ]} />
            </Grid2>
          </Section>

          <Section title="📅 Fechas de Seguimiento">
            <Grid2>
              <Input label="Fecha de Cotización" type="date" value={form.fecha_cotizacion} onChange={set("fecha_cotizacion")} />
              <Input label="Fecha de Contrato" type="date" value={form.fecha_contrato} onChange={set("fecha_contrato")} />
              <Input label="Fecha Prueba de Menú" type="date" value={form.fecha_prueba_menu} onChange={set("fecha_prueba_menu")} />
            </Grid2>
          </Section>

          <AnticiposSection form={form} set={set} />

          <Section title="📝 Notas">
            <textarea
              value={form.notas} onChange={e => set("notas")(e.target.value)}
              placeholder="Preferencias de menú, observaciones especiales..."
              rows={3}
              style={{
                width: "100%", padding: "10px 12px", borderRadius: 8,
                border: "1.5px solid #e5ddd5", fontSize: 13, fontFamily: "inherit",
                background: "#fffaf7", resize: "vertical", outline: "none",
                color: "#2d2016", boxSizing: "border-box",
              }}
              onFocus={e => e.target.style.borderColor = "#c4865a"}
              onBlur={e => e.target.style.borderColor = "#e5ddd5"}
            />
          </Section>

          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", paddingTop: 4 }}>
            <button onClick={onClose} style={{
              padding: "10px 20px", borderRadius: 10, border: "1.5px solid #e5ddd5",
              background: "none", cursor: "pointer", fontSize: 13, fontWeight: 600, color: "#7c6f64",
            }}>Cancelar</button>
            <button
              onClick={handleSave}
              disabled={fechaWarning?.type === "block"}
              style={{
                padding: "10px 24px", borderRadius: 10, border: "none",
                background: fechaWarning?.type === "block" ? "#d1d5db" : "linear-gradient(135deg, #c4865a, #a86840)",
                cursor: fechaWarning?.type === "block" ? "not-allowed" : "pointer",
                fontSize: 13, fontWeight: 700, color: "#fff",
                boxShadow: fechaWarning?.type === "block" ? "none" : "0 4px 14px rgba(196,134,90,0.4)",
              }}>
              Guardar Evento
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── CALENDAR VIEW ────────────────────────────────────────────────────────────
const MONTHS = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
const DAYS = ["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"];

function CalendarView({ events, onEventClick }) {
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth());

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const eventsByDate = useMemo(() => {
    const map = {};
    events.forEach(e => {
      if (!e.fecha_evento) return;
      if (!map[e.fecha_evento]) map[e.fecha_evento] = [];
      map[e.fecha_evento].push(e);
    });
    return map;
  }, [events]);

  function prevMonth() {
    if (month === 0) { setMonth(11); setYear(y => y - 1); }
    else setMonth(m => m - 1);
  }
  function nextMonth() {
    if (month === 11) { setMonth(0); setYear(y => y + 1); }
    else setMonth(m => m + 1);
  }

  const cells = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const todayStr = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;

  return (
    <div style={{ background: "#fff", borderRadius: 16, border: "1px solid #f0e6d8", padding: 20, boxShadow: "0 2px 12px rgba(0,0,0,0.05)" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
        <button onClick={prevMonth} style={{ background: "none", border: "1.5px solid #e5ddd5", borderRadius: 8, width: 34, height: 34, cursor: "pointer", fontSize: 16, color: "#7c6f64" }}>‹</button>
        <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, fontWeight: 800, color: "#2d2016" }}>
          {MONTHS[month]} {year}
        </div>
        <button onClick={nextMonth} style={{ background: "none", border: "1.5px solid #e5ddd5", borderRadius: 8, width: 34, height: 34, cursor: "pointer", fontSize: 16, color: "#7c6f64" }}>›</button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, marginBottom: 8 }}>
        {DAYS.map(d => (
          <div key={d} style={{ textAlign: "center", fontSize: 10, fontWeight: 800, color: "#9c8a7a", letterSpacing: "0.06em", textTransform: "uppercase", padding: "4px 0" }}>{d}</div>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
        {cells.map((day, i) => {
          if (!day) return <div key={`empty-${i}`} />;
          const dateStr = `${year}-${String(month+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
          const dayEvents = eventsByDate[dateStr] || [];
          const isToday = dateStr === todayStr;
          const foraneoCount = dayEvents.filter(e => isOutOfTown(e.ciudad)).length;

          return (
            <div key={day} style={{
              minHeight: 72, borderRadius: 10, padding: "6px 6px",
              background: isToday ? "#fdf0e4" : dayEvents.length > 0 ? "#fffaf7" : "#fafafa",
              border: isToday ? "2px solid #c4865a" : "1.5px solid #f0e6d8",
            }}>
              <div style={{ fontSize: 12, fontWeight: isToday ? 800 : 600, color: isToday ? "#c4865a" : "#5a4030", marginBottom: 4 }}>{day}</div>
              {dayEvents.slice(0, 2).map(ev => {
                const foraneo = isOutOfTown(ev.ciudad);
                const asegurada = isFechaAsegurada(ev);
                const cfg = STATUS_CONFIG[ev.status] || STATUS_CONFIG.prospecto;
                return (
                  <div key={ev.id} onClick={() => onEventClick(ev)}
                    style={{
                      fontSize: 10, fontWeight: 700, padding: "2px 5px", borderRadius: 5, marginBottom: 2,
                      background: foraneo ? "#fff7ed" : asegurada ? cfg.bg : "#fff3f3",
                      color: foraneo ? "#c2410c" : asegurada ? cfg.color : "#dc2626",
                      border: !asegurada ? "1px dashed #fca5a5" : foraneo ? "1px solid #fed7aa" : `1px solid ${cfg.bg}`,
                      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                      cursor: "pointer",
                    }}>
                    {foraneo ? "✈️ " : !asegurada ? "⚠️ " : ""}{ev.novios.split("&")[0].trim()}
                  </div>
                );
              })}
              {dayEvents.length > 2 && <div style={{ fontSize: 10, color: "#9c8a7a", fontWeight: 600 }}>+{dayEvents.length - 2} más</div>}
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: 16, marginTop: 16, flexWrap: "wrap" }}>
        {Object.entries(STATUS_CONFIG).map(([k, v]) => (
          <div key={k} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, color: "#7c6f64", fontWeight: 600 }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: v.bg, border: `1px solid ${v.dot}`, display: "inline-block" }} />
            {v.label}
          </div>
        ))}
        <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, color: "#dc2626", fontWeight: 600 }}>
          <span style={{ width: 10, height: 10, borderRadius: 3, background: "#fff3f3", border: "1px dashed #fca5a5", display: "inline-block" }} />
          ⚠️ Sin asegurar
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, color: "#c2410c", fontWeight: 600 }}>
          <span style={{ width: 10, height: 10, borderRadius: 3, background: "#fff7ed", border: "1px solid #fed7aa", display: "inline-block" }} />
          ✈️ Foráneo
        </div>
      </div>
    </div>
  );
}

// ─── STATS VIEW ───────────────────────────────────────────────────────────────
function StatsView({ events }) {
  const statusData = useMemo(() => [
    { name: "Cerrado", value: events.filter(e => e.status === "cerrado").length, color: "#16a34a" },
    { name: "Por Confirmar", value: events.filter(e => e.status === "por_confirmar").length, color: "#d97706" },
    { name: "Prospecto", value: events.filter(e => e.status === "prospecto").length, color: "#7c3aed" },
    { name: "Cancelado", value: events.filter(e => e.status === "cancelado").length, color: "#dc2626" },
  ].filter(d => d.value > 0), [events]);

  const monthData = useMemo(() => {
    const map = {};
    events.forEach(e => {
      if (!e.fecha_evento) return;
      const m = e.fecha_evento.slice(0, 7);
      if (!map[m]) map[m] = 0;
      map[m]++;
    });
    return Object.entries(map).sort().slice(-12).map(([k, v]) => ({
      mes: MONTHS[parseInt(k.split("-")[1]) - 1].slice(0, 3) + " " + k.split("-")[0].slice(2),
      eventos: v,
    }));
  }, [events]);

  const vendedorData = useMemo(() => {
    const map = {};
    events.forEach(e => {
      const v = e.vendedor || "Sin asignar";
      if (!map[v]) map[v] = 0;
      map[v]++;
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value }));
  }, [events]);

  const totalContrato = useMemo(() =>
    events.reduce((s, e) => s + (parseFloat(e.monto_total) || 0), 0), [events]);

  const totalCobrado = useMemo(() =>
    events.reduce((s, e) => {
      const { a1, a2, a3 } = calcAnticipos(e.monto_total);
      return s +
        (e.anticipo1_fecha_pago ? a1 : 0) +
        (e.anticipo2_fecha_pago ? a2 : 0) +
        (e.anticipo3_fecha_pago ? a3 : 0);
    }, 0), [events]);

  const sinAsegurar = events.filter(e => e.status === "cerrado" && !isFechaAsegurada(e)).length;
  const foraneos = events.filter(e => isOutOfTown(e.ciudad)).length;

  if (events.length === 0) return (
    <div style={{ background: "#fff", borderRadius: 16, border: "1px solid #f0e6d8", padding: 40, textAlign: "center", color: "#b0a090", fontSize: 14 }}>
      📊 Agrega eventos para ver las estadísticas
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 12 }}>
        {[
          { label: "Total Contratos", value: formatMoney(totalContrato), color: "#c4865a", icon: "📋" },
          { label: "Total Cobrado", value: formatMoney(totalCobrado), color: "#16a34a", icon: "💰" },
          { label: "Fechas Sin Asegurar", value: sinAsegurar, color: "#dc2626", icon: "⚠️" },
          { label: "Eventos Foráneos", value: foraneos, color: "#c2410c", icon: "✈️" },
        ].map(k => (
          <div key={k.label} style={{ background: "#fff", borderRadius: 14, padding: "18px 16px", border: "1px solid #f0e6d8", boxShadow: "0 1px 4px rgba(0,0,0,0.04)" }}>
            <div style={{ fontSize: 22 }}>{k.icon}</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: k.color, fontFamily: "'Playfair Display', serif", marginTop: 6 }}>{k.value}</div>
            <div style={{ fontSize: 11, color: "#9c8a7a", fontWeight: 600, marginTop: 2 }}>{k.label}</div>
          </div>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <div style={{ background: "#fff", borderRadius: 14, padding: 20, border: "1px solid #f0e6d8" }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#c4865a", letterSpacing: "0.05em", textTransform: "uppercase", marginBottom: 16 }}>Eventos por Status</div>
          {statusData.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie data={statusData} cx="50%" cy="50%" innerRadius={50} outerRadius={80} dataKey="value" paddingAngle={3}>
                  {statusData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                </Pie>
                <Legend formatter={(value) => <span style={{ fontSize: 11, color: "#5a4030", fontWeight: 600 }}>{value}</span>} />
                <Tooltip formatter={(v) => [v, "Eventos"]} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div style={{ height: 200, display: "flex", alignItems: "center", justifyContent: "center", color: "#b0a090", fontSize: 13 }}>Sin datos aún</div>
          )}
        </div>
        <div style={{ background: "#fff", borderRadius: 14, padding: 20, border: "1px solid #f0e6d8" }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#c4865a", letterSpacing: "0.05em", textTransform: "uppercase", marginBottom: 16 }}>Eventos por Vendedor</div>
          {vendedorData.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={vendedorData} layout="vertical" margin={{ left: 10 }}>
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={90} />
                <Tooltip formatter={(v) => [v, "Eventos"]} />
                <Bar dataKey="value" fill="#c4865a" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div style={{ height: 200, display: "flex", alignItems: "center", justifyContent: "center", color: "#b0a090", fontSize: 13 }}>Sin datos aún</div>
          )}
        </div>
      </div>

      {monthData.length > 0 && (
        <div style={{ background: "#fff", borderRadius: 14, padding: 20, border: "1px solid #f0e6d8" }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#c4865a", letterSpacing: "0.05em", textTransform: "uppercase", marginBottom: 16 }}>Eventos por Mes</div>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={monthData}>
              <XAxis dataKey="mes" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
              <Tooltip formatter={(v) => [v, "Eventos"]} />
              <Bar dataKey="eventos" fill="#a86840" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
export default function App() {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState("lista");

  useEffect(() => {
    fetch(SHEET_URL + "?t=" + Date.now())
      .then(r => r.json())
      .then(data => {
        if (Array.isArray(data)) {
          const dateFields = ["fecha_evento","fecha_cotizacion","fecha_contrato","anticipo1_fecha_pago","anticipo2_fecha_pago","anticipo3_fecha_pago","fecha_prueba_menu"];
          const fixed = data.filter(e => e.id).map(e => {
            const obj = { ...e };
            dateFields.forEach(f => {
              if (obj[f]) {
                const d = new Date(obj[f]);
                if (!isNaN(d)) obj[f] = d.toISOString().split("T")[0];
              }
            });
            return obj;
          });
          setEvents(fixed);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const [modal, setModal] = useState(null);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("todos");
  const [detail, setDetail] = useState(null);
  const [pinModal, setPinModal] = useState(null);
  const [showAlertas, setShowAlertas] = useState(false);

  const alertas = useMemo(() => calcAlertas(events), [events]);

  const filtered = useMemo(() => {
    return events.filter(e => {
      const matchSearch = search === "" ||
        e.novios.toLowerCase().includes(search.toLowerCase()) ||
        (e.salon || "").toLowerCase().includes(search.toLowerCase()) ||
        (e.vendedor || "").toLowerCase().includes(search.toLowerCase()) ||
        (e.wedding_planner || "").toLowerCase().includes(search.toLowerCase()) ||
        (e.ciudad || "").toLowerCase().includes(search.toLowerCase());
      const matchStatus = filterStatus === "todos" || e.status === filterStatus;
      return matchSearch && matchStatus;
    });
  }, [events, search, filterStatus]);

  const stats = useMemo(() => ({
    total: events.length,
    cerrado: events.filter(e => e.status === "cerrado").length,
    por_confirmar: events.filter(e => e.status === "por_confirmar").length,
    prospecto: events.filter(e => e.status === "prospecto").length,
  }), [events]);

  async function handleSave(form) {
    if (!form.id) form.id = Date.now();
    const isEdit = events.find(e => e.id === form.id);
    if (isEdit) setEvents(ev => ev.map(e => e.id === form.id ? form : e));
    else setEvents(ev => [...ev, form]);
    setModal(null);
    try {
      await fetch(SHEET_URL, {
        method: "POST", mode: "no-cors",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({ action: "save", event: form }),
      });
    } catch(e) { console.log("Sync error", e); }
  }

  function handleDelete(id) {
    setPinModal(id);
  }

  async function confirmDelete(id) {
    setPinModal(null);
    setEvents(ev => ev.filter(e => e.id !== id));
    setDetail(null);
    try {
      await fetch(SHEET_URL, {
        method: "POST", mode: "no-cors",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({ action: "delete", id }),
      });
    } catch(e) { console.log("Sync error", e); }
  }

  if (loading) return (
    <div style={{ minHeight: "100vh", background: "#fdf6ef", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'DM Sans', sans-serif" }}>
      <div style={{ textAlign: "center", color: "#c4865a" }}>
        <div style={{ fontSize: 40, marginBottom: 16 }}>💍</div>
        <div style={{ fontSize: 16, fontWeight: 700 }}>Cargando Banquetera...</div>
      </div>
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: "#fdf6ef", fontFamily: "'DM Sans', 'Segoe UI', sans-serif", color: "#2d2016" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;700;800&family=DM+Sans:wght@400;500;600;700&display=swap');
        * { box-sizing: border-box; }
        ::-webkit-scrollbar { width: 6px; } ::-webkit-scrollbar-track { background: #f5ece0; } ::-webkit-scrollbar-thumb { background: #d4a882; border-radius: 3px; }
      `}</style>

      {/* Header */}
      <div style={{
        background: "linear-gradient(135deg, #2d1a0e 0%, #4a2c18 60%, #3d2210 100%)",
        padding: "28px 32px 0", position: "relative", overflow: "hidden",
      }}>
        <div style={{ position: "absolute", top: -40, right: -40, width: 200, height: 200, borderRadius: "50%", background: "rgba(196,134,90,0.15)" }} />
        <div style={{ position: "relative" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div>
              <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.18em", color: "#c4865a", textTransform: "uppercase", marginBottom: 6 }}>
                ✦ Gestión de Eventos
              </div>
              <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, color: "#fff", fontFamily: "'Playfair Display', serif", lineHeight: 1.1 }}>
                Banquetera
              </h1>
              <p style={{ margin: "6px 0 16px", fontSize: 13, color: "#d4a882" }}>
                Administra tus clientes y fechas importantes
              </p>
            </div>
            {alertas.length > 0 && (
              <button onClick={() => setShowAlertas(s => !s)} style={{
                position: "relative", background: "rgba(255,255,255,0.1)", border: "1.5px solid rgba(255,255,255,0.2)",
                borderRadius: 12, padding: "10px 14px", cursor: "pointer", color: "#fff", fontSize: 20,
              }}>
                🔔
                <span style={{
                  position: "absolute", top: -6, right: -6, background: "#ef4444",
                  color: "#fff", fontSize: 10, fontWeight: 800, borderRadius: "50%",
                  width: 18, height: 18, display: "flex", alignItems: "center", justifyContent: "center",
                }}>{alertas.length}</span>
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: 0, marginTop: 4 }}>
            {[
              { id: "lista", label: "📋 Lista" },
              { id: "calendario", label: "📅 Calendario" },
              { id: "stats", label: "📊 Estadísticas" },
            ].map(t => (
              <button key={t.id} onClick={() => setView(t.id)} style={{
                padding: "10px 20px", border: "none", cursor: "pointer",
                fontSize: 13, fontWeight: 700, fontFamily: "inherit",
                background: view === t.id ? "#fffdf9" : "transparent",
                color: view === t.id ? "#c4865a" : "#d4a882",
                borderRadius: "10px 10px 0 0",
              }}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div style={{ padding: "24px 24px" }}>
        {/* Stats bar */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 24 }}>
          {[
            { label: "Total", value: stats.total, color: "#2d2016", bg: "#fff" },
            { label: "Cerrados", value: stats.cerrado, color: "#16a34a", bg: "#f0fdf4" },
            { label: "Por Confirmar", value: stats.por_confirmar, color: "#d97706", bg: "#fffbeb" },
            { label: "Prospectos", value: stats.prospecto, color: "#7c3aed", bg: "#faf5ff" },
          ].map(s => (
            <div key={s.label} style={{
              background: s.bg, borderRadius: 14, padding: "14px 16px",
              border: "1px solid rgba(0,0,0,0.06)", boxShadow: "0 1px 4px rgba(0,0,0,0.04)",
            }}>
              <div style={{ fontSize: 24, fontWeight: 800, color: s.color, fontFamily: "'Playfair Display', serif" }}>{s.value}</div>
              <div style={{ fontSize: 11, color: "#9c8a7a", fontWeight: 600, marginTop: 2 }}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* LIST VIEW */}
        {view === "lista" && (
          <>
            <div style={{ display: "flex", gap: 10, marginBottom: 18, flexWrap: "wrap" }}>
              <input
                value={search} onChange={e => setSearch(e.target.value)}
                placeholder="🔍  Buscar por novios, salón, vendedor, ciudad..."
                style={{
                  flex: 1, minWidth: 180, padding: "9px 14px", borderRadius: 10,
                  border: "1.5px solid #e5ddd5", fontSize: 13, background: "#fff",
                  outline: "none", fontFamily: "inherit", color: "#2d2016",
                }}
              />
              <select
                value={filterStatus} onChange={e => setFilterStatus(e.target.value)}
                style={{
                  padding: "9px 14px", borderRadius: 10, border: "1.5px solid #e5ddd5",
                  fontSize: 13, background: "#fff", fontFamily: "inherit", color: "#2d2016", cursor: "pointer", outline: "none",
                }}
              >
                <option value="todos">Todos los status</option>
                <option value="cerrado">Cerrado</option>
                <option value="por_confirmar">Por Confirmar</option>
                <option value="prospecto">Prospecto</option>
                <option value="cancelado">Cancelado</option>
              </select>
              <button onClick={() => setModal({ ...EMPTY_EVENT })} style={{
                padding: "9px 20px", borderRadius: 10, border: "none",
                background: "linear-gradient(135deg, #c4865a, #a86840)",
                color: "#fff", fontWeight: 700, fontSize: 13, cursor: "pointer",
                boxShadow: "0 4px 12px rgba(196,134,90,0.35)", whiteSpace: "nowrap", fontFamily: "inherit",
              }}>+ Nuevo Evento</button>
            </div>

            <div style={{ background: "#fff", borderRadius: 16, border: "1px solid #f0e6d8", overflow: "hidden", boxShadow: "0 2px 12px rgba(0,0,0,0.05)" }}>
              <div style={{
                display: "grid", gridTemplateColumns: "2fr 1fr 1fr 1fr 1fr 1fr 80px",
                padding: "10px 20px", background: "#fdf6ef", borderBottom: "1px solid #f0e6d8",
                fontSize: 10, fontWeight: 800, color: "#9c8a7a", letterSpacing: "0.08em", textTransform: "uppercase",
              }}>
                <span>Novios / Salón</span>
                <span>Fecha Evento</span>
                <span>Turno</span>
                <span>Vendedor</span>
                <span>Status</span>
                <span>20% Anticipo</span>
                <span></span>
              </div>

              {filtered.length === 0 ? (
                <div style={{ padding: 40, textAlign: "center", color: "#b0a090", fontSize: 14 }}>
                  Sin resultados. ¡Agrega tu primer evento!
                </div>
              ) : (
                filtered.map((ev, i) => {
                  const foraneo = isOutOfTown(ev.ciudad);
                  const asegurada = isFechaAsegurada(ev);
                  const enRiesgo = ev.status === "cerrado" && !asegurada;
                  return (
                    <div key={ev.id}
                      style={{
                        display: "grid", gridTemplateColumns: "2fr 1fr 1fr 1fr 1fr 1fr 80px",
                        padding: "13px 20px",
                        borderBottom: i < filtered.length - 1 ? "1px solid #f8f0e8" : "none",
                        alignItems: "center", transition: "background 0.1s", cursor: "pointer",
                        background: enRiesgo ? "#fff8f5" : foraneo ? "#fffbf5" : "transparent",
                        borderLeft: enRiesgo ? "3px solid #ef4444" : foraneo ? "3px solid #fb923c" : "3px solid transparent",
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = enRiesgo ? "#fff0ec" : foraneo ? "#fff3e4" : "#fdf8f3"}
                      onMouseLeave={e => e.currentTarget.style.background = enRiesgo ? "#fff8f5" : foraneo ? "#fffbf5" : "transparent"}
                      onClick={() => setDetail(ev)}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 14, color: "#2d2016", display: "flex", alignItems: "center", gap: 6 }}>
                          {ev.novios}
                          {foraneo && <span style={{ fontSize: 11 }}>✈️</span>}
                          {enRiesgo && <span style={{ fontSize: 11 }}>⚠️</span>}
                        </div>
                        <div style={{ fontSize: 12, color: "#9c8a7a", marginTop: 1 }}>{ev.salon || "—"}{ev.ciudad ? ` · ${ev.ciudad}` : ""}</div>
                        {ev.wedding_planner && <div style={{ fontSize: 11, color: "#c4865a", marginTop: 1 }}>💍 {ev.wedding_planner}</div>}
                      </div>
                      <div style={{ fontSize: 13, color: "#5a4030", fontWeight: 500 }}>{formatDate(ev.fecha_evento)}</div>
                      <div><TurnoBadge turno={ev.turno} /></div>
                      <div style={{ fontSize: 13, color: "#5a4030" }}>{ev.vendedor || "—"}</div>
                      <div><Badge status={ev.status} /></div>
                      <div>
                        {ev.anticipo1_fecha_pago
                          ? <span style={{ fontSize: 11, fontWeight: 700, color: "#16a34a", background: "#dcfce7", padding: "2px 8px", borderRadius: 20 }}>✓ Pagado</span>
                          : <span style={{ fontSize: 11, fontWeight: 700, color: "#dc2626", background: "#fee2e2", padding: "2px 8px", borderRadius: 20 }}>Pendiente</span>
                        }
                      </div>
                      <div style={{ display: "flex", gap: 6 }} onClick={e => e.stopPropagation()}>
                        <button onClick={() => setModal({ ...ev })} style={{
                          padding: "5px 10px", borderRadius: 7, border: "1px solid #e5ddd5",
                          background: "#fff", cursor: "pointer", fontSize: 12, color: "#7c6f64", fontWeight: 600,
                        }}>✏️</button>
                        <button onClick={() => handleDelete(ev.id)} style={{
                          padding: "5px 10px", borderRadius: 7, border: "1px solid #fecaca",
                          background: "#fff", cursor: "pointer", fontSize: 12, color: "#dc2626", fontWeight: 600,
                        }}>🗑</button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {view === "calendario" && (
          <CalendarView events={events} onEventClick={ev => { setDetail(ev); setView("lista"); }} />
        )}

        {view === "stats" && <StatsView events={events} />}
      </div>

      {/* Detail panel */}
      {detail && (() => {
        const asegurada = isFechaAsegurada(detail);
        const enRiesgo = detail.status === "cerrado" && !asegurada;
        const { a1, a2, a3 } = calcAnticipos(detail.monto_total);
        let fechaLimiteA3 = null;
        if (detail.fecha_evento) {
          const d = new Date(detail.fecha_evento);
          d.setDate(d.getDate() - 10);
          fechaLimiteA3 = d.toISOString().split("T")[0];
        }
        return (
          <div style={{
            position: "fixed", right: 0, top: 0, bottom: 0, width: 360,
            background: "#fffdf9", borderLeft: "1px solid #f0e6d8",
            boxShadow: "-8px 0 40px rgba(0,0,0,0.1)", zIndex: 90,
            overflowY: "auto", padding: "24px 20px", display: "flex", flexDirection: "column",
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
              <div>
                <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.1em", color: "#c4865a", textTransform: "uppercase", marginBottom: 4 }}>Detalle</div>
                <div style={{ fontSize: 18, fontWeight: 800, color: "#2d2016", fontFamily: "'Playfair Display', serif", lineHeight: 1.2 }}>{detail.novios}</div>
                <div style={{ marginTop: 6, display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <Badge status={detail.status} />
                  <TurnoBadge turno={detail.turno} />
                  <FechaAseguradaBadge asegurada={asegurada} />
                  {isOutOfTown(detail.ciudad) && <CiudadBadge ciudad={detail.ciudad} />}
                </div>
              </div>
              <button onClick={() => setDetail(null)} style={{ background: "none", border: "none", fontSize: 18, cursor: "pointer", color: "#9c8a7a" }}>✕</button>
            </div>

            {enRiesgo && (
              <div style={{ background: "#fff7ed", border: "1.5px solid #fed7aa", borderRadius: 10, padding: "10px 14px", fontSize: 12, color: "#c2410c", fontWeight: 700, marginBottom: 16 }}>
                ⚠️ Fecha no asegurada — falta el 1er anticipo (20%)
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <Block title="General">
                <DetailRow label="Salón" value={detail.salon} />
                <DetailRow label="Ciudad" value={detail.ciudad} />
                <DetailRow label="Fecha del Evento" value={formatDate(detail.fecha_evento)} />
                <DetailRow label="Turno" value={detail.turno === "noche" ? "🌙 Noche" : "☀️ Día"} />
                <DetailRow label="Invitados" value={detail.invitados ? `${detail.invitados} pax` : null} />
                <DetailRow label="Contacto Novios" value={detail.contacto_novios} />
                <DetailRow label="Wedding Planner" value={detail.wedding_planner} />
                <DetailRow label="Contacto Planner" value={detail.contacto_planner} />
                <DetailRow label="Vendedor" value={detail.vendedor} />
              </Block>

              <Block title="Seguimiento">
                <DetailRow label="Cotización" value={formatDate(detail.fecha_cotizacion)} />
                <DetailRow label="Contrato" value={formatDate(detail.fecha_contrato)} />
                <DetailRow label="Prueba de Menú" value={formatDate(detail.fecha_prueba_menu)} />
              </Block>

              <Block title={`💳 Anticipos${detail.monto_total ? ` — Total: ${formatMoney(detail.monto_total)}` : ""}`} warning={enRiesgo}>
                {[
                  { label: "1er Anticipo (20%)", monto: a1, pagado: !!detail.anticipo1_fecha_pago, fecha: detail.anticipo1_fecha_pago, nota: "Asegura la fecha" },
                  { label: "2do Anticipo (40%)", monto: a2, pagado: !!detail.anticipo2_fecha_pago, fecha: detail.anticipo2_fecha_pago, nota: null },
                  { label: "3er Anticipo (40%)", monto: a3, pagado: !!detail.anticipo3_fecha_pago, fecha: detail.anticipo3_fecha_pago, nota: fechaLimiteA3 ? `Límite: ${formatDate(fechaLimiteA3)}` : "10 días antes" },
                ].map((ant, idx) => (
                  <div key={idx} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "#5a4030" }}>{ant.label}</div>
                      {detail.monto_total && <div style={{ fontSize: 11, color: "#c4865a", fontWeight: 700 }}>{formatMoney(ant.monto)}</div>}
                      {ant.nota && <div style={{ fontSize: 10, color: "#9c8a7a" }}>{ant.nota}</div>}
                    </div>
                    <div style={{ textAlign: "right" }}>
                      {ant.pagado
                        ? <><div style={{ fontSize: 11, fontWeight: 700, color: "#16a34a" }}>✓ Pagado</div><div style={{ fontSize: 10, color: "#6b7280" }}>{formatDate(ant.fecha)}</div></>
                        : <span style={{ fontSize: 11, fontWeight: 700, color: "#dc2626" }}>Pendiente</span>
                      }
                    </div>
                  </div>
                ))}
              </Block>

              {detail.notas && (
                <Block title="Notas">
                  <p style={{ margin: 0, fontSize: 13, color: "#5a4030", lineHeight: 1.5 }}>{detail.notas}</p>
                </Block>
              )}
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 24 }}>
              <button onClick={() => { setModal({ ...detail }); setDetail(null); }} style={{
                flex: 1, padding: "10px", borderRadius: 10, border: "none",
                background: "linear-gradient(135deg, #c4865a, #a86840)",
                color: "#fff", fontWeight: 700, fontSize: 13, cursor: "pointer",
              }}>Editar</button>
              <button onClick={() => handleDelete(detail.id)} style={{
                padding: "10px 14px", borderRadius: 10, border: "1.5px solid #fecaca",
                background: "#fff", color: "#dc2626", fontWeight: 700, fontSize: 13, cursor: "pointer",
              }}>Eliminar</button>
            </div>
          </div>
        );
      })()}

      {modal && <Modal event={modal} onClose={() => setModal(null)} onSave={handleSave} allEvents={events} />}
      {pinModal !== null && (
        <PinModal
          onSuccess={() => confirmDelete(pinModal)}
          onClose={() => setPinModal(null)}
        />
      )}
      {showAlertas && <AlertasPanel alerts={alertas} onClose={() => setShowAlertas(false)} />}
    </div>
  );
}
