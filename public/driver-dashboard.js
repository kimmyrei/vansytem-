(() => {
  'use strict';

  const API_URL = '/api/driver';
  const DRIVER_SESSION_KEY = 'vansystem_current_driver';
  const LAST_ACTIVITY_KEY = 'muthaqus_driver_last_activity';
  const INACTIVITY_LIMIT = 15 * 60 * 1000;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

  const steps = [
    { key: 'profile', title: 'Maklumat diri', action: 'profile', form: '#setupProfileForm' },
    { key: 'documents', title: 'Lesen pemandu', action: 'documents', form: '#setupDocumentsForm' }
  ];
  const state = { driver: null, missingSections: [], students: [], currentStep: 0, setupMode: false, activityTimer: null };

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  }

  async function request(action, method = 'GET', body) {
    const options = {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'application/json' }
    };
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    const response = await fetch(`${API_URL}?action=${encodeURIComponent(action)}`, options);
    const raw = await response.text();
    let result;
    try { result = raw ? JSON.parse(raw) : {}; }
    catch (_) {
      const error = new Error('Server tidak memulangkan data yang sah. Sila refresh halaman atau hubungi pentadbir.');
      error.status = response.status;
      throw error;
    }
    if (!response.ok || result.success === false) {
      const error = new Error(result.message || `Permintaan gagal (${response.status}).`);
      error.status = response.status;
      error.code = result.code || '';
      error.payload = result;
      throw error;
    }
    return result;
  }

  function formatDate(value) {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value).slice(0, 10) : date.toISOString().slice(0, 10);
  }

  function setForm(form, values = {}) {
    if (!form) return;
    Object.entries(values).forEach(([name, value]) => {
      const field = form.elements.namedItem(name);
      if (!field) return;
      if (field.type === 'date') field.value = formatDate(value);
      else if (field.type === 'email' && field.readOnly) field.value = value || '';
      else field.value = value ?? '';
    });
  }

  function collectForm(form, names) {
    const payload = {};
    names.forEach(name => {
      const field = form.elements.namedItem(name);
      if (field) payload[name] = String(field.value || '').trim();
    });
    return payload;
  }

  function parseStops(text) {
    return String(text || '').split(/\r?\n/).map((line, index) => {
      const [name = '', address = '', pickupTime = ''] = line.split('|').map(part => part.trim());
      return { name, address, pickupTime, order: index + 1 };
    }).filter(stop => stop.name || stop.address);
  }

  function payloadFor(key, form) {
    if (key === 'profile') return collectForm(form, ['fullName', 'phone', 'address', 'emergencyContactName', 'emergencyContactPhone']);
    if (key === 'documents') return collectForm(form, ['licenseNumber', 'licenseClass', 'licenseExpiry', 'licenseFileUrl']);
    return {};
  }

  function validateSetupPayload(key, form, payload) {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
    if (key === 'documents' && payload.licenseExpiry < today) {
      return { field: form.elements.licenseExpiry, message: 'Tarikh tamat lesen mesti hari ini atau tarikh akan datang.' };
    }
    return null;
  }

  function displayDate(value) {
    if (!value) return 'Belum ditetapkan';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
    return new Intl.DateTimeFormat('ms-MY', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' }).format(date);
  }

  function infoItem(label, value) {
    return `<div class="transport-info-item"><small>${escapeHtml(label)}</small><strong>${escapeHtml(value || 'Belum ditetapkan')}</strong></div>`;
  }

  function renderTransportInfo(driver) {
    const vehicle = driver.vehicle || {};
    const route = driver.route || {};
    const hasVehicle = Boolean(vehicle.plateNumber);
    const hasRoute = Boolean(route.routeName);
    const vehicleStatus = $('#vehicleStatus');
    const routeStatus = $('#routeStatus');
    if (vehicleStatus) {
      vehicleStatus.textContent = hasVehicle ? 'Ditetapkan Admin' : 'Belum ditetapkan';
      vehicleStatus.classList.toggle('complete', hasVehicle);
    }
    if (routeStatus) {
      routeStatus.textContent = hasRoute ? 'Ditetapkan Admin' : 'Belum ditetapkan';
      routeStatus.classList.toggle('complete', hasRoute);
    }
    const vehicleGrid = $('#vehicleInfoGrid');
    if (vehicleGrid) {
      vehicleGrid.innerHTML = hasVehicle ? [
        infoItem('Nombor pendaftaran', vehicle.plateNumber),
        infoItem('Model / jenis van', vehicle.makeModel),
        infoItem('Kapasiti tempat duduk', vehicle.capacity ? `${vehicle.capacity} orang` : ''),
        infoItem('Road tax tamat', displayDate(vehicle.roadTaxExpiry)),
        infoItem('Insurans tamat', displayDate(vehicle.insuranceExpiry))
      ].join('') : '<p class="transport-empty">Maklumat van belum ditetapkan oleh Admin. Sila hubungi pihak pengurusan untuk mendapatkan maklumat kenderaan.</p>';
    }
    const routeGrid = $('#routeInfoGrid');
    if (routeGrid) {
      routeGrid.innerHTML = hasRoute ? [
        infoItem('Nama laluan', route.routeName),
        infoItem('Sekolah terlibat', Array.isArray(route.schools) && route.schools.length ? route.schools.join(', ') : 'Belum dinyatakan'),
        infoItem('Waktu sesi pagi', route.morningStart || 'Belum ditetapkan'),
        infoItem('Waktu sesi petang', route.afternoonStart || 'Belum ditetapkan')
      ].join('') : '<p class="transport-empty">Laluan belum ditetapkan oleh Admin. Pihak pengurusan akan memaklumkan laluan dan jadual anda.</p>';
    }
    const stopsList = $('#routeStopsList');
    if (stopsList) {
      const stops = Array.isArray(route.stops) ? route.stops.slice().sort((a, b) => Number(a.order || 0) - Number(b.order || 0)) : [];
      stopsList.innerHTML = stops.length ? stops.map(stop => `<li><span><strong class="transport-stop-name">${escapeHtml(stop.name || 'Hentian')}</strong><small class="transport-stop-address">${escapeHtml(stop.address || '')}</small></span><span class="transport-stop-time">${escapeHtml(stop.pickupTime || 'Masa belum ditetapkan')}</span></li>`).join('') : '<li class="transport-empty-stop">Belum ada hentian ditetapkan oleh Admin.</li>';
    }
    const notes = $('#routeAdminNotes');
    if (notes) {
      notes.textContent = route.notes || '';
      notes.hidden = !route.notes;
    }
  }

  function fillAllForms(driver) {
    const profile = { ...(driver.profile || {}), email: driver.email || '' };
    const documents = driver.documents || {};
    ['#setupProfileForm', '#profileForm'].forEach(selector => setForm($(selector), profile));
    ['#setupDocumentsForm', '#documentsForm'].forEach(selector => setForm($(selector), documents));
    renderTransportInfo(driver);
  }

  function showFeedback(element, message, type = 'info') {
    if (!element) return;
    element.textContent = message;
    element.className = `feedback-message show ${type}`;
  }

  function hideFeedback(element) {
    if (!element) return;
    element.textContent = '';
    element.className = 'feedback-message';
  }

  function toast(message) {
    const element = $('#toast');
    if (!element) return;
    element.textContent = message;
    element.classList.add('show');
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => element.classList.remove('show'), 3200);
  }

  function initials(name) {
    return String(name || 'Pemandu').trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase() || 'DR';
  }

  function setVisibleView(view) {
    $('#loadingScreen').hidden = view !== 'loading';
    $('#passwordGate').hidden = view !== 'password';
    $('#onboardingView').hidden = view !== 'setup';
    $('#driverApp').hidden = view !== 'dashboard';
    state.setupMode = view === 'setup';
    document.body.classList.toggle('setup-mode', view === 'setup');
  }

  function showLoginExpired() {
    localStorage.removeItem(DRIVER_SESSION_KEY);
    localStorage.removeItem(LAST_ACTIVITY_KEY);
    window.location.replace('driver-login.html?reason=expired');
  }

  function showLoadError(message) {
    setVisibleView('loading');
    const card = $('#loadingScreen .state-card');
    card.innerHTML = `<span class="state-mark">!</span><h1>Tidak dapat membuka akaun</h1><p>${escapeHtml(message)}</p><button class="primary-button retry-load" type="button">Cuba lagi</button><p class="load-help">Jika masalah berulang, hubungi pentadbir sistem.</p>`;
    $('.retry-load', card).addEventListener('click', loadDriverState);
  }

  function showPasswordGate() {
    setVisibleView('password');
    const form = $('#driverPasswordForm');
    if (form) form.reset();
    hideFeedback($('#driverPasswordMessage'));
  }

  function showSetup() {
    setVisibleView('setup');
    const driver = state.driver || {};
    const profile = driver.profile || {};
    $('#setupDriverName').textContent = profile.fullName || 'Akaun pemandu';
    $('#setupDriverEmail').textContent = driver.email || '';
    $('#setupAvatar').textContent = initials(profile.fullName);
    $('#setupGreeting').textContent = profile.fullName ? `Selamat datang, ${profile.fullName.split(' ')[0]}` : 'Pendaftaran pertama anda';
    fillAllForms(driver);

    let startIndex = steps.findIndex(step => state.missingSections.includes(step.key));
    if (startIndex < 0) startIndex = 0; // Admin can request a review even when all fields are populated.
    state.currentStep = startIndex;
    renderSetupStep();
  }

  function renderSetupStep() {
    const index = state.currentStep;
    const progress = ((index + 1) / steps.length) * 100;
    $('#setupProgressBar').style.width = `${progress}%`;
    $('#setupProgressText').textContent = `Langkah ${index + 1} daripada ${steps.length}`;
    $('#setupProgressPercent').textContent = `${Math.round(progress)}%`;
    steps.forEach((step, stepIndex) => {
      const button = $(`[data-setup-step="${stepIndex}"]`);
      const form = $(step.form);
      if (button) {
        button.classList.toggle('active', stepIndex === index);
        button.classList.toggle('done', stepIndex < index && !state.missingSections.includes(step.key));
        button.disabled = stepIndex > index;
        button.setAttribute('aria-current', stepIndex === index ? 'step' : 'false');
      }
      if (form) form.hidden = stepIndex !== index;
    });
    $('#setupPrevious').hidden = index === 0;
    $('#setupContinue').hidden = index === steps.length - 1;
    $('#setupSubmit').hidden = index !== steps.length - 1;
    hideFeedback($('#setupMessage'));
  }

  function updateDashboardSummary() {
    const driver = state.driver || {};
    const name = driver.profile?.fullName || 'Pemandu';
    $('#driverNameTop').textContent = name;
    $('#driverNameWelcome').textContent = name;
    $('#avatarInitials').textContent = initials(name);
    $('#setupAvatar').textContent = initials(name);
    const verification = String(driver.verificationStatus || 'pending').toLowerCase();
    const verificationLabels = { approved: 'Diluluskan', rejected: 'Perlu pembetulan', pending: 'Menunggu semakan' };
    $('#verificationStatus').textContent = verificationLabels[verification] || 'Menunggu semakan';
    $('#welcomeStatusText').textContent = verification === 'approved' ? 'Pengesahan selesai' : 'Maklumat dihantar untuk semakan';
    const activeStudents = state.students.filter(student => student.active !== false).length;
    $('#studentCount').textContent = String(activeStudents);
    $('#completionStatus').textContent = state.missingSections.length ? `${state.missingSections.length} bahagian` : 'Lengkap';
    $('#completionHint').textContent = state.missingSections.length ? 'Semak maklumat yang belum lengkap' : 'Maklumat wajib telah lengkap';
    $('#studentsStatus').textContent = `${state.students.length} pelajar`;
    ['profile', 'documents'].forEach(key => {
      const badge = $(`#${key}Status`);
      if (!badge) return;
      const complete = !state.missingSections.includes(key);
      badge.textContent = complete ? 'Lengkap' : 'Perlu dilengkapkan';
      badge.classList.toggle('complete', complete);
    });
  }

  function renderStudents(students) {
    const tbody = $('#studentsTable');
    const attendance = $('#attendanceList');
    if (!tbody || !attendance) return;
    if (!students.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">Belum ada pelajar ditugaskan oleh pentadbir.</td></tr>';
      attendance.innerHTML = '<p class="empty-state">Senarai pelajar akan muncul selepas pentadbir membuat tugasan.</p>';
      return;
    }
    tbody.innerHTML = students.map(student => `<tr><td><strong>${escapeHtml(student.name)}</strong></td><td>${escapeHtml(student.school || '—')}</td><td>${escapeHtml(student.pickupAddress || '—')}</td><td>${escapeHtml(student.guardianName || '—')}</td><td>${escapeHtml(student.guardianPhone || '—')}</td></tr>`).join('');
    attendance.innerHTML = students.filter(student => student.active !== false).map(student => `
      <label class="attendance-row"><span><strong>${escapeHtml(student.name)}</strong><small>${escapeHtml(student.school || 'Sekolah tidak dinyatakan')}</small></span>
      <select data-student-id="${escapeHtml(student.studentId)}" aria-label="Status ${escapeHtml(student.name)}">
        <option value="not-boarded">Belum naik</option><option value="boarded">Sudah naik</option><option value="dropped-off">Sudah turun</option><option value="absent">Tidak hadir</option>
      </select></label>`).join('') || '<p class="empty-state">Tiada pelajar aktif untuk direkodkan.</p>';
  }

  function loadReport(report) {
    if (!report) return;
    const form = $('#operationsForm');
    if (!form) return;
    form.elements.tripStatus.value = report.tripStatus || 'not-started';
    form.elements.note.value = report.note || '';
    form.elements.vehicleIssue.value = report.vehicleIssue || '';
    (report.attendance || []).forEach(entry => {
      const select = $$('[data-student-id]').find(node => node.dataset.studentId === String(entry.studentId));
      if (select) select.value = entry.status;
    });
  }

  async function loadDriverState() {
    setVisibleView('loading');
    try {
      const result = await request('me');
      state.driver = result.driver || {};
      state.missingSections = Array.isArray(result.missingSections) ? result.missingSections : [];
      state.students = Array.isArray(state.driver.assignedStudents) ? state.driver.assignedStudents : [];
      fillAllForms(state.driver);

      if (state.driver.mustChangePassword) {
        showPasswordGate();
        return;
      }
      if (state.missingSections.length || state.driver.updateRequired) {
        showSetup();
        return;
      }

      setVisibleView('dashboard');
      updateDashboardSummary();
      renderStudents(state.students);
      try {
        const report = await request('operations-today');
        loadReport(report.report);
      } catch (error) {
        if (error.status === 401) { showLoginExpired(); return; }
        // Dashboard can still be used when there is no report for today.
        console.warn('Daily report not loaded:', error.message);
      }
    } catch (error) {
      if (error.status === 401) { showLoginExpired(); return; }
      showLoadError(error.message || 'Tidak dapat memuatkan maklumat pemandu.');
    }
  }

  async function saveSetupStep() {
    const step = steps[state.currentStep];
    const form = $(step.form);
    if (!form.reportValidity()) return;
    const button = state.currentStep === steps.length - 1 ? $('#setupSubmit') : $('#setupContinue');
    const originalText = button.innerHTML;
    const payload = payloadFor(step.key, form);
    const validation = validateSetupPayload(step.key, form, payload);
    if (validation) {
      showFeedback($('#setupMessage'), validation.message, 'error');
      validation.field?.focus();
      return;
    }
    button.disabled = true;
    button.textContent = 'Menyimpan…';
    hideFeedback($('#setupMessage'));
    try {
      const result = await request(step.action, 'PATCH', payload);
      state.driver = result.driver || state.driver;
      state.missingSections = Array.isArray(result.missingSections) ? result.missingSections : [];
      fillAllForms(state.driver);
      const stillMissing = state.missingSections.includes(step.key);
      if (stillMissing) {
        showFeedback($('#setupMessage'), 'Maklumat bahagian ini masih belum lengkap. Semak ruangan wajib dan cuba lagi.', 'error');
        return;
      }
      if (state.currentStep < steps.length - 1) {
        state.currentStep += 1;
        renderSetupStep();
        toast('Maklumat disimpan. Teruskan ke langkah seterusnya.');
        return;
      }

      if (state.missingSections.length) {
        const firstMissing = steps.findIndex(item => state.missingSections.includes(item.key));
        state.currentStep = firstMissing >= 0 ? firstMissing : 0;
        renderSetupStep();
        showFeedback($('#setupMessage'), 'Ada maklumat yang masih belum lengkap. Sila semak langkah yang ditandakan.', 'error');
        return;
      }

      button.textContent = 'Menghantar pendaftaran…';
      const completed = await request('complete-update', 'POST', {});
      state.driver = completed.driver || state.driver;
      state.missingSections = completed.missingSections || [];
      if (state.missingSections.length || state.driver.updateRequired) {
        showFeedback($('#setupMessage'), 'Pendaftaran belum dapat disahkan. Sila semak semula maklumat anda.', 'error');
        return;
      }
      toast('Pendaftaran berjaya dihantar. Selamat datang ke Driver Dashboard.');
      await loadDriverState();
    } catch (error) {
      if (error.status === 401) { showLoginExpired(); return; }
      showFeedback($('#setupMessage'), error.message || 'Maklumat tidak dapat disimpan. Cuba lagi.', 'error');
    } finally {
      button.disabled = false;
      button.innerHTML = originalText;
    }
  }

  async function saveDashboardForm(formId, action, key) {
    const form = $(`#${formId}`);
    if (!form.reportValidity()) return;
    const button = form.querySelector('button[type="submit"]');
    const original = button.textContent;
    button.disabled = true;
    button.textContent = 'Menyimpan…';
    try {
      const result = await request(action, 'PATCH', payloadFor(key, form));
      state.driver = result.driver || state.driver;
      state.missingSections = result.missingSections || [];
      state.students = state.driver.assignedStudents || state.students;
      fillAllForms(state.driver);
      if (state.missingSections.length || state.driver.updateRequired) {
        toast('Lengkapkan semula maklumat yang diminta oleh pentadbir.');
        showSetup();
        return;
      }
      updateDashboardSummary();
      showFeedback($('#pageMessage'), 'Maklumat berjaya disimpan.', 'success');
      toast('Maklumat berjaya disimpan.');
    } catch (error) {
      if (error.status === 401) { showLoginExpired(); return; }
      if (error.code === 'DRIVER_SETUP_REQUIRED') { await loadDriverState(); return; }
      showFeedback($('#pageMessage'), error.message || 'Maklumat tidak dapat disimpan.', 'error');
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  }

  function bindForms() {
    const dashboardForms = [
      ['profileForm', 'profile', 'profile'],
      ['documentsForm', 'documents', 'documents']
    ];
    dashboardForms.forEach(([formId, action, key]) => {
      const form = $(`#${formId}`);
      form?.addEventListener('submit', event => {
        event.preventDefault();
        saveDashboardForm(formId, action, key);
      });
    });

    $('#operationsForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('button[type="submit"]');
      const attendance = $$('[data-student-id]').map(select => ({ studentId: select.dataset.studentId, status: select.value }));
      const payload = {
        tripStatus: form.elements.tripStatus.value,
        note: form.elements.note.value.trim(),
        vehicleIssue: form.elements.vehicleIssue.value.trim(),
        attendance
      };
      button.disabled = true;
      const original = button.textContent;
      button.textContent = 'Menyimpan…';
      try {
        const result = await request('operations-today', 'PUT', payload);
        showFeedback($('#pageMessage'), result.message || 'Laporan harian berjaya disimpan.', 'success');
        toast('Laporan harian disimpan.');
      } catch (error) {
        if (error.status === 401) { showLoginExpired(); return; }
        if (error.code === 'DRIVER_SETUP_REQUIRED') { await loadDriverState(); return; }
        showFeedback($('#pageMessage'), error.message, 'error');
      } finally {
        button.disabled = false;
        button.textContent = original;
      }
    });
  }

  function bindNavigation() {
    $$('.driver-nav a').forEach(link => link.addEventListener('click', () => {
      $$('.driver-nav a').forEach(item => item.classList.toggle('active', item === link));
    }));
    $('#driverLogout')?.addEventListener('click', logoutDriver);
    $('#driverLogoutMobile')?.addEventListener('click', logoutDriver);
    $('#setupLogout')?.addEventListener('click', logoutDriver);
    $('#passwordGateLogout')?.addEventListener('click', logoutDriver);
  }

  function noteActivity() {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
  }

  async function logoutDriver() {
    localStorage.removeItem(DRIVER_SESSION_KEY);
    localStorage.removeItem(LAST_ACTIVITY_KEY);
    try { await fetch('/api/logout', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}', keepalive: true }); } catch (_) { /* redirect regardless */ }
    window.location.replace('driver-login.html');
  }

  function bindSetup() {
    $('#setupPrevious')?.addEventListener('click', () => {
      if (state.currentStep > 0) { state.currentStep -= 1; renderSetupStep(); }
    });
    $('#setupContinue')?.addEventListener('click', saveSetupStep);
    $('#setupSubmit')?.addEventListener('click', saveSetupStep);
    $$('[data-setup-step]').forEach(button => button.addEventListener('click', () => {
      const target = Number(button.dataset.setupStep);
      if (Number.isInteger(target) && target >= 0 && target < steps.length) {
        state.currentStep = target;
        renderSetupStep();
      }
    }));
  }

  function bindPasswordGate() {
    $('#driverPasswordForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const newPassword = form.elements.newPassword.value;
      const confirmPassword = form.elements.confirmPassword.value;
      const message = $('#driverPasswordMessage');
      const button = form.querySelector('button[type="submit"]');
      if (newPassword.length < 12 || newPassword.length > 128 || new TextEncoder().encode(newPassword).length > 72) {
        showFeedback(message, 'Kata laluan baharu mesti sekurang-kurangnya 12 aksara dan tidak melebihi 72 bait UTF-8.', 'error');
        return;
      }
      if (newPassword !== confirmPassword) {
        showFeedback(message, 'Pengesahan kata laluan tidak sepadan.', 'error');
        return;
      }
      button.disabled = true;
      button.textContent = 'Menyimpan…';
      try {
        const result = await request('change-password', 'POST', { oldPassword: form.elements.oldPassword.value, newPassword });
        form.reset();
        toast(result.message || 'Kata laluan berjaya ditukar.');
        await loadDriverState();
      } catch (error) {
        // A wrong current password is a form error, not an expired login session.
        if (error.status === 401 && /sesi|session/i.test(error.message)) { showLoginExpired(); return; }
        showFeedback(message, error.message, 'error');
      } finally {
        button.disabled = false;
        button.textContent = 'Simpan kata laluan';
      }
    });
  }

  function startInactivityGuard() {
    noteActivity();
    ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(type => window.addEventListener(type, noteActivity, { passive: true }));
    state.activityTimer = window.setInterval(() => {
      const last = Number(localStorage.getItem(LAST_ACTIVITY_KEY) || 0);
      if (last && Date.now() - last >= INACTIVITY_LIMIT) logoutDriver();
    }, 15000);
  }

  bindForms();
  bindNavigation();
  bindSetup();
  bindPasswordGate();
  startInactivityGuard();
  loadDriverState();
})();
