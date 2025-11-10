import { useEffect, useMemo, useRef, useState } from "react";

// ========= Endpoints =========
const isDev =
  typeof window !== "undefined" && window.location.host.includes("localhost:5173");
const API_BASE = isDev ? "http://localhost:3000" : "";

const SENSOR_URL = `${API_BASE}/sensor`;
const GUESS_URL = `${API_BASE}/guess`;

export default function App() {
  const [sensor, setSensor] = useState(null);
  const [sensorStatus, setSensorStatus] = useState("loading");
  const [lastUpdated, setLastUpdated] = useState(null);

  const [forecast, setForecast] = useState(null);
  const [forecastStatus, setForecastStatus] = useState("idle");

  const pollingRef = useRef(null);

  // ---- Helpers ----
  function looksLikeHtml(s) {
    if (typeof s !== "string") return false;
    const head = s.slice(0, 200).toLowerCase();
    return head.includes("<!doctype html") || head.includes("<html");
  }
  function validSensorPayload(d) {
    return (
      d &&
      typeof d === "object" &&
      ["temperature", "humidity", "pressure", "lux"].every((k) => k in d)
    );
  }

  async function fetchWithTimeout(url, { timeout = 9000, ...opts } = {}) {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(url, {
        cache: "no-store",
        mode: "cors",
        keepalive: true,
        ...opts,
        signal: controller.signal,
      });
      clearTimeout(id);
      return res;
    } catch (e) {
      clearTimeout(id);
      throw e;
    }
  }

  async function fetchSensor() {
    try {
      const r1 = await fetchWithTimeout(SENSOR_URL, { timeout: 9000 });
      if (!r1.ok) throw new Error("HTTP " + r1.status);
      const data = await r1.json();
      if (!validSensorPayload(data)) throw new Error("Invalid sensor JSON");
      return data;
    } catch {
      const r2 = await fetchWithTimeout("https://iot.haonika.id.vn/sensor", { timeout: 9000 });
      if (!r2.ok) throw new Error("HTTP " + r2.status);
      const data = await r2.json();
      if (!validSensorPayload(data)) throw new Error("Invalid sensor JSON (fallback)");
      return data;
    }
  }

  async function fetchForecast() {
    try {
      const r1 = await fetchWithTimeout(GUESS_URL, { timeout: 45000 });
      if (!r1.ok) throw new Error("HTTP " + r1.status);
      const t = await r1.text();
      if (looksLikeHtml(t)) throw new Error("HTML instead of JSON");
      return JSON.parse(t);
    } catch {
      const r2 = await fetchWithTimeout("https://iot.haonika.id.vn/guess", { timeout: 45000 });
      if (!r2.ok) throw new Error("HTTP " + r2.status);
      const t2 = await r2.text();
      if (looksLikeHtml(t2)) throw new Error("HTML instead of JSON (fallback)");
      return JSON.parse(t2);
    }
  }

  // Poll sensor every 5s
  useEffect(() => {
    let cancelled = false;
    const getSensor = async () => {
      try {
        const data = await fetchSensor();
        if (!cancelled) {
          setSensor(data);
          setSensorStatus("ok");
          setLastUpdated(new Date());
        }
      } catch (e) {
        if (!cancelled) setSensorStatus("error");
        console.error("Sensor fetch error:", e);
      }
    };

    getSensor();
    pollingRef.current = setInterval(getSensor, 5000);

    return () => {
      cancelled = true;
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, []);

  const lastUpdatedLabel = useMemo(() => {
    return lastUpdated
      ? new Intl.DateTimeFormat("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }).format(lastUpdated)
      : "--:--:--";
  }, [lastUpdated]);

  const handleForecast = async () => {
    setForecastStatus("loading");
    setForecast(null);
    try {
      const obj = await fetchForecast();
      setForecast(obj);
      setForecastStatus("ok");
    } catch (e) {
      console.error("Forecast fetch error:", e);
      setForecastStatus("error");
    }
  };

  return (
    <div className="wrap">
      <StyleTag />
      <main className="page">
        <header className="header">
          <div className="title">IoT Weather Dashboard</div>
          <div className="subtitle">Nguồn dữ liệu: iot.haonika.id.vn</div>
        </header>

        {/* REALTIME */}
        <section className="card">
          <div className="card-head">
            <div className="card-title">Thời tiết realtime</div>
            <div className="chip">Cập nhật 5s · {lastUpdatedLabel}</div>
          </div>

          {sensorStatus === "loading" && (
            <div className="skeleton">
              <div className="line sk" />
              <div className="line sk" />
              <div className="line sk" />
              <div className="line sk" />
            </div>
          )}

          {sensorStatus === "error" && (
            <div className="alert error">
              Không thể lấy dữ liệu cảm biến. Kiểm tra kết nối / CORS.
            </div>
          )}

          {sensorStatus === "ok" && sensor && (
            <div className="kv">
              <Row k="🌡️ Nhiệt độ" v={fmt(sensor.temperature) + " °C"} />
              <Row k="💧 Độ ẩm" v={fmt(sensor.humidity) + " %"} />
              <Row k="🧭 Áp suất" v={fmt(sensor.pressure)} />
              <Row k="💡 Ánh sáng" v={fmt(sensor.lux) + " lx"} />
            </div>
          )}
        </section>

        {/* FORECAST */}
        <section className="card">
          <div className="card-head">
            <div className="card-title">Dự báo thời tiết (D+1)</div>
          </div>

          <button className="btn" onClick={handleForecast} disabled={forecastStatus === "loading"}>
            {forecastStatus === "loading" ? "Đang lấy dự báo…" : "Dự báo thời tiết ngày mai"}
          </button>

          {forecastStatus === "error" && (
            <div className="forecast error">
              <pre>Không lấy được dự báo lúc này. Thử lại sau một chút.</pre>
              <button className="btn ghost" onClick={handleForecast}>
                Thử lại
              </button>
            </div>
          )}

          {forecastStatus === "ok" && forecast && (
            <div className="kv mt">
              <Row k="📅 Ngày dự đoán" v={safe(forecast.date_predicted)} />
              <Row k="🌤️ Nhãn thời tiết" v={labelVi(forecast)} />
              <Row k="🌡️ Nhiệt độ TB (07–17h)" v={fmt(forecast.temp_mean_day_d1_c) + " °C"} />

              <Divider label="Xác suất (calibrated)" />
              <Row k="Âm u" v={pct(forecast?.probabilities?.am_u)} />
              <Row k="Mưa" v={pct(forecast?.probabilities?.mua)} />
              <Row k="Nắng" v={pct(forecast?.probabilities?.nang)} />
            </div>
          )}
        </section>

        <footer className="footer">
          Designed by DuonghaoNika
        </footer>
      </main>
    </div>
  );
}

function Row({ k, v }) {
  return (
    <div className="row">
      <div className="k">{k}</div>
      <div className="v">{v}</div>
    </div>
  );
}

function Divider({ label }) {
  return (
    <div className="divider">
      <span>{label}</span>
    </div>
  );
}

function safe(s) {
  return s ?? "--";
}
function pct(n) {
  const num = Number(n);
  if (Number.isFinite(num))
    return new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 }).format(
      num
    );
  return "--";
}
function fmt(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "--";
  try {
    return new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(n));
  } catch {
    return String(n);
  }
}

