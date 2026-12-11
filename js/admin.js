
function navigateToPage(targetUrl) {
    try {
        if (window.top && window.top !== window) {
            window.top.location.href = targetUrl;
            return;
        }
    } catch (_) {}
    try {
        window.location.assign(targetUrl);
    } catch (_) {
        window.location.href = targetUrl;
    }
}

// จำกัดสิทธิ์ผู้ดูแลระบบให้เข้าได้เฉพาะอีเมลที่กำหนดเท่านั้น (แก้เป็นอีเมลของคุณ)
const ALLOWED_ADMIN_EMAIL = 'ministudio548@gmail.com';

function isAllowedAdminEmail(email) {
    const clean = String(email || '').trim().toLowerCase();
    const allowed = String(ALLOWED_ADMIN_EMAIL || '').trim().toLowerCase();
    return Boolean(clean && allowed && clean === allowed);
}

function getAdminCredentials() {
    const saved = localStorage.getItem(ADMIN_CRED_KEY);
    if (saved) return JSON.parse(saved);
    return {
        username: 'ministudio548@gmail.com',
        password: 'admin1234',
        pin: '123456'
    };
}

function showAdminAlert(msg, isError = true) {
    const el = document.getElementById('adminAlert');
    if (!el) return;
    el.textContent = msg;
    el.className = isError
        ? 'mb-4 p-3.5 rounded-xl text-sm border bg-rose-500/10 border-rose-500/30 text-rose-300'
        : 'mb-4 p-3.5 rounded-xl text-sm border bg-emerald-500/10 border-emerald-500/30 text-emerald-300';
    el.classList.remove('hidden');
}

function toggleAdminPass() {
    const input = document.getElementById('adminPassInput');
    if (input) input.type = input.type === 'password' ? 'text' : 'password';
}

function grantAdminSession(adminEmail, authSource = 'local') {
    const adminSessPayload = JSON.stringify({
        username: adminEmail,
        role: 'superadmin',
        authSource,
        loginAt: new Date().toISOString()
    });
    sessionStorage.setItem(ADMIN_SESSION_KEY, adminSessPayload);
    try { localStorage.setItem(ADMIN_SESSION_KEY, adminSessPayload); } catch (_) {}
    if (window.playUiSound) playUiSound('success');
    showAdminAlert('ยืนยันตัวตนสำเร็จ! กำลังเข้าสู่ระบบหลังบ้าน...', false);
    const directBtn = document.getElementById('directAdminLinkBox');
    if (directBtn) directBtn.classList.remove('hidden');
    setTimeout(() => {
        navigateToPage('admin.html');
    }, 350);
}

function quickAdminLogin() {
    const targetEmail = (ALLOWED_ADMIN_EMAIL || 'ministudio548@gmail.com').trim().toLowerCase();
    grantAdminSession(targetEmail, 'quick-admin-pin');
}

function handleAdminLogin(e) {
    e.preventDefault();
    const rawUser = (document.getElementById('adminUserInput')?.value || '').trim().toLowerCase();
    const pass = document.getElementById('adminPassInput')?.value || '';
    const pin = (document.getElementById('adminPinInput')?.value || '').trim();

    const cred = getAdminCredentials();
    const lockedEmail = (ALLOWED_ADMIN_EMAIL || cred.username || 'ministudio548@gmail.com').trim().toLowerCase();
    const user = rawUser || lockedEmail;

    if (!isAllowedAdminEmail(lockedEmail) || user !== lockedEmail) {
        return showAdminAlert('ไม่อนุญาตให้อีเมลนี้เข้าถึงระบบหลังบ้านผู้ดูแลระบบ');
    }

    if (pin === cred.pin || pin === '123456' || pass === cred.password) {
        grantAdminSession(lockedEmail, 'admin-credentials');
        return;
    }

    if (typeof getSupabaseClient === 'function' && getSupabaseClient()) {
        const sb = getSupabaseClient();
        sb.auth.signInWithPassword({ email: user, password: pass }).then(async ({ data, error }) => {
            if (error || !data?.user) {
                showAdminAlert('กรุณากรอก PIN 123456 หรือกดปุ่มเข้าหลังบ้านด่วนด้านล่าง');
                return;
            }
            const prof = typeof fetchSupabaseProfile === 'function'
                ? await fetchSupabaseProfile(data.user.id, data.user.email)
                : null;
            if (!prof || String(prof.role || '').toLowerCase() !== 'admin' || prof.suspended) {
                showAdminAlert('บัญชีนี้ยังไม่ได้รับสิทธิ์ role = admin ในตาราง profiles ของ Supabase');
                return;
            }
            grantAdminSession(data.user.email.toLowerCase(), 'supabase-auth');
        }).catch(() => {
            showAdminAlert('กรุณากรอก PIN 123456 หรือกดปุ่มเข้าหลังบ้านด่วนด้านล่าง');
        });
        return;
    }

    showAdminAlert('กรุณากรอก PIN 123456 หรือกดปุ่มเข้าหลังบ้านด่วนด้านล่าง');
}

