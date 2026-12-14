/**
 * SecureVPN Access Guard — บล็อก IP / เครื่องที่ถูกแบน
 * ต้องโหลดหลัง store.js (มี getSupabaseClient)
 */
(function () {
  const BLOCK_SESSION_KEY = 'securevpn_access_blocked';
  const GUARD_FLAG = '__securevpnAccessGuardRan';

  function getDeviceId() {
    try {
      if (typeof getClientDeviceFingerprint === 'function') {
        return getClientDeviceFingerprint();
      }
    } catch (_) {}
    try {
      let id = localStorage.getItem('securevpn_device_id');
      if (!id) {
        id = 'dev_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem('securevpn_device_id', id);
      }
      return id;
    } catch (_) {
      return '';
    }
  }

  async function getIp() {
    try {
      if (typeof getClientPublicIp === 'function') {
        const ip = await getClientPublicIp();
        if (ip) return ip;
      }
    } catch (_) {}
    try {
      const r = await fetch('https://api.ipify.org?format=json', { cache: 'no-store' });
      if (r.ok) {
        const j = await r.json();
        return j.ip || '';
      }
    } catch (_) {}
    return '';
  }

  function getSb() {
    try {
      if (typeof getSupabaseClient === 'function') {
        return getSupabaseClient();
      }
    } catch (_) {}
    return window.supabaseClient || window._svpnSupabaseClient || null;
  }

  function showBlockedScreen(reason) {
    try {
      sessionStorage.setItem(BLOCK_SESSION_KEY, '1');
    } catch (_) {}

    const safeReason = String(reason || 'ฝ่าฝืนข้อกำหนดการใช้บริการ')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    document.open();
    document.write(`<!DOCTYPE html><html lang="th"><head>
<meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>ถูกระงับการใช้งาน — SecureVPN</title>
<style>
  html,body{margin:0;min-height:100%;background:#070b14;color:#e2e8f0;
    font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
  .wrap{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}
  .card{max-width:420px;width:100%;background:#0f172a;border:1px solid #1e293b;
    border-radius:20px;padding:28px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,.45)}
  .icon{width:56px;height:56px;margin:0 auto 16px;border-radius:16px;
    background:rgba(239,68,68,.15);display:flex;align-items:center;justify-content:center;font-size:28px}
  h1{font-size:1.25rem;margin:0 0 8px;color:#fff}
  p{font-size:.9rem;color:#94a3b8;line-height:1.55;margin:0 0 12px}
  .reason{background:#1e293b;border-radius:12px;padding:12px;font-size:.85rem;color:#fca5a5;margin-top:8px}
  .foot{margin-top:16px;font-size:.8rem;color:#64748b}
</style></head><body><div class="wrap"><div class="card">
  <div class="icon">⛔</div>
  <h1>ถูกระงับการใช้งาน</h1>
  <p>IP หรืออุปกรณ์นี้ถูกระงับไม่ให้เข้าใช้งาน SecureVPN</p>
  <div class="reason">${safeReason}</div>
  <p class="foot">หากคิดว่าเกิดความผิดพลาด ติดต่อแอดมินผ่านช่องทางที่กำหนด</p>
</div></div></body></html>`);
    document.close();
  }

  async function rpcCheck(ip, deviceId) {
    const sb = getSb();
    if (sb && typeof sb.rpc === 'function') {
      const { data, error } = await sb.rpc('check_access_blocked', {
        p_ip: ip || null,
        p_device_id: deviceId || null
      });
      if (!error && data) return data;
    }

    // fallback REST
    const url =
      (window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.url) ||
      (typeof SUPABASE_CONFIG !== 'undefined' && SUPABASE_CONFIG.url) ||
      window.SUPABASE_URL ||
      '';
    const key =
      (window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.anonKey) ||
      (typeof SUPABASE_CONFIG !== 'undefined' && SUPABASE_CONFIG.anonKey) ||
      window.SUPABASE_ANON_KEY ||
      '';
    if (!url || !key) return null;

    const res = await fetch(url.replace(/\/$/, '') + '/rest/v1/rpc/check_access_blocked', {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ p_ip: ip || null, p_device_id: deviceId || null })
    });
    if (!res.ok) return null;
    return await res.json();
  }

  async function runGuard() {
    if (window[GUARD_FLAG]) return;
    window[GUARD_FLAG] = true;

    try {
      const ip = await getIp();
      const deviceId = getDeviceId();
      const data = await rpcCheck(ip, deviceId);
      if (data && data.blocked) {
        showBlockedScreen(data.reason || 'ถูกระงับการใช้งาน');
      }
    } catch (e) {
      console.warn('[access-guard]', e);
    }
  }

  /** รายงานผู้กระทำผิดไปยังแอดมิน */
  window.securevpnReportAbuse = async function (violationType, details) {
    const sb = getSb();
    const ip = await getIp();
    const deviceId = getDeviceId();
    let email = null;
    try {
      const session = sb && sb.auth ? (await sb.auth.getSession()).data.session : null;
      email = session && session.user ? session.user.email : null;
    } catch (_) {}

    if (sb && typeof sb.rpc === 'function') {
      try {
        const { data, error } = await sb.rpc('report_abuse', {
          p_violation_type: violationType,
          p_details: details || null,
          p_ip: ip || null,
          p_device_id: deviceId || null,
          p_email: email,
          p_user_id: null
        });
        if (error) return { ok: false, message: error.message };
        return data || { ok: true };
      } catch (e) {
        return { ok: false, message: String(e) };
      }
    }
    return { ok: false, message: 'no supabase client' };
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runGuard);
  } else {
    runGuard();
  }
})();
