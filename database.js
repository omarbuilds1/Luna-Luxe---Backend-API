const sqlite3 = require("sqlite3").verbose();
const path = require("path");

const db = new sqlite3.Database(
  path.join(__dirname, "tokens.db"),
  (err) => {
    if (err) {
      console.error("❌ Failed to connect to DB:", err);
    } else {
      console.log("✅ SQLite database connected");
    }
  }
);

// Create tokens table
db.run(`
  CREATE TABLE IF NOT EXISTS tokens (
    id TEXT PRIMARY KEY,
    token TEXT UNIQUE,
    userId TEXT,
    productId TEXT,
    redeemed INTEGER DEFAULT 0,
    createdAt INTEGER,
    redeemedAt INTEGER
  )
`);

module.exports = db;