// === NEW: mapping + hàm labelVi ===
function labelVi(f) {
  // ưu tiên field tiếng Việt từ API
  if (f?.weather_label_vi) return f.weather_label_vi;
  const code = String(f?.weather_label || "").toLowerCase();
  const map = {
    nang: "Nắng",
    "nắng": "Nắng",
    mua: "Mưa",
    "mưa": "Mưa",
    am_u: "Âm u",
    amu: "Âm u",
    "âm u": "Âm u",
    cloudy: "Âm u",
    rain: "Mưa",
    sun: "Nắng",
  };
  return map[code] ?? "--";
}

// CSS
function StyleTag() {
  return (
    <style>{`
      :root {
        --bg: #ffffff;
        --text: #0f172a;
        --muted: #64748b;
        --border: #e5e7eb;
        --card: #ffffff;
        --primary: #4f46e5;
        --primary-h: #4338ca;
        --error: #b91c1c;
        --shadow: 0 6px 22px rgba(0, 0, 0, 0.06);
      }
      * { box-sizing: border-box; }
      html, body, #root { height: 100%; width: 100%; margin: 0; padding: 0; }
      .wrap { background: var(--bg); color: var(--text); min-height: 100vh; width: 100vw; padding: 16px 20px; }
      .page { width: 100%; max-width: 100%; margin: 0; }
      .header { margin-bottom: 20px; }
      .title { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; }
      .subtitle { font-size: 13px; color: var(--muted); margin-top: 4px; }
      .card { background: var(--card); border: 1px solid var(--border); border-radius: 18px; box-shadow: var(--shadow); padding: 18px; margin-top: 16px; width: 100%; max-width: 100%; }
      .card-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
      .card-title { font-size: 18px; font-weight: 700; }
      .chip { font-size: 12px; color: var(--muted); }
      .kv { display: grid; gap: 10px; }
      .mt { margin-top: 12px; }
      .row { display: flex; align-items: baseline; gap: 10px; font-size: 17px; padding: 10px 0; border-bottom: 1px dashed var(--border); }
      .row:last-child{ border-bottom: 0; }
      .row .k { width: 220px; color: var(--muted); }
      .row .v { font-weight: 600; }
      .divider { margin: 8px 0 4px; font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
      .btn { background: var(--primary); color: #fff; border: 0; padding: 10px 14px; border-radius: 12px; font-weight: 600; cursor: pointer; transition: .2s; box-shadow: 0 8px 24px rgba(79,70,229,.25); }
      .btn:hover { background: var(--primary-h); transform: translateY(-1px); }
      .btn:disabled { opacity: .6; cursor: not-allowed; transform: none; }
      .btn.ghost { background: transparent; color: var(--primary); border: 1px solid var(--primary); box-shadow: none; margin-top: 10px; }
      .forecast { margin-top: 12px; border: 1px solid var(--border); border-radius: 12px; padding: 12px; background:#fafafa; }
      .forecast pre { white-space: pre-wrap; line-height: 1.45; font-size: 14px; }
      .alert.error { color: var(--error); font-weight: 600; }
      .skeleton .line { height: 14px; background: #f1f5f9; border-radius: 8px; margin: 8px 0; }
      .sk { position: relative; overflow: hidden; }
      .sk:after { content: ""; position: absolute; inset: 0; transform: translateX(-100%); background: linear-gradient(90deg, transparent, rgba(2,6,23,0.06), transparent); animation: shimmer 1.2s infinite; }
      @keyframes shimmer { 100% { transform: translateX(100%); } }
      .footer { margin-top: 18px; font-size: 12px; color: var(--muted); }
    `}</style>
  );
}
