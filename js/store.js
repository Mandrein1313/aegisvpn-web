// Unified Auth & Database Store (Supports Supabase Auth + public.profiles DB + LocalStorage Fallback)
const SUPABASE_CONFIG = {
    url: 'https://inoiddbxkmzkzrjlzdhi.supabase.co',
    anonKey: 'sb_publishable_d1MfmyRlZWyoOKaWKgDUUg_uVup6STz'
};

const STORAGE_USER_KEY = 'svpn_current_user';
const STORAGE_USERS_DB = 'svpn_users_db';
const STORAGE_HISTORY_KEY = 'svpn_history';
const ADMIN_SESSION_KEY = 'svpn_admin_session';
const ADMIN_CRED_KEY = 'svpn_admin_credentials';

function isSupabaseConfigured() {
    return Boolean(SUPABASE_CONFIG.url && SUPABASE_CONFIG.anonKey && window.supabase);
}

function getSupabaseClient() {
    if (!isSupabaseConfigured()) return null;
    if (!window._svpnSupabaseClient) {
        window._svpnSupabaseClient = window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey, {
            auth: {
                persistSession: true,
                autoRefreshToken: true,
                detectSessionInUrl: true
            }
        });
    }
    return window._svpnSupabaseClient;
}

async function fetchSupabaseProfile(userId, email = '') {
    const sb = getSupabaseClient();
    if (!sb || !userId) return null;
    try {
        const { data, error } = await sb
            .from('profiles')
            .select('*')
            .eq('id', userId)
            .maybeSingle();

        if (error) {
            return null;
        }

        if (!data) {
            return {
                id: userId,
                uuid: userId,
                email: (email || (userId + '@facebook.securevpn.local')).toLowerCase(),
                fullName: email ? email.split('@')[0] : 'Facebook User',
                role: 'customer',
                balance: 0,
                plan: null,
                suspended: false
            };
        }

        return {
            ...data,
            uuid: data.id,
            balance: Number(data.balance ?? 0),
            fullName: data.full_name || (data.email ? data.email.split('@')[0] : 'Facebook User')
        };
    } catch (_) {
        return null;
    }
}

async function syncProfileToSupabase(profileData) {
    const sb = getSupabaseClient();
    if (!sb || !profileData || !profileData.id) return false;
    try {
        const payload = {
            id: profileData.id,
            email: profileData.email || null,
            balance: Number(profileData.balance ?? 0),
            plan: profileData.plan ?? null,
            suspended: Boolean(profileData.suspended),
            full_name: profileData.fullName || profileData.full_name || 'Facebook User',
            updated_at: new Date().toISOString()
        };

        if (profileData.signup_ip) payload.signup_ip = profileData.signup_ip;
        if (profileData.device_id) payload.device_id = profileData.device_id;

        const { error } = await sb
            .from('profiles')
            .upsert(payload, { onConflict: 'id' });

        return !error;
    } catch (_) {
        return false;
    }
}

function buildUserObjectFromSupabase(supaUser, existingProfile = null) {
    if (!supaUser) return null;
    const meta = supaUser.user_metadata || {};
    const email = (
        supaUser.email ||
        meta.email ||
        existingProfile?.email ||
        (supaUser.id + '@facebook.securevpn.local')
    ).toLowerCase();

    const fullName =
        existingProfile?.full_name ||
        existingProfile?.fullName ||
        meta.full_name ||
        meta.name ||
        email.split('@')[0] ||
        'Facebook User';

    return {
        ...(existingProfile || {}),
        id: supaUser.id,
        uuid: supaUser.id,
        email,
        fullName,
        avatar: meta.avatar_url || meta.picture || existingProfile?.avatar || '',
        provider: 'Facebook',
        role: existingProfile?.role || 'customer',
        balance: Number(existingProfile?.balance ?? 0),
        plan: existingProfile?.plan ?? null,
        suspended: Boolean(existingProfile?.suspended),
        lastLogin: new Date().toISOString()
    };
}

