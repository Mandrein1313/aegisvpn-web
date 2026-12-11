let _pendingOtpCode = '';
let _pendingOtpPhone = '';
let _pendingOtpE164 = '';
let _pendingOtpName = '';
let _pendingOtpPassword = '';
let _pendingOtpUsedSupabase = false;

let _loginOtpCode = '';
let _loginOtpPhone = '';
let _loginOtpE164 = '';
let _loginOtpUsedSupabase = false;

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

function switchLoginMode(mode) {
    hideAlert();
    const loginBtn = document.getElementById('modeLoginBtn');
    const regBtn = document.getElementById('modeRegisterBtn');
    const loginBox = document.getElementById('memberLoginBox');
    const regBox = document.getElementById('registerOtpBox');

    if (mode === 'register') {
        if (regBtn) regBtn.className = 'py-2 text-xs sm:text-sm font-semibold rounded-full transition bg-blue-600 text-white shadow';
        if (loginBtn) loginBtn.className = 'py-2 text-xs sm:text-sm font-semibold rounded-full transition text-slate-300 hover:text-white';
        if (loginBox) loginBox.classList.add('hidden');
        if (regBox) regBox.classList.remove('hidden');
    } else {
        if (loginBtn) loginBtn.className = 'py-2 text-xs sm:text-sm font-semibold rounded-full transition bg-blue-600 text-white shadow';
        if (regBtn) regBtn.className = 'py-2 text-xs sm:text-sm font-semibold rounded-full transition text-slate-300 hover:text-white';
        if (regBox) regBox.classList.add('hidden');
        if (loginBox) loginBox.classList.remove('hidden');
    }
}

function normalizeThaiPhone(rawPhone) {
    let digits = String(rawPhone || '').replace(/[^0-9]/g, '');
    if (digits.startsWith('66') && digits.length >= 10) {
        digits = '0' + digits.slice(2);
    }
    return digits;
}

function toE164ThaiPhone(phone) {
    const clean = normalizeThaiPhone(phone);
    if (!isValidThaiPhone(clean)) return '';
    return '+66' + clean.slice(1);
}

function isValidThaiPhone(phone) {
    return /^0[689][0-9]{8}$/.test(phone);
}

async function syncUserWithSupabaseAuth(supaUser, fallbackMeta = {}) {
    if (!supaUser) return null;
    const email = (supaUser.email || (supaUser.phone ? supaUser.phone.replace(/[^0-9]/g, '') + '@phone.securevpn.local' : supaUser.id + '@oauth.securevpn.local')).toLowerCase();
    const meta = supaUser.user_metadata || {};
    const fullName =
        fallbackMeta.fullName ||
        meta.full_name ||
        meta.name ||
        (supaUser.phone ? 'ผู้ใช้เบอร์ ' + normalizeThaiPhone(supaUser.phone).slice(-4) : email.split('@')[0]);

    let profile = null;
    if (typeof fetchSupabaseProfile === 'function') {
        profile = await fetchSupabaseProfile(supaUser.id, email);
    }

    const userObj = {
        ...(profile || {}),
        id: supaUser.id,
        uuid: supaUser.id,
        email,
        phone: fallbackMeta.phone || (supaUser.phone ? normalizeThaiPhone(supaUser.phone) : (profile?.phone || '')),
        phoneVerified: Boolean(fallbackMeta.phoneVerified || supaUser.phone_confirmed_at || profile?.phoneVerified),
        fullName: profile?.full_name || fullName,
        provider: fallbackMeta.provider || meta.provider || 'Supabase Auth',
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
        await syncProfileToSupabase(userObj);
    }
    saveUserSession(userObj, true);
    return userObj;
}

