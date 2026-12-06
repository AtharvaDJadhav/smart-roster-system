let metaData = {
  pods: [],
  employees: [],
  brands: [],
  processes: [],
  assignments: [],
  holidays: [],
  leaves: [],
};
let rosterData = { month: "2026-12", entries: [], conflicts: [] };
let activeView = "brand";
const chatHistory = [];

let authToken = localStorage.getItem("roster_admin_token") || "";
let currentAdmin = JSON.parse(
  localStorage.getItem("roster_admin_user") || "null",
);
let authMode = "login";

const els = {
  brandHomeLink: document.getElementById("brandHomeLink"),
  liveMonthPill: document.getElementById("liveMonthPill"),
  hamburgerBtn: document.getElementById("hamburgerBtn"),
  navBackdrop: document.getElementById("navBackdrop"),
  navDrawer: document.getElementById("navDrawer"),
  closeNavBtn: document.getElementById("closeNavBtn"),
  drawerAdminStatus: document.getElementById("drawerAdminStatus"),
  headerBrowseBtn: document.getElementById("headerBrowseBtn"),
  newChatBtn: document.getElementById("newChatBtn"),
  homeChatForm: document.getElementById("homeChatForm"),
  homeChatInput: document.getElementById("homeChatInput"),
  chatThread: document.getElementById("chatThread"),
  openBrowseBtn: document.getElementById("openBrowseBtn"),
  closeBrowseBtn: document.getElementById("closeBrowseBtn"),
  browseDrawer: document.getElementById("browseDrawer"),
  monthInput: document.getElementById("monthInput"),
  podFilter: document.getElementById("podFilter"),
  brandFilter: document.getElementById("brandFilter"),
  generateBtn: document.getElementById("generateBtn"),
  kpiWorking: document.getElementById("kpiWorking"),
  kpiCritical: document.getElementById("kpiCritical"),
  kpiWarning: document.getElementById("kpiWarning"),
  kpiPref: document.getElementById("kpiPref"),
  viewContainer: document.getElementById("viewContainer"),
  adminBadge: document.getElementById("adminBadge"),
  openAuthBtn: document.getElementById("openAuthBtn"),
  logoutBtn: document.getElementById("logoutBtn"),
  authModal: document.getElementById("authModal"),
  closeAuthBtn: document.getElementById("closeAuthBtn"),
  authTitle: document.getElementById("authTitle"),
  tabLogin: document.getElementById("tabLogin"),
  tabSignup: document.getElementById("tabSignup"),
  authForm: document.getElementById("authForm"),
  authName: document.getElementById("authName"),
  authEmail: document.getElementById("authEmail"),
  authPassword: document.getElementById("authPassword"),
  authSubmitBtn: document.getElementById("authSubmitBtn"),
  authError: document.getElementById("authError"),
};

document
  .getElementById("exportExcelBtn")
  ?.addEventListener("click", () => exportRosterFile("xlsx"));
document
  .getElementById("exportCsvBtn")
  ?.addEventListener("click", () => exportRosterFile("csv"));
document
  .getElementById("exportPdfBtn")
  ?.addEventListener("click", () => exportRosterFile("pdf"));
function getAuthHeaders() {
  return authToken
    ? {
        "Content-Type": "application/json",
        Authorization: `Bearer ${authToken}`,
      }
    : { "Content-Type": "application/json" };
}

function formatBotText(raw) {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\n/g, "<br>");
}

// --- Three-Line Hamburger Menu Drawer ---
function setNavDrawer(open) {
  els.navDrawer.classList.toggle("open", open);
  els.navBackdrop.classList.toggle("hidden", !open);
  els.hamburgerBtn.classList.toggle("is-open", open);
  els.hamburgerBtn.setAttribute("aria-expanded", String(open));
}

els.hamburgerBtn.addEventListener("click", () => {
  const isOpen = els.navDrawer.classList.contains("open");
  setNavDrawer(!isOpen);
});

els.closeNavBtn.addEventListener("click", () => setNavDrawer(false));
els.navBackdrop.addEventListener("click", () => setNavDrawer(false));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") setNavDrawer(false);
});

// --- Morph Between Landing Hero and Full Chat Workspace ---
function enterChatMode() {
  document.body.classList.add("chat-active");
  els.chatThread.classList.remove("hidden");
  els.homeChatInput.rows = 1;
  els.homeChatInput.placeholder =
    "Ask a follow-up question or run a command...";
}