function generateUUID() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

function getUsersDB() {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_USERS_DB) || '[]');
    } catch (_) {
        return [];
    }
}

function saveUsersDB(users) {
    localStorage.setItem(STORAGE_USERS_DB, JSON.stringify(users));
}

function getCurrentUser() {
    try {
        const raw = localStorage.getItem(STORAGE_USER_KEY) || sessionStorage.getItem(STORAGE_USER_KEY);
        if (!raw) return null;
        const sessionUser = JSON.parse(raw);
        if (!sessionUser || (!sessionUser.email && !sessionUser.id)) return null;

        const db = getUsersDB();
        const latest = db.find(u =>
            (sessionUser.id && u.id === sessionUser.id) ||
            (sessionUser.email && u.email === sessionUser.email)
        );

        if (latest) {
            if (latest.suspended) {
                localStorage.removeItem(STORAGE_USER_KEY);
                sessionStorage.removeItem(STORAGE_USER_KEY);
                return null;
            }
            const merged = { ...sessionUser, ...latest };
            delete merged.passwordHash;
            delete merged.password;
            return merged;
        }
        return sessionUser;
    } catch (_) {
        return null;
    }
}

function saveUserSession(user, remember = true) {
    if (!user) return;
    const safeSession = { ...user };
    delete safeSession.passwordHash;
    delete safeSession.password;

    const data = JSON.stringify(safeSession);
    if (remember || localStorage.getItem(STORAGE_USER_KEY)) {
        localStorage.setItem(STORAGE_USER_KEY, data);
    }
    if (!remember || sessionStorage.getItem(STORAGE_USER_KEY)) {
        sessionStorage.setItem(STORAGE_USER_KEY, data);
    }

    const db = getUsersDB();
    const idx = db.findIndex(u =>
        (user.id && u.id === user.id) ||
        (user.email && u.email === user.email)
    );
    if (idx !== -1) {
        db[idx] = { ...db[idx], ...safeSession };
        saveUsersDB(db);
    } else if (user.email || user.id) {
        db.push({ ...safeSession });
        saveUsersDB(db);
    }
}

async function logoutUser() {
    const sb = getSupabaseClient();
    if (sb) {
        try {
            await sb.auth.signOut();
        } catch (_) {}
    }
    localStorage.removeItem(STORAGE_USER_KEY);
    sessionStorage.removeItem(STORAGE_USER_KEY);
    window.location.href = 'login.html';
}

function requireAuth() {
    const user = getCurrentUser();
    if (user) {
        return user;
    }

    const sb = getSupabaseClient();
    const hasOAuthHash =
        window.location.hash.includes('access_token') ||
        window.location.hash.includes('refresh_token') ||
        window.location.search.includes('code=');

    if (sb && hasOAuthHash) {
        sb.auth.getSession().then(async ({ data }) => {
            if (data?.session?.user) {
                const profile = await fetchSupabaseProfile(data.session.user.id, data.session.user.email || '');
                const userObj = buildUserObjectFromSupabase(data.session.user, profile);
                if (userObj && !userObj.suspended) {
                    saveUserSession(userObj, true);
                    window.location.reload();
                    return;
                }
            }
            window.location.href = 'login.html';
        }).catch(() => {
            window.location.href = 'login.html';
        });
        return null;
    }

    window.location.href = 'login.html';
    return null;
}

(function syncGlobalSupabaseSession() {
    const sb = getSupabaseClient();
    if (!sb) return;

    sb.auth.getSession().then(async ({ data }) => {
        const supaUser = data?.session?.user;
        if (!supaUser) return;
        const current = getCurrentUser();
        const dbProfile = await fetchSupabaseProfile(supaUser.id, supaUser.email || '');
        const baseProfile = dbProfile || current;
        const userObj = buildUserObjectFromSupabase(supaUser, baseProfile);
        if (userObj && !userObj.suspended) {
            saveUserSession(userObj, true);
        }
    }).catch(() => {});

    sb.auth.onAuthStateChange(async (event, session) => {
        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') && session?.user) {
            const current = getCurrentUser();
            const dbProfile = await fetchSupabaseProfile(session.user.id, session.user.email || '');
            const baseProfile = dbProfile || current;
            const userObj = buildUserObjectFromSupabase(session.user, baseProfile);
            if (userObj && !userObj.suspended) {
                saveUserSession(userObj, true);
            }
        } else if (event === 'SIGNED_OUT') {
            localStorage.removeItem(STORAGE_USER_KEY);
            sessionStorage.removeItem(STORAGE_USER_KEY);
        }
    });
})();

