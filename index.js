// =======================
// Imports
// =======================

const express = require("express");
const crypto = require("crypto");
const auth = require("./auth");
const db = require("./database"); // ✅ USE THE DB MODULE

const app = express();
app.use(express.json());

// =======================
// Helpers
// =======================

function generateToken() {
  return crypto.randomBytes(32).toString("hex"); // 64 chars
}

// =======================
// Routes
// =======================

/**
 * Roblox calls this when a purchase happens
 */
app.post("/create-token", auth, (req, res) => {
  const { userId, productId } = req.body;

  if (!userId || !productId) {
    return res.status(400).json({ error: "Missing data" });
  }

  const token = generateToken();
  const id = crypto.randomUUID();
  const now = Date.now();

  try {
    db.prepare(`
      INSERT INTO tokens (id, token, userId, productId, createdAt)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, token, userId, productId, now);

    res.json({ token });
  } catch (err) {
    console.error("❌ DB insert failed:", err);
    res.status(500).json({ error: "Database error" });
  }
});

/**
 * Discord bot calls this to redeem
 */
app.post("/redeem-token", (req, res) => {
  const { token } = req.body;

  if (!token) {
    return res.status(400).json({ error: "Missing token" });
  }

  const row = db
    .prepare(`SELECT * FROM tokens WHERE token = ?`)
    .get(token);

  if (!row) {
    return res.status(400).json({ error: "Invalid token" });
  }

  if (row.redeemed) {
    return res.status(400).json({ error: "Token already used" });
  }

  db.prepare(`
    UPDATE tokens
    SET redeemed = 1, redeemedAt = ?
    WHERE token = ?
  `).run(Date.now(), token);

  res.json({
    success: true,
    userId: row.userId,
    productId: row.productId,
  });
});

// =======================
// Health Check
// =======================

app.get("/", (req, res) => {
  res.json({ status: "Luna Luxe API online" });
});

// =======================
// Start Server
// =======================

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`🚀 API running on port ${PORT}`);
});