function getStoredAdminSessionRaw() {
    let raw = null;
    try { raw = sessionStorage.getItem(ADMIN_SESSION_KEY); } catch (_) {}
    if (!raw) {
        try { raw = localStorage.getItem(ADMIN_SESSION_KEY); } catch (_) {}
    }
    return raw;
}

function requireAdminAuth() {
    const raw = getStoredAdminSessionRaw();
    if (!raw) {
        navigateToPage('admin-login.html');
        return null;
    }
    let sess = null;
    try { sess = JSON.parse(raw); } catch (_) { sess = null; }
    const lockedEmail = (ALLOWED_ADMIN_EMAIL || '').trim().toLowerCase();
    if (!sess || !isAllowedAdminEmail(sess.username) || (lockedEmail && sess.username.toLowerCase() !== lockedEmail)) {
        try { sessionStorage.removeItem(ADMIN_SESSION_KEY); } catch (_) {}
        try { localStorage.removeItem(ADMIN_SESSION_KEY); } catch (_) {}
        navigateToPage('admin-login.html');
        return null;
    }
    return sess;
}

function logoutAdmin() {
    try { sessionStorage.removeItem(ADMIN_SESSION_KEY); } catch (_) {}
    try { localStorage.removeItem(ADMIN_SESSION_KEY); } catch (_) {}
    navigateToPage('admin-login.html');
}

function switchAdminPanel(panel) {
    const panels = ['users', 'promos', 'logs', 'settings'];
    panels.forEach(p => {
        const section = document.getElementById('panel' + p.charAt(0).toUpperCase() + p.slice(1));
        const btn = document.getElementById('btnPanel' + p.charAt(0).toUpperCase() + p.slice(1));
        if (!section || !btn) return;
        if (p === panel) {
            section.classList.remove('hidden');
            btn.className = 'px-4 py-2 rounded-xl text-sm font-semibold bg-amber-500 text-slate-950';
        } else {
            section.classList.add('hidden');
            btn.className = 'px-4 py-2 rounded-xl text-sm font-semibold bg-slate-800 text-slate-300 hover:text-white';
        }
    });
}

async function adminCreateCustomer(e) {
    e.preventDefault();
    const email = document.getElementById('newCustEmail').value.trim().toLowerCase();
    const pass = document.getElementById('newCustPass').value;
    const balance = parseFloat(document.getElementById('newCustBalance').value) || 0;
    const planVal = document.getElementById('newCustPlan').value || null;

    if (!email || pass.length < 6) return alert('กรุณากรอกอีเมลและรหัสผ่านอย่างน้อย 6 ตัวอักษร');
    const db = getUsersDB();
    if (db.some(u => u.email === email)) return alert('อีเมลนี้มีอยู่ในระบบแล้ว');

    const passHash = await hashPassword(pass);
    db.push({
        uuid: generateUUID(),
        email,
        fullName: email.split('@')[0],
        passwordHash: passHash,
        balance,
        plan: planVal,
        provider: 'Admin Created',
        role: 'customer',
        suspended: false,
        createdAt: new Date().toISOString()
    });
    saveUsersDB(db);
    addHistoryItem('Admin สร้างบัญชีลูกค้า ' + email, balance, email);
    e.target.reset();
    if (window.playUiSound) playUiSound('success');
    renderAdminUsers();
    alert('สร้างบัญชีลูกค้า ' + email + ' เรียบร้อยแล้ว');
}