function addHistoryItem(title, amount, userEmail = null) {
    const u = userEmail || (getCurrentUser() ? getCurrentUser().email : 'guest');
    const list = JSON.parse(localStorage.getItem(STORAGE_HISTORY_KEY) || '[]');
    list.unshift({
        id: 'TX-' + Math.floor(100000 + Math.random() * 900000),
        userEmail: u,
        title,
        amount,
        date: new Date().toLocaleString('th-TH')
    });
    localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(list));
}

const STORAGE_PROMO_CODES_KEY = 'svpn_promo_codes';

function getPromoCodesDB() {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_PROMO_CODES_KEY) || '[]');
    } catch (_) {
        return [];
    }
}

function savePromoCodesDB(codes) {
    localStorage.setItem(STORAGE_PROMO_CODES_KEY, JSON.stringify(codes));
}

function mapSupabasePromoRow(row) {
    return {
        code: String(row.code || '').toUpperCase(),
        amount: Number(row.amount || 0),
        maxUses: Number(row.max_uses || 1),
        targetEmail: row.target_email || null,
        note: row.note || '',
        usedBy: Array.isArray(row.used_by) ? row.used_by : [],
        disabled: Boolean(row.disabled),
        expiresAt: row.expires_at || null,
        createdAt: row.created_at ? new Date(row.created_at).toLocaleString('th-TH') : ''
    };
}

async function fetchPromoCodesFromSupabase() {
    const sb = getSupabaseClient();
    if (!sb) return getPromoCodesDB();
    try {
        const { data, error } = await sb
            .from('promo_codes')
            .select('*')
            .order('created_at', { ascending: false });
        if (!error && Array.isArray(data)) {
            const mapped = data.map(mapSupabasePromoRow);
            savePromoCodesDB(mapped);
            return mapped;
        }
    } catch (_) {}
    return getPromoCodesDB();
}

async function upsertPromoCodeToSupabase(promo) {
    const sb = getSupabaseClient();
    if (!sb || !promo || !promo.code) return false;
    try {
        const payload = {
            code: String(promo.code).toUpperCase(),
            amount: Number(promo.amount || 0),
            max_uses: Number(promo.maxUses || 1),
            target_email: promo.targetEmail || null,
            note: promo.note || '',
            used_by: Array.isArray(promo.usedBy) ? promo.usedBy : [],
            disabled: Boolean(promo.disabled),
            expires_at: promo.expiresAt || null
        };
        const { error } = await sb.from('promo_codes').upsert(payload, { onConflict: 'code' });
        return !error;
    } catch (_) {
        return false;
    }
}

async function deletePromoCodeFromSupabase(code) {
    const sb = getSupabaseClient();
    if (!sb || !code) return false;
    try {
        const { error } = await sb.from('promo_codes').delete().eq('code', String(code).toUpperCase());
        return !error;
    } catch (_) {
        return false;
    }
}

/**
 * ซื้อแพ็กเกจ: หักเครดิต + อัปเดต plan ลง Supabase จริง
 * ใช้ RPC purchase_package ถ้ามี ไม่งั้น fallback อัปเดต profiles โดยตรง
 */
