(() => {
  'use strict';
  const form = document.getElementById('driverLoginForm');
  const button = document.getElementById('driverLoginButton');
  const message = document.getElementById('driverLoginMessage');
  function show(text, type='info') { message.textContent = text; message.className = `driver-login-message show ${type}`; }
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = document.getElementById('driverEmail').value.trim().toLowerCase();
    const password = document.getElementById('driverPassword').value;
    button.disabled = true; button.textContent = 'Checking account…';
    try {
      const response = await fetch('/api/login-driver', { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ email, password }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.message || 'Tidak dapat log masuk.');
      localStorage.setItem('vansystem_current_driver', JSON.stringify(result.driver));
      localStorage.setItem('muthaqus_driver_last_activity', String(Date.now()));
      window.location.replace('driver-dashboard.html');
    } catch (error) { show(error.message || 'Log masuk gagal. Sila cuba lagi.', 'error'); }
    finally { button.disabled = false; button.textContent = 'Log in securely'; }
  });
})();
