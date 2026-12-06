# Datastraw — Smart Roster System

A full-stack Workforce Management and Automated Roster Generation System built with Node.js, Express, MySQL (TiDB Cloud), Vanilla HTML/CSS/JavaScript, and Google Gemini AI. Designed for multi-pod, multi-brand operations teams to generate conflict-free monthly schedules, track leave/holiday coverage, and manage dynamic shift changes.

## Live Demo & Repository
- **Live Application:** [https://smart-roster-system-2.onrender.com/](https://smart-roster-system-2.onrender.com/)
- **GitHub Repository:** [https://github.com/AtharvaDJadhav/smart-roster-system](https://github.com/AtharvaDJadhav/smart-roster-system)
- **Demo Admin Credentials:**
  - **Email:** `admin@roster.local`
  - **Password:** `admin123`
  - *(Note: Hosted on Render Free Tier — initial load may take ~50 seconds if the instance wakes from inactivity.)*

---

## Key Features
- **Automated Monthly Roster Engine:** Generates monthly schedules across Pods, Brands, and Processes while enforcing weekly off-days, preferred off-days, soft brand caps, approved leaves, comp-offs, and brand holidays.
- **Multi-Dimensional Schedule Views:** Browse schedules filtered by **Company**, **Pod**, **Brand**, **Process**, or individual **Employee**.
- **Real-Time Conflict & Coverage Detection:** Flags understaffed brand processes, overlapping approved leaves, holiday conflicts, and rest/cap violations, with recommended backup coverage from available pod agents.
- **Dynamic Change Handling:** Re-evaluates coverage and suggests replacements immediately when an employee applies for leave, logs a comp-off, or a holiday/assignment changes.
- **AI Roster Assistant:** Natural-language operational assistant powered by Google Gemini (`GEMINI_API_KEY`) to query live roster coverage, leave replacements, and workload distribution.
- **Export & Reporting:** Export generated rosters and reports to CSV, Excel, or PDF formats.

---

## Tech Stack
- **Backend:** Node.js, Express.js (`mysql2/promise`, `dotenv`, Node `crypto` scrypt authentication)
- **Database:** MySQL 8.0 / TiDB Cloud Serverless (TLSv1.2 SSL enabled)
- **Frontend:** HTML5, CSS3, Vanilla JavaScript
- **AI Integration:** Google Gemini API
- **Deployment:** Render (Web Service) + TiDB Cloud

---

---

## Architectural Reasoning & Design Decisions (Tell Us How You Think)

### 1. How did you model employees, brands, processes, pods, and their relationships?
I modeled the workforce hierarchy using normalized relational tables in MySQL/TiDB:
- **`pods`**: Top-level operational units (`id`, `name`, `pod_lead_id`, `description`) grouping agents and brands into manageable operational clusters.
- **`employees`**: Belong to a primary pod (`pod_id`), hold a role (`AGENT` or `POD_LEAD`), and store scheduling rules (`weekly_off_day`, `preferred_off_day`, `max_brands_soft_cap`).
- **`brands`**: Client accounts mapped to a managing pod (`pod_id`) with operational parameters (such as required working days and holiday calendars via `holidays`).
- **`processes`**: Sub-workflows under each brand (`brand_id`) with specific daily headcount requirements.
- **`assignments`**: A many-to-many junction table linking `employees` to `brands` and `processes` (with primary vs. backup eligibility), allowing one agent to handle multiple processes or brands while keeping staffing rules decoupled from daily schedule rows (`roster_entries`).

### 2. How does your system generate a roster and determine whether it satisfies the required constraints?
The roster engine runs a constrained-first monthly scheduling pass across every calendar date in the selected month:
1. **Hard Exclusions First:** Before assigning shifts, the engine marks dates blocked by brand-specific or company-wide `holidays`, `APPROVED` `leaves`, earned `comp_offs`, and mandatory `weekly_off_day` rules.
2. **Priority Assignment:** It schedules single-resource and high-priority brand processes first (where the eligible agent pool is smallest) before filling multi-agent processes, balancing workload across eligible pod members while respecting `max_brands_soft_cap`.
3. **Post-Generation Constraint Validation:** Every generated `roster_entries` set is validated against headcount targets per process/date, double-booking conflicts, leave/holiday overlaps, and weekly off compliance. Any unmet requirement or rule breach is persisted to `roster_conflicts` with severity and reason metadata.

### 3. How did you handle the difference between single-resource brands and brands with multiple employees?
- **Single-Resource Brands:** Treated as high-contention constraints during generation. The engine locks the dedicated primary employee onto all required working days of that brand first, and automatically maps a cross-trained **Pod backup** (or `POD_LEAD`) in `assignments` so coverage fallback rules exist before any absence occurs.
- **Multi-Employee Brands:** Handled via staggered weekly off-day rotation and load balancing across the assigned pool so that even when one or two agents take their scheduled weekly off, minimum daily process coverage remains intact without requiring backup escalation.

### 4. What happens when an employee manages all processes for a brand but is unavailable on a required working day?
When a single-resource brand owner is unavailable (due to an approved leave, comp-off, or mandatory weekly off on a brand working day):
1. The engine marks the primary employee as `LEAVE` / `WEEKLY_OFF` / `COMP_OFF` rather than silently double-booking them.
2. It searches for an eligible backup agent within the same `pod_id` (checking `assignments` backup eligibility, current `max_brands_soft_cap` load, and availability on that date) and proposes or assigns backup coverage across the affected processes.
3. If no unallocated backup exists, the engine records a high-priority understaffing entry in `roster_conflicts` and surfaces replacement candidates in the UI and AI Roster Assistant.

### 5. How does your system handle conflicting requirements or insufficient staffing?
Rather than failing silently or crashing mid-generation, the system separates **hard constraints** (never schedule an employee on an approved leave, comp-off, or brand holiday) from **soft constraints** (`preferred_off_day` and `max_brands_soft_cap`):
- When staffing is tight, the engine relaxes soft constraints first (such as temporarily exceeding `max_brands_soft_cap` or substituting `preferred_off_day` while preserving `weekly_off_day`) and flags the soft override.
- If staffing is still insufficient to meet a process's required headcount, it generates the best feasible partial schedule, logs every shortfall in `roster_conflicts`, and lets operations leads resolve or override gaps manually.

### 6. Which parts of the process did you automate, and which did you leave under human control? Why?
- **Automated:** Monthly baseline roster generation, off-day rotation, holiday/leave blocking, conflict & understaffing detection, backup candidate ranking, and multi-format exports (CSV/Excel/PDF). Automating these eliminates repetitive spreadsheet errors and enforces consistent constraint checks across all pods.
- **Human-Controlled:** Leave approvals (`PENDING` $\rightarrow$ `APPROVED`), final acceptance of soft-cap overrides or cross-pod reassignments, and manual shift swaps. Operations leads hold context that raw rules cannot capture—such as client escalations, agent ramp-up readiness, or sudden emergencies—so the system recommends options while keeping final sign-off human.

### 7. If the company doubled its team and brand count, what would you change about your solution?
1. **Database & Query Scaling:** Add composite indexes on `(roster_date, brand_id, process_id)` and `(employee_id, roster_date)` in `roster_entries`, partition `roster_entries` by month/year, and batch `INSERT`/`UPDATE` operations inside transactions instead of row-by-row queries.
2. **Asynchronous Job Queue:** Move full-company monthly roster generation and recalculations to a background worker queue (e.g., BullMQ/Redis) with progress polling so HTTP requests never time out as pod count grows.
3. **Pod-Level Isolation & Caching:** Parallelize roster generation per `pod_id` (since pods operate largely independently) and cache static reference lookups (`brands`, `processes`, `holidays`) in Redis.

### 8. If you had one additional week to work on this, what would you improve first?
1. **One-Click Interactive Conflict Resolution UI:** Allow an Ops Admin to click directly on any flagged conflict row in the dashboard and apply a recommended backup swap with live before/after workload impact previews.
2. **Audit Log & Shift Swap History:** Add a `roster_audit_logs` table tracking every manual edit, override reason, and timestamp so leads can roll back accidental changes or audit coverage decisions.
3. **Automated Notification Webhooks:** Trigger Slack/email alerts to Pod Leads whenever a newly approved leave creates an uncovered single-resource brand shift.



## Project Structure
```text
smart-roster-system/
├── config/
│   └── db.js               # MySQL / TiDB Cloud connection pool with SSL support
├── routes/
│   ├── authRoutes.js       # Admin sign-in, sign-up, and default admin seeding
│   └── rosterRoutes.js     # Roster generation, conflict detection, browse & AI assistant APIs
├── services/               # Core roster scheduling, conflict engine & AI service logic
├── public/                 # Frontend UI (HTML, CSS, client-side JS)
├── test/                   # Automated test suite
├── test-roster.js          # Roster engine verification script
├── server.js               # Express entry point & /health check endpoint
├── .env.example            # Environment variable template
├── .gitignore              # Excludes node_modules and .env
└── package.json            # Dependencies and start scripts