function exitChatMode() {
  document.body.classList.remove("chat-active");
  els.chatThread.classList.add("hidden");
  els.chatThread.innerHTML = "";
  chatHistory.length = 0;
  els.homeChatInput.rows = 2;
  els.homeChatInput.placeholder =
    'Search the details — ask about brand rules, shifts, conflicts, or say "Generate roster for 2026-12"...';
}

els.newChatBtn.addEventListener("click", () => {
  setNavDrawer(false);
  exitChatMode();
});

els.brandHomeLink.addEventListener("click", (e) => {
  e.preventDefault();
  setNavDrawer(false);
  exitChatMode();
});

// --- Auth UI ---
function updateAuthUI() {
  const loggedIn = Boolean(authToken && currentAdmin);
  els.adminBadge.classList.toggle("hidden", !loggedIn);
  els.logoutBtn.classList.toggle("hidden", !loggedIn);
  els.openAuthBtn.classList.toggle("hidden", loggedIn);
  if (loggedIn) {
    els.adminBadge.textContent = `Admin: ${currentAdmin.name}`;
    els.drawerAdminStatus.textContent = `${currentAdmin.name} (${currentAdmin.email})`;
  } else {
    els.drawerAdminStatus.textContent = "Guest Session";
  }
}

function switchAuthMode(mode) {
  authMode = mode;
  const isSignup = mode === "signup";
  els.authTitle.textContent = isSignup
    ? "Create Admin Account"
    : "Admin Sign In";
  els.authSubmitBtn.textContent = isSignup ? "Sign Up" : "Sign In";
  els.authName.classList.toggle("hidden", !isSignup);
  els.authName.required = isSignup;
  els.tabLogin.classList.toggle("active", !isSignup);
  els.tabSignup.classList.toggle("active", isSignup);
  els.authError.textContent = "";
  if (isSignup) {
    els.authEmail.value = "";
    els.authPassword.value = "";
  } else {
    els.authEmail.value = "admin@roster.local";
    els.authPassword.value = "admin123";
  }
}

els.openAuthBtn.addEventListener("click", () =>
  els.authModal.classList.remove("hidden"),
);
els.closeAuthBtn.addEventListener("click", () =>
  els.authModal.classList.add("hidden"),
);
els.tabLogin.addEventListener("click", () => switchAuthMode("login"));
els.tabSignup.addEventListener("click", () => switchAuthMode("signup"));

els.authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  els.authError.textContent = "";
  const endpoint =
    authMode === "signup" ? "/api/auth/signup" : "/api/auth/login";
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: els.authName.value,
      email: els.authEmail.value,
      password: els.authPassword.value,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    els.authError.textContent = data.error || "Authentication failed.";
    return;
  }
  authToken = data.token;
  currentAdmin = data.admin;
  localStorage.setItem("roster_admin_token", authToken);
  localStorage.setItem("roster_admin_user", JSON.stringify(currentAdmin));
  updateAuthUI();
  els.authModal.classList.add("hidden");
});

els.logoutBtn.addEventListener("click", async () => {
  setNavDrawer(false);
  await fetch("/api/auth/logout", {
    method: "POST",
    headers: getAuthHeaders(),
  });
  authToken = "";
  currentAdmin = null;
  localStorage.removeItem("roster_admin_token");
  localStorage.removeItem("roster_admin_user");
  updateAuthUI();
});

