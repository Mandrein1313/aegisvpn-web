// Unified Auth & Database Store (Supports Supabase Auth + public.profiles DB + LocalStorage Offline Fallback)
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
        window._svpnSupabaseClient = window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey);
    }
    return window._svpnSupabaseClient;
}

async function fetchSupabaseProfile(userId, email = '') {
    const sb = getSupabaseClient();
    if (!sb || !userId) return null;
    const { data, error } = await sb
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();
    if (error || !data) {
        return {
            id: userId,
            uuid: userId,
            email: email.toLowerCase(),
            fullName: email.split('@')[0],
            role: 'customer',
            balance: 0,
            plan: null,
            suspended: false
        };
    }
    return {
        ...data,
        uuid: data.id,
        fullName: data.full_name || data.email.split('@')[0]
    };
}

async function syncProfileToSupabase(profileData) {
    const sb = getSupabaseClient();
    if (!sb || !profileData || !profileData.id) return;
    await sb
        .from('profiles')
        .update({
            balance: profileData.balance,
            plan: profileData.plan,
            suspended: Boolean(profileData.suspended),
            full_name: profileData.fullName || profileData.full_name,
            updated_at: new Date().toISOString()
        })
        .eq('id', profileData.id)
        .catch(() => {});
}

// SHA-256 Password Hashing with Salt (Web Crypto API)
async function hashPassword(password, salt = 'svpn_salt_2026') {
    const encoder = new TextEncoder();
    const data = encoder.encode(salt + ':' + password);
    if (window.crypto && window.crypto.subtle) {
        const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    let h = 0;
    const str = salt + ':' + password;
    for (let i = 0; i < str.length; i++) {
        h = ((h << 5) - h) + str.charCodeAt(i);
        h |= 0;
    }
    return 'fb_' + Math.abs(h).toString(16);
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
    return JSON.parse(localStorage.getItem(STORAGE_USERS_DB) || '[]');
}

function saveUsersDB(users) {
    localStorage.setItem(STORAGE_USERS_DB, JSON.stringify(users));
}

function getCurrentUser() {
    const raw = localStorage.getItem(STORAGE_USER_KEY) || sessionStorage.getItem(STORAGE_USER_KEY);
    if (!raw) return null;
    const sessionUser = JSON.parse(raw);
    const db = getUsersDB();
    const latest = db.find(u => u.email === sessionUser.email);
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
}

function saveUserSession(user, remember = true) {
    const safeSession = { ...user };
    delete safeSession.passwordHash;
    delete safeSession.password;

    const data = JSON.stringify(safeSession);
    if (localStorage.getItem(STORAGE_USER_KEY) || remember) {
        localStorage.setItem(STORAGE_USER_KEY, data);
    }
    if (sessionStorage.getItem(STORAGE_USER_KEY) || !remember) {
        sessionStorage.setItem(STORAGE_USER_KEY, data);
    }

    const db = getUsersDB();
    const idx = db.findIndex(u => u.email === user.email);
    if (idx !== -1) {
        db[idx] = { ...db[idx], ...user };
        saveUsersDB(db);
    } else if (user.email) {
        db.push({ ...user });
        saveUsersDB(db);
    }

    if (user.id) {
        syncProfileToSupabase(user);
    }
}

async function logoutUser() {
    const sb = getSupabaseClient();
    if (sb) {
        await sb.auth.signOut().catch(() => {});
    }
    localStorage.removeItem(STORAGE_USER_KEY);
    sessionStorage.removeItem(STORAGE_USER_KEY);
    window.location.href = 'login.html';
}

function requireAuth() {
    const user = getCurrentUser();
    if (!user) {
        window.location.href = 'login.html';
        return null;
    }
    return user;
}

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

    // 1) Try Supabase RPC first when configured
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
        } catch (_) {
            // Fall through to LocalStorage fallback if RPC is not deployed yet
        }
    }

    // 2) LocalStorage fallback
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
    addHistoryItem('ใช้โค้ดโปรโมชั่น ' + rawCode + (promo.note ? ' (' + promo.note + ')' : ''), creditAmt, userEmail);

    return {
        ok: true,
        code: rawCode,
        amount: creditAmt,
        newBalance: activeUser.balance,
        source: 'local'
    };
}
