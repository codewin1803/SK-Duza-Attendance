let branches = [];
let staffList = [];
let managers = [];
let selectedStaff = null;
let selectedBranch = null;
let todayRecord = null;
let pendingLateCoords = null;

const staffSelect = document.getElementById("staffSelect");
const statusBox = document.getElementById("statusBox");
const clockBtn = document.getElementById("clockBtn");
const lateBox = document.getElementById("lateBox");
const lateReasonInput = document.getElementById("lateReason");
const informedManagerSelect = document.getElementById("informedManager");
const submitLateBtn = document.getElementById("submitLateBtn");
const photoInput = document.getElementById("photoInput");
const avatarPreview = document.getElementById("avatarPreview");
const analysisText = document.getElementById("analysisText");
const preResumptionBanner = document.getElementById("preResumptionBanner");
const clockOutReminder = document.getElementById("clockOutReminder");

const adminLoginToggleBtn = document.getElementById("adminLoginToggleBtn");
const adminLoginBox = document.getElementById("adminLoginBox");
const adminLoginSubmitBtn = document.getElementById("adminLoginSubmitBtn");
const adminEmailInput = document.getElementById("adminEmail");
const adminPasswordInput = document.getElementById("adminPassword");

function getDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getCurrentPositionAsync() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation is not supported on this device."));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0
    });
  });
}

function getTodayDateStr() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function setAvatarImage(url) {
  if (!avatarPreview) return;
  if (url) {
    avatarPreview.src = url;
  } else {
    avatarPreview.removeAttribute("src");
  }
}

function isPastResumption(resumptionTimeStr) {
  if (!resumptionTimeStr) return false;
  const [hh, mm] = resumptionTimeStr.split(":").map(Number);
  const now = new Date();
  const target = new Date();
  target.setHours(hh, mm || 0, 0, 0);
  return now > target;
}

function updateReminders() {
  const now = new Date();
  const after530 = now.getHours() > 17 || (now.getHours() === 17 && now.getMinutes() >= 30);
  if (clockOutReminder) {
    clockOutReminder.style.display =
      after530 && todayRecord && todayRecord.clock_in_time && !todayRecord.clock_out_time
        ? "block"
        : "none";
  }

  if (!preResumptionBanner) return;

  if (!selectedBranch || !selectedBranch.resumption_time || (todayRecord && todayRecord.clock_in_time)) {
    preResumptionBanner.style.display = "none";
    return;
  }

  const [hh, mm] = selectedBranch.resumption_time.split(":").map(Number);
  const resumption = new Date();
  resumption.setHours(hh, mm || 0, 0, 0);
  const fiveMinsBefore = new Date(resumption.getTime() - 5 * 60 * 1000);

  if (now >= fiveMinsBefore && now <= resumption) {
    const branchManagers = managers.filter((m) => m.branch_id === selectedBranch.id);
    const linksHtml = branchManagers
      .map((m) => `<a href="tel:${m.phone_number}">Call ${m.name}</a>`)
      .join(" | ");
    preResumptionBanner.innerHTML = `Resumption is in 5 minutes or less. ${linksHtml || "Manager contact not set."}`;
    preResumptionBanner.style.display = "block";
  } else {
    preResumptionBanner.style.display = "none";
  }
}

function updateButtonState() {
  clockBtn.classList.remove("clock-out", "done", "pulsing");
  if (lateBox) lateBox.style.display = "none";

  if (!selectedStaff || !selectedBranch) {
    clockBtn.disabled = true;
    clockBtn.textContent = "CLOCK IN";
    return;
  }

  clockBtn.disabled = false;

  if (!todayRecord || !todayRecord.clock_in_time) {
    clockBtn.textContent = "CLOCK IN";
    clockBtn.classList.add("pulsing");
  } else if (!todayRecord.clock_out_time) {
    clockBtn.textContent = "CLOCK OUT";
    clockBtn.classList.add("clock-out", "pulsing");
  } else {
    clockBtn.textContent = "DONE";
    clockBtn.classList.add("done");
    clockBtn.disabled = true;
  }
  updateReminders();
}

async function checkExistingAdminSession() {
  if (!adminLoginToggleBtn || !sbClient?.auth) return;
  const { data } = await sbClient.auth.getSession();
  if (data && data.session) {
    adminLoginToggleBtn.textContent = "Open Admin";
  }
}

