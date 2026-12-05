(() => {
  'use strict';
  const API = '/api/admin-drivers';
  const $ = (selector) => document.querySelector(selector);
  const state = { drivers: [], students: [], assigningDriverId: null };
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const api = async (url = API, options = {}) => {
    const response = await fetch(url, { ...options, credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) { window.location.replace('admin-login.html?reason=expired'); }
      const error = new Error(payload.message || `Request failed (${response.status})`);
      error.status = response.status; error.payload = payload; throw error;
    }
    return payload;
  };
  function message(text, type='info') {
    const box = $('#driverAdminMessage'); box.textContent = text; box.className = `driver-admin-message show ${type}`;
    window.clearTimeout(message.timer); message.timer = window.setTimeout(() => box.classList.remove('show'), 6000);
  }
  function render() {
    $('#driverCount').textContent = state.drivers.length;
    $('#activeDriverCount').textContent = state.drivers.filter(d => d.status === 'Active').length;
    $('#updateDriverCount').textContent = state.drivers.filter(d => d.updateRequired || (d.missingSections || []).length).length;
    $('#availableStudentCount').textContent = state.students.length;
    const tbody = $('#driversTable');
    if (!state.drivers.length) { tbody.innerHTML = '<tr><td colspan="6" class="driver-empty">No driver accounts yet. Create the first driver using the form above.</td></tr>'; return; }
    tbody.innerHTML = state.drivers.map(driver => {
      const name = driver.profile?.fullName || 'Unnamed driver';
      const phone = driver.profile?.phone || 'No phone';
      const plate = driver.vehicle?.plateNumber || 'Van not set';
      const count = (driver.assignedStudents || []).length;
      const active = driver.status === 'Active';
      const needsUpdate = Boolean(driver.updateRequired || (driver.missingSections || []).length);
      return `<tr>
        <td><span class="driver-table-name">${escapeHtml(name)}</span><span class="driver-table-sub">${escapeHtml(driver.email)}</span></td>
        <td>${escapeHtml(phone)}</td><td>${escapeHtml(plate)}</td><td>${count} student(s)</td>
        <td><span class="driver-status-pill ${active?'':'inactive'}">${active?'Active':'Inactive'}</span>${needsUpdate?'<br><span class="driver-status-pill update">Update required</span>':''}</td>
        <td><div class="driver-row-actions">
          <button type="button" data-action="assign" data-id="${escapeHtml(driver.id)}">Assign students</button>
          <button type="button" data-action="request" data-id="${escapeHtml(driver.id)}">Request update</button>
          <button type="button" class="${active?'danger':''}" data-action="status" data-status="${active?'Inactive':'Active'}" data-id="${escapeHtml(driver.id)}">${active?'Deactivate':'Activate'}</button>
        </div></td>
      </tr>`;
    }).join('');
  }
  async function load() {
    $('#driversTable').innerHTML = '<tr><td colspan="6" class="driver-empty">Loading driver records…</td></tr>';
    try { const result = await api(); state.drivers = result.drivers || []; state.students = result.students || []; render(); }
    catch (error) { message(error.message, 'error'); $('#driversTable').innerHTML = '<tr><td colspan="6" class="driver-empty">Could not load driver records.</td></tr>'; }
  }
  $('#createDriverForm').addEventListener('submit', async (event) => {
    event.preventDefault(); const form = event.currentTarget; const button = form.querySelector('button[type="submit"]');
    const data = Object.fromEntries(new FormData(form).entries()); button.disabled = true;
    try { const result = await api(API, { method: 'POST', body: JSON.stringify({ action: 'create', ...data }) }); form.reset(); message(`${result.message} Driver ID: ${result.driverId}`, 'success'); await load(); }
    catch (error) { message(error.message, 'error'); }
    finally { button.disabled = false; }
  });
  function openAssign(driverId) {
    const driver = state.drivers.find(d => d.id === driverId); if (!driver) return;
    state.assigningDriverId = driverId;
    const assigned = new Set((driver.assignedStudents || []).map(s => String(s.studentId)));
    const assignedToOther = new Map();
    state.drivers.filter(d => d.id !== driverId).forEach(d => (d.assignedStudents || []).forEach(s => assignedToOther.set(String(s.studentId), d.profile?.fullName || d.email || 'another driver')));
    $('#assignModalTitle').textContent = `Assign students — ${driver.profile?.fullName || driver.email}`;
    $('#assignModalDescription').textContent = 'A student can only be assigned to one driver at a time.';
    const list = $('#assignStudentsList');
    if (!state.students.length) list.innerHTML = '<p class="driver-empty">No active or accepted students are available.</p>';
    else list.innerHTML = state.students.map(student => {
      const id = String(student.id); const occupiedBy = assignedToOther.get(id); const checked = assigned.has(id); const disabled = Boolean(occupiedBy);
      return `<label class="driver-student-option ${disabled?'is-assigned':''}"><input type="checkbox" value="${escapeHtml(id)}" ${checked?'checked':''} ${disabled?'disabled':''}><span><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(student.school || 'School not set')} · ${escapeHtml(student.pickupAddress || 'Pickup address not set')}${disabled?` · Already assigned to ${escapeHtml(occupiedBy)}`:''}</small></span></label>`;
    }).join('');
    $('#assignDriverModal').classList.add('show'); $('#assignDriverModal').setAttribute('aria-hidden','false');
  }
  function closeAssign() { $('#assignDriverModal').classList.remove('show'); $('#assignDriverModal').setAttribute('aria-hidden','true'); state.assigningDriverId = null; }
  async function actionForDriver(action, driverId, extra={}) {
    try { const result = await api(API, { method:'POST', body:JSON.stringify({ action, driverId, ...extra }) }); message(result.message || 'Driver updated.', 'success'); await load(); }
    catch (error) { message(error.message, 'error'); }
  }
  $('#driversTable').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]'); if (!button) return;
    const { action, id, status } = button.dataset;
    if (action === 'assign') openAssign(id);
    if (action === 'request') actionForDriver('request-update', id);
    if (action === 'status') {
      const verb = status === 'Inactive' ? 'deactivate' : 'activate';
      if (window.confirm(`Are you sure you want to ${verb} this driver account?`)) actionForDriver('set-status', id, { status });
    }
  });
  $('#saveAssignments').addEventListener('click', async () => {
    if (!state.assigningDriverId) return;
    const button = $('#saveAssignments'); button.disabled = true;
    const studentIds = [...document.querySelectorAll('#assignStudentsList input[type="checkbox"]:checked')].map(el => el.value);
    try { const result = await api(API, { method:'POST', body:JSON.stringify({ action:'assign-students', driverId:state.assigningDriverId, studentIds }) }); closeAssign(); message(result.message || 'Student assignments saved.', 'success'); await load(); }
    catch (error) { message(error.message, 'error'); }
    finally { button.disabled = false; }
  });
  $('#closeAssignModal').addEventListener('click', closeAssign); $('#cancelAssign').addEventListener('click', closeAssign);
  $('#assignDriverModal').addEventListener('click', (event) => { if (event.target.id === 'assignDriverModal') closeAssign(); });
  $('#refreshDrivers').addEventListener('click', load);
  load();
})();
