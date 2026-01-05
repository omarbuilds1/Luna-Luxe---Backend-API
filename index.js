const express = require("express");
const crypto = require("crypto");
const auth = require("./auth");
const db = require("./database");

const app = express();
app.use(express.json());

function generateToken() {
  return crypto.randomBytes(32).toString("hex");
}

// Roblox creates token
app.post("/create-token", auth, (req, res) => {
  const { userId, productId } = req.body;

  if (!userId || !productId) {
    return res.status(400).json({ error: "Missing data" });
  }

  const token = generateToken();
  const id = crypto.randomUUID();
  const now = Date.now();

  db.run(
    `INSERT INTO tokens (id, token, userId, productId, createdAt)
     VALUES (?, ?, ?, ?, ?)`,
    [id, token, userId, productId, now],
    (err) => {
      if (err) {
        console.error(err);
        return res.status(500).json({ error: "DB error" });
      }

      res.json({ token });
    }
  );
});

// Discord redeems token
app.post("/redeem-token", (req, res) => {
  const { token } = req.body;

  if (!token) {
    return res.status(400).json({ error: "Missing token" });
  }

  db.get(
    `SELECT * FROM tokens WHERE token = ?`,
    [token],
    (err, row) => {
      if (err || !row) {
        return res.status(400).json({ error: "Invalid token" });
      }

      if (row.redeemed) {
        return res.status(400).json({ error: "Token already used" });
      }

      db.run(
        `UPDATE tokens SET redeemed = 1, redeemedAt = ? WHERE token = ?`,
        [Date.now(), token]
      );

      res.json({
        success: true,
        userId: row.userId,
        productId: row.productId,
      });
    }
  );
});

// Health check
app.get("/", (req, res) => {
  res.json({ status: "Luna Luxe API online" });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`API running on port ${PORT}`);
});
