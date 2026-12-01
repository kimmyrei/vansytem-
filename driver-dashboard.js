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
    const response = await fetch(`${API}${path}`, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.message || `Permintaan gagal (${response.status})`);
      error.status = response.status;
      error.payload = payload;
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
    const key = 'mutahusDriverReminderDismissed';
    if (!show || sessionStorage.getItem(key) === '1') return;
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

  async function refreshData() {
    const result = await api('/me');
    state.driver = result.driver;
    state.missingSections = result.missingSections || [];
    state.students = (result.driver && result.driver.assignedStudents) || [];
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
    const payload = Object.fromEntries(['fullName','phone','email','address','emergencyContactName','emergencyContactPhone','photoUrl'].map((key) => [key, value(form, key)]));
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

  refreshData().catch((error) => {
    if (error.status === 401) showMessage('Sila log masuk sebagai pemandu untuk membuka dashboard ini.', 'error');
    else showMessage(error.message || 'Tidak dapat memuatkan maklumat pemandu.', 'error');
  });
})();
