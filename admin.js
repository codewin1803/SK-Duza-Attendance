let adminBranches = [];
let adminStaff = [];
let adminLogs = [];

const adminMsg = document.getElementById("adminMsg");
const managerBranchSelect = document.getElementById("managerBranch");
const staffBranchSelect = document.getElementById("staffBranch");
const logsBody = document.getElementById("logsBody");

function populateBranchDropdowns() {
  const optionsHtml = adminBranches
    .map((b) => `<option value="${b.id}">${b.name}</option>`)
    .join("");
  if (managerBranchSelect) managerBranchSelect.innerHTML = optionsHtml;
  if (staffBranchSelect) staffBranchSelect.innerHTML = optionsHtml;
}

function renderLogsTable() {
  if (!logsBody) return;

  const staffMap = Object.fromEntries(adminStaff.map((s) => [s.id, s.full_name]));
  const branchMap = Object.fromEntries(adminBranches.map((b) => [b.id, b.name]));

  logsBody.innerHTML = adminLogs
    .map((row) => {
      const inTime = row.clock_in_time
        ? new Date(row.clock_in_time).toLocaleTimeString()
        : "-";
      const outTime = row.clock_out_time
        ? new Date(row.clock_out_time).toLocaleTimeString()
        : "-";
      const lateInfo = row.is_late
        ? `Late: ${row.late_reason || "No reason"} (${row.informed_manager || "N/A"})`
        : "On time";

      return `
        <tr>
          <td>${row.work_date || "-"}</td>
          <td>${staffMap[row.staff_id] || row.staff_id}</td>
          <td>${branchMap[row.branch_id] || row.branch_id}</td>
          <td>${inTime}</td>
          <td>${lateInfo}</td>
          <td>${outTime}</td>
          <td>${row.off_site_clock_out ? "Yes" : "No"}</td>
        </tr>
      `;
    })
    .join("");
}

async function loadAdminData() {
  const [{ data: bData, error: bErr }, { data: sData, error: sErr }, { data: lData, error: lErr }] =
    await Promise.all([
      sbClient.from("branches").select("*").order("name"),
      sbClient.from("staff").select("*").order("full_name"),
      sbClient
        .from("attendance")
        .select("*")
        .order("work_date", { ascending: false })
        .limit(200)
    ]);

  if (bErr || sErr || lErr) {
    const errMsg = (bErr || sErr || lErr).message;
    if (adminMsg) adminMsg.textContent = `Error loading admin data: ${errMsg}`;
    return;
  }

  adminBranches = bData || [];
  adminStaff = sData || [];
  adminLogs = lData || [];

  populateBranchDropdowns();
  renderLogsTable();

  if (adminMsg) {
    adminMsg.textContent = `Loaded ${adminBranches.length} branches, ${adminStaff.length} staff, and ${adminLogs.length} attendance records.`;
  }
}

const addBranchBtn = document.getElementById("addBranchBtn");
if (addBranchBtn) {
  addBranchBtn.addEventListener("click", async () => {
    const name = document.getElementById("branchName").value.trim();
    const latitude = parseFloat(document.getElementById("branchLat").value);
    const longitude = parseFloat(document.getElementById("branchLng").value);
    const radius_km = parseFloat(document.getElementById("branchRadius").value);
    const resumptionVal = document.getElementById("branchResumption").value || "08:00";
    const resumption_time =
      resumptionVal.length === 5 ? `${resumptionVal}:00` : resumptionVal;

    if (!name || Number.isNaN(latitude) || Number.isNaN(longitude)) {
      adminMsg.textContent =
        "Please enter a branch name and valid numeric latitude and longitude.";
      return;
    }

    const { error } = await sbClient.from("branches").insert([
      {
        name,
        latitude,
        longitude,
        radius_km: Number.isNaN(radius_km) ? 0.03 : radius_km,
        resumption_time
      }
    ]);

    if (error) {
      adminMsg.textContent = `Error adding branch: ${error.message}`;
      return;
    }

    document.getElementById("branchName").value = "";
    document.getElementById("branchLat").value = "";
    document.getElementById("branchLng").value = "";
    adminMsg.textContent = `Branch "${name}" added.`;
    await loadAdminData();
  });
}

const addManagerBtn = document.getElementById("addManagerBtn");
if (addManagerBtn) {
  addManagerBtn.addEventListener("click", async () => {
    const name = document.getElementById("managerName").value.trim();
    const phone_number = document.getElementById("managerPhone").value.trim();
    const branch_id = managerBranchSelect ? managerBranchSelect.value : "";

    if (!name || !phone_number || !branch_id) {
      adminMsg.textContent = "Please enter manager name, phone number, and branch.";
      return;
    }

    const { error } = await sbClient
      .from("managers")
      .insert([{ name, phone_number, branch_id }]);

    if (error) {
      adminMsg.textContent = `Error adding manager: ${error.message}`;
      return;
    }

    document.getElementById("managerName").value = "";
    document.getElementById("managerPhone").value = "";
    adminMsg.textContent = `Manager "${name}" added.`;
  });
}

const addStaffBtn = document.getElementById("addStaffBtn");
if (addStaffBtn) {
  addStaffBtn.addEventListener("click", async () => {
    const full_name = document.getElementById("staffName").value.trim();
    const email = document.getElementById("staffEmail").value.trim();
    const branch_id = staffBranchSelect ? staffBranchSelect.value : "";

    if (!full_name || !email || !branch_id) {
      adminMsg.textContent = "Please enter staff full name, email, and branch.";
      return;
    }

    const { error } = await sbClient.from("staff").insert([
      {
        id: crypto.randomUUID(),
        full_name,
        email,
        branch_id
      }
    ]);

    if (error) {
      adminMsg.textContent = `Error adding staff: ${error.message}`;
      return;
    }

    document.getElementById("staffName").value = "";
    document.getElementById("staffEmail").value = "";
    adminMsg.textContent = `Staff member "${full_name}" added.`;
    await loadAdminData();
  });
}

const exportCsvBtn = document.getElementById("exportCsvBtn");
if (exportCsvBtn) {
  exportCsvBtn.addEventListener("click", () => {
    const staffMap = Object.fromEntries(adminStaff.map((s) => [s.id, s.full_name]));
    const branchMap = Object.fromEntries(adminBranches.map((b) => [b.id, b.name]));

    const headers = [
      "Date",
      "Staff",
      "Branch",
      "Clock In",
      "Is Late",
      "Late Reason",
      "Informed Manager",
      "Clock Out",
      "Off-Site Clock Out"
    ];

    const rows = adminLogs.map((r) => [
      r.work_date || "",
      staffMap[r.staff_id] || r.staff_id,
      branchMap[r.branch_id] || r.branch_id,
      r.clock_in_time || "",
      r.is_late ? "Yes" : "No",
      (r.late_reason || "").replace(/"/g, '""'),
      (r.informed_manager || "").replace(/"/g, '""'),
      r.clock_out_time || "",
      r.off_site_clock_out ? "Yes" : "No"
    ]);

    const csvContent = [headers, ...rows]
      .map((line) => line.map((cell) => `"${cell}"`).join(","))
      .join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sk-duza-attendance-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });
}

const signOutBtn = document.getElementById("signOutBtn");
if (signOutBtn) {
  signOutBtn.addEventListener("click", async () => {
    await sbClient.auth.signOut();
    window.location.href = "index.html";
  });
}

async function initAdminPage() {
  const { data } = await sbClient.auth.getSession();
  if (!data || !data.session) {
    window.location.href = "index.html";
    return;
  }
  await loadAdminData();
}

initAdminPage();