// --- Conversational AI Chat ---
async function sendChatMessage(question) {
  const clean = question.trim();
  if (!clean) return;

  enterChatMode();

  const userName = currentAdmin ? currentAdmin.name : "You";
  els.chatThread.innerHTML += `
    <div class="chat-turn user">
      <div class="turn-meta">${formatBotText(userName)}</div>
      <div class="msg-bubble">${formatBotText(clean)}</div>
    </div>`;
  chatHistory.push({ role: "user", text: clean });
  els.homeChatInput.value = "";

  const typingId = `typing-${Date.now()}`;
  els.chatThread.innerHTML += `
    <div class="chat-turn bot">
      <div class="turn-meta"><span class="bot-dot">D</span> Roster Assistant</div>
      <div class="msg-bubble" id="${typingId}">
        <span class="typing-dots"><span></span><span></span><span></span></span>
      </div>
    </div>`;
  els.chatThread.scrollTop = els.chatThread.scrollHeight;

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({
        message: clean,
        month: els.monthInput.value || "2026-12",
        history: chatHistory,
      }),
    });
    const data = await res.json();
    const typingEl = document.getElementById(typingId);
    if (typingEl) typingEl.innerHTML = formatBotText(data.reply);

    chatHistory.push({ role: "assistant", text: data.reply });
    els.chatThread.scrollTop = els.chatThread.scrollHeight;

    if (data.month) {
      els.monthInput.value = data.month;
      els.liveMonthPill.textContent = data.month;
    }
    if (data.refresh) {
      await loadRoster();
    }

    const lowerMsg = clean.toLowerCase();
    if (
      /\b(export|download)\b/.test(lowerMsg) &&
      /\b(excel|xlsx|csv|pdf)\b/.test(lowerMsg)
    ) {
      const format = /\bpdf\b/.test(lowerMsg)
        ? "pdf"
        : /\bcsv\b/.test(lowerMsg)
          ? "csv"
          : "xlsx";
      const monthMatch = clean.match(/\b(20\d{2}-\d{2})\b/);
      const targetMonth = monthMatch ? monthMatch[1] : null;

      function appendChatMessage(role, text, options = {}) {
        const turn = document.createElement("div");
        turn.className = `chat-turn ${role}`;

        const meta = document.createElement("div");
        meta.className = "turn-meta";
        if (role === "bot") {
          meta.innerHTML = `<span class="bot-dot">D</span> <span>Roster Assistant</span>`;
        } else {
          meta.textContent = state.adminName || "You";
        }

        const bubble = document.createElement("div");
        bubble.className = "msg-bubble";
        bubble.innerHTML = formatChatMarkdown(text);

        turn.appendChild(meta);
        turn.appendChild(bubble);

        // Attach inline download pills underneath chatbot responses
        if (role === "bot" && options.showExports !== false) {
          const monthMatch = text.match(/\b(20\d{2}-\d{2})\b/);
          const targetMonth =
            options.month || (monthMatch ? monthMatch[1] : null);

          const actionsRow = document.createElement("div");
          actionsRow.className = "chat-export-actions";

          const formats = [
            { id: "xlsx", label: "Export Excel (.xlsx)" },
            { id: "csv", label: "Export CSV (.csv)" },
            { id: "pdf", label: "Export PDF (.pdf)" },
          ];

          formats.forEach(({ id, label }) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "chat-export-btn";
            btn.textContent = label;
            btn.addEventListener("click", async () => {
              const originalText = btn.textContent;
              btn.disabled = true;
              btn.textContent = "Preparing...";
              try {
                await exportRosterFile(id, targetMonth);
                btn.textContent = `Downloaded ${id.toUpperCase()}`;
                window.setTimeout(() => {
                  btn.textContent = originalText;
                  btn.disabled = false;
                }, 1800);
              } catch (err) {
                btn.textContent = "Export failed";
                window.setTimeout(() => {
                  btn.textContent = originalText;
                  btn.disabled = false;
                }, 2000);
              }
            });
            actionsRow.appendChild(btn);
          });

          turn.appendChild(actionsRow);
        }

        els.chatThread.appendChild(turn);
        els.chatThread.scrollTop = els.chatThread.scrollHeight;
        return turn;
      }
      return;
    }
  } catch (err) {
    const typingEl = document.getElementById(typingId);
    if (typingEl)
      typingEl.textContent =
        "Could not reach the server. Check that node server.js is running.";
  }
}

els.homeChatForm.addEventListener("submit", (e) => {
  e.preventDefault();
  sendChatMessage(els.homeChatInput.value);
});

els.homeChatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendChatMessage(els.homeChatInput.value);
  }
});

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => sendChatMessage(chip.dataset.prompt));
});

// --- Browse Drawer & 5 Operational Views ---
async function openBrowseExplorer() {
  setNavDrawer(false);
  els.browseDrawer.classList.remove("hidden");
  await loadMeta();
  await loadRoster();
}

els.openBrowseBtn.addEventListener("click", openBrowseExplorer);
els.headerBrowseBtn.addEventListener("click", openBrowseExplorer);

els.closeBrowseBtn.addEventListener("click", () => {
  els.browseDrawer.classList.add("hidden");
});

