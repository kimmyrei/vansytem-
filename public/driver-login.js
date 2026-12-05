(() => {
  'use strict';
  const form = document.getElementById('driverLoginForm');
  const button = document.getElementById('driverLoginButton');
  const message = document.getElementById('driverLoginMessage');
  if (!form || !button || !message) return;

  function show(text, type = 'info') {
    message.textContent = text;
    message.className = `driver-login-message show ${type}`;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = document.getElementById('driverEmail').value.trim().toLowerCase();
    const password = document.getElementById('driverPassword').value;
    if (!email || !password) return show('Masukkan e-mel dan kata laluan.', 'error');

    button.disabled = true;
    button.textContent = 'Sedang menyemak…';
    message.className = 'driver-login-message';
    try {
      const response = await fetch('/api/login-driver', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const raw = await response.text();
      let result;
      try { result = raw ? JSON.parse(raw) : {}; }
      catch (_) { throw new Error('Server tidak memulangkan respons JSON. Semak deployment API Vercel dan cuba lagi.'); }
      if (!response.ok || !result.success) throw new Error(result.message || 'Log masuk tidak berjaya. Semak e-mel dan kata laluan.');
      // The HttpOnly server session cookie is the source of truth; do not use localStorage as authentication.
      window.location.replace('driver-dashboard.html');
    } catch (error) {
      show(error.message || 'Log masuk gagal. Sila cuba lagi.', 'error');
    } finally {
      button.disabled = false;
      button.textContent = 'Log masuk dengan selamat';
    }
  });
})();
