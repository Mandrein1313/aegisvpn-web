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

async function getProfileBalanceFromDb(sb, userId, fallbackBalance = 0) {
    const safeFallback = Number(fallbackBalance ?? 0);
    if (!sb || !userId) return safeFallback;

    try {
        const { data, error } = await sb
            .from('profiles')
            .select('balance')
            .eq('id', userId)
            .maybeSingle();

        if (!error && data && data.balance !== undefined && data.balance !== null) {
            return Number(data.balance);
        }
    } catch (_) {}

    return safeFallback;
}

async function claimNewUserFreeCredit(sb, supaUser, currentBalance = 0) {
    const dbBalance = await getProfileBalanceFromDb(sb, supaUser?.id, currentBalance);
    if (!sb || !supaUser) {
        return { granted: false, amount: 0, balance: dbBalance, ip: 'unknown', deviceId: '' };
    }

    const ip = await getClientPublicIp();
    const deviceId = getClientDeviceFingerprint();
    try {
        const { data, error } = await sb.rpc('claim_signup_bonus', {
            p_ip: ip || 'unknown',
            p_device_id: deviceId || ''
        });
        if (error || !data) {
            return { granted: false, amount: 0, balance: dbBalance, ip, deviceId };
        }
        return {
            granted: Boolean(data.granted),
            amount: Number(data.amount || 0),
            balance: Number(data.balance ?? dbBalance),
            ip,
            deviceId
        };
    } catch (_) {
        return { granted: false, amount: 0, balance: dbBalance, ip, deviceId };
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

    // ล้างแพ็กหมดอายุในฐานข้อมูลก่อนซิงก์ session
    if (sb) {
        try { await sb.rpc('sync_expired_plan'); } catch (_) {}
        try {
            profile = await fetchSupabaseProfile(supaUser.id, email);
        } catch (_) {}
    }

    // ยอดจาก DB เป็นแหล่งความจริงหลักเสมอ
    let latestBalance = Number(profile?.balance ?? 0);
    let signupIp = profile?.signup_ip || '';
    let plan = profile?.plan ?? null;

    if (sb) {
        // claim โบนัสเฉพาะบัญชีใหม่ (มี log แล้วจะไม่แตะ balance)
        const bonusRes = await claimNewUserFreeCredit(sb, supaUser, latestBalance);
        latestBalance = Number(bonusRes.balance);
        if (bonusRes.ip) signupIp = bonusRes.ip;
        if (bonusRes.granted) {
            sessionStorage.setItem('securevpn_welcome_bonus', String(bonusRes.amount));
        }

        // โหลดยอดล่าสุดจาก DB อีกครั้งหลัง claim (กัน race)
        const fresh = await getProfileBalanceFromDb(sb, supaUser.id, latestBalance);
        latestBalance = Number(fresh);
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
        plan: plan,
        plan_expires_at: profile?.plan_expires_at || null,
        planExpiresAt: profile?.plan_expires_at || null,
        suspended: Boolean(profile?.suspended),
        lastLogin: new Date().toISOString()
    };

    if (userObj.suspended) return null;

    // อัปเดตเฉพาะ metadata ที่ไม่เกี่ยวกับ balance (กันเขียนทับยอดที่หักไปแล้ว)
    if (sb) {
        try {
            await sb.from('profiles').upsert({
                id: userObj.id,
                email: userObj.email,
                full_name: finalName,
                updated_at: new Date().toISOString()
            }, { onConflict: 'id' });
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
// 5. สมัครสมาชิก / เข้าสู่ระบบ / ลืมรหัสผ่าน
// ==========================================

// ==========================================
// Username auth (ไม่บังคับใช้อีเมลจริง)
// ใช้รูปแบบภายใน: <username>@u.securevpn.local
// ==========================================
const USERNAME_EMAIL_DOMAIN = 'u.securevpn.local';

function normalizeUsername(raw) {
    return String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
}

function isValidUsername(username) {
    return /^[a-z0-9_]{3,24}$/.test(username);
}

function usernameToAuthEmail(username) {
    return normalizeUsername(username) + '@' + USERNAME_EMAIL_DOMAIN;
}

function isSyntheticAuthEmail(email) {
    return String(email || '').toLowerCase().endsWith('@' + USERNAME_EMAIL_DOMAIN);
}

function resolveAuthEmailFromIdentifier(identifier) {
    const value = String(identifier || '').trim().toLowerCase();
    if (!value) return '';
    if (value.includes('@')) return value;
    const username = normalizeUsername(value);
    if (!isValidUsername(username)) return '';
    return usernameToAuthEmail(username);
}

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

        showAlert('กำลังสร้างบัญชี...', false);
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

        let activeUser = data?.session?.user || data?.user || null;

        if (!data?.session?.user) {
            const signInRes = await sb.auth.signInWithPassword({
                email: cleanEmail,
                password
            });
            if (!signInRes.error && signInRes.data?.user) {
                activeUser = signInRes.data.user;
            }
        }

        if (activeUser) {
            const synced = await syncEmailUserWithSupabase(activeUser, cleanName, true);
            if (!synced) {
                await sb.auth.signOut().catch(() => {});
                showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว');
                return 'ERROR';
            }
            showAlert('สมัครสมาชิกสำเร็จ กำลังเข้าสู่แดชบอร์ด...', false);
            window.location.href = getRedirectUrl();
            return 'LOGGED_IN';
        }

        showAlert('สร้างบัญชีแล้ว กรุณาสลับไปแท็บ "เข้าสู่ระบบ" แล้วกรอกอีเมลและรหัสผ่าน', false);
        return 'DONE';
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างสมัครสมาชิก: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
        return 'ERROR';
    }
}

async function loginAccountWithEmail(email, password, remember = true) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) {
        showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณาตรวจสอบ Project URL และ Anon Key ใน js/auth.js');
        return 'ERROR';
    }

    try {
        const cleanEmail = email.trim().toLowerCase();
        showAlert('กำลังเข้าสู่ระบบ...', false);

        const { data, error } = await sb.auth.signInWithPassword({
            email: cleanEmail,
            password
        });

        if (error) {
            showAlert('เข้าสู่ระบบไม่สำเร็จ: ' + error.message);
            return 'ERROR';
        }

        const synced = await syncEmailUserWithSupabase(data?.user, '', remember);
        if (!synced) {
            await sb.auth.signOut().catch(() => {});
            showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว');
            return 'ERROR';
        }

        showAlert('เข้าสู่ระบบสำเร็จ กำลังเข้าสู่แดชบอร์ด...', false);
        window.location.href = getRedirectUrl();
        return 'LOGGED_IN';
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างเข้าสู่ระบบ: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
        return 'ERROR';
    }
}


