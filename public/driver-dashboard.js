(() => {
  'use strict';

  const API = '/api/driver';
  const $ = (selector) => document.querySelector(selector);
  const state = { driver: null, missingSections: [], students: [] };
  const sectionNames = {
    profile: ['Profil pemandu', '👤', '#profile'],
    documents: ['Dokumen pemandu', '📄', '#documents'],
    vehicle: ['Maklumat van', '🚐', '#vehicle'],
    route: ['Laluan dan jadual', '🗺️', '#route']
  };

  async function api(path, options = {}) {
    const actionMap = {
      '/me': 'me',
      '/operations/today': 'operations-today',
      '/profile': 'profile',
      '/documents': 'documents',
      '/vehicle': 'vehicle',
      '/route': 'route',
      '/complete-update': 'complete-update',
      '/change-password': 'change-password'
    };
    const action = actionMap[path];
    if (!action) throw new Error('Tindakan tidak dikenali.');
    const method = String(options.method || 'GET').toUpperCase();
    const response = await fetch(`${API}?action=${encodeURIComponent(action)}`, {
      ...options,
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.message || `Permintaan gagal (${response.status})`);
      error.status = response.status;
      error.payload = payload;
      if (response.status === 401) {
        // Only a genuinely missing/expired session should end the driver session.
        // A 403 can mean a permission, CSRF, or required-update issue; keep the
        // driver on this page so the real server message can be shown.
        localStorage.removeItem('vansystem_current_driver');
        localStorage.removeItem('muthaqus_driver_last_activity');
        window.location.replace('driver-login.html?reason=expired');
      }
      throw error;
    }
    return payload;
  }

  function showMessage(message, type = 'success') {
    const box = $('#pageMessage');
    box.textContent = message;
    box.className = `page-message show ${type}`;
    window.setTimeout(() => box.classList.remove('show'), 4500);
  }

  function toast(message) {
    const box = $('#toast');
    box.textContent = message;
    box.classList.add('show');
    window.setTimeout(() => box.classList.remove('show'), 2600);
  }

  function value(form, name) {
    return form.elements.namedItem(name)?.value?.trim() || '';
  }

  function setForm(formId, data = {}) {
    const form = document.getElementById(formId);
    Object.entries(data).forEach(([key, val]) => {
      const field = form.elements.namedItem(key);
      if (!field) return;
      if (field.type === 'date' && val) field.value = new Date(val).toISOString().slice(0, 10);
      else field.value = val ?? '';
    });
  }

  function setSectionStatus(id, complete) {
    const badge = document.getElementById(`${id}Status`);
    if (!badge) return;
    badge.textContent = complete ? 'Lengkap' : 'Perlu kemas kini';
    badge.classList.toggle('complete', complete);
  }

  function updateSummary() {
    const driver = state.driver || {};
    const profile = driver.profile || {};
    const name = profile.fullName || 'Pemandu';
    $('#driverNameTop').textContent = name;
    $('#driverNameWelcome').textContent = name;
    $('#avatarInitials').textContent = name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
    $('#verificationStatus').textContent = ({ approved: 'Diluluskan', rejected: 'Perlu semakan', pending: 'Menunggu' })[driver.verificationStatus] || 'Menunggu';
    $('#studentCount').textContent = state.students.filter((student) => student.active !== false).length;
    const missing = new Set(state.missingSections);
    setSectionStatus('profile', !missing.has('profile'));
    setSectionStatus('documents', !missing.has('documents'));
    setSectionStatus('vehicle', !missing.has('vehicle'));
    setSectionStatus('route', !missing.has('route'));
    const complete = state.missingSections.length === 0;
    $('#completionStatus').textContent = complete ? 'Lengkap' : `${state.missingSections.length} bahagian`;
    $('#completionHint').textContent = complete ? 'Anda boleh sahkan kemas kini' : 'Sila lengkapkan maklumat wajib';
    $('#studentsStatus').textContent = `${state.students.length} pelajar`;
  }

  function fillForms(driver) {
    setForm('profileForm', driver.profile || {});
    setForm('documentsForm', driver.documents || {});
    setForm('vehicleForm', driver.vehicle || {});
    const route = driver.route || {};
    const routeForm = $('#routeForm');
    setForm('routeForm', {
      routeName: route.routeName,
      schools: (route.schools || []).join(', '),
      morningStart: route.morningStart,
      afternoonStart: route.afternoonStart,
      notes: route.notes,
      stopsText: (route.stops || []).sort((a, b) => a.order - b.order).map((stop) => `${stop.name || ''} | ${stop.address || ''} | ${stop.pickupTime || ''}`).join('\n')
    });
  }

  function renderStudents(students) {
    const tbody = $('#studentsTable');
    const attendance = $('#attendanceList');
    if (!students.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">Tiada pelajar ditugaskan buat masa ini.</td></tr>';
      attendance.innerHTML = '<p class="muted">Senarai pelajar akan dipaparkan selepas ditugaskan oleh admin.</p>';
      return;
    }
    tbody.innerHTML = students.map((s) => `<tr><td>${escapeHtml(s.name)}</td><td>${escapeHtml(s.school || '—')}</td><td>${escapeHtml(s.pickupAddress || '—')}</td><td>${escapeHtml(s.guardianName || '—')}</td><td>${escapeHtml(s.guardianPhone || '—')}</td></tr>`).join('');
    attendance.innerHTML = students.filter((s) => s.active !== false).map((s) => `
      <label class="attendance-row"><span>${escapeHtml(s.name)} <small>· ${escapeHtml(s.school || 'Sekolah tidak dinyatakan')}</small></span>
        <select data-student-id="${escapeHtml(s.studentId)}" aria-label="Status ${escapeHtml(s.name)}">
          <option value="not-boarded">Belum naik</option><option value="boarded">Sudah naik</option><option value="dropped-off">Sudah turun</option><option value="absent">Tidak hadir</option>
        </select>
      </label>`).join('');
  }

  function escapeHtml(input) {
    return String(input ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  }

  function showReminder(show) {
    const modal = $('#updateModal');
    if (!show) return;
    const missing = state.missingSections.length ? state.missingSections : Object.keys(sectionNames);
    $('#reminderList').innerHTML = missing.map((keyName) => {
      const item = sectionNames[keyName];
      if (!item) return '';
      return `<div class="reminder-item"><span class="item-icon">${item[1]}</span><span>${item[0]}</span><span class="item-state">PERLU DISEMAK</span></div>`;
    }).join('') || '<div class="reminder-item"><span class="item-icon">🔔</span><span>Admin meminta anda menyemak semula semua maklumat.</span></div>';
    modal.classList.add('show');
    modal.setAttribute('aria-hidden', 'false');
  }

  function dismissReminder() {
    $('#updateModal').classList.remove('show');
    $('#updateModal').setAttribute('aria-hidden', 'true');
    sessionStorage.setItem('mutahusDriverReminderDismissed', '1');
  }

  function showPasswordChangeModal() {
    const modal = $('#driverPasswordModal');
    if (!modal) return;
    modal.classList.add('show');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('driver-password-required');
  }

  function hidePasswordChangeModal() {
    const modal = $('#driverPasswordModal');
    if (!modal) return;
    modal.classList.remove('show');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('driver-password-required');
  }

  const passwordForm = $('#driverPasswordForm');
  passwordForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const oldPassword = form.elements.oldPassword.value;
    const newPassword = form.elements.newPassword.value;
    const confirmPassword = form.elements.confirmPassword.value;
    const message = $('#driverPasswordMessage');
    const button = form.querySelector('button[type="submit"]');
    if (newPassword.length < 12 || newPassword.length > 128) { message.textContent = 'Kata laluan baharu mesti antara 12 hingga 128 aksara.'; return; }
    if (newPassword !== confirmPassword) { message.textContent = 'Pengesahan kata laluan tidak sepadan.'; return; }
    button.disabled = true; message.textContent = 'Menyimpan kata laluan…';
    try {
      const result = await api('/change-password', { method: 'POST', body: JSON.stringify({ oldPassword, newPassword }) });
      form.reset(); message.textContent = ''; hidePasswordChangeModal(); toast(result.message || 'Kata laluan berjaya ditukar.'); await refreshData();
    } catch (error) { message.textContent = error.message; }
    finally { button.disabled = false; }
  });

  async function refreshData() {
    const result = await api('/me');
    state.driver = result.driver;
    state.missingSections = result.missingSections || [];
    state.students = (result.driver && result.driver.assignedStudents) || [];
    if (result.driver?.mustChangePassword) {
      showPasswordChangeModal();
      return;
    }
    hidePasswordChangeModal();
    fillForms(result.driver || {});
    renderStudents(state.students);
    updateSummary();
    showReminder(result.showUpdateReminder);
    try {
      const daily = await api('/operations/today');
      if (daily.report) {
        const form = $('#operationsForm');
        form.elements.tripStatus.value = daily.report.tripStatus || 'not-started';
        form.elements.note.value = daily.report.note || '';
        form.elements.vehicleIssue.value = daily.report.vehicleIssue || '';
        (daily.report.attendance || []).forEach((entry) => {
          const select = attendanceSelect(entry.studentId);
          if (select) select.value = entry.status;
        });
      }
    } catch (error) { console.warn('Daily report could not be loaded:', error.message); }
  }

  function attendanceSelect(studentId) {
    return [...document.querySelectorAll('[data-student-id]')].find((element) => element.dataset.studentId === String(studentId));
  }

  async function saveForm(formId, endpoint, payload, successMessage) {
    const button = document.querySelector(`#${formId} button[type="submit"]`);
    button.disabled = true;
    try {
      const result = await api(endpoint, { method: 'PATCH', body: JSON.stringify(payload) });
      state.driver = result.driver;
      state.missingSections = result.missingSections || [];
      updateSummary();
      showMessage(successMessage, 'success');
      toast('Maklumat berjaya disimpan');
      // Keep the reminder active until the driver explicitly confirms completion.
    } catch (error) {
      showMessage(error.message, 'error');
    } finally {
      button.disabled = false;
    }
  }

  $('#profileForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(['fullName','phone','address','emergencyContactName','emergencyContactPhone','photoUrl'].map((key) => [key, value(form, key)]));
    saveForm('profileForm', '/profile', payload, 'Profil pemandu berjaya dikemas kini.');
  });

  $('#documentsForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(['licenseNumber','licenseClass','licenseExpiry','licenseFileUrl','identityDocumentUrl','otherDocumentUrl'].map((key) => [key, value(form, key)]));
    saveForm('documentsForm', '/documents', payload, 'Dokumen pemandu berjaya dikemas kini.');
  });

  $('#vehicleForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = Object.fromEntries(['plateNumber','makeModel','capacity','roadTaxExpiry','insuranceExpiry','roadTaxFileUrl','insuranceFileUrl'].map((key) => [key, value(form, key)]));
    saveForm('vehicleForm', '/vehicle', payload, 'Maklumat van berjaya dikemas kini.');
  });

  $('#routeForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const stops = value(form, 'stopsText').split('\n').map((line, index) => {
      const [name = '', address = '', pickupTime = ''] = line.split('|').map((part) => part.trim());
      return { name, address, pickupTime, order: index + 1 };
    }).filter((stop) => stop.name || stop.address);
    const payload = {
      routeName: value(form, 'routeName'),
      schools: value(form, 'schools').split(',').map((school) => school.trim()).filter(Boolean),
      morningStart: value(form, 'morningStart'),
      afternoonStart: value(form, 'afternoonStart'),
      notes: value(form, 'notes'),
      stops
    };
    saveForm('routeForm', '/route', payload, 'Laluan dan jadual berjaya dikemas kini.');
  });

  $('#operationsForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const attendance = [...document.querySelectorAll('[data-student-id]')].map((select) => ({ studentId: select.dataset.studentId, status: select.value }));
    const payload = { tripStatus: value(form, 'tripStatus'), note: value(form, 'note'), vehicleIssue: value(form, 'vehicleIssue'), attendance };
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await api('/operations/today', { method: 'PUT', body: JSON.stringify(payload) });
      showMessage('Laporan operasi harian berjaya disimpan.', 'success');
      toast('Laporan harian disimpan');
    } catch (error) { showMessage(error.message, 'error'); }
    finally { button.disabled = false; }
  });

  $('#closeReminder').addEventListener('click', dismissReminder);
  $('#remindLater').addEventListener('click', dismissReminder);
  $('#goUpdate').addEventListener('click', () => {
    dismissReminder();
    const firstMissing = state.missingSections[0];
    const target = firstMissing && sectionNames[firstMissing] ? sectionNames[firstMissing][2] : '#profile';
    document.querySelector(target).scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#updateModal').addEventListener('click', (event) => { if (event.target.id === 'updateModal') dismissReminder(); });

  // The driver must explicitly confirm after all required sections have been completed.
  const completionButton = document.createElement('button');
  completionButton.className = 'button primary';
  completionButton.type = 'button';
  completionButton.textContent = 'Saya telah selesai mengemas kini semua maklumat';
  completionButton.style.cssText = 'display:block;margin:0 auto 18px;max-width:100%;';
  completionButton.addEventListener('click', async () => {
    try {
      const result = await api('/complete-update', { method: 'POST', body: JSON.stringify({}) });
      state.driver = result.driver;
      state.missingSections = result.missingSections || [];
      updateSummary();
      dismissReminder();
      sessionStorage.removeItem('mutahusDriverReminderDismissed');
      showMessage('Terima kasih. Kemas kini anda telah direkodkan.', 'success');
    } catch (error) {
      showMessage(error.payload?.missingSections ? `Masih belum lengkap: ${error.payload.missingSections.join(', ')}` : error.message, 'error');
      toast('Sila lengkapkan semua bahagian wajib dahulu');
    }
  });
  $('#operations').after(completionButton);

  const DRIVER_LAST_ACTIVITY = 'muthaqus_driver_last_activity';
  const DRIVER_SESSION_KEY = 'vansystem_current_driver';
  const INACTIVITY_LIMIT = 15 * 60 * 1000;
  let activityTimer = null;
  function noteDriverActivity() { localStorage.setItem(DRIVER_LAST_ACTIVITY, String(Date.now())); }
  async function logoutDriver() {
    localStorage.removeItem(DRIVER_SESSION_KEY); localStorage.removeItem(DRIVER_LAST_ACTIVITY);
    try { await fetch('/api/logout', { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'}, body:'{}', keepalive:true }); } catch (_) {}
    window.location.replace('driver-login.html');
  }
  $('#driverLogout').addEventListener('click', logoutDriver);
  ['pointerdown','keydown','touchstart','scroll'].forEach(type => window.addEventListener(type, noteDriverActivity, { passive:true }));
  if (!localStorage.getItem(DRIVER_LAST_ACTIVITY)) noteDriverActivity();
  activityTimer = window.setInterval(() => {
    const last = Number(localStorage.getItem(DRIVER_LAST_ACTIVITY) || 0);
    if (!last || Date.now() - last >= INACTIVITY_LIMIT) logoutDriver();
  }, 15000);
  refreshData().catch((error) => {
    if (error.status === 401) {
      localStorage.removeItem(DRIVER_SESSION_KEY);
      localStorage.removeItem(DRIVER_LAST_ACTIVITY);
      window.location.replace('driver-login.html?reason=expired');
      return;
    }
    // Permission/validation failures are not proof that the login session expired.
    showMessage(error.message || 'Tidak dapat memuatkan maklumat pemandu.', 'error');
  });
})();