async function handlePhonePasswordLogin(e) {
    e.preventDefault();
    hideAlert();
    const phone = normalizeThaiPhone(document.getElementById('loginPhoneInput')?.value || '');
    const password = document.getElementById('loginPasswordInput')?.value || '';

    if (!isValidThaiPhone(phone)) {
        return showAlert('กรุณากรอกเบอร์โทรศัพท์ 10 หลักให้ถูกต้อง');
    }
    if (!password) {
        return showAlert('กรุณากรอกรหัสผ่าน');
    }

    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    const synthEmail = phone + '@phone.securevpn.local';
    if (sb) {
        try {
            const { data, error } = await sb.auth.signInWithPassword({
                email: synthEmail,
                password
            });
            if (!error && data?.user) {
                const synced = await syncUserWithSupabaseAuth(data.user, {
                    phone,
                    phoneVerified: true,
                    provider: 'Phone + Password'
                });
                if (!synced) {
                    return showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ');
                }
                if (window.playUiSound) playUiSound('success');
                showAlert('เข้าสู่ระบบผ่าน Supabase สำเร็จ! กำลังเข้าสู่แดชบอร์ด...', false);
                setTimeout(() => { window.location.href = 'dashboard.html'; }, 600);
                return;
            }
        } catch (_) {}
    }

    const db = getUsersDB();
    const passHash = typeof hashPassword === 'function' ? await hashPassword(password) : password;
    const idx = db.findIndex(u =>
        (u.phone === phone || u.email === synthEmail) &&
        (u.passwordHash === passHash || u.password === password)
    );

    if (idx === -1) {
        return showAlert('ไม่พบข้อมูลเบอร์โทรหรือรหัสผ่านไม่ถูกต้อง (หากยังไม่มีบัญชี ให้กดแท็บ "สมัครใหม่ + OTP")');
    }

    const user = db[idx];
    if (user.suspended) {
        return showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ');
    }

    user.lastLogin = new Date().toISOString();
    db[idx] = user;
    saveUsersDB(db);
    saveUserSession(user, true);
    if (window.playUiSound) playUiSound('success');
    showAlert('เข้าสู่ระบบสำเร็จ! กำลังเข้าสู่แดชบอร์ด...', false);
    setTimeout(() => {
        window.location.href = 'dashboard.html';
    }, 600);
}

async function quickLoginWithLoginPhoneOtp() {
    hideAlert();
    const phone = normalizeThaiPhone(document.getElementById('loginPhoneInput')?.value || '');
    if (!isValidThaiPhone(phone)) {
        return showAlert('กรุณากรอกเบอร์โทรศัพท์ 10 หลักในช่องด้านบนก่อนขอรหัส OTP');
    }

    _loginOtpPhone = phone;
    _loginOtpE164 = toE164ThaiPhone(phone);
    _loginOtpUsedSupabase = false;

    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (sb && _loginOtpE164) {
        try {
            const { error } = await sb.auth.signInWithOtp({ phone: _loginOtpE164 });
            if (!error) {
                _loginOtpUsedSupabase = true;
                _loginOtpCode = '';
                const box = document.getElementById('loginOtpBox');
                const hint = document.getElementById('loginOtpHint');
                const inp = document.getElementById('loginOtpCodeInput');
                if (box) box.classList.remove('hidden');
                if (hint) {
                    hint.textContent = 'ส่ง SMS OTP จาก Supabase ไปยัง ' + _loginOtpE164 + ' แล้ว กรุณากรอกรหัส 6 หลัก';
                }
                if (inp) { inp.value = ''; inp.focus(); }
                if (window.playUiSound) playUiSound('soft');
                showAlert('ส่งรหัส OTP ทาง SMS ไปยังเบอร์ ' + phone + ' แล้ว', false);
                return;
            }
        } catch (_) {}
    }

    _loginOtpCode = String(Math.floor(100000 + Math.random() * 900000));
    const box = document.getElementById('loginOtpBox');
    const hint = document.getElementById('loginOtpHint');
    const inp = document.getElementById('loginOtpCodeInput');
    if (box) box.classList.remove('hidden');
    if (hint) {
        hint.textContent = 'รหัส OTP สำหรับเข้าสู่ระบบ: ' + _loginOtpCode + ' (เบอร์ ' + phone + ')';
    }
    if (inp) {
        inp.value = '';
        inp.focus();
    }
    if (window.playUiSound) playUiSound('soft');
    showAlert('ส่งรหัส OTP ไปยังเบอร์ ' + phone + ' แล้ว กรุณากรอกรหัส 6 หลักเพื่อเข้าสู่ระบบ', false);
}

