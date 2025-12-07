import { useEffect, useMemo, useRef, useState } from "react";
import { jsPDF } from "jspdf";

// ========= Endpoints =========
const API_BASE = "https://iot.haonika.id.vn";

const SENSOR_URL = `${API_BASE}/sensor`;
const GUESS_URL = `${API_BASE}/guess`;
const LOGIN_URL = `${API_BASE}/login`;
const SIGNUP_URL = `${API_BASE}/signup`;
const LOG_WEATHER_URL = `${API_BASE}/weather-log`; // 🔴 NEW

function toLocalDateTimeInput(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    date.getFullYear() +
    "-" +
    pad(date.getMonth() + 1) +
    "-" +
    pad(date.getDate()) +
    "T" +
    pad(date.getHours()) +
    ":" +
    pad(date.getMinutes())
  );
}

export default function App() {
  const [sensor, setSensor] = useState(null);
  const [sensorStatus, setSensorStatus] = useState("loading");
  const [lastUpdated, setLastUpdated] = useState(null);

  const [forecast, setForecast] = useState(null);
  const [forecastStatus, setForecastStatus] = useState("idle");

  // ==== Auth states ====
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const [authMode, setAuthMode] = useState("login"); // "login" | "signup"

  const [loginStatus, setLoginStatus] = useState("idle");
  const [loginError, setLoginError] = useState("");

  const [signupStatus, setSignupStatus] = useState("idle");
  const [signupError, setSignupError] = useState("");

  // token
  const [token, setToken] = useState(null);

  // ==== Form ghi CSV ====
  const [logTime, setLogTime] = useState("");
  const [logTemp, setLogTemp] = useState("");
  const [logRain, setLogRain] = useState("0");
  const [logWeatherLabel, setLogWeatherLabel] = useState("nang"); // nang | mua | am_u
  const [logPressure, setLogPressure] = useState("");
  const [logHumidity, setLogHumidity] = useState("");
  const [logLightLux, setLogLightLux] = useState("");

  const [logStatus, setLogStatus] = useState("idle");
  const [logError, setLogError] = useState("");

  const pollingRef = useRef(null);

  function stripVietnamese(str) {
    if (!str) return "";
    return str
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D");
  }

  // logout
  const logout = () => {
    setToken(null);
    setLoginStatus("idle");
    setLoginError("");
    setSignupStatus("idle");
    setSignupError("");
    setUsername("");
    setPassword("");
    setSensor(null);
    setSensorStatus("loading");
    setForecast(null);
    setForecastStatus("idle");
    localStorage.removeItem("accessToken");
  };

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

  // fetch kèm Authorization
  async function fetchWithAuth(url, { timeout = 9000, ...opts } = {}) {
    const headers = {
      ...(opts.headers || {}),
    };
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const res = await fetchWithTimeout(url, {
      timeout,
      ...opts,
      headers,
    });

    if (res.status === 401 || res.status === 403) {
      logout();
      const err = new Error("UNAUTH");
      throw err;
    }

    return res;
  }

  async function fetchSensor() {
    try {
      const r1 = await fetchWithAuth(SENSOR_URL, { timeout: 9000 });
      if (!r1.ok) throw new Error("HTTP " + r1.status);
      const data = await r1.json();
      if (!validSensorPayload(data)) throw new Error("Invalid sensor JSON");
      return data;
    } catch (e) {
      if (e.message === "UNAUTH") throw e;

      const r2 = await fetchWithTimeout("https://iot.haonika.id.vn/sensor", {
        timeout: 9000,
      });
      if (!r2.ok) throw new Error("HTTP " + r2.status);
      const data = await r2.json();
      if (!validSensorPayload(data)) throw new Error("Invalid sensor JSON (fallback)");
      return data;
    }
  }

  async function fetchForecast() {
    try {
      const r1 = await fetchWithAuth(GUESS_URL, { timeout: 45000 });
      if (!r1.ok) throw new Error("HTTP " + r1.status);
      const t = await r1.text();
      if (looksLikeHtml(t)) throw new Error("HTML instead of JSON");
      return JSON.parse(t);
    } catch (e) {
      if (e.message === "UNAUTH") throw e;

      const r2 = await fetchWithTimeout("https://iot.haonika.id.vn/guess", {
        timeout: 45000,
      });
      if (!r2.ok) throw new Error("HTTP " + r2.status);
      const t2 = await r2.text();
      if (looksLikeHtml(t2)) throw new Error("HTML instead of JSON (fallback)");
      return JSON.parse(t2);
    }
  }

  // load token
  useEffect(() => {
    const stored = localStorage.getItem("accessToken");
    if (stored) {
      setToken(stored);
      setLoginStatus("success");
    }
  }, []);

  // login
  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginStatus("loading");
    setLoginError("");
    setSignupStatus("idle");
    setSignupError("");
    setToken(null);

    try {
      const res = await fetchWithTimeout(LOGIN_URL, {
        timeout: 9000,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username,
          password,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        const msg = data?.message || `Login failed (HTTP ${res.status})`;
        throw new Error(msg);
      }

      const jwt =
        data.accessToken || data.token || data.jwt || data.idToken || null;

      if (!jwt) {
        throw new Error("Không nhận được token từ server");
      }

      setToken(jwt);
      localStorage.setItem("accessToken", jwt);
      setLoginStatus("success");
    } catch (err) {
      console.error("Login error:", err);
      setLoginStatus("error");
      setLoginError(err?.message || "Đăng nhập thất bại");
    }
  };

  // signup
  const handleSignup = async (e) => {
    e.preventDefault();
    setSignupStatus("loading");
    setSignupError("");
    setLoginStatus("idle");
    setLoginError("");

    try {
      const res = await fetchWithTimeout(SIGNUP_URL, {
        timeout: 9000,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username,
          password,
        }),
      });

      const text = await res.text().catch(() => "");

      if (!res.ok) {
        const msg = text || `Signup failed (HTTP ${res.status})`;
        throw new Error(msg);
      }

      setSignupStatus("success");
      setAuthMode("login");
      setLoginStatus("idle");
    } catch (err) {
      console.error("Signup error:", err);
      setSignupStatus("error");
      setSignupError(err?.message || "Đăng ký thất bại");
    }
  };

  // Poll sensor khi có token
  useEffect(() => {
    if (!token) {
      if (pollingRef.current) clearInterval(pollingRef.current);
      return;
    }

    let cancelled = false;

    const getSensor = async () => {
      try {
        const data = await fetchSensor();
        if (!cancelled) {
          setSensor(data);
          setSensorStatus("ok");
          const now = new Date();
          setLastUpdated(now);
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
  }, [token]);

  // Khi có sensor -> prefill form ghi CSV
  useEffect(() => {
    if (!sensor) return;
    const base = lastUpdated || new Date();
    setLogTime(toLocalDateTimeInput(base));
    setLogTemp(sensor.temperature ?? "");
    setLogPressure(sensor.pressure ?? "");
    setLogHumidity(sensor.humidity ?? "");
    setLogLightLux(sensor.lux ?? "");
    setLogRain("0");
  }, [sensor, lastUpdated]);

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
      if (e.message === "UNAUTH") {
        setForecastStatus("idle");
        return;
      }
      console.error("Forecast fetch error:", e);
      setForecastStatus("error");
    }
  };

  // Xuất PDF
  const handleExportPdf = () => {
    if (!sensor) return;

    const doc = new jsPDF();

    const now = lastUpdated || new Date();
    const dateStr = new Intl.DateTimeFormat("vi-VN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
    const timeStr = new Intl.DateTimeFormat("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(now);

    let y = 20;

    doc.setFont("Helvetica", "bold");
    doc.setFontSize(18);
    doc.text(
      stripVietnamese("BÁO CÁO THỜI TIẾT HIỆN TẠI"),
      105,
      y,
      { align: "center" }
    );

    y += 12;
    doc.setFontSize(12);
    doc.setFont("Helvetica", "normal");
    doc.text(stripVietnamese(`Địa điểm: Hà Nội`), 14, y);
    y += 8;
    doc.text(
      stripVietnamese(`Thời gian đo: ${timeStr} ngày ${dateStr}`),
      14,
      y
    );

    y += 12;
    doc.setFont("Helvetica", "bold");
    doc.text(stripVietnamese("Thông tin cảm biến:"), 14, y);

    y += 8;
    doc.setFont("Helvetica", "normal");
    doc.text(
      stripVietnamese(`- Nhiệt độ: ${fmt(sensor.temperature)} °C`),
      14,
      y
    );
    y += 7;
    doc.text(
      stripVietnamese(`- Độ ẩm: ${fmt(sensor.humidity)} %`),
      14,
      y
    );
    y += 7;
    doc.text(
      stripVietnamese(`- Áp suất: ${fmt(sensor.pressure)}`),
      14,
      y
    );
    y += 7;
    doc.text(
      stripVietnamese(`- Ánh sáng: ${fmt(sensor.lux)} lx`),
      14,
      y
    );
    y += 7;
    doc.text(
      stripVietnamese(`- Chất lượng không khí: ${fmt(sensor.air_quality)}`),
      14,
      y
    );

    y += 15;
    doc.setFontSize(11);
    doc.setTextColor(120);
    doc.text(
      stripVietnamese(
        "Báo cáo được tạo tự động từ hệ thống IoT Weather Dashboard."
      ),
      14,
      y
    );

    const fileName = `bao_cao_thoi_tiet_HaNoi_${now
      .toISOString()
      .replace(/[:T]/g, "-")
      .slice(0, 19)}.pdf`;

    doc.save(fileName);
  };

  // Gửi dữ liệu để ghi hn.csv
  const handleLogWeather = async (e) => {
    e.preventDefault();
    setLogStatus("loading");
    setLogError("");

    try {
      const payload = {
        time: logTime,
        temperature: Number(logTemp),
        rain: Number(logRain),
        weatherLabel: logWeatherLabel,
        surfacePressure: Number(logPressure),
        humidity: Number(logHumidity),
        lightLux: Number(logLightLux),
      };

      const res = await fetchWithAuth(LOG_WEATHER_URL, {
        timeout: 9000,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        const msg =
          data?.message || data?.error || `Ghi dữ liệu thất bại (HTTP ${res.status})`;
        throw new Error(msg);
      }

      setLogStatus("success");
    } catch (err) {
      if (err.message === "UNAUTH") {
        setLogStatus("idle");
        return;
      }
      console.error("Log weather error:", err);
      setLogStatus("error");
      setLogError(err?.message || "Ghi dữ liệu thất bại");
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

        {/* Auth */}
        {!token && (
          <section className="card">
            <div className="card-head">
              <div className="card-title">
                {authMode === "login" ? "Đăng nhập" : "Đăng ký tài khoản"}
              </div>
            </div>

            {authMode === "login" ? (
              <form className="form log-form" onSubmit={handleLogin}>
                <div className="field">
                  <label htmlFor="username">Username</label>
                  <input
                    id="username"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Nhập username"
                  />
                </div>
                <div className="field">
                  <label htmlFor="password">Password</label>
                  <input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Nhập mật khẩu"
                  />
                </div>

                <button
                  className="btn"
                  type="submit"
                  disabled={loginStatus === "loading"}
                >
                  {loginStatus === "loading" ? "Đang đăng nhập…" : "Đăng nhập"}
                </button>

                {loginStatus === "error" && (
                  <div className="login-status error">
                    <span>{loginError}</span>
                  </div>
                )}

                <div className="auth-switch">
                  <span>Chưa có tài khoản?</span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      setAuthMode("signup");
                      setLoginStatus("idle");
                      setLoginError("");
                    }}
                  >
                    Đăng ký
                  </button>
                </div>
              </form>
            ) : (
              <form className="form log-form" onSubmit={handleSignup}>
                <div className="field">
                  <label htmlFor="signup-username">Username</label>
                  <input
                    id="signup-username"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Nhập username"
                  />
                </div>
                <div className="field">
                  <label htmlFor="signup-password">Password</label>
                  <input
                    id="signup-password"
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Nhập mật khẩu"
                  />
                </div>

                <button
                  className="btn"
                  type="submit"
                  disabled={signupStatus === "loading"}
                >
                  {signupStatus === "loading" ? "Đang đăng ký…" : "Đăng ký"}
                </button>

                {signupStatus === "error" && (
                  <div className="login-status error">
                    <span>{signupError}</span>
                  </div>
                )}
                {signupStatus === "success" && (
                  <div className="login-status success">
                    <span>Đăng ký thành công, hãy đăng nhập.</span>
                  </div>
                )}

                <div className="auth-switch">
                  <span>Đã có tài khoản?</span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      setAuthMode("login");
                      setSignupStatus("idle");
                      setSignupError("");
                    }}
                  >
                    Đăng nhập
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        {/* Dashboard */}
        {token && (
          <>
            <section className="card">
              <div className="card-head">
                <div className="card-title">
                  Hệ thống theo dõi/dự báo thời tiết
                </div>
                <button className="btn ghost" type="button" onClick={logout}>
                  Đăng xuất
                </button>
              </div>
            </section>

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
                  Không thể lấy dữ liệu cảm biến. Kiểm tra kết nối / CORS / token.
                </div>
              )}

              {sensorStatus === "ok" && sensor && (
                <>
                  <div className="kv">
                    <Row k="🌡️ Nhiệt độ" v={fmt(sensor.temperature) + " °C"} />
                    <Row k="💧 Độ ẩm" v={fmt(sensor.humidity) + " %"} />
                    <Row k="🧭 Áp suất" v={fmt(sensor.pressure)} />
                    <Row k="💡 Ánh sáng" v={fmt(sensor.lux) + " lx"} />
                    <Row k="🌬️ Chất lượng không khí" v={fmt(sensor.air_quality)} />
                  </div>

                  <button
                    className="btn mt"
                    type="button"
                    onClick={handleExportPdf}
                    disabled={!sensor}
                  >
                    Xuất báo cáo PDF
                  </button>
                </>
              )}
            </section>

            {/* GHI CSV */}
            <section className="card">
              <div className="card-head">
                <div className="card-title">Ghi dữ liệu thời tiết vào hn.csv</div>
              </div>

              <form className="form log-form" onSubmit={handleLogWeather}>
                <div className="field">
                  <label>Thời gian (time)</label>
                  <input
                    type="datetime-local"
                    value={logTime}
                    onChange={(e) => setLogTime(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label>Nhiệt độ (°C)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={logTemp}
                    onChange={(e) => setLogTemp(e.target.value)}
                    placeholder="temperature_2m (°C)"
                  />
                </div>

                <div className="field">
                  <label>Lượng mưa (mm)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={logRain}
                    onChange={(e) => setLogRain(e.target.value)}
                    placeholder="rain (mm)"
                  />
                </div>

                <div className="field">
                  <label>Thời tiết hiện tại</label>
                  <select
                    value={logWeatherLabel}
                    onChange={(e) => setLogWeatherLabel(e.target.value)}
                  >
                    <option value="nang">Nắng</option>
                    <option value="mua">Mưa</option>
                    <option value="am_u">Âm u</option>
                  </select>
                </div>

                <div className="field">
                  <label>Áp suất mặt đất (hPa)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={logPressure}
                    onChange={(e) => setLogPressure(e.target.value)}
                    placeholder="surface_pressure (hPa)"
                  />
                </div>

                <div className="field">
                  <label>Độ ẩm (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={logHumidity}
                    onChange={(e) => setLogHumidity(e.target.value)}
                    placeholder="relative_humidity_2m (%)"
                  />
                </div>

                <div className="field">
                  <label>Ánh sáng (lux)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={logLightLux}
                    onChange={(e) => setLogLightLux(e.target.value)}
                    placeholder="lux từ sensor"
                  />
                </div>

                <button
                  className="btn"
                  type="submit"
                  disabled={logStatus === "loading"}
                >
                  {logStatus === "loading"
                    ? "Đang ghi vào hn.csv…"
                    : "Lưu vào hn.csv"}
                </button>

                {logStatus === "error" && (
                  <div className="login-status error">
                    <span>{logError}</span>
                  </div>
                )}
                {logStatus === "success" && (
                  <div className="login-status success">
                    <span>Đã ghi 1 dòng vào hn.csv.</span>
                  </div>
                )}
              </form>
            </section>

            {/* FORECAST */}
            <section className="card">
              <div className="card-head">
                <div className="card-title">Dự báo thời tiết (D+1)</div>
              </div>

              <button
                className="btn"
                onClick={handleForecast}
                disabled={forecastStatus === "loading"}
              >
                {forecastStatus === "loading"
                  ? "Đang lấy dự báo…"
                  : "Dự báo thời tiết ngày mai"}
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
                  <Row
                    k="🌡️ Nhiệt độ TB (07–17h)"
                    v={fmt(forecast.temp_mean_day_d1_c) + " °C"}
                  />

                  <Divider label="Xác suất (calibrated)" />
                  <Row k="Âm u" v={pct(forecast?.probabilities?.am_u)} />
                  <Row k="Mưa" v={pct(forecast?.probabilities?.mua)} />
                  <Row k="Nắng" v={pct(forecast?.probabilities?.nang)} />
                </div>
              )}
            </section>
          </>
        )}

        <footer className="footer">Designed by DuonghaoNika</footer>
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
    return new Intl.NumberFormat("vi-VN", {
      style: "percent",
      maximumFractionDigits: 1,
    }).format(num);
  return "--";
}
function fmt(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "--";
  try {
    return new Intl.NumberFormat("vi-VN", {
      maximumFractionDigits: 2,
    }).format(Number(n));
  } catch {
    return String(n);
  }
}

// mapping + hàm labelVi
function labelVi(f) {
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

      .form { display: flex; flex-direction: column; gap: 10px; margin-top: 4px; }
      .field { display: flex; flex-direction: column; gap: 4px; }
      .field label { font-size: 13px; color: var(--muted); }
      .field input,
      .field select {
        padding: 8px 10px;
        border-radius: 10px;
        border: 1px solid var(--border);
        font-size: 14px;
        outline: none;
        background: #fff;
      }
      .log-form .field input,
      .log-form .field select {
        color: var(--muted); /* hoặc đặt thẳng #64748b nếu bạn muốn */
      }
      .field input:focus,
      .field select:focus {
        border-color: var(--primary);
        box-shadow: 0 0 0 1px rgba(79,70,229,.25);
      }
      .login-status { margin-top: 8px; font-size: 13px; }
      .login-status.error { color: var(--error); }
      .login-status.success { color: #16a34a; }

      .token-label { font-size: 12px; color: var(--muted); margin-bottom: 4px; }
      .token-box {
        white-space: pre-wrap;
        word-break: break-all;
        font-size: 12px;
        padding: 8px;
        border-radius: 8px;
        background: #0f172a;
        color: #e5e7eb;
      }

      .auth-switch {
        margin-top: 10px;
        font-size: 13px;
        color: var(--muted);
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .link-btn {
        background: none;
        border: none;
        padding: 0;
        margin: 0;
        font-size: 13px;
        color: var(--primary);
        cursor: pointer;
      }
      .link-btn:hover {
        text-decoration: underline;
      }
      .small-note {
        font-size: 11px;
        color: var(--muted);
        margin-top: 4px;
      }
    `}</style>
  );
}