async function loadMeta() {
  const res = await fetch("/api/meta");
  metaData = await res.json();

  els.podFilter.innerHTML =
    '<option value="ALL">All Pods</option>' +
    metaData.pods
      .map((p) => `<option value="${p.id}">${p.id} — ${p.name}</option>`)
      .join("");

  els.brandFilter.innerHTML =
    '<option value="ALL">All Brands</option>' +
    metaData.brands
      .map((b) => `<option value="${b.id}">${b.id} — ${b.name}</option>`)
      .join("");
}

async function loadRoster() {
  const month = els.monthInput.value || "2026-12";
  els.liveMonthPill.textContent = month;
  const res = await fetch(`/api/roster?month=${encodeURIComponent(month)}`);
  rosterData = await res.json();
  updateKPIs();
  renderActiveView();
}

function updateKPIs() {
  const working = rosterData.entries.filter(
    (e) => e.entry_status === "WORKING",
  ).length;
  const critical = rosterData.conflicts.filter(
    (c) => c.severity === "CRITICAL",
  ).length;
  const warning = rosterData.conflicts.filter(
    (c) => c.severity === "WARNING",
  ).length;
  const pref = rosterData.conflicts.filter(
    (c) => c.severity === "PREFERENCE",
  ).length;

  els.kpiWorking.textContent = working;
  els.kpiCritical.textContent = critical;
  els.kpiWarning.textContent = warning;
  els.kpiPref.textContent = pref;
}

function renderActiveView() {
  const podVal = els.podFilter.value;
  const brandVal = els.brandFilter.value;

  const filteredEntries = rosterData.entries.filter((e) => {
    if (podVal !== "ALL" && e.pod_id !== podVal) return false;
    if (brandVal !== "ALL" && e.brand_id !== brandVal) return false;
    return true;
  });

  const filteredConflicts = rosterData.conflicts.filter((c) => {
    if (brandVal !== "ALL" && c.brand_id !== brandVal) return false;
    return true;
  });

  if (activeView === "conflicts") {
    els.viewContainer.innerHTML = `
      <table>
        <thead>
          <tr><th>Date</th><th>Severity</th><th>Code</th><th>Brand / Staff</th><th>Details &amp; Suggested Fix</th></tr>
        </thead>
        <tbody>
          ${
            filteredConflicts.length
              ? filteredConflicts
                  .map(
                    (c) => `
                <tr>
                  <td>${String(c.conflict_date).slice(0, 10)}</td>
                  <td><span class="badge ${c.severity}">${c.severity}</span></td>
                  <td>${c.conflict_code}</td>
                  <td>${c.brand_name || ""} ${c.employee_name ? `(${c.employee_name})` : ""}</td>
                  <td>${c.message}<br><small><strong>Fix:</strong> ${c.suggested_resolution || "Review coverage"}</small></td>
                </tr>`,
                  )
                  .join("")
              : '<tr><td colspan="5">No conflicts detected for this filter.</td></tr>'
          }
        </tbody>
      </table>`;
    return;
  }

  if (activeView === "master") {
    els.viewContainer.innerHTML = `
      <form id="leaveForm" class="inline-form">
        <select id="leaveEmp" required>
          ${metaData.employees.map((e) => `<option value="${e.id}">${e.id} — ${e.name}</option>`).join("")}
        </select>
        <input type="date" id="leaveStart" value="2026-12-10" required />
        <input type="date" id="leaveEnd" value="2026-12-12" required />
        <input type="text" id="leaveReason" placeholder="Reason (e.g. Personal leave)" value="Planned Leave" />
        <button type="submit" class="action-pill primary">Add Leave &amp; Re-Validate</button>
      </form>
      <table>
        <thead>
          <tr><th>Brand</th><th>Pod</th><th>Calendar Rule</th><th>Assigned Team</th></tr>
        </thead>
        <tbody>
          ${metaData.brands
            .map((b) => {
              const staff = metaData.assignments
                .filter((a) => a.brand_id === b.id)
                .map((a) => `${a.employee_id} (P${a.priority_order})`)
                .join(", ");
              return `<tr><td>${b.id} — ${b.name}</td><td>${b.pod_id}</td><td>${b.calendar_rule}</td><td>${staff || "None"}</td></tr>`;
            })
            .join("")}
        </tbody>
      </table>`;

    document
      .getElementById("leaveForm")
      .addEventListener("submit", async (e) => {
        e.preventDefault();
        const res = await fetch("/api/leaves", {
          method: "POST",
          headers: getAuthHeaders(),
          body: JSON.stringify({
            employee_id: document.getElementById("leaveEmp").value,
            start_date: document.getElementById("leaveStart").value,
            end_date: document.getElementById("leaveEnd").value,
            reason: document.getElementById("leaveReason").value,
            month: els.monthInput.value,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          alert(data.error || "Admin Sign In required to add leaves.");
          return;
        }
        await loadRoster();
      });
    return;
  }

  const sorted = [...filteredEntries].sort((a, b) => {
    if (activeView === "employee")
      return a.employee_id.localeCompare(b.employee_id);
    if (activeView === "pod")
      return (a.pod_id || "").localeCompare(b.pod_id || "");
    return (a.brand_id || "").localeCompare(b.brand_id || "");
  });

  els.viewContainer.innerHTML = `
    <table>
      <thead>
        <tr><th>Date</th><th>Pod</th><th>Brand</th><th>Process</th><th>Employee</th><th>Status</th></tr>
      </thead>
      <tbody>
        ${
          sorted.length
            ? sorted
                .slice(0, 250)
                .map(
                  (r) => `
              <tr>
                <td>${String(r.work_date).slice(0, 10)}</td>
                <td>${r.pod_id || "-"}</td>
                <td>${r.brand_name || "-"}</td>
                <td>${r.process_name || "-"}</td>
                <td>${r.employee_name} (${r.employee_id})</td>
                <td><span class="badge ${r.entry_status}">${r.entry_status}</span></td>
              </tr>`,
                )
                .join("")
            : '<tr><td colspan="6">No roster entries found. Click "Generate Roster" above.</td></tr>'
        }
      </tbody>
    </table>`;
}

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document
      .querySelectorAll(".tab")
      .forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    activeView = tab.dataset.view;
    renderActiveView();
  });
});

