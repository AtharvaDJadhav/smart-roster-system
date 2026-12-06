const assert = require("node:assert/strict");
const { test } = require("node:test");
const { generateMonthlyRoster } = require("../services/rosterEngine");

function createPool({ failOnProcessQuery = false } = {}) {
  const state = {
    connectionRequested: false,
    committed: false,
    rolledBack: false,
    released: false,
    entryRows: [],
    conflictRows: [],
  };

  const connection = {
    async beginTransaction() {},
    async commit() {
      state.committed = true;
    },
    async rollback() {
      state.rolledBack = true;
    },
    release() {
      state.released = true;
    },
    async query(sql, params = []) {
      if (sql.includes("FROM employees")) {
        return [[
          {
            id: "E01",
            weekly_off_day: "SUN",
            preferred_off_day: "SUN",
            max_brands_soft_cap: 1,
          },
          {
            id: "E02",
            weekly_off_day: "MON",
            preferred_off_day: "MON",
            max_brands_soft_cap: 1,
          },
        ]];
      }
      if (sql.includes("FROM processes")) {
        if (failOnProcessQuery) throw new Error("process query failed");
        return [[{
          id: "PR01",
          brand_id: "B01",
          calendar_override: null,
          calendar_rule: "365_DAYS",
          min_staff_per_day: 1,
        }]];
      }
      if (sql.includes("FROM assignments")) {
        return [[
          {
            employee_id: "E01",
            brand_id: "B01",
            process_id: "PR01",
            priority_order: 1,
            is_primary_owner: 1,
          },
          {
            employee_id: "E02",
            brand_id: "B01",
            process_id: "PR01",
            priority_order: 2,
            is_primary_owner: 0,
          },
        ]];
      }
      if (sql.includes("FROM holidays")) return [[]];
      if (sql.includes("FROM leaves")) return [[]];
      if (sql.includes("FROM comp_offs")) return [[]];
      if (sql.startsWith("INSERT INTO roster_entries")) {
        for (let index = 0; index < params.length; index += 6) {
          state.entryRows.push(params.slice(index, index + 6));
        }
        return [{ affectedRows: state.entryRows.length }];
      }
      if (sql.startsWith("INSERT INTO roster_conflicts")) {
        for (let index = 0; index < params.length; index += 9) {
          state.conflictRows.push(params.slice(index, index + 9));
        }
        return [{ affectedRows: state.conflictRows.length }];
      }
      return [{ affectedRows: 0 }];
    },
  };

  return {
    state,
    pool: {
      async getConnection() {
        state.connectionRequested = true;
        return connection;
      },
    },
  };
}

test("generates one roster entry per employee per day and commits atomically", async () => {
  const { pool, state } = createPool();
  const result = await generateMonthlyRoster(pool, "2026-12");

  assert.equal(result.rosterMonth, "2026-12");
  assert.equal(result.totalEntries, 62);
  assert.equal(result.totalConflicts, 0);
  assert.equal(state.entryRows.length, 62);
  assert.equal(state.entryRows.filter((row) => row[5] === "WORKING").length, 31);
  assert.equal(state.entryRows.filter((row) => row[5] === "WEEKLY_OFF").length, 8);
  assert.equal(state.committed, true);
  assert.equal(state.rolledBack, false);
  assert.equal(state.released, true);
});

test("rejects invalid month values before opening a database connection", async () => {
  const { pool, state } = createPool();

  await assert.rejects(
    generateMonthlyRoster(pool, "2026-13"),
    /YYYY-MM format/,
  );
  assert.equal(state.connectionRequested, false);
});

test("rolls back and releases the connection when a database query fails", async () => {
  const { pool, state } = createPool({ failOnProcessQuery: true });

  await assert.rejects(
    generateMonthlyRoster(pool, "2026-12"),
    /process query failed/,
  );
  assert.equal(state.rolledBack, true);
  assert.equal(state.committed, false);
  assert.equal(state.released, true);
});