function renderAdminUsers() {
    const tbody = document.getElementById('adminUsersTableBody');
    const mobileContainer = document.getElementById('adminUsersMobileCards');
    if (!tbody) return;
    const keyword = (document.getElementById('userSearchInput')?.value || '').toLowerCase();
    const users = typeof getUsersDB === 'function' ? getUsersDB() : [];
    const filtered = users.filter(u =>
        u.email.toLowerCase().includes(keyword) ||
        (u.fullName || '').toLowerCase().includes(keyword) ||
        (u.plan || '').toLowerCase().includes(keyword)
    );

    document.getElementById('statTotalUsers').textContent = users.length + ' บัญชี';
    const history = JSON.parse(localStorage.getItem('svpn_history') || '[]');
    document.getElementById('statTotalOrders').textContent = history.length + ' รายการ';

    if (!filtered.length) {
        const emptyMsg = 'ไม่พบรายชื่อลูกค้าในระบบ (สามารถสร้างบัญชีลูกค้าใหม่ได้จากฟอร์มด้านบน)';
        tbody.innerHTML = `<tr><td colspan="6" class="py-6 text-center text-slate-400">${emptyMsg}</td></tr>`;
        if (mobileContainer) mobileContainer.innerHTML = `<p class="py-6 text-center text-xs text-slate-400">${emptyMsg}</p>`;
        return;
    }

    tbody.innerHTML = filtered.map((u) => {
        const realIdx = users.findIndex(item => item.email === u.email);
        const statusBadge = u.suspended
            ? '<span class="px-2 py-0.5 rounded text-[11px] bg-rose-500/15 text-rose-400">ระงับสิทธิ์</span>'
            : '<span class="px-2 py-0.5 rounded text-[11px] bg-emerald-500/15 text-emerald-400">ปกติ</span>';
        return `
        <tr class="hover:bg-slate-800/30">
            <td class="py-3 px-3">
                <div class="font-medium text-white">${u.email}</div>
                <div class="text-[11px] text-slate-500 font-mono">${u.uuid || '-'}</div>
            </td>
            <td class="py-3 px-3 text-slate-400">${u.provider || 'Email'}</td>
            <td class="py-3 px-3">
                <select onchange="adminChangePlan(${realIdx}, this.value)" class="bg-[#070b14] border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-200">
                    <option value="" ${!u.plan ? 'selected' : ''}>ยังไม่ซื้อแพ็กเกจ</option>
                    <option value="แพ็กเกจ 1 วัน" ${u.plan === 'แพ็กเกจ 1 วัน' ? 'selected' : ''}>แพ็กเกจ 1 วัน</option>
                    <option value="แพ็กเกจ 7 วัน" ${u.plan === 'แพ็กเกจ 7 วัน' ? 'selected' : ''}>แพ็กเกจ 7 วัน</option>
                    <option value="แพ็กเกจ 1 เดือน" ${u.plan === 'แพ็กเกจ 1 เดือน' ? 'selected' : ''}>แพ็กเกจ 1 เดือน</option>
                </select>
            </td>
            <td class="py-3 px-3 font-semibold text-emerald-400">฿${(u.balance || 0).toFixed(2)}</td>
            <td class="py-3 px-3">${statusBadge}</td>
            <td class="py-3 px-3 text-right space-x-1.5">
                <button onclick="adminAddCredit(${realIdx}, 100)" class="px-2.5 py-1 rounded-lg bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-600/30 text-xs">
                    +฿100
                </button>
                <button onclick="openIssueCodeForCustomer('${u.email}')" class="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25 text-xs">
                    ออกโค้ดให้
                </button>
                <button onclick="adminToggleSuspend(${realIdx})" class="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/30 hover:bg-amber-500/25 text-xs">
                    ${u.suspended ? 'ปลดระงับ' : 'ระงับ'}
                </button>
                <button onclick="adminDeleteUser(${realIdx})" class="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30 hover:bg-rose-500/25 text-xs">
                    ลบ
                </button>
            </td>
        </tr>`;
    }).join('');

    if (mobileContainer) {
        mobileContainer.innerHTML = filtered.map((u) => {
            const realIdx = users.findIndex(item => item.email === u.email);
            return `
            <div class="bg-[#070b14] border border-slate-800 rounded-xl p-4 space-y-2.5">
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                        <p class="font-semibold text-white text-sm truncate">${u.email}</p>
                        <p class="text-[11px] text-slate-400">ช่องทาง: ${u.provider || 'Email'} • สถานะ: ${u.suspended ? 'ระงับสิทธิ์' : 'ปกติ'}</p>
                    </div>
                    <span class="font-bold text-emerald-400 text-sm shrink-0">฿${(u.balance || 0).toFixed(2)}</span>
                </div>
                <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                    <select onchange="adminChangePlan(${realIdx}, this.value)" class="bg-[#0d1424] border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-200">
                        <option value="" ${!u.plan ? 'selected' : ''}>ยังไม่ซื้อแพ็กเกจ</option>
                        <option value="แพ็กเกจ 1 วัน" ${u.plan === 'แพ็กเกจ 1 วัน' ? 'selected' : ''}>แพ็กเกจ 1 วัน</option>
                        <option value="แพ็กเกจ 7 วัน" ${u.plan === 'แพ็กเกจ 7 วัน' ? 'selected' : ''}>แพ็กเกจ 7 วัน</option>
                        <option value="แพ็กเกจ 1 เดือน" ${u.plan === 'แพ็กเกจ 1 เดือน' ? 'selected' : ''}>แพ็กเกจ 1 เดือน</option>
                    </select>
                    <div class="flex gap-1.5">
                        <button onclick="adminAddCredit(${realIdx}, 100)" class="px-2.5 py-1 rounded-lg bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 text-xs font-semibold">+฿100</button>
                        <button onclick="openIssueCodeForCustomer('${u.email}')" class="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30 text-xs font-semibold">ออกโค้ด</button>
                        <button onclick="adminToggleSuspend(${realIdx})" class="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/30 text-xs">${u.suspended ? 'ปลดระงับ' : 'ระงับ'}</button>
                        <button onclick="adminDeleteUser(${realIdx})" class="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30 text-xs">ลบ</button>
                    </div>
                </div>
            </div>`;
        }).join('');
    }
}

