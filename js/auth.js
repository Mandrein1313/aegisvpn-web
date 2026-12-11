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

async function syncFacebookUserWithSupabase(supaUser) {
    if (!supaUser) return null;

    const meta = supaUser.user_metadata || {};
    const email = (supaUser.email || (supaUser.id + '@facebook.securevpn.local')).toLowerCase();
    const fullName = meta.full_name || meta.name || email.split('@')[0] || 'Facebook User';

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
        provider: 'Facebook',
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

async function handleSocialLogin(provider = 'Facebook') {
    hideAlert();
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;

    if (!sb) {
        return showAlert('ไม่พบการเชื่อมต่อ Supabase กรุณารีเฟรชหน้าเว็บอีกครั้ง');
    }

    try {
        const redirectTo = window.location.origin + window.location.pathname.replace(/login\.html$/i, 'dashboard.html');
        const { data, error } = await sb.auth.signInWithOAuth({
            provider: 'facebook',
            options: {
                redirectTo,
                scopes: 'email,public_profile'
            }
        });

        if (error) {
            return showAlert('เข้าสู่ระบบด้วย Facebook ไม่สำเร็จ: ' + error.message);
        }

        if (data?.url) {
            window.location.href = data.url;
        }
    } catch (err) {
        showAlert('เกิดข้อผิดพลาดระหว่างเชื่อมต่อ Facebook: ' + (err?.message || 'โปรดลองใหม่อีกครั้ง'));
    }
}

(async function initFacebookAuthSession() {
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) return;

    try {
        const { data } = await sb.auth.getSession();
        if (data?.session?.user) {
            const synced = await syncFacebookUserWithSupabase(data.session.user);
            if (!synced) {
                await sb.auth.signOut().catch(() => {});
                showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ');
                return;
            }

            if (/login\.html$/i.test(window.location.pathname)) {
                showAlert('เข้าสู่ระบบด้วย Facebook สำเร็จ กำลังเข้าสู่แดชบอร์ด...', false);
                setTimeout(() => {
                    window.location.href = 'dashboard.html';
                }, 300);
            }
        }
    } catch (_) {}

    sb.auth.onAuthStateChange(async (event, session) => {
        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session?.user) {
            const synced = await syncFacebookUserWithSupabase(session.user);
            if (synced && /login\.html$/i.test(window.location.pathname)) {
                window.location.href = 'dashboard.html';
            }
        }
    });
})();