async function registerAccountWithUsername(displayName, username, password) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) {
        showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณาตรวจสอบ Project URL และ Anon Key ใน js/auth.js');
        return 'ERROR';
    }

    try {
        const cleanName = (displayName || '').trim() || username.trim();
        const cleanUser = normalizeUsername(username);
        if (!isValidUsername(cleanUser)) {
            showAlert('ชื่อผู้ใช้ต้องเป็น a-z, 0-9, _ ความยาว 3-24 ตัว และไม่มีเว้นวรรค');
            return 'ERROR';
        }
        if (!password || password.length < 6) {
            showAlert('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');
            return 'ERROR';
        }

        const authEmail = usernameToAuthEmail(cleanUser);
        showAlert('กำลังสร้างบัญชี...', false);

        const { data, error } = await sb.auth.signUp({
            email: authEmail,
            password,
            options: {
                emailRedirectTo: getRedirectUrl(),
                data: {
                    full_name: cleanName,
                    name: cleanName,
                    username: cleanUser
                }
            }
        });

        if (error) {
            const msg = String(error.message || '');
            if (/already|exists|registered/i.test(msg)) {
                showAlert('ชื่อผู้ใช้นี้ถูกใช้แล้ว กรุณาเลือกชื่ออื่น');
            } else if (/rate limit/i.test(msg)) {
                showAlert('สมัครบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่');
            } else {
                showAlert('สมัครสมาชิกไม่สำเร็จ: ' + msg);
            }
            return 'ERROR';
        }

        let activeUser = data?.session?.user || data?.user || null;
        if (!data?.session?.user) {
            const signInRes = await sb.auth.signInWithPassword({
                email: authEmail,
                password
            });
            if (!signInRes.error && signInRes.data?.user) {
                activeUser = signInRes.data.user;
            }
        }

        if (activeUser) {
            // บันทึก username ลง profiles ถ้ามีคอลัมน์
            try {
                await sb.from('profiles').update({
                    full_name: cleanName,
                    username: cleanUser,
                    updated_at: new Date().toISOString()
                }).eq('id', activeUser.id);
            } catch (_) {}

            const synced = await syncEmailUserWithSupabase(activeUser, cleanName, true);
            if (!synced) {
                await sb.auth.signOut().catch(() => {});
                showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว');
                return 'ERROR';
            }
            showAlert('สมัครสมาชิกสำเร็จ กำลังเข้าสู่แดชบอร์ด...', false);
            window.location.href = getRedirectUrl();
            return 'LOGGED_IN';
        }

        // กรณี Confirm email เปิดอยู่ — บัญชี username ภายในมักไม่ต้องยืนยัน
        showAlert('สร้างบัญชีแล้ว กรุณาสลับไปแท็บ "เข้าสู่ระบบ" แล้วเข้าด้วยชื่อผู้ใช้และรหัสผ่าน', false);
        return 'DONE';
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างสมัครสมาชิก: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
        return 'ERROR';
    }
}