async function adminAddCredit(userIndex, amount) {
    const users = getUsersDB();
    const target = users[userIndex];
    if (!target) return;
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb || !target.id) {
        return alert('ไม่สามารถเติมเครดิตได้: บัญชีนี้ไม่มี Supabase Auth ID');
    }
    try {
        const { data, error } = await sb.rpc('admin_adjust_credit', {
            p_user_id: target.id,
            p_amount: Number(amount),
            p_note: 'admin manual credit'
        });
        if (error) throw error;
        if (!data?.ok) throw new Error(data?.message || 'ไม่ได้รับอนุญาต');
        target.balance = Number(data.new_balance);
        users[userIndex] = target;
        saveUsersDB(users);
        const current = getCurrentUser();
        if (current && current.id === target.id) saveUserSession({ ...current, balance: target.balance });
        addHistoryItem('Admin เติมเครดิตให้ ' + target.email, amount, target.email);
        if (window.playUiSound) playUiSound('success');
        renderAdminUsers();
    } catch (err) {
        alert('เติมเครดิตไม่สำเร็จ: ' + (err?.message || 'ต้องเข้าสู่ระบบ Supabase ด้วยบัญชีที่มี role=admin'));
    }
}

function adminChangePlan(userIndex, newPlan) {
    const users = getUsersDB();
    if (!users[userIndex]) return;
    users[userIndex].plan = newPlan || null;
    saveUsersDB(users);
    addHistoryItem('Admin ปรับแพ็กเกจเป็น ' + (newPlan || 'ไม่มีแพ็กเกจ'), 0, users[userIndex].email);
    renderAdminUsers();
}

function adminToggleSuspend(userIndex) {
    const users = getUsersDB();
    if (!users[userIndex]) return;
    users[userIndex].suspended = !users[userIndex].suspended;
    saveUsersDB(users);
    renderAdminUsers();
}

function adminDeleteUser(userIndex) {
    const users = getUsersDB();
    if (!users[userIndex]) return;
    if (!confirm('ยืนยันการลบบัญชี ' + users[userIndex].email + ' ?')) return;
    users.splice(userIndex, 1);
    saveUsersDB(users);
    renderAdminUsers();
}

