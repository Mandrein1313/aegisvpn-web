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

async function syncEmailUserWithSupabase(supaUser) {
    if (!supaUser) return null;

    const meta = supaUser.user_metadata || {};
    const email = (supaUser.email || '').trim().toLowerCase();
    if (!email) return null;

    const fullName = meta.full_name || meta.name || email.split('@')[0] || 'User';

    let profile = null;
    if (typeof fetchSupabaseProfile === 'function') {
        try {
            profile = await fetchSupabaseProfile(supaUser.id, email);
        } catch (_) {}
    }

    const userObj = {
        ...(profile || {}),
        id: supaUser.id,
        uuid: supaUser.id,
        email,
        fullName: profile?.full_name || profile?.fullName || fullName,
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

async function loginWithEmail(email, password) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;

    if (!sb) {
        return showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณารีเฟรชหน้าเว็บอีกครั้ง');
    }

    try {
        showAlert('กำลังเข้าสู่ระบบด้วยอีเมล...', false);
        const { data, error } = await sb.auth.signInWithPassword({
            email: email.trim().toLowerCase(),
            password
        });

        if (error) {
            return showAlert('เข้าสู่ระบบไม่สำเร็จ: ' + error.message);
        }

        const synced = await syncEmailUserWithSupabase(data?.user);
        if (!synced) {
            await sb.auth.signOut().catch(() => {});
            return showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ');
        }

        showAlert('เข้าสู่ระบบสำเร็จ กำลังเข้าสู่แดชบอร์ด...', false);
        window.location.href = getRedirectUrl();
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างเข้าสู่ระบบ: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
    }
}

async function signUpWithEmail(email, password) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;

    if (!sb) {
        return showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณารีเฟรชหน้าเว็บอีกครั้ง');
    }

    try {
        const cleanEmail = email.trim().toLowerCase();
        const redirectTo = getRedirectUrl();

        showAlert('กำลังสมัครสมาชิกด้วยอีเมล...', false);
        const { data, error } = await sb.auth.signUp({
            email: cleanEmail,
            password,
            options: {
                emailRedirectTo: redirectTo
            }
        });

        if (error) {
            return showAlert('สมัครสมาชิกไม่สำเร็จ: ' + error.message);
        }

        if (data?.session?.user) {
            const synced = await syncEmailUserWithSupabase(data.session.user);
            if (!synced) {
                await sb.auth.signOut().catch(() => {});
                return showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ');
            }
            showAlert('สมัครสมาชิกและเข้าสู่ระบบสำเร็จ กำลังเข้าสู่แดชบอร์ด...', false);
            window.location.href = redirectTo;
            return;
        }

        showAlert('สมัครสมาชิกสำเร็จแล้ว กรุณาตรวจสอบกล่องจดหมายเพื่อยืนยันอีเมล', false);
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างสมัครสมาชิก: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
    }
}

async function sendMagicLink(email) {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;

    if (!sb) {
        return showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณารีเฟรชหน้าเว็บอีกครั้ง');
    }

    try {
        const cleanEmail = email.trim().toLowerCase();
        const redirectTo = getRedirectUrl();

        showAlert('กำลังส่งลิงก์เข้าสู่ระบบไปยังอีเมล...', false);
        const { error } = await sb.auth.signInWithOtp({
            email: cleanEmail,
            options: {
                emailRedirectTo: redirectTo
            }
        });

        if (error) {
            return showAlert('ส่งลิงก์เข้าสู่ระบบไม่สำเร็จ: ' + error.message);
        }

        showAlert('ส่งลิงก์เข้าสู่ระบบไปที่ ' + cleanEmail + ' แล้ว กรุณาเปิดอีเมลเพื่อกดเข้าสู่ระบบ', false);
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างส่งลิงก์: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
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

    sb.auth.onAuthStateChange(async (event, session) => {
        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user) {
            const synced = await syncEmailUserWithSupabase(session.user);
            if (synced && /login\.html$/i.test(window.location.pathname)) {
                window.location.href = getRedirectUrl();
            }
        }
    });
})();
