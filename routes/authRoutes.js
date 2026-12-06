const express = require("express");
const crypto = require("crypto");
const router = express.Router();
const pool = require("../config/db");

// In-memory session token store (fast, zero-dependency)
const activeSessions = new Map();

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, key] = stored.split(":");
  const hashBuffer = crypto.scryptSync(password, salt, 64);
  const keyBuffer = Buffer.from(key, "hex");
  return crypto.timingSafeEqual(hashBuffer, keyBuffer);
}

// Seed default demo admin if table is empty
async function ensureDefaultAdmin() {
  const [rows] = await pool.query("SELECT id FROM admins LIMIT 1");
  if (!rows.length) {
    const defaultHash = hashPassword("admin123");
    await pool.query(
      "INSERT INTO admins (name, email, password_hash, role) VALUES (?, ?, ?, ?)",
      ["Ops Admin", "admin@roster.local", defaultHash, "SUPER_ADMIN"],
    );
  }
}

// Middleware to protect admin-only write routes
function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!token || !activeSessions.has(token)) {
    return res
      .status(401)
      .json({ error: "Admin login required to perform this action." });
  }
  req.admin = activeSessions.get(token);
  next();
}

// POST /api/auth/signup
router.post("/signup", async (req, res) => {
  try {
    await ensureDefaultAdmin();
    const { name, email, password } = req.body;

    if (!name || !email || !password || password.length < 6) {
      return res
        .status(400)
        .json({
          error:
            "Name, valid email, and a password (min 6 chars) are required.",
        });
    }

    const cleanEmail = email.trim().toLowerCase();
    const [existing] = await pool.query(
      "SELECT id FROM admins WHERE email = ?",
      [cleanEmail],
    );
    if (existing.length) {
      return res
        .status(409)
        .json({ error: "An admin account with this email already exists." });
    }

    const passwordHash = hashPassword(password);
    const [result] = await pool.query(
      "INSERT INTO admins (name, email, password_hash) VALUES (?, ?, ?)",
      [name.trim(), cleanEmail, passwordHash],
    );

    const admin = {
      id: result.insertId,
      name: name.trim(),
      email: cleanEmail,
      role: "OPS_ADMIN",
    };
    const token = crypto.randomBytes(24).toString("hex");
    activeSessions.set(token, admin);

    res.status(201).json({ token, admin });
  } catch (err) {
    console.error("Signup error:", err);
    res.status(500).json({ error: "Failed to create admin account." });
  }
});

// POST /api/auth/login
router.post("/login", async (req, res) => {
  try {
    await ensureDefaultAdmin();
    const { email, password } = req.body;

    if (!email || !password) {
      return res
        .status(400)
        .json({ error: "Email and password are required." });
    }

    const cleanEmail = email.trim().toLowerCase();
    const [rows] = await pool.query("SELECT * FROM admins WHERE email = ?", [
      cleanEmail,
    ]);
    if (!rows.length || !verifyPassword(password, rows[0].password_hash)) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    const admin = {
      id: rows[0].id,
      name: rows[0].name,
      email: rows[0].email,
      role: rows[0].role,
    };
    const token = crypto.randomBytes(24).toString("hex");
    activeSessions.set(token, admin);

    res.json({ token, admin });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Login failed." });
  }
});

// GET /api/auth/me
router.get("/me", requireAdmin, (req, res) => {
  res.json({ admin: req.admin });
});

// POST /api/auth/logout
router.post("/logout", (req, res) => {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (token) activeSessions.delete(token);
  res.json({ ok: true });
});

module.exports = { router, requireAdmin, activeSessions };