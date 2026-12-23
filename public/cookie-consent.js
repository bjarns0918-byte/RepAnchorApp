(function () {
  if (localStorage.getItem('repanchor_cookie_consent')) return;

  const banner = document.createElement('div');
  banner.setAttribute('role', 'region');
  banner.setAttribute('aria-label', 'Cookie notice');
  var compact = window.matchMedia && window.matchMedia('(max-width: 520px)').matches;
  banner.style.cssText =
    'position:fixed; left:0; right:0; bottom:0; z-index:10000; background:#14213D; color:#fff; ' +
    'padding:' + (compact ? '6px 10px' : '12px 20px') + '; display:flex; flex-wrap:' + (compact ? 'nowrap' : 'wrap') + '; align-items:center; justify-content:center; gap:' + (compact ? '8px' : '12px') + '; ' +
    'font-family:"IBM Plex Sans",-apple-system,sans-serif; font-size:' + (compact ? '12px' : '13px') + '; box-shadow:0 -2px 12px rgba(0,0,0,0.15); max-height:' + (compact ? '64px' : 'none') + ';';

  banner.innerHTML =
    '<span style="max-width:520px; line-height:1.3;">' + (compact ? 'Cookies keep you logged in. ' : 'We use cookies to keep you logged in and to run the site securely. ') +
    'See our <a href="/privacy.html" style="color:#F3C56B; text-decoration:underline;">Privacy Policy</a>.</span>' +
    '<button id="cookieAcceptBtn" style="background:#E8A33D; color:#14213D; border:none; border-radius:7px; padding:' + (compact ? '8px 12px' : '10px 18px') + '; min-height:44px; font-weight:600; font-size:13px; cursor:pointer; white-space:nowrap; width:auto; margin:0; display:inline-flex; align-items:center; font-family:inherit;">Got it</button>';

  document.body.appendChild(banner);

  document.getElementById('cookieAcceptBtn').addEventListener('click', () => {
    localStorage.setItem('repanchor_cookie_consent', '1');
    banner.remove();
  });
})();
