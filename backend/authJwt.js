// authJwt.js
const jwt = require("jsonwebtoken");

function authJwt(req, res, next) {
  // Bỏ qua cho login, signup và preflight OPTIONS
  if (
    req.method === "OPTIONS" || 
    req.path === "/login" || 
    req.path === "/signup" || 
    req.path === "/guess"
  ) {
    return next();
  }

  const authHeader = req.headers["authorization"];

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Thiếu hoặc sai header Authorization" });
  }

  const token = authHeader.split(" ")[1];

  jwt.verify(token, process.env.JWT_SECRET || "supernikaaaa", (err, decoded) => {
    if (err) {
      console.error("JWT verify error:", err);
      return res.status(401).json({ message: "Token không hợp lệ hoặc đã hết hạn" });
    }

    // Gắn thông tin user (payload) vào req để dùng ở các route sau
    req.user = decoded;
    next();
  });
}

module.exports = authJwt;