async function purchasePackage(planName, price, carrier = '') {
    const activeUser = getCurrentUser();
    if (!activeUser || (!activeUser.id && !activeUser.email)) {
        return { ok: false, message: 'กรุณาเข้าสู่ระบบก่อนสั่งซื้อแพ็กเกจ' };
    }

    const cost = Number(price);
    if (!Number.isFinite(cost) || cost <= 0) {
        return { ok: false, message: 'ราคาแพ็กเกจไม่ถูกต้อง' };
    }

    const sb = getSupabaseClient();

    // --- ทางหลัก: RPC atomic ---
    if (sb && activeUser.id) {
        try {
            const { data, error } = await sb.rpc('purchase_package', {
                p_price: cost,
                p_plan_name: planName,
                p_carrier: carrier || null
            });

            if (!error && data) {
                if (!data.ok) {
                    return {
                        ok: false,
                        message: data.message || 'ไม่สามารถซื้อแพ็กเกจได้',
                        balance: data.balance != null ? Number(data.balance) : undefined
                    };
                }

                const newBal = Number(data.new_balance);
                const newPlan = data.plan || planName;

                activeUser.balance = newBal;
                activeUser.plan = newPlan;
                activeUser.carrierPromo = carrier || activeUser.carrierPromo || '';
                saveUserSession(activeUser);
                addHistoryItem('ซื้อแพ็กเกจ ' + planName + (carrier ? ' [' + carrier + ']' : ''), -cost, activeUser.email);

                return {
                    ok: true,
                    newBalance: newBal,
                    plan: newPlan,
                    source: 'rpc'
                };
            }
        } catch (_) {
            // ตกไป fallback ด้านล่าง
        }
    }

    // --- fallback: อ่านยอดจาก DB แล้วอัปเดต ---
    let currentBal = Number(activeUser.balance || 0);
    if (sb && activeUser.id) {
        try {
            const { data: row } = await sb
                .from('profiles')
                .select('balance, plan')
                .eq('id', activeUser.id)
                .maybeSingle();
            if (row && row.balance != null) {
                currentBal = Number(row.balance);
            }
        } catch (_) {}
    }

    if (currentBal < cost) {
        return { ok: false, message: 'ยอดเงินไม่เพียงพอ กรุณาเติมเงินก่อนทำรายการ', balance: currentBal };
    }

    const newBal = currentBal - cost;
    let newPlan = planName;
    if (carrier) {
        newPlan = planName + ' (' + String(carrier).split(' — ')[0] + ')';
    }

    if (sb && activeUser.id) {
        try {
            const { data: updated, error } = await sb
                .from('profiles')
                .update({
                    balance: newBal,
                    plan: newPlan,
                    updated_at: new Date().toISOString()
                })
                .eq('id', activeUser.id)
                .select('balance, plan')
                .maybeSingle();

            if (error) {
                return { ok: false, message: 'บันทึกยอดลงฐานข้อมูลไม่สำเร็จ: ' + (error.message || '') };
            }

            if (updated && updated.balance != null) {
                activeUser.balance = Number(updated.balance);
                activeUser.plan = updated.plan || newPlan;
            } else {
                activeUser.balance = newBal;
                activeUser.plan = newPlan;
            }
        } catch (e) {
            return { ok: false, message: 'เกิดข้อผิดพลาดขณะบันทึก: ' + (e?.message || '') };
        }
    } else {
        activeUser.balance = newBal;
        activeUser.plan = newPlan;
    }

    activeUser.carrierPromo = carrier || activeUser.carrierPromo || '';
    saveUserSession(activeUser);
    addHistoryItem('ซื้อแพ็กเกจ ' + planName + (carrier ? ' [' + carrier + ']' : ''), -cost, activeUser.email);

    return {
        ok: true,
        newBalance: Number(activeUser.balance),
        plan: activeUser.plan,
        source: sb ? 'direct' : 'local'
    };
}

