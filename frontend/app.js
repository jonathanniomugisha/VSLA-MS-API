(() => {
  "use strict";

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const state = {
    apiBase: "",
    token: sessionStorage.getItem("circle.token") || "",
    user: null,
    groups: [],
    groupId: "",
    currentView: "dashboard",
    authMode: "login",
    modalAction: null,
    viewData: []
  };

  const viewMeta = {
    dashboard: ["Overview", "GROUP SNAPSHOT", "A clear view of your group’s progress."],
    members: ["Members", "YOUR CIRCLE", "People, roles and account status in your group."],
    savings: ["Savings", "CONTRIBUTIONS", "Every contribution, clearly recorded."],
    loans: ["Loans", "LOAN PORTFOLIO", "Track applications and decisions in one place."],
    "repayment-requests": ["Repayment requests", "REPAYMENT QUEUE", "Review requests and record approved payments."],
    repayments: ["Repayments", "PAYMENT HISTORY", "A reliable record of payments received."],
    fines: ["Fines", "GROUP FINES", "Keep fine records visible and up to date."],
    groups: ["Groups", "COMMUNITY NETWORK", "Manage the savings groups in your workspace."],
    audit: ["Activity log", "ACCOUNTABILITY", "A chronological record of account and finance changes."]
  };
  const roleNames = {
    admin: "Administrator",
    chairperson: "Chairperson",
    treasurer: "Treasurer",
    secretary: "Secretary",
    auditor: "Auditor",
    member: "Member"
  };

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[char]));
  }

  function safeBase(value) {
    const text = String(value || "").trim().replace(/\/+$/, "");
    if (!text) return "";
    let parsed;
    try { parsed = new URL(text); } catch (_) { throw new Error("Enter a complete API URL, such as https://your-api.example.com."); }
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(parsed.hostname))) {
      throw new Error("Use HTTPS for the API URL. HTTP is only allowed for localhost.");
    }
    return text;
  }

  state.apiBase = safeBase(localStorage.getItem("circle.apiBase") || (window.VSLA_CONFIG && window.VSLA_CONFIG.apiBaseUrl) || "");

  function amount(value) {
    const number = Number(value || 0);
    return Number.isFinite(number) ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(number) : "—";
  }

  function shortDate(value) {
    if (!value) return "—";
    const date = new Date(value.length === 10 ? value + "T00:00:00" : value);
    return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(date);
  }

  function initials(name) {
    return String(name || "C").trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
  }

  function toast(message, isError) {
    const item = document.createElement("div");
    item.className = "toast" + (isError ? " toast-error" : "");
    item.textContent = message;
    $("#toastRegion").appendChild(item);
    window.setTimeout(() => item.remove(), 4200);
  }

  function setApiStatus(connected, label) {
    const status = $("#topApiStatus");
    const authLabel = $("#apiConnectionLabel");
    const dotClass = connected ? "status-good" : (state.apiBase ? "status-warn" : "status-muted");
    status.innerHTML = '<i class="status-dot ' + dotClass + '"></i><span>' + escapeHtml(label || (connected ? "API connected" : "API not connected")) + "</span>";
    authLabel.textContent = state.apiBase ? "API URL: " + state.apiBase.replace(/^https?:\/\//, "") : "Configure API connection";
    const authDot = $("#authSettings .status-dot");
    if (authDot) authDot.className = "status-dot " + dotClass;
  }

  async function api(path, options) {
    if (!state.apiBase) throw new Error("Set the API base URL in API settings before signing in.");
    const config = options || {};
    const headers = Object.assign({ Accept: "application/json" }, config.headers || {});
    if (state.token) headers.Authorization = "Bearer " + state.token;
    if (config.body && typeof config.body !== "string") {
      headers["Content-Type"] = "application/json";
      config.body = JSON.stringify(config.body);
    }
    let response;
    try {
      response = await fetch(state.apiBase + path, Object.assign({}, config, { headers, credentials: "omit" }));
    } catch (_) {
      setApiStatus(false, "API unreachable");
      throw new Error("Could not reach the API. Check its URL, network access and CORS settings.");
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.success === false) {
      if (response.status === 401 && state.token) {
        clearSession();
        showAuthMessage("Your session expired. Sign in again.");
      }
      throw new Error(payload.message || "The request could not be completed (" + response.status + ").");
    }
    setApiStatus(true, "API connected");
    return payload;
  }

  function clearSession() {
    state.token = "";
    state.user = null;
    state.groups = [];
    state.groupId = "";
    sessionStorage.removeItem("circle.token");
  }

  function showAuthMessage(message, success) {
    const el = $("#authMessage");
    el.textContent = message || "";
    el.className = "form-message" + (success ? " success-message" : "");
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    const registering = mode === "register";
    $("#authTitle").textContent = registering ? "Join your circle" : "Welcome back";
    $("#authDescription").textContent = registering ? "Submit your details and a group officer will review your request." : "Sign in to continue to your group workspace.";
    $("#nameField").classList.toggle("hidden", !registering);
    $("#phoneField").classList.toggle("hidden", !registering);
    $("#nameField input").required = registering;
    $("#authForm [name=password]").autocomplete = registering ? "new-password" : "current-password";
    $("#authSubmit").innerHTML = registering ? "Submit request <span aria-hidden=\"true\">↗</span>" : "Sign in <span aria-hidden=\"true\">↗</span>";
    $("#authSwitchText").textContent = registering ? "Already approved?" : "New to Circle?";
    $("#authSwitch").textContent = registering ? "Back to sign in" : "Request access";
    showAuthMessage("");
  }

  function showAuth() {
    $("#appShell").classList.add("hidden");
    $("#authView").classList.remove("hidden");
  }

  function showShell() {
    $("#authView").classList.add("hidden");
    $("#appShell").classList.remove("hidden");
    $("#profileName").textContent = state.user.full_name || state.user.name || "Group member";
    $("#profileRole").textContent = roleNames[state.user.role] || state.user.role || "Member";
    $("#avatar").textContent = initials(state.user.full_name || state.user.name);
    $$(".role-admin").forEach((el) => el.classList.toggle("hidden", state.user.role !== "admin"));
    setApiStatus(true, "API connected");
  }

  async function loadGroupContext() {
    state.groups = [];
    if (state.user.role === "admin") {
      const response = await api("/api/groups?per_page=100");
      state.groups = response.data || [];
      const wanted = localStorage.getItem("circle.groupId");
      if (!state.groups.some((group) => String(group.id) === String(wanted))) {
        state.groupId = state.groups.length ? String(state.groups[0].id) : "";
      } else {
        state.groupId = String(wanted);
      }
      $("#groupSelectWrap").classList.remove("hidden");
      $("#groupSelect").innerHTML = '<option value="">Select a group</option>' + state.groups.map((group) =>
        '<option value="' + escapeHtml(group.id) + '">' + escapeHtml(group.name) + "</option>"
      ).join("");
      $("#groupSelect").value = state.groupId;
      if (state.groupId) localStorage.setItem("circle.groupId", state.groupId);
    } else {
      state.groupId = state.user.group_id == null ? "" : String(state.user.group_id);
      $("#groupSelectWrap").classList.add("hidden");
    }
    updateGroupBar();
  }

  function currentGroup() {
    return state.groups.find((group) => String(group.id) === state.groupId) || null;
  }

  function updateGroupBar() {
    const bar = $("#groupBar");
    if (!state.user || state.user.role === "admin" && !state.groupId || !state.user.group_id && state.user.role !== "admin") {
      bar.classList.add("hidden");
      return;
    }
    let group = currentGroup();
    if (!group && state.user.role !== "admin") group = { name: "Your group", location: "Group workspace" };
    $("#groupName").textContent = group ? group.name : "Select a group";
    $("#groupLocation").textContent = group ? (group.location || "Group workspace") : "Choose a group to view its dashboard";
    bar.classList.remove("hidden");
  }

  function queryGroup(extra) {
    const params = new URLSearchParams();
    if (state.groupId) params.set("group_id", state.groupId);
    Object.entries(extra || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") params.set(key, value);
    });
    const value = params.toString();
    return value ? "?" + value : "";
  }

  function canCreateMember() { return ["admin", "chairperson", "secretary"].includes(state.user.role); }
  function canManageMembers() { return ["admin", "chairperson"].includes(state.user.role); }
  function canDecideLoans() { return ["admin", "chairperson"].includes(state.user.role); }
  function canDecideRequests() { return state.user.role === "chairperson"; }
  function canRecordSavings() { return state.user.role === "treasurer"; }
  function canRecordRepayments() { return ["admin", "treasurer"].includes(state.user.role); }
  function canAssignFines() { return ["admin", "chairperson", "secretary"].includes(state.user.role); }
  function canUpdateFines() { return ["admin", "treasurer"].includes(state.user.role); }
  function canApplyLoan() { return ["admin", "chairperson", "treasurer", "secretary", "member"].includes(state.user.role); }
  function canRequestRepayment() { return ["member", "treasurer"].includes(state.user.role); }

  function actionButtons(view) {
    const actions = [];
    if (view === "members" && canCreateMember()) actions.push('<button class="button button-primary" data-open="member">＋ Add member</button>');
    if (view === "groups" && state.user.role === "admin") actions.push('<button class="button button-primary" data-open="group">＋ New group</button>');
    if (view === "savings" && canRecordSavings()) actions.push('<button class="button button-primary" data-open="saving">＋ Record contribution</button>');
    if (view === "loans" && canApplyLoan()) actions.push('<button class="button button-primary" data-open="loan">＋ New application</button>');
    if (view === "repayment-requests" && canRequestRepayment()) actions.push('<button class="button button-primary" data-open="repayment-request">＋ Request repayment</button>');
    if (view === "fines" && canAssignFines()) actions.push('<button class="button button-primary" data-open="fine">＋ Assign fine</button>');
    return actions.join("");
  }

  function setPageHeading(view) {
    const meta = viewMeta[view] || viewMeta.dashboard;
    $("#currentSection").textContent = meta[0];
    $("#pageTitle").textContent = meta[0];
    $("#pageEyebrow").textContent = meta[1];
    $("#pageSubtitle").textContent = meta[2];
    $("#headingActions").innerHTML = actionButtons(view);
    $$(".nav-item[data-view]").forEach((item) => item.classList.toggle("active", item.dataset.view === view));
  }

  function flattenSavings(groups) {
    return (groups || []).flatMap((member) => (member.savings || []).map((entry) => Object.assign({}, entry, {
      member_id: member.member_id, member_name: member.member_name
    })));
  }

  function flattenRequests(groups) {
    return (groups || []).flatMap((member) => (member.requests || []).map((entry) => Object.assign({}, entry, {
      member_id: member.member_id, member_name: member.member_name
    })));
  }

  function flattenFines(groups) {
    return (groups || []).flatMap((member) => (member.fines || []).map((entry) => Object.assign({}, entry, {
      member_id: member.member_id, member_name: member.member_name
    })));
  }

  function personCell(name, detail) {
    return '<div class="table-person"><span class="mini-avatar">' + escapeHtml(initials(name)) + '</span><span><strong>' +
      escapeHtml(name || "—") + "</strong>" + (detail ? "<small>" + escapeHtml(detail) + "</small>" : "") + "</span></div>";
  }

  function pill(status) {
    const key = String(status || "unknown").toLowerCase().replace(/[^a-z0-9_-]/g, "");
    return '<span class="pill pill-' + key + '">' + escapeHtml(status || "Unknown") + "</span>";
  }

  function rowAction(label, action, id, kind) {
    return '<button class="button button-small ' + (kind || "button-quiet") + '" data-action="' + escapeHtml(action) +
      '" data-id="' + escapeHtml(id) + '">' + escapeHtml(label) + "</button>";
  }

  function renderTable(title, subtitle, columns, rows, emptyText) {
    const head = columns.map((column) => "<th>" + escapeHtml(column.label) + "</th>").join("");
    const body = rows.length ? rows.map((row) => "<tr>" + columns.map((column) =>
      "<td>" + (column.render ? column.render(row) : escapeHtml(row[column.key])) + "</td>"
    ).join("") + "</tr>").join("") : '<tr><td class="table-empty" colspan="' + columns.length + '">' + escapeHtml(emptyText || "No records to show yet.") + "</td></tr>";
    return '<section class="panel table-panel"><div class="panel-head"><div><h3>' + escapeHtml(title) +
      '</h3><p>' + escapeHtml(subtitle) + '</p></div><span class="pill">' + rows.length + " records</span></div>" +
      '<div class="table-tools"><label class="search-box"><span>⌕</span><input data-table-search placeholder="Search this list" aria-label="Search table"></label></div>' +
      '<div class="table-scroll"><table><thead><tr>' + head + "</tr></thead><tbody>" + body +
      "</tbody></table></div><div class=\"table-foot\">Showing " + rows.length + " record" + (rows.length === 1 ? "" : "s") + "</div></section>";
  }

  function renderDashboard(data) {
    const summary = data.summary || {};
    const savings = flattenSavings(data.savings || []).sort((a, b) => String(b.transaction_date).localeCompare(String(a.transaction_date)));
    const members = data.members || [];
    const loans = data.loans || [];
    const pendingLoans = loans.filter((loan) => loan.status === "pending");
    const pendingRequests = flattenRequests(data.requests || []).filter((request) => request.status === "pending");
    const metrics = [
      ["Active members", amount(summary.active_members), "Current members in this circle", "♙"],
      ["Total savings", amount(summary.total_savings), "Contributions recorded to date", "◒"],
      ["Approved loans", amount(summary.approved_loan_principal), "Principal currently approved", "↗"],
      ["Unpaid fines", amount(summary.unpaid_fines), "Awaiting settlement", "⌁"]
    ];
    const cards = metrics.map((metric) => '<article class="metric-card"><div class="metric-top"><span>' + metric[0] +
      '</span><span class="metric-icon">' + metric[3] + '</span></div><div class="metric-value">' + metric[1] +
      '</div><div class="metric-foot">' + metric[2] + "</div></article>").join("");

    const byMonth = new Map();
    savings.forEach((item) => {
      const date = new Date(String(item.transaction_date || "").slice(0, 10) + "T00:00:00");
      if (Number.isNaN(date.getTime())) return;
      const key = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
      byMonth.set(key, (byMonth.get(key) || 0) + Number(item.amount || 0));
    });
    const months = [];
    for (let step = 5; step >= 0; step--) {
      const date = new Date();
      date.setDate(1);
      date.setMonth(date.getMonth() - step);
      const key = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
      months.push({ key, label: new Intl.DateTimeFormat(undefined, { month: "short" }).format(date), value: byMonth.get(key) || 0 });
    }
    const maxMonth = Math.max(1, ...months.map((month) => month.value));
    const chart = months.map((month) => '<div class="chart-column" title="' + escapeHtml(month.label + ": " + amount(month.value)) +
      '"><span class="chart-bar" style="height:' + Math.max(4, Math.round(month.value / maxMonth * 100)) + '%"></span><span class="chart-label">' +
      escapeHtml(month.label) + "</span></div>").join("");
    const recent = savings.slice(0, 5);
    const recentHtml = recent.length ? recent.map((item) => '<div class="activity-row"><span class="activity-mark">◒</span><span class="activity-copy"><strong>' +
      escapeHtml(item.member_name || "Member contribution") + '</strong><small>' + escapeHtml(shortDate(item.transaction_date)) +
      (item.note ? " · " + escapeHtml(item.note) : "") + '</small></span><span class="activity-value">+' + amount(item.amount) + "</span></div>").join("") :
      '<div class="empty-activity">New contributions will show here when they are recorded.</div>';
    const queue = '<div class="queue-summary"><div><span class="queue-number">' + (pendingLoans.length + pendingRequests.length) +
      '</span><span class="queue-copy">items to review</span></div><div class="queue-badges">' +
      '<span class="pill pill-pending">' + pendingLoans.length + " loan" + (pendingLoans.length === 1 ? "" : "s") + "</span>" +
      '<span class="pill pill-pending">' + pendingRequests.length + " repayment" + (pendingRequests.length === 1 ? "" : "s") + "</span></div></div>";
    const quick = [
      ["members", "♙", "View members", "People in your group"],
      ["savings", "◒", "Open savings", "Track contributions"],
      ["loans", "↗", "Review loans", "Applications and decisions"],
      ["repayment-requests", "↻", "Repayment queue", "Requests and approvals"]
    ].map((item) => '<button class="quick-action" data-view="' + item[0] + '"><span class="quick-icon">' + item[1] +
      '</span><span><strong>' + item[2] + "</strong><small>" + item[3] + "</small></span></button>").join("");

    $("#viewContent").innerHTML = '<div class="metric-grid">' + cards + '</div><div class="content-grid">' +
      '<section class="panel"><div class="panel-head"><div><h3>Savings rhythm</h3><p>Recorded contributions over the last six months</p></div><span class="pill pill-active">6 months</span></div>' +
      '<div class="chart-area"><div class="chart-bars">' + chart + '</div><div class="chart-legend"><span class="legend-swatch"></span>Monthly contributions</div></div></section>' +
      '<section class="panel"><div class="panel-head"><div><h3>Review queue</h3><p>Items waiting for a group decision</p></div><button class="panel-link" data-view="repayment-requests">Open queue →</button></div>' +
      queue + '<div class="quick-grid">' + quick + "</div></section></div>" +
      '<div class="content-grid"><section class="panel"><div class="panel-head"><div><h3>Recent contributions</h3><p>Latest savings recorded by your circle</p></div><button class="panel-link" data-view="savings">All savings →</button></div>' +
      '<div class="activity-list">' + recentHtml + "</div></section>" +
      '<section class="panel"><div class="panel-head"><div><h3>Circle at a glance</h3><p>Membership and lending activity</p></div></div>' +
      '<div class="glance-list"><div class="glance-row"><span>Members listed</span><strong>' + members.length +
      '</strong></div><div class="glance-row"><span>Loan applications</span><strong>' + loans.length +
      '</strong></div><div class="glance-row"><span>Pending approvals</span><strong>' + (pendingLoans.length + pendingRequests.length) +
      '</strong></div></div></section></div>';
  }

  function tableFor(view, rawData) {
    let rows = rawData || [];
    let columns = [];
    let title = "";
    let subtitle = "";
    if (view === "members") {
      title = "Member directory";
      subtitle = "Group members and account status.";
      columns = [
        { label: "Member", render: (r) => personCell(r.full_name, r.email) },
        { label: "Phone", render: (r) => escapeHtml(r.phone || "—") },
        { label: "Role", render: (r) => '<span class="role-label">' + escapeHtml(roleNames[r.role] || r.role) + "</span>" },
        { label: "Status", render: (r) => pill(r.status) },
        { label: "Joined", render: (r) => escapeHtml(shortDate(r.created_at)) },
        { label: "Actions", render: (r) => canManageMembers() && r.role === "member" ?
          rowAction(r.status === "active" ? "Suspend" : "Approve", "member-status", r.id, r.status === "active" ? "button-light" : "button-success") : "—" }
      ];
    } else if (view === "savings") {
      rows = flattenSavings(rows).sort((a, b) => String(b.transaction_date).localeCompare(String(a.transaction_date)));
      title = "Contribution ledger";
      subtitle = "Recorded savings by member and meeting date.";
      columns = [
        { label: "Member", render: (r) => personCell(r.member_name, "Member ID " + r.member_id) },
        { label: "Amount", render: (r) => '<strong>' + amount(r.amount) + "</strong>" },
        { label: "Date", render: (r) => escapeHtml(shortDate(r.transaction_date)) },
        { label: "Note", render: (r) => escapeHtml(r.note || "—") },
        { label: "Recorded by", render: (r) => escapeHtml(r.recorded_by || "—") }
      ];
    } else if (view === "loans") {
      title = "Loan applications";
      subtitle = "Applications, decisions and current status.";
      columns = [
        { label: "Borrower", render: (r) => personCell(r.member_name, "Loan #" + r.id) },
        { label: "Principal", render: (r) => '<strong>' + amount(r.principal) + "</strong>" },
        { label: "Rate", render: (r) => escapeHtml(amount(r.interest_rate)) + "%" },
        { label: "Purpose", render: (r) => escapeHtml(r.purpose || "—") },
        { label: "Requested", render: (r) => escapeHtml(shortDate(r.requested_at)) },
        { label: "Status", render: (r) => pill(r.status) },
        { label: "Actions", render: (r) => canDecideLoans() && r.status === "pending" ?
          '<div class="row-actions">' + rowAction("Approve", "loan-decision", r.id, "button-success") + rowAction("Reject", "loan-decision", r.id, "button-danger") + "</div>" : "—" }
      ];
    } else if (view === "repayment-requests") {
      rows = flattenRequests(rows).sort((a, b) => String(b.requested_at).localeCompare(String(a.requested_at)));
      title = "Repayment review";
      subtitle = "Member requests awaiting approval or recording.";
      columns = [
        { label: "Borrower", render: (r) => personCell(r.member_name, "Request #" + r.request_id) },
        { label: "Loan", render: (r) => escapeHtml("#" + r.loan_id) },
        { label: "Amount", render: (r) => '<strong>' + amount(r.amount) + "</strong>" },
        { label: "Requested", render: (r) => escapeHtml(shortDate(r.requested_at)) },
        { label: "Status", render: (r) => pill(r.status) },
        { label: "Actions", render: (r) => {
          const actions = [];
          if (canDecideRequests() && r.status === "pending") {
            actions.push(rowAction("Approve", "request-decision", r.request_id, "button-success"));
            actions.push(rowAction("Reject", "request-decision", r.request_id, "button-danger"));
          }
          if (canRecordRepayments() && r.status === "approved") actions.push(rowAction("Record payment", "record-repayment", r.request_id, "button-light"));
          return actions.length ? '<div class="row-actions">' + actions.join("") + "</div>" : "—";
        } }
      ];
    } else if (view === "repayments") {
      title = "Payments received";
      subtitle = "Recorded repayments against approved loans.";
      columns = [
        { label: "Borrower", render: (r) => personCell(r.member_name, "Loan #" + r.loan_id) },
        { label: "Amount", render: (r) => '<strong>' + amount(r.amount) + "</strong>" },
        { label: "Paid on", render: (r) => escapeHtml(shortDate(r.paid_on)) },
        { label: "Received by", render: (r) => escapeHtml(r.received_by || "—") }
      ];
    } else if (view === "fines") {
      rows = flattenFines(rows).sort((a, b) => String(b.assigned_on).localeCompare(String(a.assigned_on)));
      title = "Fine register";
      subtitle = "Assigned fines and settlement status.";
      columns = [
        { label: "Member", render: (r) => personCell(r.member_name, "Fine #" + r.id) },
        { label: "Reason", render: (r) => escapeHtml(r.reason) },
        { label: "Amount", render: (r) => '<strong>' + amount(r.amount) + "</strong>" },
        { label: "Assigned", render: (r) => escapeHtml(shortDate(r.assigned_on)) },
        { label: "Status", render: (r) => pill(r.status) },
        { label: "Actions", render: (r) => canUpdateFines() && r.status === "unpaid" ?
          '<div class="row-actions">' + rowAction("Mark paid", "fine-status", r.id, "button-success") + rowAction("Waive", "fine-status", r.id, "button-light") + "</div>" : "—" }
      ];
    } else if (view === "groups") {
      title = "Savings groups";
      subtitle = "Groups available in your administrator workspace.";
      columns = [
        { label: "Group", render: (r) => personCell(r.name, r.location) },
        { label: "Meeting day", render: (r) => escapeHtml(r.meeting_day || "—") },
        { label: "Share value", render: (r) => escapeHtml(amount(r.share_value)) },
        { label: "Created", render: (r) => escapeHtml(shortDate(r.created_at)) },
        { label: "Members", render: (r) => escapeHtml(r.member_count == null ? "—" : r.member_count) },
        { label: "Actions", render: (r) => '<button class="button button-small button-quiet" data-action="select-group" data-id="' + escapeHtml(r.id) + '">Open group</button>' }
      ];
    } else if (view === "audit") {
      title = "Recent activity";
      subtitle = "Security and finance events recorded by the API.";
      columns = [
        { label: "Actor", render: (r) => personCell(r.actor_name || "System", r.user_id ? "Account #" + r.user_id : "Unauthenticated") },
        { label: "Action", render: (r) => escapeHtml(String(r.action || "").replace(/_/g, " ")) },
        { label: "Record", render: (r) => escapeHtml((r.entity || "event") + (r.entity_id ? " #" + r.entity_id : "")) },
        { label: "Details", render: (r) => escapeHtml(r.details || "—") },
        { label: "Time", render: (r) => escapeHtml(shortDate(r.created_at)) }
      ];
    }
    const table = renderTable(title, subtitle, columns, rows, "There are no records here yet.");
    const note = view === "audit" ? '<div class="notice-card"><span>ⓘ</span><span><strong>Audit history</strong>This is the application activity log. It records actions handled by the API.</span></div>' : "";
    return table + note;
  }

  function requestPath(view) {
    if (view === "members") return "/api/members" + queryGroup();
    if (view === "savings") return "/api/savings" + queryGroup();
    if (view === "loans") return "/api/loans" + queryGroup({ per_page: 100 });
    if (view === "repayment-requests") return "/api/repayment-requests" + queryGroup();
    if (view === "repayments") return "/api/repayments" + queryGroup();
    if (view === "fines") return "/api/fines" + queryGroup();
    if (view === "groups") return "/api/groups?per_page=100";
    if (view === "audit") return "/api/admin/audit-logs?limit=100";
    return "";
  }

  async function loadView(view) {
    if (!viewMeta[view]) view = "dashboard";
    state.currentView = view;
    setPageHeading(view);
    $("#sidebar").classList.remove("mobile-open");
    updateGroupBar();
    if (state.user.role === "admin" && !state.groupId && view !== "groups" && view !== "audit") {
      $("#viewContent").innerHTML = '<div class="empty-state"><div><strong>Select a group to get started</strong><p>Create a group or choose one from the selector above to view its activity.</p><button class="button button-primary" data-view="groups">Manage groups</button></div></div>';
      return;
    }
    if (view === "dashboard") {
      await loadDashboard();
      return;
    }
    $("#viewContent").innerHTML = '<div class="loading-state">Loading your group records…</div>';
    try {
      const result = await api(requestPath(view));
      state.viewData = result.data || [];
      $("#viewContent").innerHTML = tableFor(view, state.viewData);
    } catch (error) {
      $("#viewContent").innerHTML = '<div class="error-state"><div><strong>Could not load this view</strong><p>' + escapeHtml(error.message) +
        '</p><button class="button button-light" data-retry>Try again</button></div></div>';
    }
  }

  async function loadDashboard() {
    if (!state.groupId) {
      $("#viewContent").innerHTML = '<div class="empty-state"><div><strong>No group selected</strong><p>Select a group above to see its savings and lending activity.</p></div></div>';
      return;
    }
    $("#viewContent").innerHTML = '<div class="loading-state">Gathering your group snapshot…</div>';
    try {
      const groupId = state.groupId;
      const results = await Promise.all([
        api("/api/reports/group-summary" + queryGroup()),
        api("/api/members" + queryGroup()),
        api("/api/savings" + queryGroup()),
        api("/api/loans" + queryGroup({ per_page: 100 })),
        api("/api/repayment-requests" + queryGroup())
      ]);
      if (groupId !== state.groupId || state.currentView !== "dashboard") return;
      renderDashboard({
        summary: results[0].data || {},
        members: results[1].data || [],
        savings: results[2].data || [],
        loans: results[3].data || [],
        requests: results[4].data || []
      });
    } catch (error) {
      $("#viewContent").innerHTML = '<div class="error-state"><div><strong>Could not load your group snapshot</strong><p>' + escapeHtml(error.message) +
        '</p><button class="button button-light" data-retry>Try again</button></div></div>';
    }
  }

  function showModal(title, description, fields, action, submitLabel) {
    state.modalAction = action;
    const formFields = fields.map((field) => {
      let control = "";
      if (field.type === "select") {
        control = '<select name="' + escapeHtml(field.name) + '" ' + (field.required === false ? "" : "required") + ">" +
          (field.options || []).map((option) => '<option value="' + escapeHtml(option.value) + '">' + escapeHtml(option.label) + "</option>").join("") + "</select>";
      } else if (field.type === "textarea") {
        control = '<textarea name="' + escapeHtml(field.name) + '" maxlength="' + escapeHtml(field.maxlength || 255) + '" ' +
          (field.required === false ? "" : "required") + ">" + escapeHtml(field.value || "") + "</textarea>";
      } else {
        control = '<input name="' + escapeHtml(field.name) + '" type="' + escapeHtml(field.type || "text") + '" ' +
          (field.value !== undefined ? 'value="' + escapeHtml(field.value) + '" ' : "") +
          (field.min !== undefined ? 'min="' + escapeHtml(field.min) + '" ' : "") +
          (field.max !== undefined ? 'max="' + escapeHtml(field.max) + '" ' : "") +
          (field.step !== undefined ? 'step="' + escapeHtml(field.step) + '" ' : "") +
          (field.maxlength ? 'maxlength="' + escapeHtml(field.maxlength) + '" ' : "") +
          (field.autocomplete ? 'autocomplete="' + escapeHtml(field.autocomplete) + '" ' : "") +
          (field.required === false ? "" : "required") + ">";
      }
      return '<label class="field">' + escapeHtml(field.label) + control + (field.hint ? '<small class="field-hint">' + escapeHtml(field.hint) + "</small>" : "") + "</label>";
    }).join("");
    $("#modalRoot").innerHTML = '<div class="modal-backdrop" data-dismiss-modal><section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modalTitle">' +
      '<div class="modal-head"><div><h2 id="modalTitle">' + escapeHtml(title) + '</h2><p>' + escapeHtml(description || "") +
      '</p></div><button class="modal-close" type="button" data-dismiss-modal aria-label="Close">×</button></div>' +
      '<form id="modalForm" class="modal-form">' + formFields + '<p id="modalMessage" class="form-message"></p><div class="modal-actions">' +
      '<button class="button button-light" type="button" data-dismiss-modal>Cancel</button><button class="button button-primary" type="submit">' +
      escapeHtml(submitLabel || "Save") + "</button></div></form></section></div>";
    const first = $("#modalForm input, #modalForm select, #modalForm textarea");
    if (first) first.focus();
  }

  function closeModal() {
    $("#modalRoot").innerHTML = "";
    state.modalAction = null;
  }

  function defaultDate() {
    const date = new Date();
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function memberOptions(list) {
    return (list || []).filter((item) => item.role === "member" && item.status === "active").map((item) => ({
      value: item.id, label: item.full_name + " · #" + item.id
    }));
  }

  async function openAddMember() {
    const groups = state.user.role === "admin" ? state.groups : [{ id: state.groupId, name: currentGroup()?.name || "Current group" }];
    showModal("Add a member", "New accounts are created as active group members.", [
      { name: "full_name", label: "Full name", maxlength: 120 },
      { name: "email", label: "Email address", type: "email", maxlength: 190 },
      { name: "phone", label: "Phone number", required: false, maxlength: 30 },
      { name: "password", label: "Temporary password", type: "password", min: 8, autocomplete: "new-password", hint: "Share the temporary password directly with the member." },
      { name: "group_id", label: "Group", type: "select", options: groups.map((g) => ({ value: g.id, label: g.name })) }
    ], async (form) => api("/api/members", { method: "POST", body: form }));
  }

  function openAddGroup() {
    showModal("Create a group", "Set up a new savings circle.", [
      { name: "name", label: "Group name", maxlength: 120 },
      { name: "location", label: "Location", maxlength: 180 },
      { name: "meeting_day", label: "Meeting day", required: false, maxlength: 20 },
      { name: "share_value", label: "Share value", type: "number", min: 0, step: "0.01", value: "0" }
    ], async (form) => api("/api/groups", { method: "POST", body: form }));
  }

  async function openAddSaving() {
    const result = await api("/api/savings/members");
    const options = (result.data || []).map((member) => ({ value: member.member_id, label: member.full_name }));
    if (!options.length) throw new Error("There are no active members available for a contribution.");
    showModal("Record a contribution", "Enter the amount and meeting date for this savings entry.", [
      { name: "member_id", label: "Member", type: "select", options },
      { name: "amount", label: "Amount", type: "number", min: 0.01, step: "0.01" },
      { name: "transaction_date", label: "Contribution date", type: "date", value: defaultDate() },
      { name: "note", label: "Note", type: "textarea", required: false, maxlength: 255 }
    ], async (form) => api("/api/savings", { method: "POST", body: form }));
  }

  async function openAddLoan() {
    const fields = [
      { name: "principal", label: "Requested amount", type: "number", min: 0.01, step: "0.01" },
      { name: "interest_rate", label: "Interest rate (%)", type: "number", min: 0, max: 999.99, step: "0.01", value: "5" },
      { name: "purpose", label: "Purpose", type: "textarea", maxlength: 255 }
    ];
    if (state.user.role !== "member") {
      const result = await api("/api/members" + queryGroup());
      const options = memberOptions(result.data);
      if (!options.length) throw new Error("There are no active members available for a loan application.");
      fields.unshift({ name: "member_id", label: "Borrower", type: "select", options });
    }
    showModal("New loan application", "Submit an application for review by your group.", fields, async (form) => api("/api/loans", { method: "POST", body: form }));
  }

  async function openRepaymentRequest() {
    const result = await api("/api/loans" + queryGroup({ status: "approved", per_page: 100 }));
    const options = (result.data || []).map((loan) => ({
      value: loan.id, label: "Loan #" + loan.id + " · " + (loan.member_name || "Member") + " · " + amount(loan.principal)
    }));
    if (!options.length) throw new Error("There are no approved loans available for a repayment request.");
    showModal("Request a repayment", "A chairperson reviews the request before it can be recorded.", [
      { name: "loan_id", label: "Approved loan", type: "select", options },
      { name: "amount", label: "Amount requested", type: "number", min: 0.01, step: "0.01" }
    ], async (form) => api("/api/repayment-requests", { method: "POST", body: form }));
  }

  async function openAddFine() {
    const result = await api("/api/members" + queryGroup());
    const options = memberOptions(result.data);
    if (!options.length) throw new Error("There are no active members available for a fine.");
    showModal("Assign a fine", "Record the reason, amount and date.", [
      { name: "member_id", label: "Member", type: "select", options },
      { name: "reason", label: "Reason", maxlength: 255 },
      { name: "amount", label: "Amount", type: "number", min: 0.01, step: "0.01" },
      { name: "assigned_on", label: "Date assigned", type: "date", value: defaultDate() }
    ], async (form) => api("/api/fines", { method: "POST", body: form }));
  }

  function openSettings() {
    showModal("API connection", "Use the base URL where the PHP API is hosted.", [
      { name: "api_url", label: "API base URL", value: state.apiBase, required: false, maxlength: 300, hint: "Example: https://your-api.example.com" }
    ], async (form) => {
      const base = safeBase(form.api_url);
      state.apiBase = base;
      if (base) localStorage.setItem("circle.apiBase", base); else localStorage.removeItem("circle.apiBase");
      setApiStatus(false, base ? "API URL saved" : "API not connected");
      return { success: true, message: "API address saved." };
    }, "Save address");
  }

  function actionSucceeded(result) {
    toast(result.message || "Saved successfully.");
    closeModal();
    loadView(state.currentView);
  }

  async function handleTableAction(button) {
    const id = button.dataset.id;
    const action = button.dataset.action;
    if (action === "select-group") {
      state.groupId = String(id);
      localStorage.setItem("circle.groupId", state.groupId);
      $("#groupSelect").value = state.groupId;
      updateGroupBar();
      loadView("dashboard");
      return;
    }
    if (action === "member-status") {
      const row = state.viewData.find((item) => String(item.id) === String(id));
      const nextStatus = row && row.status === "active" ? "suspended" : "active";
      if (!window.confirm((nextStatus === "active" ? "Approve" : "Suspend") + " this member?")) return;
      const result = await api("/api/members/" + encodeURIComponent(id) + "/approval", { method: "PUT", body: { status: nextStatus } });
      toast(result.message || "Member status updated.");
      await loadView(state.currentView);
      return;
    }
    if (action === "loan-decision") {
      const decision = button.textContent.trim().toLowerCase() === "approve" ? "approved" : "rejected";
      if (!window.confirm("Save this loan as " + decision + "?")) return;
      const result = await api("/api/loans/" + encodeURIComponent(id) + "/decision", { method: "PUT", body: { status: decision } });
      toast(result.message || "Loan decision saved.");
      await loadView(state.currentView);
      return;
    }
    if (action === "request-decision") {
      const decision = button.textContent.trim().toLowerCase() === "approve" ? "approved" : "rejected";
      const note = window.prompt("Optional note for this repayment decision:", "");
      if (note === null) return;
      const result = await api("/api/repayment-requests/" + encodeURIComponent(id) + "/decision", { method: "PUT", body: { status: decision, decision_note: note || null } });
      toast(result.message || "Repayment decision saved.");
      await loadView(state.currentView);
      return;
    }
    if (action === "record-repayment") {
      showModal("Record a payment", "The amount will match the approved repayment request.", [
        { name: "paid_on", label: "Payment date", type: "date", value: defaultDate() }
      ], async (form) => api("/api/repayments", { method: "POST", body: { request_id: id, paid_on: form.paid_on } }), "Record payment");
      return;
    }
    if (action === "fine-status") {
      const status = button.textContent.trim().toLowerCase() === "waive" ? "waived" : "paid";
      if (!window.confirm("Mark this fine as " + status + "?")) return;
      const result = await api("/api/fines/" + encodeURIComponent(id), { method: "PUT", body: { status } });
      toast(result.message || "Fine updated.");
      await loadView(state.currentView);
    }
  }

  function installEvents() {
    $("#authSwitch").addEventListener("click", () => setAuthMode(state.authMode === "login" ? "register" : "login"));
    $("#authSettings").addEventListener("click", openSettings);
    $("#settingsButton").addEventListener("click", openSettings);
    $("#logoutButton").addEventListener("click", () => {
      clearSession();
      showAuth();
      showAuthMessage("You have signed out.", true);
    });
    $("#profileButton").addEventListener("click", () => {
      showModal("Signed-in profile", "Your access is managed by your group administrator.", [
        { name: "name", label: "Name", value: state.user?.full_name || "", required: false },
        { name: "role", label: "Role", value: roleNames[state.user?.role] || state.user?.role || "", required: false }
      ], async () => ({ success: true, message: "Profile details are read-only in this workspace." }), "Done");
      const form = $("#modalForm");
      if (form) $$("input", form).forEach((input) => { input.readOnly = true; });
    });
    $("#menuButton").addEventListener("click", () => $("#sidebar").classList.toggle("mobile-open"));
    $("#groupSelect").addEventListener("change", (event) => {
      state.groupId = event.target.value;
      if (state.groupId) localStorage.setItem("circle.groupId", state.groupId);
      updateGroupBar();
      loadView("dashboard");
    });
    $("#mainNav").addEventListener("click", (event) => {
      const item = event.target.closest("[data-view]");
      if (item) loadView(item.dataset.view);
    });
    $("#headingActions").addEventListener("click", async (event) => {
      const button = event.target.closest("[data-open]");
      if (!button) return;
      try {
        if (button.dataset.open === "member") await openAddMember();
        if (button.dataset.open === "group") openAddGroup();
        if (button.dataset.open === "saving") await openAddSaving();
        if (button.dataset.open === "loan") await openAddLoan();
        if (button.dataset.open === "repayment-request") await openRepaymentRequest();
        if (button.dataset.open === "fine") await openAddFine();
      } catch (error) { toast(error.message, true); }
    });
    $("#viewContent").addEventListener("click", async (event) => {
      const viewButton = event.target.closest("[data-view]");
      if (viewButton) { loadView(viewButton.dataset.view); return; }
      const retry = event.target.closest("[data-retry]");
      if (retry) { loadView(state.currentView); return; }
      const action = event.target.closest("[data-action]");
      if (action) {
        action.disabled = true;
        try { await handleTableAction(action); } catch (error) { toast(error.message, true); action.disabled = false; }
      }
    });
    $("#viewContent").addEventListener("input", (event) => {
      if (!event.target.matches("[data-table-search]")) return;
      const value = event.target.value.toLowerCase().trim();
      $$("tbody tr").forEach((row) => { row.classList.toggle("hidden", value && !row.textContent.toLowerCase().includes(value)); });
    });
    $("#modalRoot").addEventListener("click", (event) => {
      if (event.target.matches("[data-dismiss-modal]")) closeModal();
    });
    $("#modalRoot").addEventListener("submit", async (event) => {
      if (event.target.id !== "modalForm") return;
      event.preventDefault();
      const form = Object.fromEntries(new FormData(event.target).entries());
      const button = $('button[type="submit"]', event.target);
      const message = $("#modalMessage", event.target);
      button.disabled = true;
      try {
        const result = await state.modalAction(form);
        actionSucceeded(result || {});
        if (form.api_url !== undefined && state.token) {
          try { await refreshSession(); } catch (error) { toast(error.message, true); }
        }
      } catch (error) {
        message.textContent = error.message;
        button.disabled = false;
      }
    });
    $("#authForm").addEventListener("submit", async (event) => {
      event.preventDefault();
      showAuthMessage("");
      const form = Object.fromEntries(new FormData(event.target).entries());
      const button = $("#authSubmit");
      button.disabled = true;
      try {
        if (state.authMode === "register") {
          const result = await api("/api/register", { method: "POST", body: form });
          event.target.reset();
          showAuthMessage(result.message || "Your access request was submitted.", true);
        } else {
          const result = await api("/api/login", { method: "POST", body: { email: form.email, password: form.password } });
          state.token = result.data.token;
          state.user = result.data.user;
          sessionStorage.setItem("circle.token", state.token);
          await loadGroupContext();
          showShell();
          await loadView("dashboard");
        }
      } catch (error) {
        showAuthMessage(error.message);
      } finally {
        button.disabled = false;
      }
    });
  }

  async function refreshSession() {
    if (!state.apiBase || !state.token) return;
    const result = await api("/api/me");
    state.user = result.data;
    await loadGroupContext();
    showShell();
    await loadView(state.currentView);
  }

  async function restoreSession() {
    setApiStatus(false, state.apiBase ? "API URL saved" : "API not connected");
    if (!state.token || !state.apiBase) {
      showAuth();
      return;
    }
    try {
      const result = await api("/api/me");
      state.user = result.data;
      await loadGroupContext();
      showShell();
      await loadView("dashboard");
    } catch (_) {
      clearSession();
      showAuth();
    }
  }

  installEvents();
  setAuthMode("login");
  restoreSession();
})();
