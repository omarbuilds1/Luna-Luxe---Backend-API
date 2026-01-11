const sqlite3 = require("sqlite3").verbose();
const path = require("path");

const dbPath = path.join(__dirname, "tokens.db");

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error("❌ Failed to connect to DB:", err);
  } else {
    console.log("✅ SQLite connected at", dbPath);
  }
});

db.run(`
  CREATE TABLE IF NOT EXISTS tokens (
    id TEXT PRIMARY KEY,
    token TEXT UNIQUE,
    userId TEXT,
    discordId TEXT,
    productId TEXT,
    receiptNumber TEXT UNIQUE,
    redeemed INTEGER DEFAULT 0,
    createdAt INTEGER,
    redeemedAt INTEGER,
    expiresAt INTEGER
  )
`);

db.run(`
  ALTER TABLE tokens
  ADD COLUMN discordId TEXT
`, (err) => {
  if (err && !err.message.includes("duplicate column")) {
    console.error("Failed to add discordId column:", err);
  }
});


db.run(`
  CREATE TABLE IF NOT EXISTS receipts (
    id TEXT PRIMARY KEY,
    receiptNumber TEXT UNIQUE,
    discordId TEXT,
    userId TEXT,
    productId TEXT,
    token TEXT,
    redeemedAt INTEGER
  )
`);

module.exports = db;
