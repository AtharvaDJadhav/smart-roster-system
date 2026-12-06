const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const INSERT_BATCH_SIZE = 200;

function getMonthRange(month) {
  if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error("Roster month must be in YYYY-MM format.");
  }

  const [year, monthNumber] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, monthNumber - 1, 1));
  const end = new Date(Date.UTC(year, monthNumber, 1));
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
    daysInMonth: new Date(Date.UTC(year, monthNumber, 0)).getUTCDate(),
  };
}

function dateString(year, monthNumber, day) {
  return `${year}-${String(monthNumber).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function hasHoliday(holidaysByDate, date, brandId) {
  const holidays = holidaysByDate.get(date) || [];
  return holidays.some((holidayBrandId) => !holidayBrandId || holidayBrandId === brandId);
}

function isProcessOperating(process, date, weekday, holidaysByDate) {
  const rule = process.calendar_override || process.calendar_rule;
  const holiday = hasHoliday(holidaysByDate, date, process.brand_id);

  if (rule === "365_DAYS") return true;
  if (rule === "EXCEPT_HOLIDAYS") return !holiday;
  if (rule === "MON_SAT_NO_HOLIDAYS") return weekday !== "SUN" && !holiday;
  throw new Error(`Unsupported calendar rule "${rule}" for process ${process.id}.`);
}

function coversDate(period, date) {
  return period.start_date <= date && period.end_date >= date;
}

function addBatchedRows(connection, table, columns, rows) {
  const columnSql = columns.join(", ");
  const rowPlaceholder = `(${columns.map(() => "?").join(", ")})`;

  return rows.reduce(async (previous, row, index) => {
    await previous;
    if (index % INSERT_BATCH_SIZE === 0) {
      const batch = rows.slice(index, index + INSERT_BATCH_SIZE);
      const placeholders = batch.map(() => rowPlaceholder).join(", ");
      await connection.query(
        `INSERT INTO ${table} (${columnSql}) VALUES ${placeholders}`,
        batch.flat(),
      );
    }
  }, Promise.resolve());
}

async function generateMonthlyRoster(pool, month) {
  const { startDate, endDate, daysInMonth } = getMonthRange(month);
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [employees] = await connection.query(
      `SELECT id, weekly_off_day, preferred_off_day, max_brands_soft_cap
       FROM employees
       ORDER BY id`,
    );
    const [processes] = await connection.query(
      `SELECT p.id, p.brand_id, p.calendar_override, p.min_staff_per_day,
              b.calendar_rule
       FROM processes p
       JOIN brands b ON b.id = p.brand_id
       WHERE b.is_active = 1
       ORDER BY p.id`,
    );
    const [assignments] = await connection.query(
      `SELECT a.employee_id, a.brand_id, a.process_id, a.priority_order,
              a.is_primary_owner
       FROM assignments a
       JOIN employees e ON e.id = a.employee_id
       JOIN processes p ON p.id = a.process_id AND p.brand_id = a.brand_id
       JOIN brands b ON b.id = a.brand_id AND b.is_active = 1
       ORDER BY a.priority_order, a.employee_id`,
    );
    const [holidayRows] = await connection.query(
      `SELECT DATE_FORMAT(holiday_date, '%Y-%m-%d') AS holiday_date, brand_id
       FROM holidays
       WHERE holiday_date >= ? AND holiday_date < ?`,
      [startDate, endDate],
    );
    const [leaves] = await connection.query(
      `SELECT employee_id, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date,
              DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date
       FROM leaves
       WHERE status = 'APPROVED' AND start_date < ? AND end_date >= ?`,
      [endDate, startDate],
    );
    const [compOffs] = await connection.query(
      `SELECT employee_id, DATE_FORMAT(comp_date, '%Y-%m-%d') AS comp_date
       FROM comp_offs
       WHERE status = 'APPROVED' AND comp_date >= ? AND comp_date < ?`,
      [startDate, endDate],
    );

    const employeesById = new Map(employees.map((employee) => [employee.id, employee]));
    const holidaysByDate = new Map();
    for (const holiday of holidayRows) {
      const dates = holidaysByDate.get(holiday.holiday_date) || [];
      dates.push(holiday.brand_id);
      holidaysByDate.set(holiday.holiday_date, dates);
    }

    const assignmentsByProcess = new Map();
    const assignmentsByEmployee = new Map();
    for (const assignment of assignments) {
      const processAssignments = assignmentsByProcess.get(assignment.process_id) || [];
      processAssignments.push(assignment);
      assignmentsByProcess.set(assignment.process_id, processAssignments);

      const employeeAssignments = assignmentsByEmployee.get(assignment.employee_id) || [];
      employeeAssignments.push(assignment);
      assignmentsByEmployee.set(assignment.employee_id, employeeAssignments);
    }

    const entries = [];
    const conflicts = [];

    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = dateString(year, monthNumber, day);
      const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
      const workingEmployees = new Set();
      const dayAssignments = new Map();
      const statuses = new Map();

      for (const employee of employees) {
        const leave = leaves.find(
          (item) => item.employee_id === employee.id && coversDate(item, date),
        );
        const compOff = compOffs.some(
          (item) => item.employee_id === employee.id && item.comp_date === date,
        );

        if (leave) statuses.set(employee.id, "LEAVE");
        else if (compOff) statuses.set(employee.id, "COMP_OFF");
        else if (employee.weekly_off_day === weekday) statuses.set(employee.id, "WEEKLY_OFF");
        else statuses.set(employee.id, "UNASSIGNED");
      }

      const activeProcesses = processes
        .filter((process) => isProcessOperating(process, date, weekday, holidaysByDate))
        .map((process) => {
          const candidates = (assignmentsByProcess.get(process.id) || [])
            .filter((assignment) => {
              const employee = employeesById.get(assignment.employee_id);
              return employee && !["LEAVE", "COMP_OFF", "WEEKLY_OFF"].includes(statuses.get(employee.id));
            })
            .sort((left, right) => {
              const priorityDifference = left.priority_order - right.priority_order;
              if (priorityDifference) return priorityDifference;
              if (left.is_primary_owner !== right.is_primary_owner) {
                return right.is_primary_owner - left.is_primary_owner;
              }
              return left.employee_id.localeCompare(right.employee_id);
            });
          return { ...process, candidates };
        })
        .sort((left, right) => left.candidates.length - right.candidates.length);

      for (const process of activeProcesses) {
        const requiredStaff = Math.max(1, Number(process.min_staff_per_day) || 1);
        let assignedStaff = 0;

        for (const assignment of process.candidates) {
          if (assignedStaff >= requiredStaff) break;
          if (workingEmployees.has(assignment.employee_id)) continue;

          workingEmployees.add(assignment.employee_id);
          assignedStaff += 1;
          const employeeAssignment = {
            brand_id: assignment.brand_id,
            process_id: assignment.process_id,
          };
          dayAssignments.set(assignment.employee_id, employeeAssignment);
          statuses.set(assignment.employee_id, "WORKING");

          const employee = employeesById.get(assignment.employee_id);
          if (employee.preferred_off_day === weekday && employee.weekly_off_day !== weekday) {
            conflicts.push({
              roster_month: month,
              conflict_date: date,
              severity: "PREFERENCE",
              conflict_code: "PREFERRED_OFF_WORKED",
              brand_id: assignment.brand_id,
              process_id: assignment.process_id,
              employee_id: assignment.employee_id,
              message: `${assignment.employee_id} is scheduled on their preferred day off.`,
              suggested_resolution: "Review coverage and consider an alternate eligible employee.",
            });
          }
        }

        if (assignedStaff < requiredStaff) {
          conflicts.push({
            roster_month: month,
            conflict_date: date,
            severity: "CRITICAL",
            conflict_code: "STAFFING_GAP",
            brand_id: process.brand_id,
            process_id: process.id,
            employee_id: null,
            message: `${process.id} requires ${requiredStaff} staff; only ${assignedStaff} eligible employee(s) could be scheduled.`,
            suggested_resolution: "Add an eligible assignment or adjust approved leave and weekly-off coverage.",
          });
        }
      }

      for (const employee of employees) {
        if (statuses.get(employee.id) === "UNASSIGNED") {
          const assignedBrands = assignmentsByEmployee.get(employee.id) || [];
          const holidayOnly = assignedBrands.length > 0 && assignedBrands.every((assignment) => {
            const process = processes.find((item) => item.id === assignment.process_id);
            return process && hasHoliday(holidaysByDate, date, process.brand_id);
          });
          if (holidayOnly || hasHoliday(holidaysByDate, date, null)) {
            statuses.set(employee.id, "HOLIDAY_OFF");
          }
        }

        const assignment = dayAssignments.get(employee.id) || {};
        entries.push([
          month,
          date,
          employee.id,
          assignment.brand_id || null,
          assignment.process_id || null,
          statuses.get(employee.id),
        ]);
      }
    }

    await connection.query("DELETE FROM roster_entries WHERE roster_month = ?", [month]);
    await connection.query("DELETE FROM roster_conflicts WHERE roster_month = ?", [month]);

    await addBatchedRows(
      connection,
      "roster_entries",
      ["roster_month", "work_date", "employee_id", "brand_id", "process_id", "entry_status"],
      entries,
    );
    await addBatchedRows(
      connection,
      "roster_conflicts",
      [
        "roster_month",
        "conflict_date",
        "severity",
        "conflict_code",
        "brand_id",
        "process_id",
        "employee_id",
        "message",
        "suggested_resolution",
      ],
      conflicts.map((conflict) => [
        conflict.roster_month,
        conflict.conflict_date,
        conflict.severity,
        conflict.conflict_code,
        conflict.brand_id,
        conflict.process_id,
        conflict.employee_id,
        conflict.message,
        conflict.suggested_resolution,
      ]),
    );

    await connection.commit();
    return {
      rosterMonth: month,
      totalEntries: entries.length,
      totalConflicts: conflicts.length,
      conflicts,
    };
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      error.rollbackError = rollbackError;
    }
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = { generateMonthlyRoster };