async function loginAccountWithUsername(identifier, password, remember = true) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) {
        showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณาตรวจสอบ Project URL และ Anon Key ใน js/auth.js');
        return 'ERROR';
    }

    try {
        const authEmail = resolveAuthEmailFromIdentifier(identifier);
        if (!authEmail) {
            showAlert('กรุณากรอกชื่อผู้ใช้ (3-24 ตัว a-z 0-9 _) หรืออีเมล');
            return 'ERROR';
        }
        if (!password) {
            showAlert('กรุณากรอกรหัสผ่าน');
            return 'ERROR';
        }

        showAlert('กำลังเข้าสู่ระบบ...', false);
        const { data, error } = await sb.auth.signInWithPassword({
            email: authEmail,
            password
        });

        if (error) {
            const msg = String(error.message || '');
            if (/invalid login credentials/i.test(msg)) {
                showAlert('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
            } else if (/email not confirmed/i.test(msg)) {
                showAlert('บัญชียังไม่ได้ยืนยันอีเมล (ถ้าสมัครด้วยอีเมลจริง) หรือปิด Confirm email ใน Supabase ตอนทดสอบ');
            } else if (/rate limit/i.test(msg)) {
                showAlert('พยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่');
            } else {
                showAlert('เข้าสู่ระบบไม่สำเร็จ: ' + msg);
            }
            return 'ERROR';
        }

        const activeUser = data?.user;
        if (!activeUser) {
            showAlert('เข้าสู่ระบบไม่สำเร็จ');
            return 'ERROR';
        }

        const synced = await syncEmailUserWithSupabase(activeUser, null, false);
        if (!synced) {
            await sb.auth.signOut().catch(() => {});
            showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว');
            return 'ERROR';
        }

        try {
            if (remember === false) {
                // session only — supabase client handles persist; best-effort
            }
        } catch (_) {}

        showAlert('เข้าสู่ระบบสำเร็จ กำลังไปแดชบอร์ด...', false);
        window.location.href = getRedirectUrl();
        return 'LOGGED_IN';
    } catch (err) {
        showAlert('เกิดข้อผิดพลาด: ' + (err?.message || 'โปรดลองใหม่'));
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

// ==========================================
// 6. ตรวจสอบ Session อัตโนมัติเมื่อเปิดหน้าเว็บ
// ==========================================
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