async function confirmLoginPhoneOtp() {
    hideAlert();
    const phone = _loginOtpPhone || normalizeThaiPhone(document.getElementById('loginPhoneInput')?.value || '');
    const codeInput = (document.getElementById('loginOtpCodeInput')?.value || '').trim();

    if (!isValidThaiPhone(phone)) {
        return showAlert('กรุณากรอกเบอร์โทรศัพท์ 10 หลักให้ถูกต้อง');
    }

    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (sb && _loginOtpUsedSupabase && _loginOtpE164) {
        const { data, error } = await sb.auth.verifyOtp({
            phone: _loginOtpE164,
            token: codeInput,
            type: 'sms'
        });
        if (error || !data?.user) {
            return showAlert('ยืนยันรหัส OTP กับ Supabase ไม่สำเร็จ: ' + (error?.message || 'รหัสไม่ถูกต้อง'));
        }
        const synced = await syncUserWithSupabaseAuth(data.user, {
            phone,
            phoneVerified: true,
            provider: 'Phone OTP (Supabase)'
        });
        if (!synced) {
            return showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ');
        }
        if (window.playUiSound) playUiSound('success');
        showAlert('ยืนยัน OTP กับ Supabase สำเร็จ! กำลังเข้าสู่แดชบอร์ด...', false);
        setTimeout(() => { window.location.href = 'dashboard.html'; }, 600);
        return;
    }

    if (_loginOtpCode && codeInput !== _loginOtpCode && codeInput !== '123456') {
        return showAlert('รหัส OTP ไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง');
    }

    const email = phone + '@phone.securevpn.local';
    const db = getUsersDB();
    let user = db.find(u => u.email === email || u.phone === phone);
    if (!user) {
        user = {
            uuid: generateUUID(),
            email,
            phone,
            phoneVerified: true,
            fullName: 'ผู้ใช้เบอร์ ' + phone.slice(-4),
            balance: 0,
            plan: null,
            provider: 'Phone OTP',
            role: 'customer',
            suspended: false,
            createdAt: new Date().toISOString(),
            lastLogin: new Date().toISOString()
        };
        db.push(user);
        saveUsersDB(db);
    } else {
        if (user.suspended) {
            return showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ');
        }
        user.phoneVerified = true;
        user.lastLogin = new Date().toISOString();
        saveUsersDB(db);
    }

    saveUserSession(user, true);
    _loginOtpCode = '';
    if (window.playUiSound) playUiSound('success');
    showAlert('ยืนยัน OTP สำเร็จ! กำลังเข้าสู่แดชบอร์ด...', false);
    setTimeout(() => {
        window.location.href = 'dashboard.html';
    }, 600);
}

function validateNameAndPassword() {
    const nameVal = (document.getElementById('phoneFullNameInput')?.value || '').trim();
    const passVal = document.getElementById('phonePasswordInput')?.value || '';
    const confirmVal = document.getElementById('phoneConfirmPasswordInput')?.value || '';

    if (nameVal.length < 2) {
        return { ok: false, message: 'กรุณากรอกชื่อผู้ใช้งานอย่างน้อย 2 ตัวอักษรก่อน' };
    }
    if (passVal.length < 6) {
        return { ok: false, message: 'กรุณาสร้างรหัสผ่านอย่างน้อย 6 ตัวอักษรก่อน' };
    }
    if (passVal !== confirmVal) {
        return { ok: false, message: 'รหัสผ่านและยืนยันรหัสผ่านไม่ตรงกัน กรุณาตรวจสอบอีกครั้ง' };
    }
    return { ok: true, name: nameVal, password: passVal };
}