async function redeemPromoCodeUnified(rawCodeInput, currentUserObj = null) {
    const rawCode = String(rawCodeInput || '').trim().toUpperCase();
    if (!rawCode) {
        return { ok: false, message: 'กรุณากรอกโค้ดโปรโมชั่นก่อนกดยืนยัน' };
    }

    const activeUser = currentUserObj || getCurrentUser();
    if (!activeUser || !activeUser.email) {
        return { ok: false, message: 'กรุณาเข้าสู่ระบบก่อนใช้งานโค้ดโปรโมชั่น' };
    }
    const userEmail = String(activeUser.email).trim().toLowerCase();

    const sb = getSupabaseClient();
    if (sb) {
        try {
            const { data, error } = await sb.rpc('redeem_promo_code', {
                p_code: rawCode,
                p_email: userEmail
            });
            if (!error && data) {
                if (!data.ok) {
                    return { ok: false, message: data.message || 'ไม่สามารถใช้โค้ดนี้ได้' };
                }
                const creditAmt = Number(data.amount) || 0;
                const updatedBalance = (data.new_balance !== null && data.new_balance !== undefined)
                    ? Number(data.new_balance)
                    : ((Number(activeUser.balance) || 0) + creditAmt);

                activeUser.balance = updatedBalance;
                saveUserSession(activeUser);
                await syncProfileToSupabase(activeUser);
                addHistoryItem('ใช้โค้ดโปรโมชั่น ' + rawCode + (data.note ? ' (' + data.note + ')' : ''), creditAmt, userEmail);
                await fetchPromoCodesFromSupabase();
                return {
                    ok: true,
                    code: rawCode,
                    amount: creditAmt,
                    newBalance: updatedBalance,
                    source: 'supabase'
                };
            }
        } catch (_) {}
    }

    const codes = getPromoCodesDB();
    const idx = codes.findIndex(c => String(c.code || '').toUpperCase() === rawCode);
    if (idx === -1) {
        return { ok: false, message: 'ไม่พบโค้ด "' + rawCode + '" ในระบบ หรือโค้ดไม่ถูกต้อง' };
    }
    const promo = codes[idx];
    if (promo.disabled) {
        return { ok: false, message: 'โค้ดนี้ถูกปิดการใช้งานโดยผู้ดูแลระบบแล้ว' };
    }
    if (promo.expiresAt && new Date(promo.expiresAt) < new Date()) {
        return { ok: false, message: 'โค้ด "' + rawCode + '" หมดอายุแล้ว' };
    }
    const usedBy = Array.isArray(promo.usedBy) ? promo.usedBy : [];
    const maxUses = Number(promo.maxUses) || 1;
    if (usedBy.length >= maxUses) {
        return { ok: false, message: 'โค้ด "' + rawCode + '" ถูกใช้ครบจำนวนสิทธิ์แล้ว' };
    }
    if (usedBy.some(e => String(e).toLowerCase() === userEmail)) {
        return { ok: false, message: 'บัญชีของคุณเคยใช้โค้ด "' + rawCode + '" ไปแล้ว' };
    }
    if (promo.targetEmail && String(promo.targetEmail).trim().toLowerCase() !== userEmail) {
        return { ok: false, message: 'โค้ดนี้สงวนสิทธิ์เฉพาะลูกค้าที่แอดมินระบุไว้เท่านั้น' };
    }

    const creditAmt = Number(promo.amount) || 0;
    if (creditAmt <= 0) {
        return { ok: false, message: 'มูลค่าเครดิตของโค้ดไม่ถูกต้อง' };
    }

    usedBy.push(userEmail);
    promo.usedBy = usedBy;
    codes[idx] = promo;
    savePromoCodesDB(codes);
    if (sb) {
        upsertPromoCodeToSupabase(promo);
    }

    activeUser.balance = (Number(activeUser.balance) || 0) + creditAmt;
    saveUserSession(activeUser);
    await syncProfileToSupabase(activeUser);
    addHistoryItem('ใช้โค้ดโปรโมชั่น ' + rawCode + (promo.note ? ' (' + promo.note + ')' : ''), creditAmt, userEmail);

    return {
        ok: true,
        code: rawCode,
        amount: creditAmt,
        newBalance: activeUser.balance,
        source: 'local'
    };
}
