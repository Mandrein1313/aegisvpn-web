// ==========================================
// 1. การเชื่อมต่อ Supabase Client
// ==========================================
const AUTH_SUPABASE_URL = window.SUPABASE_URL || 'https://YOUR_SUPABASE_PROJECT_URL.supabase.co';
const AUTH_SUPABASE_ANON_KEY = window.SUPABASE_ANON_KEY || 'YOUR_SUPABASE_ANON_KEY';

if (typeof window.getSupabaseClient !== 'function') {
    window.getSupabaseClient = function () {
        if (window._securevpnSbClient) return window._securevpnSbClient;
        if (window.supabaseClient) {
            window._securevpnSbClient = window.supabaseClient;
            return window._securevpnSbClient;
        }
        if (window.sb) {
            window._securevpnSbClient = window.sb;
            return window._securevpnSbClient;
        }
        if (
            window.supabase &&
            typeof window.supabase.createClient === 'function' &&
            AUTH_SUPABASE_URL &&
            AUTH_SUPABASE_ANON_KEY &&
            !AUTH_SUPABASE_URL.includes('YOUR_SUPABASE_PROJECT_URL') &&
            !AUTH_SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_KEY')
        ) {
            window._securevpnSbClient = window.supabase.createClient(AUTH_SUPABASE_URL, AUTH_SUPABASE_ANON_KEY);
            return window._securevpnSbClient;
        }
        return null;
    };
}

// ==========================================
// 2. กล่องแจ้งเตือนและ Redirect
// ==========================================
function showAlert(msg, isError = true) {
    const el = document.getElementById('authAlert');
    if (!el) return;
    el.textContent = msg;
    el.className = isError
        ? 'mb-4 p-3.5 rounded-xl text-sm border bg-rose-500/10 border-rose-500/30 text-rose-300'
        : 'mb-4 p-3.5 rounded-xl text-sm border bg-emerald-500/10 border-emerald-500/30 text-emerald-300';
    el.classList.remove('hidden');
}

function hideAlert() {
    const el = document.getElementById('authAlert');
    if (el) el.classList.add('hidden');
}

function getRedirectUrl() {
    return window.location.origin + window.location.pathname.replace(/login\.html$/i, 'dashboard.html');
}

// ==========================================
// 3. ระบบจับ IP, Device ID และแจกเครดิตฟรีผู้สมัครใหม่
// ==========================================
const FREE_SIGNUP_CREDIT = 20;

async function getClientPublicIp() {
    try {
        const res = await fetch('https://api.ipify.org?format=json', { cache: 'no-store' });
        if (res.ok) {
            const data = await res.json();
            if (data?.ip) return String(data.ip).trim();
        }
    } catch (_) {}

    try {
        const res2 = await fetch('https://api64.ipify.org?format=json', { cache: 'no-store' });
        if (res2.ok) {
            const data2 = await res2.json();
            if (data2?.ip) return String(data2.ip).trim();
        }
    } catch (_) {}

    return 'unknown';
}

function getClientDeviceFingerprint() {
    let savedId = localStorage.getItem('securevpn_device_id');
    if (savedId) return savedId;

    const raw = [
        navigator.userAgent,
        navigator.language,
        screen.width + 'x' + screen.height,
        screen.colorDepth,
        Intl.DateTimeFormat().resolvedOptions().timeZone || ''
    ].join('|');

    let hash = 0;
    for (let i = 0; i < raw.length; i++) {
        hash = ((hash << 5) - hash) + raw.charCodeAt(i);
        hash |= 0;
    }

    savedId = 'dev_' + Math.abs(hash).toString(36) + '_' + Date.now().toString(36);
    localStorage.setItem('securevpn_device_id', savedId);
    return savedId;
}

