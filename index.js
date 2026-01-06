const express = require("express");
const crypto = require("crypto");
const rateLimit = require("express-rate-limit");

const auth = require("./auth");
const db = require("./database");

const app = express();
app.use(express.json());

app.set("trust proxy", 1);

/**
 * Rate limiter (global)
 */
const limiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30, // 30 requests per IP per minute
  standardHeaders: true,
  legacyHeaders: false,
});

app.use(limiter);

function botAuth(req, res, next) {
  const secret = req.headers["x-bot-secret"];
  if (secret !== process.env.DISCORD_BOT_SECRET) {
    return res.status(401).json({ error: "Unauthorized bot" });
  }
  next();
}

/**
 * Create token (Roblox)
 */
app.post("/create-token", auth, (req, res) => {
  const { userId, productId } = req.body;

  if (!userId || !productId) {
    return res.status(400).json({ error: "Missing data" });
  }

  const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7 days
  const token = crypto.randomBytes(32).toString("hex");
  const id = crypto.randomUUID();
  const now = Date.now();

  db.run(
    `
    INSERT INTO tokens (id, token, userId, productId, createdAt, expiresAt)
    VALUES (?, ?, ?, ?, ?, ?)
    `,
    [id, token, userId, productId, now, expiresAt],
    (err) => {
      if (err) {
        console.error("DB error:", err);
        return res.status(500).json({ error: "Database error" });
      }

      res.json({ token });
    }
  );
});

/**
 * Redeem token (Discord bot)
 */
app.post("/redeem-token", botAuth, async (req, res) => {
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

      if (Date.now() > row.expiresAt) {
        return res.status(400).json({ error: "Token expired" });
      }

      db.run(
        `
        UPDATE tokens
        SET redeemed = 1, redeemedAt = ?
        WHERE token = ?
        `,
        [Date.now(), token],
        () => {
          res.json({
            success: true,
            userId: row.userId,
            productId: row.productId,
          });
        }
      );
    }
  );
});

/**
 * Health check
 */
app.get("/", (req, res) => {
  res.json({ status: "Luna Luxe API online" });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`API running on port ${PORT}`);
});
