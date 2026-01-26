const express = require("express");
const crypto = require("crypto");
const rateLimit = require("express-rate-limit");

const auth = require("./auth");
const db = require("./database");

const app = express();
app.use(express.json());
app.set("trust proxy", 1);

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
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

// -->> [ Token Creation - Functionility ] <<--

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

  if (apiSecret !== process.env.API_SECRET) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  if (!robloxUserId || !robloxUsername || !productId || !safeDiscordId) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  console.log("CREATE TOKEN DISCORD ID:", discordId, typeof discordId);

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

              createToken();
            }
          );

          return;
        }

        return res.status(409).json({
          error: "You already have an active token for this product",
        });
      }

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

// -->> [ Token Redemption - Functionility ] <<--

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

// -->> [ Roblox WebAPI - Functionility ] <<--

const fetch = global.fetch;
const cache = new Map();

function getCached(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expires) {
    cache.delete(key);
    return null;
  }
  return entry.data;
}

function setCache(key, data, ttl = 5 * 60 * 1000) {
  cache.set(key, { data, expires: Date.now() + ttl });
}

async function safeFetch(url) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Luna-Luxe-Backend"
    }
  });

  if (!res.ok) {
    throw new Error(`Fetch failed: ${url}`);
  }

  return res;
}

async function fetchGamepasses(games) {
  const passes = [];

  for (const game of games) {
    try {
      const res = await safeFetch(
        `https://games.roblox.com/v1/games/${game.id}/game-passes?limit=100`
      );

      const data = await res.json();

      for (const pass of data.data || []) {
        passes.push({
          universeId: game.id,
          gameName: game.name,
          passId: pass.id,
          name: pass.name,
          price: pass.price ?? null,
          isForSale: pass.isForSale,
        });
      }
    } catch {
      console.warn(`⚠️ Skipped gamepasses for universe ${game.id}`);
    }
  }

  return passes;
}

async function fetchAssets(creatorType, creatorId) {
  const results = [];
  const subcategories = ["ClassicShirts", "ClassicPants"];

  for (const sub of subcategories) {
    try {
      const res = await safeFetch(
        `https://catalog.roblox.com/v1/search/items/details` +
        `?Category=Clothing` +
        `&Subcategory=${sub}` +
        `&CreatorType=${creatorType}` +
        `&CreatorTargetId=${creatorId}` +
        `&Limit=50`
      );

      const data = await res.json();

      for (const item of data.data || []) {
        results.push({
          assetId: item.id,
          name: item.name,
          price: item.price,
          type: sub,
          creatorType,
          creatorId,
          thumbnail: item.thumbnail?.imageUrl ?? null,
        });
      }
    } catch {
      console.warn(`⚠️ Failed asset fetch for ${creatorType}:${creatorId}`);
    }
  }

  return results;
}

app.post("/roblox/user-full-profile", async (req, res) => {
  const { userId } = req.body;

  if (!userId || isNaN(userId)) {
    return res.status(400).json({ error: "Invalid or missing userId" });
  }

  if (req.headers["x-game-secret"] !== process.env.API_SECRET) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const cacheKey = `roblox-full:${userId}`;
  const cached = getCached(cacheKey);
  if (cached) return res.json(cached);

  try {
    const gamesRes = await safeFetch(
      `https://games.roblox.com/v2/users/${userId}/games?accessFilter=Public&limit=50`
    );
    const gamesData = await gamesRes.json();
    const games = gamesData.data || [];

    const userGames = [];
    const groupGames = new Map();

    for (const game of games) {
      if (game.creator?.type === "Group") {
        if (!groupGames.has(game.creator.id)) {
          groupGames.set(game.creator.id, []);
        }
        groupGames.get(game.creator.id).push(game);
      } else {
        userGames.push(game);
      }
    }

    const placeIds = games.map(g => g.rootPlace.id).join(",");
    const thumbnails = {};

    if (placeIds.length > 0) {
      const thumbRes = await safeFetch(
        `https://thumbnails.roblox.com/v1/places/gameicons` +
        `?placeIds=${placeIds}&size=512x512&format=Png&isCircular=false`
      );

      const thumbData = await thumbRes.json();
      for (const t of thumbData.data || []) {
        thumbnails[t.targetId] = t.imageUrl;
      }
    }

    const gamepasses = [
      ...(await fetchGamepasses(userGames)),
      ...(await fetchGamepasses([].concat(...groupGames.values())))
    ];

    const assets = [
      ...(await fetchAssets("User", userId)),
      ...(await Promise.all(
        [...groupGames.keys()].map(id => fetchAssets("Group", id))
      )).flat()
    ];

    const payload = {
      success: true,
      userId,
      games: games.map(game => ({
        universeId: game.id,
        placeId: game.rootPlace.id,
        name: game.name,
        visits: game.visits,
        playing: game.playing,
        creator: game.creator,
        thumbnail: thumbnails[game.rootPlace.id] || null,
      })),
      gamepasses,
      assets,
    };

    setCache(cacheKey, payload);
    res.json(payload);

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch Roblox data" });
  }
});

// -->> [ Uptime - Connectivity ] <<--

app.get("/", (req, res) => {
  res.json({ status: "Luna Luxe API online" });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`API running on port ${PORT}`);
});