async function claimNewUserFreeCredit(sb, supaUser, currentBalance = 0) {
    if (!sb || !supaUser) return { granted: false, balance: currentBalance, ip: 'unknown', deviceId: '' };

    const ip = await getClientPublicIp();
    const deviceId = getClientDeviceFingerprint();
    const email = (supaUser.email || '').trim().toLowerCase();

    try {
        const { data: userLog } = await sb
            .from('signup_bonus_logs')
            .select('id')
            .eq('user_id', supaUser.id)
            .limit(1);

        if (userLog && userLog.length > 0) {
            return { granted: false, reason: 'ALREADY_PROCESSED', balance: currentBalance, ip, deviceId };
        }

        let query = sb.from('signup_bonus_logs').select('id').gt('bonus_amount', 0).limit(1);
        if (ip !== 'unknown') {
            query = query.or(`ip_address.eq.${ip},device_id.eq.${deviceId}`);
        } else {
            query = query.eq('device_id', deviceId);
        }

        const { data: duplicateLogs } = await query;
        const isDuplicate = Boolean(duplicateLogs && duplicateLogs.length > 0);
        const bonusToGive = isDuplicate ? 0 : FREE_SIGNUP_CREDIT;
        const newBalance = Number(currentBalance || 0) + bonusToGive;

        await sb.from('signup_bonus_logs').insert({
            user_id: supaUser.id,
            email,
            ip_address: ip,
            device_id: deviceId,
            bonus_amount: bonusToGive
        });

        if (bonusToGive > 0) {
            await sb.from('profiles').upsert({
                id: supaUser.id,
                email,
                balance: newBalance,
                signup_ip: ip,
                device_id: deviceId
            }, { onConflict: 'id' });

            return { granted: true, amount: bonusToGive, balance: newBalance, ip, deviceId };
        }

        return { granted: false, reason: 'DUPLICATE_IP_OR_DEVICE', balance: currentBalance, ip, deviceId };
    } catch (_) {
        return { granted: false, reason: 'ERROR', balance: currentBalance, ip, deviceId };
    }
}

// ==========================================
// 4. ซิงก์ข้อมูลผู้ใช้กับ Supabase และ Session
// ==========================================
async function syncEmailUserWithSupabase(supaUser, customName = '', remember = true) {
    if (!supaUser) return null;

    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    const meta = supaUser.user_metadata || {};
    const email = (supaUser.email || '').trim().toLowerCase();
    if (!email) return null;

    const chosenName = (customName || meta.full_name || meta.name || '').trim();

    let profile = null;
    if (typeof fetchSupabaseProfile === 'function') {
        try {
            profile = await fetchSupabaseProfile(supaUser.id, email);
        } catch (_) {}
    }

    let latestBalance = Number(profile?.balance ?? 0);
    let signupIp = profile?.signup_ip || '';
    if (sb) {
        const bonusRes = await claimNewUserFreeCredit(sb, supaUser, latestBalance);
        latestBalance = bonusRes.balance;
        if (bonusRes.ip) signupIp = bonusRes.ip;
        if (bonusRes.granted) {
            sessionStorage.setItem('securevpn_welcome_bonus', String(bonusRes.amount));
        }
    }

    const finalName = chosenName || profile?.full_name || profile?.fullName || email.split('@')[0] || 'User';

    const userObj = {
        ...(profile || {}),
        id: supaUser.id,
        uuid: supaUser.id,
        email,
        fullName: finalName,
        full_name: finalName,
        avatar: meta.avatar_url || meta.picture || profile?.avatar || '',
        provider: 'Email',
        role: profile?.role || 'customer',
        balance: latestBalance,
        signup_ip: signupIp,
        plan: profile?.plan ?? null,
        suspended: Boolean(profile?.suspended),
        lastLogin: new Date().toISOString()
    };

    if (userObj.suspended) return null;

    if (typeof syncProfileToSupabase === 'function') {
        try {
            await syncProfileToSupabase(userObj);
        } catch (_) {}
    }

    if (typeof saveUserSession === 'function') {
        saveUserSession(userObj, remember);
    } else {
        const storage = remember ? localStorage : sessionStorage;
        storage.setItem('securevpn_user', JSON.stringify(userObj));
    }

    return userObj;
}

// ==========================================
// 5. สมัครสมาชิก / ยืนยันอีเมล / เข้าสู่ระบบ
// ==========================================
async function registerAccountWithEmail(displayName, email, password) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) {
        showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณาตรวจสอบ Project URL และ Anon Key ใน js/auth.js');
        return 'ERROR';
    }

    try {
        const cleanName = displayName.trim();
        const cleanEmail = email.trim().toLowerCase();

        showAlert('กำลังสร้างบัญชีและส่งอีเมลยืนยัน...', false);
        const { data, error } = await sb.auth.signUp({
            email: cleanEmail,
            password,
            options: {
                emailRedirectTo: getRedirectUrl(),
                data: {
                    full_name: cleanName,
                    name: cleanName
                }
            }
        });

        if (error) {
            showAlert('สมัครสมาชิกไม่สำเร็จ: ' + error.message);
            return 'ERROR';
        }

        if (data?.session?.user) {
            const synced = await syncEmailUserWithSupabase(data.session.user, cleanName, true);
            if (!synced) {
                await sb.auth.signOut().catch(() => {});
                showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว');
                return 'ERROR';
            }
            showAlert('สมัครสมาชิกสำเร็จ กำลังเข้าสู่แดชบอร์ด...', false);
            window.location.href = getRedirectUrl();
            return 'LOGGED_IN';
        }

        showAlert('สร้างบัญชีเรียบร้อย! ระบบส่งอีเมลยืนยันไปที่ ' + cleanEmail + ' แล้ว กรุณาเปิดอีเมลเพื่อยืนยันตัวตน', false);
        return 'VERIFY_REQUIRED';
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างสมัครสมาชิก: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
        return 'ERROR';
    }
}

