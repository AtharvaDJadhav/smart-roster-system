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
