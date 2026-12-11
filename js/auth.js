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

async function syncEmailUserWithSupabase(supaUser, customName = '', remember = true) {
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
        saveUserSession(userObj, remember);
    }

    return userObj;
}

// 1. สมัครสมาชิกด้วย ชื่อ + อีเมล + รหัสผ่าน แล้วส่งรหัสยืนยันไปที่อีเมล
async function registerAccountWithEmail(displayName, email, password) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) {
        showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณารีเฟรชหน้าเว็บอีกครั้ง');
        return 'ERROR';
    }

    try {
        const cleanName = displayName.trim();
        const cleanEmail = email.trim().toLowerCase();

        showAlert('กำลังสร้างบัญชีและส่งรหัสยืนยันไปที่อีเมล...', false);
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

        // ถ้าปิด Confirm email ใน Supabase ระบบจะเข้าสู่ระบบให้ทันที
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

        // ถ้าเปิด Confirm email ไว้ ให้ผู้ใช้กรอกรหัสตัวเลขที่ได้รับในอีเมล
        showAlert('สร้างบัญชีเรียบร้อย! กรุณากรอกรหัสตัวเลขที่ส่งไปยัง ' + cleanEmail, false);
        return 'VERIFY_REQUIRED';
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างสมัครสมาชิก: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
        return 'ERROR';
    }
}

// 2. ยืนยันรหัสตัวเลขที่ได้รับจากอีเมลหลังสมัครสมาชิก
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

// ส่งรหัสยืนยันการสมัครซ้ำ
async function resendSignupEmailCode(email) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) return;

    const { error } = await sb.auth.resend({
        type: 'signup',
        email: email.trim().toLowerCase()
    });

    if (error) {
        showAlert('ส่งรหัสซ้ำไม่สำเร็จ: ' + error.message);
    } else {
        showAlert('ส่งรหัสยืนยันใหม่ไปที่ ' + email + ' แล้ว', false);
    }
}

// 3. เข้าสู่ระบบด้วยอีเมลและรหัสผ่าน (สำหรับผู้ที่สมัครและยืนยันแล้ว)
async function loginAccountWithEmail(email, password, remember = true) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) {
        showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณารีเฟรชหน้าเว็บอีกครั้ง');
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
            if (/email not confirmed/i.test(error.message)) {
                await sb.auth.resend({ type: 'signup', email: cleanEmail }).catch(() => {});
                showAlert('บัญชีนี้ยังไม่ยืนยันอีเมล ระบบได้ส่งรหัสไปที่อีเมลของคุณแล้ว กรุณากรอกรหัสยืนยัน', false);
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

        showAlert('เข้าสู่ระบบสำเร็จ กำลังเข้าสู่แดชบอร์ด...', false);
        window.location.href = getRedirectUrl();
        return 'LOGGED_IN';
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างเข้าสู่ระบบ: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
        return 'ERROR';
    }
}

// ลืมรหัสผ่าน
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