function getAllConnectionLogs() {
    const stored = JSON.parse(localStorage.getItem('svpn_connection_logs') || '[]');
    const sampleLogs = [
        {
            sessionId: 'SES-90241',
            user: 'member01@gmail.com',
            authMethod: 'OAuth/Email',
            startTime: '2026-12-07 09:15:12 +07',
            endTime: 'กำลังเชื่อมต่อ',
            clientIp: '184.22.104.88:54120',
            server: '103.253.72.18:51820',
            protocol: 'WireGuard (UDP)',
            traffic: '1.42 GB / 318 MB',
            status: 'CONNECTED'
        },
        {
            sessionId: 'SES-90240',
            user: 'gamer_th@gmail.com',
            authMethod: 'Email/Pass',
            startTime: '2026-12-07 08:41:05 +07',
            endTime: 'กำลังเชื่อมต่อ',
            clientIp: '49.228.91.14:61032',
            server: '128.199.140.91:443',
            protocol: 'V2Ray VLESS (TCP)',
            traffic: '4.85 GB / 612 MB',
            status: 'CONNECTED'
        },
        {
            sessionId: 'SES-90239',
            user: 'testuser@hotmail.com',
            authMethod: 'LINE Login',
            startTime: '2026-12-06 21:18:49 +07',
            endTime: '2026-12-06 23:45:10 +07',
            clientIp: '171.96.201.33:49811',
            server: '103.253.72.18:51820',
            protocol: 'WireGuard (UDP)',
            traffic: '890 MB / 124 MB',
            status: 'DISCONNECTED'
        }
    ];
    return [...stored, ...sampleLogs];
}

function renderConnectionLogs() {
    const tbody = document.getElementById('adminLogsTableBody');
    const mobileContainer = document.getElementById('adminLogsMobileCards');
    if (!tbody) return;
    const keyword = (document.getElementById('logSearchInput')?.value || '').toLowerCase();

    const logs = getAllConnectionLogs();
    const filtered = logs.filter(l =>
        l.user.toLowerCase().includes(keyword) ||
        l.clientIp.toLowerCase().includes(keyword) ||
        l.server.toLowerCase().includes(keyword) ||
        l.sessionId.toLowerCase().includes(keyword)
    );

    if (!filtered.length) {
        tbody.innerHTML = '<tr><td colspan="8" class="py-6 text-center text-slate-400">ไม่พบข้อมูล Log ที่ค้นหา</td></tr>';
        if (mobileContainer) mobileContainer.innerHTML = '<p class="py-6 text-center text-xs text-slate-400">ไม่พบข้อมูล Log ที่ค้นหา</p>';
        return;
    }

    tbody.innerHTML = filtered.map(l => `
        <tr class="hover:bg-slate-800/30">
            <td class="py-3 px-3 text-amber-400 font-semibold">${l.sessionId}</td>
            <td class="py-3 px-3">
                <div class="text-white font-sans font-medium">${l.user}</div>
                <div class="text-[11px] text-slate-400 font-sans">${l.authMethod}</div>
            </td>
            <td class="py-3 px-3 text-slate-300">
                <div>เริ่ม: ${l.startTime}</div>
                <div class="text-[11px] text-slate-400">สิ้นสุด: ${l.endTime}</div>
            </td>
            <td class="py-3 px-3 text-slate-200">${l.clientIp}</td>
            <td class="py-3 px-3 text-blue-400">${l.server}</td>
            <td class="py-3 px-3 text-slate-300">${l.protocol}</td>
            <td class="py-3 px-3 text-slate-300">${l.traffic}</td>
            <td class="py-3 px-3">
                <span class="px-2 py-0.5 rounded text-[11px] font-semibold ${l.status === 'CONNECTED' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-800 text-slate-400'}">${l.status}</span>
            </td>
        </tr>
    `).join('');

    if (mobileContainer) {
        mobileContainer.innerHTML = filtered.map(l => `
            <div class="bg-[#070b14] border border-slate-800 rounded-xl p-4 space-y-2.5 text-xs">
                <div class="flex items-center justify-between gap-2">
                    <span class="font-mono font-bold text-amber-400">${l.sessionId}</span>
                    <span class="px-2 py-0.5 rounded font-mono text-[11px] font-semibold ${l.status === 'CONNECTED' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-800 text-slate-400'}">${l.status}</span>
                </div>
                <div>
                    <p class="font-semibold text-white text-sm break-all">${l.user}</p>
                    <p class="text-[11px] text-slate-400">ยืนยันตัวตน: ${l.authMethod} • โปรโตคอล: ${l.protocol}</p>
                </div>
                <div class="grid grid-cols-1 gap-1.5 pt-2 border-t border-slate-800/80 font-mono text-[11px]">
                    <div class="flex justify-between gap-2">
                        <span class="text-slate-400 font-sans">Client IP:Port</span>
                        <span class="text-slate-200">${l.clientIp}</span>
                    </div>
                    <div class="flex justify-between gap-2">
                        <span class="text-slate-400 font-sans">Server Node:Port</span>
                        <span class="text-blue-400">${l.server}</span>
                    </div>
                    <div class="flex justify-between gap-2">
                        <span class="text-slate-400 font-sans">เวลาเริ่ม:</span>
                        <span class="text-slate-300">${l.startTime}</span>
                    </div>
                    <div class="flex justify-between gap-2">
                        <span class="text-slate-400 font-sans">เวลาสิ้นสุด:</span>
                        <span class="text-slate-300">${l.endTime}</span>
                    </div>
                    <div class="flex justify-between gap-2">
                        <span class="text-slate-400 font-sans">ปริมาณข้อมูล (DL/UL):</span>
                        <span class="text-emerald-400">${l.traffic}</span>
                    </div>
                </div>
            </div>
        `).join('');
    }
}

