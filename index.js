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
const { sendDM } = require("./discord");

app.post("/create-token", auth, async (req, res) => {
  const { robloxUserId, robloxUsername, productId, discordId } = req.body;

  if (!robloxUserId || !robloxUsername || !productId || !discordId) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  // ✅ Roblox user validation
  if (!(await roblox.userExists(robloxUserId))) {
    return res.status(400).json({ error: "Invalid Roblox user" });
  }

  // ✅ Gamepass validation
  if (!(await roblox.gamepassExists(productId))) {
    return res.status(400).json({ error: "Invalid gamepass ID" });
  }

  // ✅ Ownership validation
  if (!(await roblox.userOwnsGamepass(robloxUserId, productId))) {
    return res.status(403).json({ error: "User does not own this gamepass" });
  }

  // ❌ Duplicate prevention
  db.get(
    `SELECT * FROM tokens WHERE discordId = ? AND productId = ? AND redeemed = 0`,
    [discordId, productId],
    async (err, existing) => {
      if (err) return res.status(500).json({ error: "DB error" });
      if (existing)
        return res
          .status(409)
          .json({ error: "Active token already exists" });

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
          id, token, userId, discordId, productId,
          receiptNumber, createdAt, expiresAt
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          id,
          token,
          robloxUserId,
          discordId,
          productId,
          receiptNumber,
          now,
          expiresAt,
        ],
        async () => {
          const message = `
🧾 **Luna Luxe Purchase Token**
👤 Roblox: ${robloxUsername} (${robloxUserId})
🎮 Product ID: ${productId}
🔑 Token: \`${token}\`
⏰ Expires: <t:${Math.floor(expiresAt / 1000)}:R>
📜 Receipt: ${receiptNumber}
          `;

          // 📩 DM buyer
          await sendDM(discordId, message);

          // 📩 DM owner(s)
          for (const ownerId of process.env.OWNER_IDS.split(",")) {
            await sendDM(ownerId, `📢 TOKEN CREATED\n${message}`);
          }

          // 📱 Return token to Roblox
          res.json({
            success: true,
            token,
            receiptNumber,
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
  const { token, discordId } = req.body;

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
