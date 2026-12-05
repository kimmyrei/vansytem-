(() => {
  'use strict';
  const API = '/api/admin-drivers';
  const $ = (selector) => document.querySelector(selector);
  const state = { drivers: [], students: [], assigningDriverId: null, editingTransportDriverId: null };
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
    if (!state.drivers.length) { tbody.innerHTML = '<tr><td colspan="7" class="driver-empty">No driver accounts yet. Create the first driver using the form above.</td></tr>'; return; }
    tbody.innerHTML = state.drivers.map(driver => {
      const name = driver.profile?.fullName || 'Unnamed driver';
      const phone = driver.profile?.phone || 'No phone';
      const plate = driver.vehicle?.plateNumber || 'Belum ditetapkan';
      const routeName = driver.route?.routeName || 'Belum ditetapkan';
      const count = (driver.assignedStudents || []).length;
      const active = driver.status === 'Active';
      const needsUpdate = Boolean(driver.updateRequired || (driver.missingSections || []).length);
      return `<tr>
        <td><span class="driver-table-name">${escapeHtml(name)}</span><span class="driver-table-sub">${escapeHtml(driver.email)}</span></td>
        <td>${escapeHtml(phone)}</td><td>${escapeHtml(plate)}</td><td>${escapeHtml(routeName)}</td><td>${count} pelajar</td>
        <td><span class="driver-status-pill ${active?'':'inactive'}">${active?'Active':'Inactive'}</span>${needsUpdate?'<br><span class="driver-status-pill update">Update required</span>':''}</td>
        <td><div class="driver-row-actions">
          <button type="button" data-action="transport" data-id="${escapeHtml(driver.id)}">Van & route</button>
          <button type="button" data-action="assign" data-id="${escapeHtml(driver.id)}">Assign students</button>
          <button type="button" data-action="request" data-id="${escapeHtml(driver.id)}">Request update</button>
          <button type="button" class="${active?'danger':''}" data-action="status" data-status="${active?'Inactive':'Active'}" data-id="${escapeHtml(driver.id)}">${active?'Deactivate':'Activate'}</button>
        </div></td>
      </tr>`;
    }).join('');
  }
  async function load() {
    $('#driversTable').innerHTML = '<tr><td colspan="7" class="driver-empty">Loading driver records…</td></tr>';
    try { const result = await api(); state.drivers = result.drivers || []; state.students = result.students || []; render(); }
    catch (error) { message(error.message, 'error'); $('#driversTable').innerHTML = '<tr><td colspan="7" class="driver-empty">Could not load driver records.</td></tr>'; }
  }
  $('#createDriverForm').addEventListener('submit', async (event) => {
    event.preventDefault(); const form = event.currentTarget; const button = form.querySelector('button[type="submit"]');
    const data = Object.fromEntries(new FormData(form).entries()); button.disabled = true;
    try { const result = await api(API, { method: 'POST', body: JSON.stringify({ action: 'create', ...data }) }); form.reset(); message(`${result.message} Driver ID: ${result.driverId}`, 'success'); await load(); }
    catch (error) { message(error.message, 'error'); }
    finally { button.disabled = false; }
  });

  function dateInputValue(value) {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value).slice(0, 10) : date.toISOString().slice(0, 10);
  }
  function parseStopLines(value) {
    return String(value || '').split(/\r?\n/).map((line, index) => {
      const [name = '', address = '', pickupTime = ''] = line.split('|').map(part => part.trim());
      return { name, address, pickupTime, order: index + 1 };
    }).filter(stop => stop.name || stop.address);
  }
  function openTransport(driverId) {
    const driver = state.drivers.find(item => item.id === driverId);
    if (!driver) return;
    state.editingTransportDriverId = driverId;
    const form = $('#transportAdminForm');
    const vehicle = driver.vehicle || {};
    const route = driver.route || {};
    $('#transportModalDriver').textContent = `${driver.profile?.fullName || driver.email} · ${driver.email}`;
    form.elements.plateNumber.value = vehicle.plateNumber || '';
    form.elements.makeModel.value = vehicle.makeModel || '';
    form.elements.capacity.value = vehicle.capacity || '';
    form.elements.roadTaxExpiry.value = dateInputValue(vehicle.roadTaxExpiry);
    form.elements.insuranceExpiry.value = dateInputValue(vehicle.insuranceExpiry);
    form.elements.roadTaxFileUrl.value = vehicle.roadTaxFileUrl || '';
    form.elements.insuranceFileUrl.value = vehicle.insuranceFileUrl || '';
    form.elements.routeName.value = route.routeName || '';
    form.elements.schools.value = Array.isArray(route.schools) ? route.schools.join(', ') : '';
    form.elements.morningStart.value = route.morningStart || '';
    form.elements.afternoonStart.value = route.afternoonStart || '';
    form.elements.stopsText.value = (Array.isArray(route.stops) ? route.stops : []).slice().sort((a,b) => Number(a.order || 0) - Number(b.order || 0)).map(stop => `${stop.name || ''} | ${stop.address || ''} | ${stop.pickupTime || ''}`).join('\n');
    form.elements.notes.value = route.notes || '';
    $('#transportAdminMessage').textContent = '';
    $('#transportAdminMessage').className = 'driver-admin-message';
    $('#transportDriverModal').classList.add('show');
    $('#transportDriverModal').setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    form.elements.plateNumber.focus();
  }
  function closeTransport() {
    $('#transportDriverModal').classList.remove('show');
    $('#transportDriverModal').setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    state.editingTransportDriverId = null;
  }
  function transportMessage(text, type = 'error') {
    const box = $('#transportAdminMessage');
    box.textContent = text;
    box.className = `driver-admin-message show ${type}`;
  }
  $('#transportAdminForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (!state.editingTransportDriverId) return;
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const stops = parseStopLines(form.elements.stopsText.value);
    if (!stops.length || !stops.some(stop => stop.name && stop.address)) {
      transportMessage('Masukkan sekurang-kurangnya satu hentian dengan nama dan alamat penuh.');
      form.elements.stopsText.focus();
      return;
    }
    const capacity = Number(form.elements.capacity.value);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) {
      transportMessage('Kapasiti van mesti antara 1 hingga 100.');
      form.elements.capacity.focus();
      return;
    }
    const vehicle = {
      plateNumber: form.elements.plateNumber.value.trim().toUpperCase(),
      makeModel: form.elements.makeModel.value.trim(),
      capacity,
      roadTaxExpiry: form.elements.roadTaxExpiry.value,
      insuranceExpiry: form.elements.insuranceExpiry.value,
      roadTaxFileUrl: form.elements.roadTaxFileUrl.value.trim(),
      insuranceFileUrl: form.elements.insuranceFileUrl.value.trim()
    };
    const route = {
      routeName: form.elements.routeName.value.trim(),
      schools: form.elements.schools.value.split(',').map(item => item.trim()).filter(Boolean),
      morningStart: form.elements.morningStart.value,
      afternoonStart: form.elements.afternoonStart.value,
      stops,
      notes: form.elements.notes.value.trim()
    };
    for (const url of [vehicle.roadTaxFileUrl, vehicle.insuranceFileUrl]) {
      if (url && !/^https:\/\//i.test(url)) {
        transportMessage('Pautan dokumen mesti menggunakan HTTPS.');
        return;
      }
    }
    const button = $('#saveTransport');
    button.disabled = true;
    button.textContent = 'Menyimpan…';
    try {
      const result = await api(API, { method: 'POST', body: JSON.stringify({ action: 'update-transport', driverId: state.editingTransportDriverId, vehicle, route }) });
      closeTransport();
      message(result.message || 'Maklumat van dan laluan berjaya disimpan.', 'success');
      await load();
    } catch (error) {
      transportMessage(error.message || 'Maklumat pengangkutan tidak dapat disimpan.');
    } finally {
      button.disabled = false;
      button.textContent = 'Simpan maklumat pengangkutan';
    }
  });
  $('#closeTransportModal').addEventListener('click', closeTransport);
  $('#cancelTransportModal').addEventListener('click', closeTransport);
  $('#transportDriverModal').addEventListener('click', event => { if (event.target.id === 'transportDriverModal') closeTransport(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && $('#transportDriverModal').classList.contains('show')) closeTransport(); });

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
    if (action === 'transport') openTransport(id);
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
