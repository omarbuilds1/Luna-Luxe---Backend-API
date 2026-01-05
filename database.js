const Database = require("better-sqlite3");
const path = require("path");

// Absolute path so Render + local both behave
const dbPath = path.join(__dirname, "luna_luxe.db");

const db = new Database(dbPath);

// Create table
db.prepare(`
  CREATE TABLE IF NOT EXISTS tokens (
    id TEXT PRIMARY KEY,
    token TEXT UNIQUE,
    userId TEXT,
    productId TEXT,
    redeemed INTEGER DEFAULT 0,
    createdAt INTEGER,
    redeemedAt INTEGER
  )
`).run();

console.log("✅ SQLite database ready:", dbPath);

module.exports = db;
