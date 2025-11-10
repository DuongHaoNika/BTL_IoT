const express = require('express');
const axios = require('axios');
const { spawn } = require('child_process');
const morgan = require('morgan');
const cors = require('cors');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

const PYTHON = String.raw`D:\\Study\\Năm 4\\Kỳ 1\\IoT\\BTL\\venv\\Scripts\\python.exe`;
const SCRIPT = String.raw`D:\\Study\\Năm 4\\Kỳ 1\\IoT\\BTL\\guess.py`;

// ----- Logging -----
app.use(morgan('dev'));

// ----- CORS cho frontend React -----
app.use(cors({
  origin: [
    'http://localhost:5173',            // Vite dev
    'http://localhost:3000',            // trường hợp CRA/khác
    'https://iot.haonika.id.vn',
    'https://react-iot.haonika.id.vn'        // nếu có frontend chạy cùng domain
  ],
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: false, // bật true nếu cần gửi cookie/Authorization cross-site
}));

app.use(express.json());

app.get('/', (req, res) => {
  res.send('Hello Express!');
});

app.get('/sensor', async (req, res) => {
  try {
    const { data } = await axios.get('http://172.20.10.2/sensor', { timeout: 8000 });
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
    env, // dùng env ở trên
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

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