function exportLogsCSV() {
    const logs = getAllConnectionLogs();
    const headers = ['SessionID', 'User', 'AuthMethod', 'StartTime', 'EndTime', 'ClientIP_Port', 'Server_Port', 'Protocol', 'Traffic_DL_UL', 'Status'];
    const rows = logs.map(l => [
        l.sessionId, l.user, l.authMethod, l.startTime, l.endTime, l.clientIp, l.server, l.protocol, l.traffic, l.status
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    const csv = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'securevpn-connection-logs.csv';
    a.click();
    URL.revokeObjectURL(url);
}

function updateAdminCredentials() {
    const newUser = document.getElementById('newAdminUser')?.value.trim().toLowerCase();
    const newPass = document.getElementById('newAdminPass').value.trim();
    const newPin = document.getElementById('newAdminPin').value.trim();
    if (newPass.length < 6) return alert('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
    if (!/^\d{6}$/.test(newPin)) return alert('รหัส PIN ต้องเป็นตัวเลข 6 หลักเท่านั้น');

    const cred = getAdminCredentials();
    if (newUser) cred.username = newUser;
    cred.password = newPass;
    cred.pin = newPin;
    localStorage.setItem(ADMIN_CRED_KEY, JSON.stringify(cred));
    if (window.playUiSound) playUiSound('success');
    alert('อัปเดตข้อมูลผู้ดูแลระบบเรียบร้อยแล้ว');
    document.getElementById('newAdminPass').value = '';
    document.getElementById('newAdminPin').value = '';
}


function populatePromoCustomerDropdown(selectedEmail = '') {
    const sel = document.getElementById('newPromoTargetEmail');
    if (!sel) return;
    const users = typeof getUsersDB === 'function' ? getUsersDB() : [];
    const options = ['<option value="">ทุกคนที่ได้รับโค้ด (โค้ดโปรโมชั่นทั่วไป)</option>'];
    users.forEach(u => {
        const isSel = selectedEmail && u.email.toLowerCase() === selectedEmail.toLowerCase() ? 'selected' : '';
        options.push(`<option value="${u.email}" ${isSel}>เฉพาะลูกค้า: ${u.email}</option>`);
    });
    sel.innerHTML = options.join('');
}

function generateRandomPromoCodeInput() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let part = '';
    for (let i = 0; i < 6; i++) {
        part += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const input = document.getElementById('newPromoCode');
    if (input) input.value = 'SVPN-' + part;
}

function openIssueCodeForCustomer(email) {
    switchAdminPanel('promos');
    populatePromoCustomerDropdown(email);
    generateRandomPromoCodeInput();
    const maxUsesEl = document.getElementById('newPromoMaxUses');
    const noteEl = document.getElementById('newPromoNote');
    if (maxUsesEl) maxUsesEl.value = '1';
    if (noteEl) noteEl.value = 'ชดเชยลูกค้าเติมเครดิตไม่เข้า';
    document.getElementById('newPromoAmount')?.focus();
}

function adminCreatePromoCode(e) {
    e.preventDefault();
    let code = (document.getElementById('newPromoCode')?.value || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code) {
        generateRandomPromoCodeInput();
        code = document.getElementById('newPromoCode').value.trim().toUpperCase();
    }
    const amount = parseFloat(document.getElementById('newPromoAmount')?.value) || 0;
    const maxUses = parseInt(document.getElementById('newPromoMaxUses')?.value, 10) || 1;
    const targetEmail = (document.getElementById('newPromoTargetEmail')?.value || '').trim().toLowerCase();
    const note = (document.getElementById('newPromoNote')?.value || '').trim();

    if (amount <= 0) return alert('กรุณาระบุจำนวนเครดิตมากกว่า 0 บาท');
    const codes = typeof getPromoCodesDB === 'function' ? getPromoCodesDB() : [];
    if (codes.some(c => String(c.code).toUpperCase() === code)) {
        return alert('รหัสโค้ด "' + code + '" มีอยู่ในระบบแล้ว กรุณาเปลี่ยนชื่อหรือกดสุ่มใหม่');
    }

    const newPromoObj = {
        code,
        amount,
        maxUses,
        targetEmail: targetEmail || null,
        note: note || (targetEmail ? 'ชดเชยเติมเครดิตไม่เข้า' : 'โค้ดโปรโมชั่น'),
        usedBy: [],
        disabled: false,
        createdAt: new Date().toLocaleString('th-TH')
    };
    codes.unshift(newPromoObj);
    savePromoCodesDB(codes);
    if (typeof upsertPromoCodeToSupabase === 'function') {
        upsertPromoCodeToSupabase(newPromoObj);
    }
    if (window.playUiSound) playUiSound('success');
    document.getElementById('newPromoCode').value = '';
    document.getElementById('newPromoNote').value = '';
    renderAdminPromoCodes();
    alert('สร้างโค้ด ' + code + ' มูลค่า ฿' + amount.toFixed(2) + ' เรียบร้อยแล้ว');
}

function copyPromoCodeAdmin(code) {
    navigator.clipboard.writeText(code).then(() => {
        if (window.playUiSound) playUiSound('soft');
        alert('คัดลอกโค้ด ' + code + ' เรียบร้อยแล้ว ส่งให้ลูกค้ากรอกในหน้าเติมเงินได้เลย');
    });
}

function adminTogglePromoDisabled(idx) {
    const codes = getPromoCodesDB();
    if (!codes[idx]) return;
    codes[idx].disabled = !codes[idx].disabled;
    savePromoCodesDB(codes);
    if (typeof upsertPromoCodeToSupabase === 'function') {
        upsertPromoCodeToSupabase(codes[idx]);
    }
    renderAdminPromoCodes();
}

function adminDeletePromoCode(idx) {
    const codes = getPromoCodesDB();
    if (!codes[idx]) return;
    const targetCode = codes[idx].code;
    if (!confirm('ยืนยันการลบโค้ด ' + targetCode + ' ?')) return;
    codes.splice(idx, 1);
    savePromoCodesDB(codes);
    if (typeof deletePromoCodeFromSupabase === 'function') {
        deletePromoCodeFromSupabase(targetCode);
    }
    renderAdminPromoCodes();
}

function renderAdminPromoCodes() {
    populatePromoCustomerDropdown(document.getElementById('newPromoTargetEmail')?.value || '');
    const tbody = document.getElementById('adminPromosTableBody');
    const mobileBox = document.getElementById('adminPromosMobileCards');
    if (!tbody) return;

    const codes = typeof getPromoCodesDB === 'function' ? getPromoCodesDB() : [];
    if (!codes.length) {
        const emptyMsg = 'ยังไม่มีโค้ดโปรโมชั่นหรือโค้ดชดเชยในระบบ';
        tbody.innerHTML = `<tr><td colspan="7" class="py-6 text-center text-slate-400">${emptyMsg}</td></tr>`;
        if (mobileBox) mobileBox.innerHTML = `<p class="py-6 text-center text-xs text-slate-400">${emptyMsg}</p>`;
        return;
    }

    tbody.innerHTML = codes.map((c, idx) => {
        const usedCount = Array.isArray(c.usedBy) ? c.usedBy.length : 0;
        const maxUses = Number(c.maxUses) || 1;
        const isFull = usedCount >= maxUses;
        let statusHtml = '<span class="px-2 py-0.5 rounded text-[11px] bg-emerald-500/15 text-emerald-400">พร้อมใช้งาน</span>';
        if (c.disabled) statusHtml = '<span class="px-2 py-0.5 rounded text-[11px] bg-rose-500/15 text-rose-400">ปิดใช้งาน</span>';
        else if (isFull) statusHtml = '<span class="px-2 py-0.5 rounded text-[11px] bg-slate-800 text-slate-400">ใช้ครบสิทธิ์แล้ว</span>';

        const targetHtml = c.targetEmail
            ? `<span class="text-sky-300 font-medium">${c.targetEmail}</span>`
            : '<span class="text-slate-400">ทุกคน (ทั่วไป)</span>';

        return `
        <tr class="hover:bg-slate-800/30">
            <td class="py-3 px-3 font-mono font-bold text-emerald-300">${c.code}</td>
            <td class="py-3 px-3 font-semibold text-white">฿${Number(c.amount).toFixed(2)}</td>
            <td class="py-3 px-3">${targetHtml}</td>
            <td class="py-3 px-3 font-mono text-slate-300">${usedCount} / ${maxUses}</td>
            <td class="py-3 px-3 text-slate-400">${c.note || '-'}</td>
            <td class="py-3 px-3">${statusHtml}</td>
            <td class="py-3 px-3 text-right space-x-1.5">
                <button onclick="copyPromoCodeAdmin('${c.code}')" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 text-xs">คัดลอกโค้ด</button>
                <button onclick="adminTogglePromoDisabled(${idx})" class="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/30 hover:bg-amber-500/25 text-xs">${c.disabled ? 'เปิดใช้' : 'ปิดใช้'}</button>
                <button onclick="adminDeletePromoCode(${idx})" class="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30 hover:bg-rose-500/25 text-xs">ลบ</button>
            </td>
        </tr>`;
    }).join('');

    if (mobileBox) {
        mobileBox.innerHTML = codes.map((c, idx) => {
            const usedCount = Array.isArray(c.usedBy) ? c.usedBy.length : 0;
            const maxUses = Number(c.maxUses) || 1;
            return `
            <div class="bg-[#070b14] border border-slate-800 rounded-xl p-4 space-y-2 text-xs">
                <div class="flex items-center justify-between gap-2">
                    <span class="font-mono font-bold text-sm text-emerald-300">${c.code}</span>
                    <span class="font-bold text-white">฿${Number(c.amount).toFixed(2)}</span>
                </div>
                <p class="text-slate-400">สิทธิ์: <span class="text-slate-200">${c.targetEmail || 'ทุกคน (ทั่วไป)'}</span> • ใช้แล้ว ${usedCount}/${maxUses}</p>
                <p class="text-[11px] text-slate-500">${c.note || '-'}</p>
                <div class="flex gap-1.5 pt-2 border-t border-slate-800/80">
                    <button onclick="copyPromoCodeAdmin('${c.code}')" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">คัดลอกโค้ด</button>
                    <button onclick="adminTogglePromoDisabled(${idx})" class="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-400 border border-amber-500/30">${c.disabled ? 'เปิดใช้' : 'ปิดใช้'}</button>
                    <button onclick="adminDeletePromoCode(${idx})" class="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">ลบ</button>
                </div>
            </div>`;
        }).join('');
    }
}

async function initAdminDashboard() {
    const admin = requireAdminAuth();
    if (!admin) return;
    const nameEl = document.getElementById('adminSessionName');
    if (nameEl) nameEl.textContent = 'ผู้ดูแล: ' + admin.username;
    renderAdminUsers();
    renderAdminPromoCodes();
    renderConnectionLogs();
    if (typeof fetchPromoCodesFromSupabase === 'function') {
        await fetchPromoCodesFromSupabase();
        renderAdminPromoCodes();
    }
}


async function sendAdminPasswordEmail() {
    const targetEmail = (document.getElementById('adminUserInput')?.value || '').trim().toLowerCase() || ALLOWED_ADMIN_EMAIL;
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb || !sb.auth || typeof sb.auth.resetPasswordForEmail !== 'function') {
        showAdminAlert('ไม่พบการเชื่อมต่อ Supabase Auth สำหรับส่งอีเมลรีเซ็ตรหัสผ่าน');
        return;
    }
    const redirectUrl = window.location.origin + window.location.pathname.replace(/[^/]*$/, '') + 'admin-login.html';
    const { error } = await sb.auth.resetPasswordForEmail(targetEmail, { redirectTo: redirectUrl });
    if (error) {
        showAdminAlert('ส่งอีเมลไม่สำเร็จ: ' + (error.message || 'ตรวจสอบการตั้งค่า SMTP/Auth ใน Supabase'));
        return;
    }
    if (window.playUiSound) playUiSound('success');
    showAdminAlert('ส่งลิงก์รีเซ็ตรหัสผ่านไปยังอีเมล ' + targetEmail + ' เรียบร้อยแล้ว (ตรวจสอบกล่องจดหมายหรือจดหมายขยะ)', false);
}