els.monthInput.addEventListener("change", loadRoster);
els.podFilter.addEventListener("change", renderActiveView);
els.brandFilter.addEventListener("change", renderActiveView);

els.generateBtn.addEventListener("click", async () => {
  const res = await fetch("/api/roster/generate", {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ month: els.monthInput.value }),
  });
  const data = await res.json();
  if (!res.ok) {
    alert(
      data.error || "Please sign in via Admin ↗ before generating a roster.",
    );
    return;
  }
  await loadRoster();
});

function autoResizeInput() {
  els.homeChatInput.style.height = "auto";
  const maxHeight = document.body.classList.contains("chat-active") ? 185 : 140;
  els.homeChatInput.style.height = `${Math.min(els.homeChatInput.scrollHeight, maxHeight)}px`;
}

els.homeChatInput.addEventListener("input", autoResizeInput);

// --- Lerp + Map Range Ambient Waveform Motion ---
function mapRange(value, inMin, inMax, outMin, outMax) {
  return outMin + ((value - inMin) * (outMax - outMin)) / (inMax - inMin);
}

function lerp(start, end, factor) {
  return start + (end - start) * factor;
}

(() => {
  const prefersReduced = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const isTouchDevice = window.matchMedia("(pointer: coarse)").matches;
  if (prefersReduced || isTouchDevice) return;

  let targetX = 0;
  let targetY = 0;
  let currentX = 0;
  let currentY = 0;

  window.addEventListener(
    "pointermove",
    (e) => {
      const normX = mapRange(e.clientX, 0, window.innerWidth || 1, -1, 1);
      const normY = mapRange(e.clientY, 0, window.innerHeight || 1, -1, 1);
      targetX = normX * -14;
      targetY = normY * -10;
    },
    { passive: true },
  );

  function tick() {
    currentX = lerp(currentX, targetX, 0.07);
    currentY = lerp(currentY, targetY, 0.07);
    document.documentElement.style.setProperty(
      "--wave-x",
      `${currentX.toFixed(2)}px`,
    );
    document.documentElement.style.setProperty(
      "--wave-y",
      `${currentY.toFixed(2)}px`,
    );
    requestAnimationFrame(tick);
  }

  requestAnimationFrame(tick);
})();