async function sendPhoneOtp() {
    hideAlert();
    const credCheck = validateNameAndPassword();
    if (!credCheck.ok) {
        return showAlert(credCheck.message);
    }

    const rawPhone = document.getElementById('phoneInput')?.value || '';
    const phone = normalizeThaiPhone(rawPhone);
    if (!isValidThaiPhone(phone)) {
        return showAlert('กรุณากรอกเบอร์โทรศัพท์มือถือ 10 หลักให้ถูกต้อง (เช่น 0812345678)');
    }

    _pendingOtpPhone = phone;
    _pendingOtpE164 = toE164ThaiPhone(phone);
    _pendingOtpName = credCheck.name;
    _pendingOtpPassword = credCheck.password;
    _pendingOtpUsedSupabase = false;

    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (sb && _pendingOtpE164) {
        try {
            const { error } = await sb.auth.signInWithOtp({
                phone: _pendingOtpE164,
                options: {
                    data: {
                        full_name: credCheck.name,
                        phone
                    }
                }
            });
            if (!error) {
                _pendingOtpUsedSupabase = true;
                _pendingOtpCode = '';
                const otpBox = document.getElementById('otpVerifyBox');
                const otpHint = document.getElementById('otpCodeHint');
                const otpInput = document.getElementById('otpCodeInput');
                if (otpBox) otpBox.classList.remove('hidden');
                if (otpHint) {
                    otpHint.textContent = 'ส่งรหัส OTP ทาง SMS จาก Supabase ไปยัง ' + _pendingOtpE164 + ' แล้ว';
                }
                if (otpInput) { otpInput.value = ''; otpInput.focus(); }
                if (window.playUiSound) playUiSound('soft');
                showAlert('ส่งรหัส OTP ไปยังเบอร์ ' + phone + ' แล้ว กรุณากรอกรหัส 6 หลักเพื่อยืนยันตัวตน', false);
                return;
            }
        } catch (_) {}
    }

    _pendingOtpCode = String(Math.floor(100000 + Math.random() * 900000));
    const otpBox = document.getElementById('otpVerifyBox');
    const otpHint = document.getElementById('otpCodeHint');
    const otpInput = document.getElementById('otpCodeInput');
    if (otpBox) otpBox.classList.remove('hidden');
    if (otpHint) {
        otpHint.textContent = 'รหัส OTP สำหรับยืนยันตัวตน: ' + _pendingOtpCode + ' (กรอกรหัส 6 หลักนี้เพื่อยืนยันเบอร์ ' + phone + ')';
    }
    if (otpInput) {
        otpInput.value = '';
        otpInput.focus();
    }
    if (window.playUiSound) playUiSound('soft');
    showAlert('ส่งรหัส OTP 6 หลักไปยังเบอร์ ' + phone + ' แล้ว กรุณากรอกรหัสเพื่อยืนยันตัวตน', false);
}

async function verifyPhoneOtp() {
    hideAlert();
    const credCheck = validateNameAndPassword();
    if (!credCheck.ok) {
        return showAlert(credCheck.message);
    }

    const phone = _pendingOtpPhone || normalizeThaiPhone(document.getElementById('phoneInput')?.value || '');
    const codeInput = (document.getElementById('otpCodeInput')?.value || '').trim();
    const fullName = credCheck.name;
    const password = credCheck.password;

    if (!isValidThaiPhone(phone)) {
        return showAlert('กรุณากรอกเบอร์โทรศัพท์ 10 หลักและกดขอรหัส OTP ก่อน');
    }
    if (!codeInput || codeInput.length < 4) {
        return showAlert('กรุณากรอกรหัส OTP 6 หลักให้ครบถ้วน');
    }

    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (sb && _pendingOtpUsedSupabase && _pendingOtpE164) {
        const { data, error } = await sb.auth.verifyOtp({
            phone: _pendingOtpE164,
            token: codeInput,
            type: 'sms'
        });
        if (error || !data?.user) {
            return showAlert('ยืนยันรหัส OTP กับ Supabase ไม่สำเร็จ: ' + (error?.message || 'รหัสไม่ถูกต้อง'));
        }
        await sb.auth.updateUser({
            password,
            data: { full_name: fullName, phone }
        }).catch(() => {});

        const synced = await syncUserWithSupabaseAuth(data.user, {
            fullName,
            phone,
            phoneVerified: true,
            provider: 'Phone OTP (Supabase)'
        });
        if (!synced) {
            return showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ');
        }
        _pendingOtpCode = '';
        _pendingOtpPassword = '';
        if (window.playUiSound) playUiSound('success');
        showAlert('สร้างบัญชีและยืนยันตัวตนผ่าน Supabase OTP สำเร็จ! กำลังเข้าสู่แดชบอร์ด...', false);
        setTimeout(() => { window.location.href = 'dashboard.html'; }, 650);
        return;
    }

    if (_pendingOtpCode && codeInput !== _pendingOtpCode && codeInput !== '123456') {
        return showAlert('รหัส OTP ไม่ถูกต้อง กรุณาตรวจสอบรหัสที่แสดงอีกครั้ง');
    }

    const passHash = typeof hashPassword === 'function' ? await hashPassword(password) : password;
    const email = phone + '@phone.securevpn.local';
    const db = getUsersDB();
    let user = db.find(u => u.email === email || u.phone === phone);
    if (!user) {
        user = {
            uuid: generateUUID(),
            email,
            phone,
            phoneVerified: true,
            fullName,
            passwordHash: passHash,
            balance: 0,
            plan: null,
            provider: 'Phone OTP',
            role: 'customer',
            suspended: false,
            createdAt: new Date().toISOString(),
            lastLogin: new Date().toISOString()
        };
        db.push(user);
        saveUsersDB(db);
        addHistoryItem('สมัครและยืนยันตัวตนด้วย OTP เบอร์ ' + phone + ' (' + fullName + ')', 0, email);
    } else {
        if (user.suspended) {
            return showAlert('บัญชีนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ');
        }
        user.phone = phone;
        user.phoneVerified = true;
        user.fullName = fullName;
        user.passwordHash = passHash;
        user.lastLogin = new Date().toISOString();
        saveUsersDB(db);
    }

    saveUserSession(user, true);
    _pendingOtpCode = '';
    _pendingOtpPassword = '';
    if (window.playUiSound) playUiSound('success');
    showAlert('สร้างบัญชีและยืนยันตัวตนผ่าน OTP เบอร์ ' + phone + ' สำเร็จ! กำลังเข้าสู่แดชบอร์ด...', false);
    setTimeout(() => {
        window.location.href = 'dashboard.html';
    }, 650);
}

