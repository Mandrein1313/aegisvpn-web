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

async function syncEmailUserWithSupabase(supaUser, customName = '') {
    if (!supaUser) return null;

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
        balance: Number(profile?.balance ?? 0),
        plan: profile?.plan ?? null,
        suspended: Boolean(profile?.suspended),
        lastLogin: new Date().toISOString()
    };

    if (userObj.suspended) {
        return null;
    }

    if (typeof syncProfileToSupabase === 'function') {
        try {
            await syncProfileToSupabase(userObj);
        } catch (_) {}
    }

    if (typeof saveUserSession === 'function') {
        saveUserSession(userObj, true);
    }

    return userObj;
}

async function requestEmailOtp(email, displayName) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;

    if (!sb) {
        showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณารีเฟรชหน้าเว็บอีกครั้ง');
        return false;
    }

    try {
        const cleanEmail = email.trim().toLowerCase();
        const cleanName = displayName.trim();

        showAlert('กำลังส่งรหัสยืนยันไปที่อีเมล...', false);
        const { error } = await sb.auth.signInWithOtp({
            email: cleanEmail,
            options: {
                shouldCreateUser: true,
                data: {
                    full_name: cleanName,
                    name: cleanName
                }
            }
        });

        if (error) {
            showAlert('ส่งรหัสไม่สำเร็จ: ' + error.message);
            return false;
        }

        showAlert('ส่งรหัสตัวเลขไปที่ ' + cleanEmail + ' แล้ว กรุณาเปิดอีเมลแล้วนำรหัสมากรอกด้านล่าง', false);
        return true;
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างส่งรหัส: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
        return false;
    }
}

async function verifyEmailOtp(email, token, displayName) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;

    if (!sb) {
        return showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณารีเฟรชหน้าเว็บอีกครั้ง');
    }

    try {
        const cleanEmail = email.trim().toLowerCase();
        const cleanToken = token.trim();
        const cleanName = displayName.trim();

        showAlert('กำลังตรวจสอบรหัสยืนยัน...', false);

        // ลองยืนยันแบบ email (Magic Link / OTP) ก่อน หากไม่ผ่านลองแบบ signup
        let res = await sb.auth.verifyOtp({
            email: cleanEmail,
            token: cleanToken,
            type: 'email'
        });

        if (res.error) {
            res = await sb.auth.verifyOtp({
                email: cleanEmail,
                token: cleanToken,
                type: 'signup'
            });
        }

        if (res.error) {
            return showAlert('รหัสยืนยันไม่ถูกต้องหรือหมดอายุแล้ว: ' + res.error.message);
        }

        if (cleanName) {
            await sb.auth.updateUser({
                data: { full_name: cleanName, name: cleanName }
            }).catch(() => {});
        }

        const synced = await syncEmailUserWithSupabase(res.data?.user, cleanName);
        if (!synced) {
            await sb.auth.signOut().catch(() => {});
            return showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ');
        }

        showAlert('ยืนยันสำเร็จ กำลังเข้าสู่แดชบอร์ด...', false);
        window.location.href = getRedirectUrl();
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างตรวจสอบรหัส: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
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
                showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ');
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