async function loadInitialData() {
  await checkExistingAdminSession();

  const [
    { data: bData, error: bErr },
    { data: sData, error: sErr },
    { data: mData, error: mErr }
  ] = await Promise.all([
    sbClient.from("branches").select("*"),
    sbClient.from("staff").select("*"),
    sbClient.from("managers").select("*")
  ]);

  if (bErr || sErr || mErr) {
    const err = bErr || sErr || mErr;
    statusBox.textContent = `Failed to load app data: ${err.message}`;
    return;
  }

  branches = bData || [];
  staffList = sData || [];
  managers = mData || [];

  staffSelect.innerHTML = `<option value="">-- Choose your name --</option>`;
  staffList.forEach((person) => {
    const opt = document.createElement("option");
    opt.value = person.id;
    opt.textContent = person.full_name;
    staffSelect.appendChild(opt);
  });

  if (staffList.length === 0) {
    statusBox.textContent =
      "No staff rows found yet in Supabase 'staff' table. Add a staff member in Admin or Table Editor to test.";
  } else {
    statusBox.textContent = "Select your name to check branch and location status.";
  }
}

async function loadStaffAttendanceAndAnalysis() {
  if (!selectedStaff) {
    selectedBranch = null;
    todayRecord = null;
    setAvatarImage("");
    if (analysisText) {
      analysisText.textContent = "Select a staff member to view attendance summary.";
    }
    statusBox.textContent = "Select your name to check branch and location status.";
    updateButtonState();
    return;
  }

  selectedBranch = branches.find((b) => b.id === selectedStaff.branch_id) || null;
  setAvatarImage(selectedStaff.photo_url || "");

  const branchManagers = managers.filter((m) => !selectedBranch || m.branch_id === selectedBranch.id);
  informedManagerSelect.innerHTML = `<option value="Did not inform anyone">Did not inform anyone</option>`;
  branchManagers.forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m.name;
    opt.textContent = m.name;
    informedManagerSelect.appendChild(opt);
  });

  if (!selectedBranch) {
    statusBox.textContent = `${selectedStaff.full_name} has no branch assigned in the 'staff' table.`;
    clockBtn.disabled = true;
    return;
  }

  statusBox.textContent = `Assigned Branch: ${selectedBranch.name} (Allowed radius: ${selectedBranch.radius_km} km)`;

  const today = getTodayDateStr();
  const monthStart = `${today.slice(0, 7)}-01`;

  const { data: logs, error: logsErr } = await sbClient
    .from("attendance")
    .select("*")
    .eq("staff_id", selectedStaff.id)
    .gte("work_date", monthStart)
    .order("work_date", { ascending: false });

  if (logsErr) {
    statusBox.textContent = `Error loading attendance history: ${logsErr.message}`;
    return;
  }

  const monthLogs = logs || [];
  todayRecord = monthLogs.find((r) => r.work_date === today) || null;

  const daysPresent = monthLogs.filter((r) => r.clock_in_time).length;
  const lateCount = monthLogs.filter((r) => r.is_late).length;
  const onTimeCount = Math.max(0, daysPresent - lateCount);

  analysisText.innerHTML = `
    <strong>Days Present:</strong> ${daysPresent}<br />
    <strong>On Time:</strong> ${onTimeCount} | <strong>Late:</strong> ${lateCount}
  `;

  updateButtonState();
}

async function saveClockIn(coords, isLate, reason, managerName) {
  if (!coords) {
    statusBox.textContent = "Missing GPS coordinates. Please tap CLOCK IN again.";
    return;
  }

  const today = getTodayDateStr();
  const payload = {
    staff_id: selectedStaff.id,
    branch_id: selectedBranch.id,
    work_date: today,
    clock_in_time: new Date().toISOString(),
    clock_in_lat: coords.latitude,
    clock_in_lng: coords.longitude,
    is_late: isLate,
    late_reason: isLate ? reason : null,
    informed_manager: isLate ? managerName : null
  };

  const { data, error } = await sbClient.from("attendance").insert([payload]).select().single();
  if (error) {
    statusBox.textContent = `Clock-in error: ${error.message}`;
    return;
  }
  todayRecord = data;
  statusBox.textContent = `Clocked in at ${selectedBranch.name}${isLate ? " (Marked Late)" : " (On Time)"}.`;
  await loadStaffAttendanceAndAnalysis();
}

if (adminLoginToggleBtn && adminLoginBox) {
  adminLoginToggleBtn.addEventListener("click", async () => {
    const { data } = await sbClient.auth.getSession();
    if (data && data.session) {
      window.location.href = "admin.html";
      return;
    }
    adminLoginBox.style.display =
      adminLoginBox.style.display === "block" ? "none" : "block";
  });
}

