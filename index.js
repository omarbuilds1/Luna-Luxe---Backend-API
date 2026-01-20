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
const roblox = require("./roblox");

app.post("/create-token", async (req, res) => {
  const {
    robloxUserId,
    robloxUsername,
    productId,
    apiSecret
  } = req.body;

  const discordId = String(req.body.discordId);
  const safeDiscordId = String(discordId).trim();

  if (!/^\d{17,20}$/.test(discordId)) {
    return res.status(400).json({
      error: "Invalid Discord ID format"
    });
  }

  if (!/^\d{17,20}$/.test(safeDiscordId)) {
    return res.status(400).json({ error: "Invalid Discord ID format" });
  }

  // 🔐 Roblox-safe auth
  if (apiSecret !== process.env.API_SECRET) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  // ✅ Validate required fields
  if (!robloxUserId || !robloxUsername || !productId || !safeDiscordId) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  console.log("CREATE TOKEN DISCORD ID:", discordId, typeof discordId);

  // 1️⃣ Prevent duplicate tokens (per user + product)
  db.get(
    `
    SELECT * FROM tokens
    WHERE discordId = ? AND productId = ? AND redeemed = 0
    `,
    [safeDiscordId, productId],
    (err, existing) => {
      if (err) {
        console.error(err);
        return res.status(500).json({ error: "Database error" });
      }

      if (existing) {
        if (process.env.DEV_MODE === "true") {
          console.warn(
            `[DEV_MODE] Removing existing token for discordId=${safeDiscordId}, productId=${productId}`
          );

          db.run(
            `DELETE FROM tokens WHERE discordId = ? AND productId = ?`,
            [safeDiscordId, productId],
            (delErr) => {
              if (delErr) {
                console.error(delErr);
                return res.status(500).json({ error: "Failed to reset token" });
              }

              createToken(); // 👈 continue normally
            }
          );

          return;
        }

        return res.status(409).json({
          error: "You already have an active token for this product",
        });
      }

      // 2️⃣ Create token
      const crypto = require("crypto");
      const token = crypto.randomBytes(32).toString("hex");
      const id = crypto.randomUUID();
      const now = Date.now();
      const expiresAt = now + 7 * 24 * 60 * 60 * 1000;

      const receiptNumber = `LL-${new Date().getFullYear()}-${Math.floor(
        100000 + Math.random() * 900000
      )}`;

      db.run(
        `
        INSERT INTO tokens (
          id,
          token,
          userId,
          discordId,
          productId,
          receiptNumber,
          createdAt,
          expiresAt
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          id,
          token,
          robloxUserId,
          safeDiscordId,
          productId,
          receiptNumber,
          now,
          expiresAt,
        ],
        (insertErr) => {
          if (insertErr) {
            console.error(insertErr);
            return res.status(500).json({ error: "Failed to create token" });
          }

          res.json({
            success: true,
            token,
            receiptNumber,
            productId,
            robloxUserId,
            robloxUsername,
            expiresAt,
          });
        }
      );
    }
  );
});

/**
 * Redeem token (Discord bot)
 */
app.post("/redeem-token", botAuth, (req, res) => {
  const token = req.body.token;
  const discordId = String(req.headers["x-discord-id"]).trim();

  // 🔍 DEBUG (temporarily)
  console.log("REDEEM DEBUG:", {
    body: req.body,
    token,
    discordId,
    headers: req.headers
  });

  if (!token || !discordId) {
    return res.status(400).json({
      error: "Missing token or discordId",
    });
  }

  db.get(
    `SELECT * FROM tokens WHERE token = ?`,
    [token],
    (err, row) => {
      console.log("DISCORD ID CHECK:", {
        tokenDiscordId: row.discordId,
        tokenDiscordIdType: typeof row.discordId,
        headerDiscordId: discordId,
        headerDiscordIdType: typeof discordId,
        equal: row.discordId === discordId
      });

      if (err || !row) {
        return res.status(400).json({ error: "Invalid token" });
      }

      if (String(row.discordId).trim() !== String(discordId).trim()) {
        return res.status(403).json({
          error: "This token is not linked to your Discord account",
        });
      }

      if (row.redeemed) {
        return res.status(400).json({ error: "Token already redeemed" });
      }

      if (Date.now() > row.expiresAt) {
        return res.status(400).json({ error: "Token expired" });
      }

      const redeemedAt = Date.now();

      db.run(
        `
        UPDATE tokens
        SET redeemed = 1, redeemedAt = ?
        WHERE token = ?
        `,
        [redeemedAt, token],
        () => {
          db.run(
            `
            INSERT INTO receipts (
              id, receiptNumber, discordId, userId,
              productId, token, redeemedAt
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            `,
            [
              crypto.randomUUID(),
              row.receiptNumber,
              discordId,
              row.userId,
              row.productId,
              token,
              redeemedAt,
            ]
          );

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
