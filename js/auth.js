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
    const email = (supaUser.email || '').trim().toLowerCase();

    try {
        // 1) ถ้าเคยมี log ของ user นี้แล้ว = ไม่แจกซ้ำ และไม่แตะยอดใน profiles
        const { data: userLog, error: userLogErr } = await sb
            .from('signup_bonus_logs')
            .select('id, bonus_amount')
            .eq('user_id', supaUser.id)
            .limit(1);

        if (userLogErr) {
            return { granted: false, amount: 0, reason: 'QUERY_ERROR', balance: dbBalance, ip, deviceId };
        }

        if (userLog && userLog.length > 0) {
            // สำคัญ: คืนยอดจาก DB ตรง ๆ ไม่เขียนทับ
            return {
                granted: false,
                amount: 0,
                reason: 'ALREADY_PROCESSED',
                balance: dbBalance,
                ip,
                deviceId
            };
        }

        // 2) ตรวจ IP / Device ซ้ำ (เคยได้รับโบนัส > 0 แล้ว)
        let query = sb
            .from('signup_bonus_logs')
            .select('id')
            .gt('bonus_amount', 0)
            .limit(1);

        if (ip && ip !== 'unknown') {
            query = query.or(`ip_address.eq.${ip},device_id.eq.${deviceId}`);
        } else {
            query = query.eq('device_id', deviceId);
        }

        const { data: duplicateLogs } = await query;
        const isDuplicate = Boolean(duplicateLogs && duplicateLogs.length > 0);
        const bonusToGive = isDuplicate ? 0 : FREE_SIGNUP_CREDIT;

        // บันทึก log เสมอ (แม้โบนัส 0) เพื่อไม่ให้ลองซ้ำทุกครั้งที่ login
        const { error: insertLogErr } = await sb.from('signup_bonus_logs').insert({
            user_id: supaUser.id,
            email,
            ip_address: ip,
            device_id: deviceId,
            bonus_amount: bonusToGive
        });

        // ถ้า insert ซ้ำ (unique user_id) = มีคนอื่น/รอบก่อนทำไปแล้ว → ใช้ยอด DB
        if (insertLogErr) {
            const latest = await getProfileBalanceFromDb(sb, supaUser.id, dbBalance);
            return {
                granted: false,
                amount: 0,
                reason: 'LOG_EXISTS',
                balance: latest,
                ip,
                deviceId
            };
        }

        // 3) แจกโบนัสเฉพาะกรณีที่ได้จริง — ใช้ increment บน DB เท่านั้น
        let updatedBalance = dbBalance;
        if (bonusToGive > 0) {
            const { data: afterUpdate, error: updErr } = await sb
                .from('profiles')
                .update({
                    balance: dbBalance + bonusToGive,
                    signup_ip: ip,
                    device_id: deviceId,
                    updated_at: new Date().toISOString()
                })
                .eq('id', supaUser.id)
                .select('balance')
                .maybeSingle();

            if (!updErr && afterUpdate && afterUpdate.balance != null) {
                updatedBalance = Number(afterUpdate.balance);
            } else {
                // fallback upsert เฉพาะตอนยังไม่มีแถว
                await sb.from('profiles').upsert({
                    id: supaUser.id,
                    email,
                    balance: dbBalance + bonusToGive,
                    signup_ip: ip,
                    device_id: deviceId,
                    updated_at: new Date().toISOString()
                }, { onConflict: 'id' });
                updatedBalance = dbBalance + bonusToGive;
            }
        } else {
            // ไม่ได้โบนัส แต่บันทึก ip/device ไว้ได้
            await sb.from('profiles').update({
                signup_ip: ip,
                device_id: deviceId,
                updated_at: new Date().toISOString()
            }).eq('id', supaUser.id);
        }

        return {
            granted: bonusToGive > 0,
            amount: bonusToGive,
            reason: bonusToGive > 0 ? 'GRANTED' : 'DUPLICATE_IP_OR_DEVICE',
            balance: updatedBalance,
            ip,
            deviceId
        };
    } catch (_) {
        return { granted: false, amount: 0, reason: 'ERROR', balance: dbBalance, ip, deviceId };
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
