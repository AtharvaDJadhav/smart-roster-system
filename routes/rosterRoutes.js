const express = require("express");
const router = express.Router();
const pool = require("../config/db");
const { generateMonthlyRoster } = require("../services/rosterEngine");
const { GoogleGenAI } = require("@google/genai");
const { requireAdmin, activeSessions } = require("./authRoutes");

// Initialize Gemini client if GEMINI_API_KEY is present in .env
const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

// Health check
router.get("/health", (req, res) => {
  res.json({
    ok: true,
    service: "Smart Roster Management API",
    aiEnabled: Boolean(ai),
  });
});

// Get master data (pods, employees, brands, processes, assignments, holidays, leaves, comp_offs)
router.get("/meta", async (req, res) => {
  try {
    const [pods] = await pool.query("SELECT * FROM pods ORDER BY id");
    const [employees] = await pool.query("SELECT * FROM employees ORDER BY id");
    const [brands] = await pool.query("SELECT * FROM brands ORDER BY id");
    const [processes] = await pool.query("SELECT * FROM processes ORDER BY id");
    const [assignments] = await pool.query(
      "SELECT * FROM assignments ORDER BY id",
    );
    const [holidays] = await pool.query(
      "SELECT * FROM holidays ORDER BY holiday_date",
    );
    const [leaves] = await pool.query(
      "SELECT * FROM leaves ORDER BY start_date",
    );
    const [compOffs] = await pool.query(
      "SELECT * FROM comp_offs ORDER BY comp_date",
    );

    res.json({
      pods,
      employees,
      brands,
      processes,
      assignments,
      holidays,
      leaves,
      compOffs,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to load master data" });
  }
});

// Get roster entries and conflicts for a month (e.g. ?month=2026-12)
router.get("/roster", async (req, res) => {
  try {
    const month = req.query.month || "2026-12";

    const [entries] = await pool.query(
      `SELECT re.*, e.name AS employee_name, e.pod_id,
              b.name AS brand_name, p.name AS process_name
       FROM roster_entries re
       JOIN employees e ON re.employee_id = e.id
       LEFT JOIN brands b ON re.brand_id = b.id
       LEFT JOIN processes p ON re.process_id = p.id
       WHERE re.roster_month = ?
       ORDER BY re.work_date, re.employee_id, re.id`,
      [month],
    );

    const [conflicts] = await pool.query(
      `SELECT rc.*, b.name AS brand_name, p.name AS process_name, e.name AS employee_name
       FROM roster_conflicts rc
       LEFT JOIN brands b ON rc.brand_id = b.id
       LEFT JOIN processes p ON rc.process_id = p.id
       LEFT JOIN employees e ON rc.employee_id = e.id
       WHERE rc.roster_month = ?
       ORDER BY rc.conflict_date, FIELD(rc.severity, 'CRITICAL', 'WARNING', 'PREFERENCE'), rc.id`,
      [month],
    );

    res.json({ month, entries, conflicts });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch roster" });
  }
});

// Generate or regenerate monthly roster + conflicts (Admin only)
router.post("/roster/generate", requireAdmin, async (req, res) => {
  try {
    const month = req.body.month || "2026-12";
    const summary = await generateMonthlyRoster(pool, month);
    res.json({ message: "Roster generated", ...summary });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to generate roster" });
  }
});

// Add an employee leave and optionally re-generate roster (Admin only)
router.post("/leaves", requireAdmin, async (req, res) => {
  try {
    const {
      employee_id,
      start_date,
      end_date,
      status = "APPROVED",
      reason = "Leave request",
      month,
    } = req.body;

    if (!employee_id || !start_date || !end_date) {
      return res
        .status(400)
        .json({ error: "employee_id, start_date, and end_date are required" });
    }

    const [result] = await pool.query(
      `INSERT INTO leaves (employee_id, start_date, end_date, status, reason)
       VALUES (?, ?, ?, ?, ?)`,
      [employee_id, start_date, end_date, status, reason],
    );

    let rosterSummary = null;
    if (month) {
      rosterSummary = await generateMonthlyRoster(pool, month);
    }

    res
      .status(201)
      .json({ id: result.insertId, message: "Leave saved", rosterSummary });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to add leave" });
  }
});

// Add a new assignment rule and optionally re-generate roster (Admin only)
router.post("/assignments", requireAdmin, async (req, res) => {
  try {
    const {
      employee_id,
      brand_id,
      process_id,
      priority_order = 1,
      is_primary_owner = false,
      month,
    } = req.body;

    if (!employee_id || !brand_id || !process_id) {
      return res
        .status(400)
        .json({ error: "employee_id, brand_id, and process_id are required" });
    }

    const [result] = await pool.query(
      `INSERT INTO assignments (employee_id, brand_id, process_id, priority_order, is_primary_owner)
       VALUES (?, ?, ?, ?, ?)`,
      [
        employee_id,
        brand_id,
        process_id,
        priority_order,
        Boolean(is_primary_owner),
      ],
    );

    let rosterSummary = null;
    if (month) {
      rosterSummary = await generateMonthlyRoster(pool, month);
    }

    res
      .status(201)
      .json({
        id: result.insertId,
        message: "Assignment saved",
        rosterSummary,
      });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to add assignment" });
  }
});

// Hybrid Command + Gemini AI Chat Endpoint
router.post("/chat", async (req, res) => {
  try {
    const { message = "", month = "2026-12", history = [] } = req.body;
    const text = message.trim();
    const lower = text.toLowerCase();

    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
    const isAdmin = Boolean(token && activeSessions.has(token));

    if (!text) {
      return res.json({
        reply:
          'Ask me anything about brands, employees, conflicts, or say "Generate roster for 2026-12".',
      });
    }

    // 1. Deterministic Action: Generate / regenerate roster
    if (
      lower.includes("generate") ||
      lower.includes("build roster") ||
      lower.includes("recalculate")
    ) {
      if (!isAdmin) {
        return res.json({
          reply:
            "Please sign in as an Admin (top-right button) before generating rosters or modifying leaves.",
        });
      }

      const monthMatch = text.match(/\b(\d{4}-\d{2})\b/);
      const targetMonth = monthMatch ? monthMatch[1] : month;
      const summary = await generateMonthlyRoster(pool, targetMonth);

      return res.json({
        reply:
          `Roster generated for ${targetMonth}:\n` +
          `• Total roster entries: ${summary.totalEntries}\n` +
          `• Conflicts / gaps detected: ${summary.totalConflicts}`,
        refresh: true,
        month: targetMonth,
      });
    }

    // 2. Deterministic Action: Add approved leave
    const leaveMatch = text.match(
      /leave\s+(?:for\s+)?([a-z0-9]+)\s+(?:from\s+)?(\d{4}-\d{2}-\d{2})\s+(?:to|-)\s+(\d{4}-\d{2}-\d{2})/i,
    );
    if (leaveMatch) {
      if (!isAdmin) {
        return res.json({
          reply:
            "Please sign in as an Admin (top-right button) before generating rosters or modifying leaves.",
        });
      }

      const empId = leaveMatch[1].toUpperCase();
      const startDate = leaveMatch[2];
      const endDate = leaveMatch[3];
      const targetMonth = startDate.slice(0, 7);

      const [emps] = await pool.query(
        "SELECT id, name FROM employees WHERE id = ?",
        [empId],
      );
      if (!emps.length) {
        return res.json({
          reply: `Employee "${empId}" was not found. Check the ID (e.g., E02) and try again.`,
        });
      }

      await pool.query(
        `INSERT INTO leaves (employee_id, start_date, end_date, status, reason)
         VALUES (?, ?, ?, 'APPROVED', 'Added via Ops Command Chat')`,
        [empId, startDate, endDate],
      );

      const summary = await generateMonthlyRoster(pool, targetMonth);
      return res.json({
        reply:
          `Approved leave added for ${emps[0].name} (${empId}) from ${startDate} to ${endDate}, and roster re-validated for ${targetMonth}:\n` +
          `• Total entries: ${summary.totalEntries}\n` +
          `• Total conflicts after re-validation: ${summary.totalConflicts}`,
        refresh: true,
        month: targetMonth,
      });
    }

    // 3. Load live MySQL context for Q&A
    const [brands] = await pool.query(
      "SELECT id, name, pod_id, calendar_rule FROM brands ORDER BY id",
    );
    const [pods] = await pool.query("SELECT id, name FROM pods ORDER BY id");
    const [employees] = await pool.query(
      "SELECT id, name, pod_id, weekly_off_day FROM employees ORDER BY id",
    );
    const [assignments] = await pool.query(
      `SELECT a.employee_id, e.name AS employee_name, a.brand_id, b.name AS brand_name,
              p.name AS process_name, a.priority_order
       FROM assignments a
       JOIN employees e ON a.employee_id = e.id
       JOIN brands b ON a.brand_id = b.id
       JOIN processes p ON a.process_id = p.id`,
    );
    const [conflicts] = await pool.query(
      `SELECT rc.conflict_date, rc.severity, rc.conflict_code, rc.brand_id, b.name AS brand_name,
              rc.employee_id, e.name AS employee_name, rc.message, rc.suggested_resolution
       FROM roster_conflicts rc
       LEFT JOIN brands b ON rc.brand_id = b.id
       LEFT JOIN employees e ON rc.employee_id = e.id
       WHERE rc.roster_month = ?
       ORDER BY FIELD(rc.severity, 'CRITICAL', 'WARNING', 'PREFERENCE'), rc.conflict_date
       LIMIT 40`,
      [month],
    );
    const [entryStats] = await pool.query(
      `SELECT entry_status, COUNT(*) AS count
       FROM roster_entries
       WHERE roster_month = ?
       GROUP BY entry_status`,
      [month],
    );

    // 4. Gemini AI Conversational Response grounded in live MySQL data
    if (ai) {
      const dateMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      let dateEntries = [];
      if (dateMatch) {
        const [rows] = await pool.query(
          `SELECT re.work_date, re.entry_status, e.id AS employee_id, e.name AS employee_name,
                  b.name AS brand_name, p.name AS process_name
           FROM roster_entries re
           JOIN employees e ON re.employee_id = e.id
           LEFT JOIN brands b ON re.brand_id = b.id
           LEFT JOIN processes p ON re.process_id = p.id
           WHERE re.roster_month = ? AND re.work_date = ?`,
          [month, dateMatch[1]],
        );
        dateEntries = rows;
      }

      const dbContext = JSON.stringify({
        activeMonth: month,
        entryStats,
        pods,
        brands,
        employees,
        assignments,
        topConflicts: conflicts,
        dateSpecificSchedule: dateEntries,
      });

      const recentHistory = history
        .slice(-6)
        .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.text}`)
        .join("\n");

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash-lite",
        config: {
          systemInstruction: `You are the Roster Ops Assistant for a multi-brand Workforce Management system.
Be conversational, clear, concise, and helpful—like an experienced operations teammate.
Ground every factual claim (names, IDs, dates, calendar rules, conflicts) strictly in the Live Database Context provided.
Format responses cleanly with short paragraphs and bullet points.
If the user wants to mutate data, remind them they can run:
- "Generate roster for YYYY-MM"
- "Add leave for E02 from YYYY-MM-DD to YYYY-MM-DD"`,
        },
        contents: `Live Database Context:
${dbContext}

Recent Conversation:
${recentHistory}

User: ${text}`,
      });

      return res.json({ reply: response.text });
    }

    // 5. Fallback if GEMINI_API_KEY is not set
    if (lower.includes("brand")) {
      return res.json({
        reply:
          `All Brands (${brands.length}):\n` +
          brands
            .map((b) => `• ${b.id} — ${b.name} (${b.calendar_rule})`)
            .join("\n"),
      });
    }

    return res.json({
      reply: `Active month: ${month}. Set GEMINI_API_KEY in your root .env file for full conversational AI, or try "Generate roster for ${month}" / "Give me all the brand names".`,
    });
  } catch (err) {
    console.error("Chat error:", err);
    res.status(500).json({ reply: `Error: ${err.sqlMessage || err.message}` });
  }
});

module.exports = router;