async function verifyRegisteredEmailOtp(email, token, displayName = '') {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) {
        return showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณารีเฟรชหน้าเว็บอีกครั้ง');
    }

    try {
        const cleanEmail = email.trim().toLowerCase();
        const cleanToken = token.trim();
        const cleanName = displayName.trim();

        showAlert('กำลังตรวจสอบรหัสยืนยันอีเมล...', false);
        let res = await sb.auth.verifyOtp({
            email: cleanEmail,
            token: cleanToken,
            type: 'signup'
        });

        if (res.error) {
            res = await sb.auth.verifyOtp({
                email: cleanEmail,
                token: cleanToken,
                type: 'email'
            });
        }

        if (res.error) {
            return showAlert('รหัสยืนยันไม่ถูกต้องหรือหมดอายุแล้ว: ' + res.error.message);
        }

        const synced = await syncEmailUserWithSupabase(res.data?.user, cleanName, true);
        if (!synced) {
            await sb.auth.signOut().catch(() => {});
            return showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว');
        }

        showAlert('ยืนยันอีเมลสำเร็จ กำลังเข้าสู่แดชบอร์ด...', false);
        window.location.href = getRedirectUrl();
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างยืนยันรหัส: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
    }
}

async function resendSignupEmailCode(email) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) return;

    const { error } = await sb.auth.resend({
        type: 'signup',
        email: email.trim().toLowerCase(),
        options: {
            emailRedirectTo: getRedirectUrl()
        }
    });

    if (error) {
        showAlert('ส่งอีเมลซ้ำไม่สำเร็จ: ' + error.message);
    } else {
        showAlert('ส่งอีเมลยืนยันใหม่ไปที่ ' + email + ' แล้ว (กรุณาเช็กกล่องหลักและโฟลเดอร์ Spam)', false);
    }
}

async function loginAccountWithEmail(email, password, remember = true, silentIfUnconfirmed = false) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) {
        showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณาตรวจสอบ Project URL และ Anon Key ใน js/auth.js');
        return 'ERROR';
    }

    try {
        const cleanEmail = email.trim().toLowerCase();
        showAlert('กำลังตรวจสอบบัญชี...', false);

        const { data, error } = await sb.auth.signInWithPassword({
            email: cleanEmail,
            password
        });

        if (error) {
            if (/email not confirmed/i.test(error.message)) {
                if (!silentIfUnconfirmed) {
                    showAlert('บัญชีนี้ยังไม่ยืนยันอีเมล กรุณาเปิดอีเมลที่ส่งไปเพื่อยืนยันตัวตนก่อนเข้าสู่ระบบ', false);
                }
                return 'VERIFY_REQUIRED';
            }
            showAlert('เข้าสู่ระบบไม่สำเร็จ: ' + error.message);
            return 'ERROR';
        }

        const synced = await syncEmailUserWithSupabase(data?.user, '', remember);
        if (!synced) {
            await sb.auth.signOut().catch(() => {});
            showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว');
            return 'ERROR';
        }

        showAlert('ยืนยันและเข้าสู่ระบบสำเร็จ กำลังเข้าสู่แดชบอร์ด...', false);
        window.location.href = getRedirectUrl();
        return 'LOGGED_IN';
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างเข้าสู่ระบบ: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
        return 'ERROR';
    }
}

async function sendResetPasswordEmail(email) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) return;

    const { error } = await sb.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: getRedirectUrl()
    });

    if (error) {
        showAlert('ส่งอีเมลรีเซ็ตรหัสผ่านไม่สำเร็จ: ' + error.message);
    } else {
        showAlert('ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่ ' + email + ' แล้ว', false);
    }
}

(async function initEmailAuthSession() {
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) return;

    try {
        const { data } = await sb.auth.getSession();
        if (data?.session?.user) {
            const synced = await syncEmailUserWithSupabase(data.session.user);
            if (!synced) {
                await sb.auth.signOut().catch(() => {});
                showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว');
                return;
            }

            if (/login\.html$/i.test(window.location.pathname)) {
                showAlert('เข้าสู่ระบบสำเร็จ กำลังเข้าสู่แดชบอร์ด...', false);
                setTimeout(() => {
                    window.location.href = getRedirectUrl();
                }, 300);
            }
        }
    } catch (_) {}
})();
