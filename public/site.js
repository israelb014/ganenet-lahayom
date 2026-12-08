// Landing page: highlight the download that fits this device. No tracking, no network calls.
(() => {
  const ua = navigator.userAgent;
  const hash = location.hash.slice(1);
  const os = ['android', 'windows', 'linux'].includes(hash) ? hash : /Android/i.test(ua) ? 'android' : /Windows/i.test(ua) ? 'windows' : /Linux/i.test(ua) && !/Android/i.test(ua) ? 'linux' : '';
  const el = os && document.getElementById(os);
  if (el) { el.classList.add('rec'); const p = el.querySelector('p'); p.textContent += ' · מתאים למכשיר הזה'; if (hash) el.scrollIntoView({ block: 'center' }); }
})();