if (adminLoginSubmitBtn) {
  adminLoginSubmitBtn.addEventListener("click", async () => {
    const email = adminEmailInput ? adminEmailInput.value.trim() : "";
    const password = adminPasswordInput ? adminPasswordInput.value : "";

    if (!email || !password) {
      statusBox.textContent = "Please enter both your admin email and password.";
      return;
    }

    adminLoginSubmitBtn.disabled = true;
    adminLoginSubmitBtn.textContent = "Signing in...";

    const { error } = await sbClient.auth.signInWithPassword({ email, password });

    adminLoginSubmitBtn.disabled = false;
    adminLoginSubmitBtn.textContent = "Sign In to Admin";

    if (error) {
      statusBox.textContent = `Admin login failed: ${error.message}`;
      return;
    }

    if (adminPasswordInput) adminPasswordInput.value = "";
    window.location.href = "admin.html";
  });
}

clockBtn.addEventListener("click", async () => {
  if (!selectedStaff || !selectedBranch) return;

  statusBox.textContent = "Checking your GPS location...";
  try {
    const pos = await getCurrentPositionAsync();
    const { latitude, longitude } = pos.coords;
    const distKm = getDistanceKm(
      latitude,
      longitude,
      selectedBranch.latitude,
      selectedBranch.longitude
    );

    if (!todayRecord || !todayRecord.clock_in_time) {
      if (distKm > selectedBranch.radius_km) {
        statusBox.textContent = `Access denied: You are ${distKm.toFixed(3)} km away from ${selectedBranch.name}. Must be within ${selectedBranch.radius_km} km to clock in.`;
        return;
      }

      const late = isPastResumption(selectedBranch.resumption_time);
      if (late) {
        pendingLateCoords = { latitude, longitude };
        lateBox.style.display = "block";
        statusBox.textContent = "You are past resumption time. Please provide a reason below to complete clock-in.";
        return;
      }

      await saveClockIn({ latitude, longitude }, false, null, null);
    } else if (!todayRecord.clock_out_time) {
      const offSite = distKm > selectedBranch.radius_km;
      const { data, error } = await sbClient
        .from("attendance")
        .update({
          clock_out_time: new Date().toISOString(),
          clock_out_lat: latitude,
          clock_out_lng: longitude,
          off_site_clock_out: offSite
        })
        .eq("id", todayRecord.id)
        .select()
        .single();

      if (error) {
        statusBox.textContent = `Clock-out error: ${error.message}`;
        return;
      }
      todayRecord = data;
      statusBox.textContent = offSite
        ? `Clocked out off-site (${distKm.toFixed(3)} km from branch). Location recorded.`
        : "Clocked out successfully at branch.";
      updateButtonState();
    }
  } catch (err) {
    statusBox.textContent = `Location check failed: ${err.message}. Please allow location permission.`;
  }
});

submitLateBtn.addEventListener("click", async () => {
  const reason = lateReasonInput.value.trim();
  if (!reason) {
    statusBox.textContent = "Please type a reason for arriving late before confirming.";
    return;
  }
  await saveClockIn(pendingLateCoords, true, reason, informedManagerSelect.value);
  lateReasonInput.value = "";
  pendingLateCoords = null;
});

photoInput.addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file || !selectedStaff) return;

  const filePath = `${selectedStaff.id}-${Date.now()}-${file.name}`;
  const { error: uploadError } = await sbClient.storage.from("avatars").upload(filePath, file);
  if (uploadError) {
    statusBox.textContent = `Photo upload failed: ${uploadError.message}`;
    return;
  }

  const { data: urlData } = sbClient.storage.from("avatars").getPublicUrl(filePath);
  const publicUrl = urlData.publicUrl;

  const { error: updateErr } = await sbClient
    .from("staff")
    .update({ photo_url: publicUrl })
    .eq("id", selectedStaff.id);

  if (updateErr) {
    statusBox.textContent = `Photo saved to storage, but profile update failed: ${updateErr.message}`;
    return;
  }

  selectedStaff.photo_url = publicUrl;
  setAvatarImage(publicUrl);
  statusBox.textContent = "Profile photo updated.";
});

staffSelect.addEventListener("change", async () => {
  selectedStaff = staffList.find((s) => s.id === staffSelect.value) || null;
  await loadStaffAttendanceAndAnalysis();
});

setInterval(updateReminders, 30000);
loadInitialData();