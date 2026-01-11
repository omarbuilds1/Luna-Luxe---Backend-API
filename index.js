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

app.get("/receipt/:receiptNumber", botAuth, (req, res) => {
  const { receiptNumber } = req.params;

  db.get(
    `SELECT * FROM receipts WHERE receiptNumber = ?`,
    [receiptNumber],
    (err, row) => {
      if (err || !row) {
        return res.status(404).json({ error: "Receipt not found" });
      }

      res.json({
        receiptNumber: row.receiptNumber,
        discordId: row.discordId,
        userId: row.userId,
        productId: row.productId,
        redeemedAt: row.redeemedAt,
      });
    }
  );
});

/**
 * Create token (Roblox)
 */
app.post("/create-token", auth, (req, res) => {
  const { userId, productId, discordId } = req.body;

  if (!userId || !productId || !discordId) {
    return res.status(400).json({ error: "Missing data" });
  }

  const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7 days
  const token = crypto.randomBytes(32).toString("hex");
  const id = crypto.randomUUID();
  const now = Date.now();

  const year = new Date().getFullYear();
  const receiptNumber = `LL-${year}-${Math.floor(100000 + Math.random() * 900000)}`;

  db.run(
    `
  INSERT INTO tokens (
    id,
    token,
    userId,
    productId,
    receiptNumber,
    discordId,
    createdAt,
    expiresAt
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `,
    [
      id,
      token,
      userId,
      productId,
      receiptNumber,
      discordId,
      now,
      expiresAt,
    ],
    (err) => {
      if (err) {
        console.error("DB error:", err);
        return res.status(500).json({ error: "Database error" });
      }

      res.json({
        token,
        receiptNumber, // 👈 return this to the bot
      });
    }
  );
});

/**
 * Redeem token (Discord bot)
 */
app.post("/redeem-token", botAuth, (req, res) => {
  const { token } = req.body;
  const discordId = req.headers["x-discord-id"];

  if (!token || !discordId) {
    return res.status(400).json({ error: "Missing token or discordId" });
  }

  db.get(
    `SELECT * FROM tokens WHERE token = ?`,
    [token],
    (err, row) => {
      if (err || !row) {
        return res.status(400).json({ error: "Invalid token" });
      }

      if (row.discordId !== discordId) {
        return res.status(403).json({
          error: "This token is linked to another Discord account"
        });
      }

      if (row.redeemed) {
        return res.status(400).json({ error: "Token already used" });
      }

      if (Date.now() > row.expiresAt) {
        return res.status(400).json({ error: "Token expired" });
      }

      const redeemedAt = Date.now();
      const receiptId = crypto.randomUUID();

      db.run(
        `
        UPDATE tokens
        SET redeemed = 1, redeemedAt = ?
        WHERE token = ?
        `,
        [redeemedAt, token],
        (updateErr) => {
          if (updateErr) {
            console.error(updateErr);
            return res.status(500).json({ error: "Failed to redeem token" });
          }

          db.run(
            `
            INSERT INTO receipts (
              id,
              receiptNumber,
              discordId,
              userId,
              productId,
              token,
              redeemedAt
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            `,
            [
              receiptId,
              row.receiptNumber, // 👈 USE EXISTING
              discordId,
              row.userId,
              row.productId,
              token,
              redeemedAt,
            ],
            (insertErr) => {
              if (insertErr) {
                console.error(insertErr);
                return res.status(500).json({ error: "Failed to create receipt" });
              }

              res.json({
                success: true,
                userId: row.userId,
                productId: row.productId,
                receiptNumber: row.receiptNumber,
                redeemedAt,
              });
            }
          );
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