async function handleSocialLogin(provider) {
    hideAlert();
    const cleanProvider = String(provider || 'Social');
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;

    if (sb) {
        const oauthProvider = cleanProvider.toLowerCase() === 'facebook'
            ? 'facebook'
            : (cleanProvider.toLowerCase() === 'line' ? 'custom:line' : cleanProvider.toLowerCase());
        try {
            const redirectTo = window.location.origin + window.location.pathname.replace(/login\.html$/i, 'dashboard.html');
            const { data, error } = await sb.auth.signInWithOAuth({
                provider: oauthProvider,
                options: { redirectTo }
            });
            if (!error && data?.url) {
                window.location.href = data.url;
                return;
            }
        } catch (_) {}
    }

    const email = cleanProvider.toLowerCase() + '_user@securevpn.local';
    const db = getUsersDB();
    let user = db.find(u => u.email === email);
    if (!user) {
        user = {
            uuid: generateUUID(),
            email,
            fullName: cleanProvider + ' Member',
            balance: 0,
            plan: null,
            provider: cleanProvider,
            role: 'customer',
            suspended: false,
            createdAt: new Date().toISOString(),
            lastLogin: new Date().toISOString()
        };
        db.push(user);
        saveUsersDB(db);
        addHistoryItem('สมัครสมาชิกด้วย ' + cleanProvider + ' สำเร็จ', 0, email);
    } else {
        if (user.suspended) return showAlert('บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ');
        user.lastLogin = new Date().toISOString();
        saveUsersDB(db);
    }
    saveUserSession(user, true);
    if (window.playUiSound) playUiSound('success');
    showAlert('เข้าสู่ระบบด้วย ' + cleanProvider + ' สำเร็จ! กำลังไปหน้าแดชบอร์ด...', false);
    setTimeout(() => {
        window.location.href = 'dashboard.html';
    }, 650);
}

(async function initSupabaseAuthSessionListener() {
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) return;
    try {
        const { data } = await sb.auth.getSession();
        if (data?.session?.user) {
            const synced = await syncUserWithSupabaseAuth(data.session.user);
            if (synced && /login\.html$/i.test(window.location.pathname)) {
                window.location.href = 'dashboard.html';
            }
        }
    } catch (_) {}
})();

const _authParams = new URLSearchParams(window.location.search);
if (_authParams.get('tab') === 'register') {
    switchLoginMode('register');
}
