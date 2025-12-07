const express = require('express');
const axios = require('axios');
const { spawn } = require('child_process');
const morgan = require('morgan');
const cors = require('cors');
require('dotenv').config();
const User = require('./db/UserModel');
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const authJwt = require("./authJwt");
const fs = require("fs");                    // 🔴 NEW

// Kết nối database
mongoose.connect('mongodb+srv://hao510duong_db_user:RKXog3Ejlf7oVVvk@cluster0.a2qrjea.mongodb.net/iot?appName=Cluster0');

const app = express();
const PORT = process.env.PORT || 3000;

const PYTHON = String.raw`D:\\Study\\Năm 4\\Kỳ 1\\IoT\\BTL\\venv\\Scripts\\python.exe`;
const SCRIPT = String.raw`D:\\Study\\Năm 4\\Kỳ 1\\IoT\\BTL\\guess.py`;
const HN_CSV_PATH = String.raw`D:\\Study\\Năm 4\\Kỳ 1\\IoT\\BTL\\hn.csv`; // 🔴 NEW

// ----- Logging -----
app.use(morgan('dev'));

// ----- CORS cho frontend React -----
app.use(cors({
  origin: [
    'http://localhost:5173',
    'http://localhost:3000',
    'https://iot.haonika.id.vn',
    'https://react-iot.haonika.id.vn'
  ],
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: false,
}));

app.use(express.json());
app.use(authJwt);

app.get('/', (req, res) => {
  res.send('Hello Express!');
});

app.post("/signup", async (req, res) => {
  const { username, password } = req.body;
  const hashedPassword = await bcrypt.hash(password, 10);
  const newUser = new User({ username, password: hashedPassword, role: 'user' });
  await newUser.save();
  res.send("User signed up successfully.");
});

app.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body;

    const user = await User.findOne({ username });
    if (!user) {
      return res.status(401).json({ message: "Email hoặc mật khẩu không đúng" });
    }

    const isMatch = await bcrypt.compare(password, user.password); 
    if (!isMatch) {
      return res.status(401).json({ message: "Email hoặc mật khẩu không đúng" });
    }

    const payload = {
      id: user._id,
      email: user.email,
      role: user.role,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET || "supernikaaaa", {
      expiresIn: "3h",
    });

    return res.json({
      accessToken: token,
      tokenType: "Bearer",
      expiresIn: 10800,
      user: {
        id: user._id,
        username: user.username,
        role: user.role,
      },
    });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({ message: "Internal server error" });
  }
});

app.get('/sensor', async (req, res) => {
  try {
    const { data } = await axios.get('https://sensor.haonika.id.vn/sensor', { timeout: 8000 });
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: 'Upstream sensor error', detail: String(e) });
  }
});

app.get('/guess', async (req, res) => {
  const env = {
    ...process.env,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
  };

  const args = ['-X', 'utf8', SCRIPT];

  const child = spawn(PYTHON, args, {
    cwd: String.raw`D:\\Study\\Năm 4\\Kỳ 1\\IoT\\BTL`,
    windowsHide: true,
    env,
  });

  let out = '';
  let err = '';

  child.stdout.on('data', d => { out += d.toString(); });
  child.stderr.on('data', d => { err += d.toString(); });

  const killer = setTimeout(() => child.kill('SIGKILL'), 90_000);

  child.on('close', code => {
    clearTimeout(killer);
    if (code === 0) {
      res.type('text/plain').send(out || 'Done.');
    } else {
      res.status(500).json({
        error: 'Python script failed',
        code,
        stderr: err,
        stdout: out,
      });
    }
  });

  child.on('error', e => {
    clearTimeout(killer);
    res.status(500).json({ error: 'Cannot start python', detail: String(e) });
  });
});

// 🔴 NEW: Ghi 1 dòng dữ liệu vào hn.csv
app.post("/weather-log", (req, res) => {
  try {
    const {
      time,
      temperature,
      rain,
      weatherLabel,
      surfacePressure,
      humidity,
      lightLux,
    } = req.body || {};

    if (
      !time ||
      temperature === undefined ||
      rain === undefined ||
      !weatherLabel ||
      surfacePressure === undefined ||
      humidity === undefined ||
      lightLux === undefined
    ) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    const t = Number(temperature);
    const r = Number(rain);
    const p = Number(surfacePressure);
    const h = Number(humidity);
    const lx = Number(lightLux);

    if ([t, r, p, h, lx].some((v) => Number.isNaN(v))) {
      return res.status(400).json({ message: "Invalid number value" });
    }

    // map Nắng / Mưa / Âm u -> WMO code
    const label = String(weatherLabel).toLowerCase();
    const map = {
      "nang": 0,
      "nắng": 0,
      "mua": 61,
      "mưa": 61,
      "am_u": 3,
      "âm u": 3,
      "cloudy": 3,
    };
    const wmo = map[label] ?? 0;

    // chuyển lux -> W/m² bằng cách /93
    const shortwave = Number((lx / 93).toFixed(2));

    const line = `\n${time},${t},${r},${wmo},${p},${h},${shortwave},${shortwave}`;

    fs.appendFile(HN_CSV_PATH, line, "utf8", (err) => {
      if (err) {
        console.error("Append CSV error:", err);
        return res.status(500).json({
          message: "Cannot write to hn.csv",
          error: String(err),
        });
      }
      return res.json({ message: "Logged to hn.csv", line });
    });
  } catch (e) {
    console.error("weather-log error:", e);
    res.status(500).json({ message: "Internal server error", error: String(e) });
  }
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