// --- Smooth Site Preloader Dismissal ---
(() => {
  const preloader = document.getElementById("sitePreloader");
  if (!preloader) return;

  const startTime = performance.now();
  const minShowMs = 650;
  const maxWaitMs = 2600;
  let dismissed = false;

  function hidePreloader() {
    if (dismissed) return;
    dismissed = true;
    preloader.classList.add("is-hidden");
    window.setTimeout(() => {
      preloader.remove();
    }, 620);
  }

  function scheduleHide() {
    const elapsed = performance.now() - startTime;
    const remaining = Math.max(0, minShowMs - elapsed);
    window.setTimeout(hidePreloader, remaining);
  }

  if (document.readyState === "complete") {
    scheduleHide();
  } else {
    window.addEventListener("load", scheduleHide, { once: true });
    window.setTimeout(hidePreloader, maxWaitMs);
  }
})();

// --- Smooth 3-Bar Page / View Transition Helper ---
const pageTransitionEl = document.getElementById("pageTransition");
let transitionTimer = null;

function playPageTransition(actionFn, durationMs = 340) {
  if (!pageTransitionEl) {
    if (typeof actionFn === "function") actionFn();
    return;
  }

  window.clearTimeout(transitionTimer);
  pageTransitionEl.classList.add("is-active");

  transitionTimer = window.setTimeout(async () => {
    if (typeof actionFn === "function") {
      await actionFn();
    }
    window.setTimeout(() => {
      pageTransitionEl.classList.remove("is-active");
    }, 90);
  }, durationMs);
}

els.newChatBtn.addEventListener("click", () => {
  setNavDrawer(false);
  playPageTransition(exitChatMode, 280);
});

async function openBrowseExplorer() {
  setNavDrawer(false);
  playPageTransition(async () => {
    els.browseDrawer.classList.remove("hidden");
    await loadMeta();
    await loadRoster();
  }, 320);
}

// =========================================================
// ROSTER & CONFLICT EXPORT (EXCEL, CSV, PDF) — BROWSE + CHAT
// =========================================================
async function fetchExportDataset(monthOverride) {
  const month =
    monthOverride ||
    (els.monthPicker && els.monthPicker.value) ||
    state.currentMonth ||
    "2026-12";
  const podId = (els.podFilter && els.podFilter.value) || "";
  const brandId = (els.brandFilter && els.brandFilter.value) || "";

  const params = new URLSearchParams({ month });
  if (podId) params.set("pod_id", podId);
  if (brandId) params.set("brand_id", brandId);

  const res = await fetch(`/api/roster?${params.toString()}`);
  if (!res.ok) throw new Error("Unable to fetch roster data for export");
  const data = await res.json();

  const entries = data.entries || data.roster || [];
  const conflicts = data.conflicts || [];
  return { month, podId, brandId, entries, conflicts };
}

function formatRosterRows(entries) {
  return entries.map((r) => ({
    Date: (r.roster_date || r.date || "").slice(0, 10),
    Pod: r.pod_code || r.pod_name || r.pod_id || "-",
    Brand: r.brand_name || "-",
    Process: r.process_name || r.process_code || "-",
    Employee: r.employee_name
      ? `${r.employee_name}${r.employee_code ? ` (${r.employee_code})` : ""}`
      : "UNASSIGNED",
    Status: r.shift_status || r.status || "-",
    Notes: r.notes || "",
  }));
}

function formatConflictRows(conflicts) {
  return conflicts.map((c) => ({
    Date: (c.conflict_date || c.roster_date || c.date || "").slice(0, 10),
    Severity: c.severity || "CRITICAL",
    Code: c.conflict_code || "-",
    Pod: c.pod_code || c.pod_name || "-",
    Brand: c.brand_name || "-",
    Process: c.process_name || "-",
    Employee: c.employee_name || "-",
    Details: c.message || c.description || "-",
  }));
}

async function exportRosterFile(format = "xlsx", monthOverride = null) {
  const { month, entries, conflicts } = await fetchExportDataset(monthOverride);
  const rosterRows = formatRosterRows(entries);
  const conflictRows = formatConflictRows(conflicts);
  const baseName = `Datastraw_Roster_${month}`;

  if (format === "csv") {
    if (!window.XLSX) throw new Error("SheetJS library not loaded");
    const ws = XLSX.utils.json_to_sheet(
      rosterRows.length
        ? rosterRows
        : [{ Info: `No roster entries found for ${month}` }],
    );
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    triggerDownload(blob, `${baseName}.csv`);
    return {
      month,
      entriesCount: entries.length,
      conflictsCount: conflicts.length,
      fileName: `${baseName}.csv`,
    };
  }

  if (format === "xlsx") {
    if (!window.XLSX) throw new Error("SheetJS library not loaded");
    const wb = XLSX.utils.book_new();

    const workingCount = entries.filter(
      (e) => (e.shift_status || e.status) === "WORKING",
    ).length;
    const summarySheet = XLSX.utils.json_to_sheet([
      { Metric: "Roster Month", Value: month },
      { Metric: "Total Entries", Value: entries.length },
      { Metric: "Working Shifts", Value: workingCount },
      { Metric: "Total Flagged Conflicts / Gaps", Value: conflicts.length },
      { Metric: "Generated At", Value: new Date().toLocaleString() },
    ]);
    summarySheet["!cols"] = [{ wch: 30 }, { wch: 24 }];
    XLSX.utils.book_append_sheet(wb, summarySheet, "Summary");

    const scheduleSheet = XLSX.utils.json_to_sheet(
      rosterRows.length
        ? rosterRows
        : [{ Info: `No roster entries for ${month}` }],
    );
    scheduleSheet["!cols"] = [
      { wch: 13 },
      { wch: 10 },
      { wch: 20 },
      { wch: 22 },
      { wch: 26 },
      { wch: 14 },
      { wch: 32 },
    ];
    XLSX.utils.book_append_sheet(wb, scheduleSheet, "Roster Schedule");

    const conflictSheet = XLSX.utils.json_to_sheet(
      conflictRows.length ? conflictRows : [{ Info: "No conflicts detected" }],
    );
    conflictSheet["!cols"] = [
      { wch: 13 },
      { wch: 12 },
      { wch: 22 },
      { wch: 10 },
      { wch: 18 },
      { wch: 20 },
      { wch: 22 },
      { wch: 44 },
    ];
    XLSX.utils.book_append_sheet(wb, conflictSheet, "Conflict Audit");

    XLSX.writeFile(wb, `${baseName}.xlsx`);
    return {
      month,
      entriesCount: entries.length,
      conflictsCount: conflicts.length,
      fileName: `${baseName}.xlsx`,
    };
  }

  if (format === "pdf") {
    if (!window.jspdf || !window.jspdf.jsPDF)
      throw new Error("jsPDF library not loaded");
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({
      orientation: "landscape",
      unit: "pt",
      format: "a4",
    });

    doc.setFontSize(16);
    doc.text(`Datastraw Smart Roster Report — ${month}`, 40, 40);
    doc.setFontSize(10);
    doc.setTextColor(90);
    doc.text(
      `Total Entries: ${entries.length}   |   Conflicts / Gaps: ${conflicts.length}   |   Exported: ${new Date().toLocaleString()}`,
      40,
      58,
    );

    doc.autoTable({
      startY: 74,
      head: [["Date", "Pod", "Brand", "Process", "Employee", "Status"]],
      body: rosterRows.map((r) => [
        r.Date,
        r.Pod,
        r.Brand,
        r.Process,
        r.Employee,
        r.Status,
      ]),
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [24, 24, 28], textColor: [244, 244, 246] },
      alternateRowStyles: { fillColor: [246, 246, 248] },
    });

    if (conflictRows.length > 0) {
      doc.addPage();
      doc.setFontSize(14);
      doc.setTextColor(20);
      doc.text(`Conflict & Coverage Gap Audit — ${month}`, 40, 40);

      doc.autoTable({
        startY: 56,
        head: [["Date", "Severity", "Code", "Brand", "Process", "Details"]],
        body: conflictRows.map((c) => [
          c.Date,
          c.Severity,
          c.Code,
          c.Brand,
          c.Process,
          c.Details,
        ]),
        styles: { fontSize: 8, cellPadding: 4 },
        headStyles: { fillColor: [153, 27, 27], textColor: [255, 255, 255] },
      });
    }

    doc.save(`${baseName}.pdf`);
    return {
      month,
      entriesCount: entries.length,
      conflictsCount: conflicts.length,
      fileName: `${baseName}.pdf`,
    };
  }
}

function triggerDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Initialize on load
updateAuthUI();
loadMeta().then(loadRoster);
