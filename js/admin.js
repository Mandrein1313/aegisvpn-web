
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

// Admin access is verified by Supabase Auth + public.profiles.role on every page load.
const ALLOWED_ADMIN_EMAIL = 'ministudio548@gmail.com';

function isAllowedAdminEmail(email) {
    return String(email || '').trim().toLowerCase() === ALLOWED_ADMIN_EMAIL;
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

async function verifySupabaseAdminSession() {
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) throw new Error('ยังไม่ได้ตั้งค่าการเชื่อมต่อ Supabase');
    const { data: sessionData, error: sessionError } = await sb.auth.getSession();
    if (sessionError) throw sessionError;
    const authUser = sessionData?.session?.user;
    if (!authUser) throw new Error('กรุณาเข้าสู่ระบบด้วย Supabase Auth');
    if (!isAllowedAdminEmail(authUser.email)) throw new Error('บัญชีนี้ไม่ได้รับอนุญาตให้เข้าระบบ Admin');
    const profile = await fetchSupabaseProfile(authUser.id, authUser.email);
    if (!profile || String(profile.role || '').toLowerCase() !== 'admin' || profile.suspended) {
        throw new Error('บัญชีนี้ไม่มีสิทธิ์ Admin ใน Supabase profiles');
    }
    return { user: authUser, profile };
}

async function handleAdminLogin(e) {
    e.preventDefault();
    const email = (document.getElementById('adminUserInput')?.value || '').trim().toLowerCase();
    const password = document.getElementById('adminPassInput')?.value || '';
    if (!isAllowedAdminEmail(email)) return showAdminAlert('อนุญาตเฉพาะบัญชีผู้ดูแลระบบที่กำหนดไว้เท่านั้น');
    if (!password) return showAdminAlert('กรุณากรอกรหัสผ่านบัญชี Supabase Auth');
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (!sb) return showAdminAlert('ไม่สามารถเชื่อมต่อ Supabase ได้');
    const button = e.submitter || e.target.querySelector('button[type="submit"]');
    if (button) { button.disabled = true; button.textContent = 'กำลังตรวจสอบ...'; }
    try {
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (!data?.user) throw new Error('เข้าสู่ระบบไม่สำเร็จ');
        await verifySupabaseAdminSession();
        showAdminAlert('เข้าสู่ระบบสำเร็จ กำลังเปิดหน้าผู้ดูแลระบบ...', false);
        if (window.playUiSound) playUiSound('success');
        setTimeout(() => navigateToPage('admin.html'), 250);
    } catch (err) {
        try { await sb.auth.signOut(); } catch (_) {}
        showAdminAlert(err?.message || 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
        if (button) { button.disabled = false; button.textContent = 'เข้าสู่ระบบผู้ดูแลระบบ'; }
    }
}

async function requireAdminAuth() {
    try {
        const verified = await verifySupabaseAdminSession();
        return { username: verified.user.email, userId: verified.user.id, role: 'admin' };
    } catch (err) {
        const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
        if (sb) { try { await sb.auth.signOut(); } catch (_) {} }
        navigateToPage('admin-login.html');
        return null;
    }
}

async function logoutAdmin() {
    const sb = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    if (sb) { try { await sb.auth.signOut(); } catch (_) {} }
    navigateToPage('admin-login.html');
}

function switchAdminPanel(panel) {
    const panels = ['users', 'topups', 'support', 'promos', 'logs', 'settings'];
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

    if (panel === 'support' && typeof loadSupportThreads === 'function') loadSupportThreads();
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

async function updateAdminCredentials() {
    const newPass = document.getElementById('newAdminPass')?.value || '';
    if (newPass.length < 10) return alert('รหัสผ่านใหม่ต้องมีอย่างน้อย 10 ตัวอักษร');
    const sb = getSupabaseClient();
    if (!sb) return alert('ไม่พบการเชื่อมต่อ Supabase');
    const { error } = await sb.auth.updateUser({ password: newPass });
    if (error) return alert('เปลี่ยนรหัสผ่านไม่สำเร็จ: ' + error.message);
    document.getElementById('newAdminPass').value = '';
    alert('เปลี่ยนรหัสผ่าน Supabase Auth สำเร็จ กรุณาเก็บรหัสผ่านใหม่ให้ปลอดภัย');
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

async function loadAdminProfiles() {
    const sb = getSupabaseClient();
    const { data, error } = await sb.from('profiles')
        .select('id,email,full_name,role,balance,plan,suspended,created_at')
        .order('created_at', { ascending: false });
    if (error) throw error;
    const users = (data || []).map(p => ({
        id: p.id, uuid: p.id, email: p.email || '', fullName: p.full_name || '',
        role: p.role, balance: Number(p.balance || 0), plan: p.plan,
        suspended: Boolean(p.suspended), provider: 'Supabase Auth', createdAt: p.created_at
    }));
    saveUsersDB(users);
    return users;
}

async function loadTopupRequests() {
    const box = document.getElementById('adminTopupRequests');
    const sb = getSupabaseClient();
    if (!box || !sb) return;
    box.innerHTML = '<p class="text-sm text-slate-400">กำลังโหลด...</p>';
    try {
        const { data, error } = await sb.from('topup_requests')
            .select('id,user_id,amount,method,reference,status,created_at,expires_at,admin_note,reviewed_at,customer:profiles!topup_requests_user_id_fkey(email)')
            .order('created_at', { ascending: false })
            .limit(50);
        if (error) throw error;
        if (!data?.length) {
            box.innerHTML = '<p class="text-sm text-slate-400">ยังไม่มีคำขอเติมเงิน</p>';
            return;
        }
        const pending = data.filter(r => r.status === 'pending');
        const others = data.filter(r => r.status !== 'pending');
        const renderRow = (r) => {
            const email = r.customer?.email || r.user_id;
            const statusMap = {
                pending: 'รอตรวจสอบ',
                approved: 'อนุมัติแล้ว',
                rejected: 'ปฏิเสธ',
                expired: 'หมดอายุ'
            };
            const status = statusMap[r.status] || r.status;
            const color = r.status === 'pending' ? 'text-amber-300'
                : r.status === 'approved' ? 'text-emerald-300'
                : r.status === 'expired' ? 'text-slate-400'
                : 'text-rose-300';
            const created = new Date(r.created_at).toLocaleString('th-TH');
            const expires = r.expires_at ? new Date(r.expires_at).toLocaleString('th-TH') : '-';
            const isExpiredPending = r.status === 'pending' && r.expires_at && new Date(r.expires_at) < new Date();
            const note = r.admin_note ? `<p class="text-[11px] text-slate-400 mt-1">หมายเหตุ: ${escapeAdminText(r.admin_note)}</p>` : '';
            const actions = (r.status === 'pending' && !isExpiredPending) ? `
                <div class="flex flex-wrap gap-2 mt-2">
                  <button type="button" onclick="copyTopupRef('${escapeAdminText(r.reference)}')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-sky-300">คัดลอกเลขอ้างอิง</button>
                  <button type="button" onclick="reviewTopupRequest(${r.id}, true)" class="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-[11px] text-emerald-300 font-semibold">อนุมัติ</button>
                  <button type="button" onclick="reviewTopupRequest(${r.id}, false)" class="px-2.5 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 text-[11px] text-rose-300 font-semibold">ปฏิเสธ</button>
                </div>` : `
                <div class="flex flex-wrap gap-2 mt-2">
                  <button type="button" onclick="copyTopupRef('${escapeAdminText(r.reference)}')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-sky-300">คัดลอกเลขอ้างอิง</button>
                </div>`;
            return `<div class="bg-[#070b14] border border-slate-800 rounded-xl p-3 space-y-1">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <p class="font-semibold text-white">#${r.id} · ฿${Number(r.amount).toFixed(2)} · ${r.method === 'promptpay' ? 'PromptPay' : 'TrueMoney'}</p>
                  <p class="text-xs text-slate-400">${escapeAdminText(email)}</p>
                  <p class="text-[11px] text-slate-500 mt-0.5">ส่งเมื่อ ${created} · หมดอายุ ${expires}</p>
                  <p class="text-[11px] text-slate-300 mt-0.5 font-mono break-all">อ้างอิง: ${escapeAdminText(r.reference)}</p>
                  ${note}
                </div>
                <span class="text-xs font-semibold ${color} whitespace-nowrap">${isExpiredPending ? 'หมดเวลา (ยังไม่รีวิว)' : status}</span>
              </div>
              ${actions}
            </div>`;
        };
        box.innerHTML = `
          <div class="space-y-2">
            <p class="text-xs font-semibold text-amber-300">รอตรวจสอบ (${pending.length})</p>
            ${pending.length ? pending.map(renderRow).join('') : '<p class="text-xs text-slate-500">ไม่มีรายการรอ</p>'}
          </div>
          <div class="space-y-2 pt-3 border-t border-slate-800">
            <p class="text-xs font-semibold text-slate-400">ประวัติล่าสุด</p>
            ${others.length ? others.map(renderRow).join('') : '<p class="text-xs text-slate-500">ยังไม่มีประวัติ</p>'}
          </div>`;
    } catch (err) {
        box.innerHTML = '<p class="text-sm text-rose-400">โหลดไม่สำเร็จ: ' + (err?.message || 'error') + '</p>';
    }
}

function escapeAdminText(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function escapeHtml(value) { return escapeAdminText(value); }


async function reviewTopupRequest(requestId, approve) {
    let adminNote = null;
    if (approve) {
        if (!confirm('ยืนยันว่าตรวจสอบยอดเงินจริงจากบัญชีรับเงินแล้ว และต้องการอนุมัติคำขอ #' + requestId + ' หรือไม่?')) return;
        adminNote = prompt('หมายเหตุ (ไม่บังคับ) เช่น ตรวจพบยอดเข้าแล้ว', '') || null;
    } else {
        adminNote = prompt('ระบุเหตุผลที่ปฏิเสธ (บังคับ) เช่น ยอดไม่เข้า / เลขอ้างอิงไม่ตรง', '');
        if (adminNote === null) return;
        adminNote = (adminNote || '').trim();
        if (!adminNote) {
            alert('ต้องระบุเหตุผลเมื่อปฏิเสธ');
            return;
        }
        if (!confirm('ยืนยันปฏิเสธคำขอ #' + requestId + ' ?')) return;
    }
    const sb = getSupabaseClient();
    try {
        const { data, error } = await sb.rpc('review_topup_request', {
            p_request_id: requestId,
            p_approve: approve,
            p_admin_note: adminNote
        });
        if (error) throw error;
        if (!data?.ok) throw new Error(data?.message || 'ดำเนินการไม่สำเร็จ');
        alert(approve ? 'อนุมัติแล้ว เครดิตลูกค้าเพิ่มในฐานข้อมูลเรียบร้อย' : 'ปฏิเสธคำขอแล้ว');
        await loadTopupRequests();
        if (typeof loadAdminProfiles === 'function') await loadAdminProfiles();
        if (typeof renderAdminUsers === 'function') renderAdminUsers();
    } catch (err) {
        alert('ดำเนินการไม่สำเร็จ: ' + (err?.message || 'เกิดข้อผิดพลาด'));
    }
}

function copyTopupRef(ref) {
    if (!ref) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(ref).then(() => alert('คัดลอกเลขอ้างอิงแล้ว')).catch(() => {
            window.prompt('คัดลอกเลขอ้างอิงนี้', ref);
        });
    } else {
        window.prompt('คัดลอกเลขอ้างอิงนี้', ref);
    }
}

async function initAdminDashboard() {
    const admin = await requireAdminAuth();
    if (!admin) return;
    const nameEl = document.getElementById('adminSessionName');
    if (nameEl) nameEl.textContent = 'ผู้ดูแล: ' + admin.username;
    try {
        await loadAdminProfiles();
        renderAdminUsers();
        renderAdminPromoCodes();
        renderConnectionLogs();
        await loadTopupRequests();
        if (typeof fetchPromoCodesFromSupabase === 'function') {
            await fetchPromoCodesFromSupabase();
            renderAdminPromoCodes();
        }
    } catch (err) {
        alert('โหลดข้อมูลหลังบ้านไม่สำเร็จ: ' + (err?.message || 'ตรวจสอบ Supabase RLS'));
    }
}

async function sendAdminPasswordEmail() {
    const targetEmail = ALLOWED_ADMIN_EMAIL;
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


// ===== Live Support (Admin) =====
let adminSupportActiveThreadId = null;
let adminSupportChannel = null;
let adminSupportThreadsChannel = null;

function escapeSupportHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}

async function loadSupportThreads() {
    const box = document.getElementById('adminSupportThreadList');
    const sb = getSupabaseClient();
    if (!box || !sb) return;
    box.innerHTML = '<p class="p-3 text-sm text-slate-500">กำลังโหลด...</p>';
    try {
        const { data, error } = await sb.from('support_threads')
            .select('id,user_id,status,last_message_at,last_message_preview,admin_unread,customer:profiles!support_threads_user_id_fkey(email,full_name)')
            .order('last_message_at', { ascending: false })
            .limit(50);
        if (error) throw error;
        const list = data || [];
        const totalUnread = list.reduce((n, r) => n + Number(r.admin_unread || 0), 0);
        const badge = document.getElementById('adminSupportBadge');
        if (badge) {
            if (totalUnread > 0) {
                badge.textContent = String(totalUnread);
                badge.classList.remove('hidden');
            } else {
                badge.classList.add('hidden');
            }
        }
        if (!list.length) {
            box.innerHTML = '<p class="p-3 text-sm text-slate-500">ยังไม่มีห้องแชต</p>';
            return;
        }
        box.innerHTML = list.map(r => {
            const name = r.customer?.full_name || r.customer?.email || r.user_id;
            const active = Number(r.id) === Number(adminSupportActiveThreadId);
            const unread = Number(r.admin_unread || 0);
            return `<button type="button" onclick="openAdminSupportThread(${r.id})" class="w-full text-left px-3 py-3 hover:bg-slate-800/60 transition ${active ? 'bg-slate-800/80' : ''}">
                <div class="flex items-center justify-between gap-2">
                    <p class="text-sm font-semibold text-white truncate">${escapeSupportHtml(name)}</p>
                    ${unread ? `<span class="text-[10px] px-1.5 py-0.5 rounded-full bg-rose-500 text-white">${unread}</span>` : ''}
                </div>
                <p class="text-[11px] text-slate-400 truncate mt-0.5">${escapeSupportHtml(r.last_message_preview || '')}</p>
                <p class="text-[10px] text-slate-500 mt-1">${r.status} · ${new Date(r.last_message_at).toLocaleString('th-TH')}</p>
            </button>`;
        }).join('');
        subscribeSupportThreadList();
    } catch (err) {
        box.innerHTML = `<p class="p-3 text-sm text-rose-400">โหลดไม่สำเร็จ: ${escapeSupportHtml(err?.message || err)}</p>`;
    }
}

function subscribeSupportThreadList() {
    const sb = getSupabaseClient();
    if (!sb) return;
    if (adminSupportThreadsChannel) return;
    adminSupportThreadsChannel = sb.channel('admin-support-threads')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'support_threads' }, () => {
            loadSupportThreads();
        })
        .subscribe();
}

async function openAdminSupportThread(threadId) {
    adminSupportActiveThreadId = threadId;
    const sb = getSupabaseClient();
    if (!sb) return;
    await loadSupportThreads();
    const { data: thread } = await sb.from('support_threads')
        .select('id,status,user_id,customer:profiles!support_threads_user_id_fkey(email,full_name)')
        .eq('id', threadId)
        .maybeSingle();
    const title = document.getElementById('adminSupportChatTitle');
    const sub = document.getElementById('adminSupportChatSub');
    if (title) title.textContent = thread?.customer?.full_name || thread?.customer?.email || ('ห้อง #' + threadId);
    if (sub) sub.textContent = (thread?.customer?.email || '') + ' · สถานะ: ' + (thread?.status || '-');

    await loadAdminSupportMessages(threadId);
    await sb.rpc('mark_support_read', { p_thread_id: threadId, p_as_admin: true });
    await loadSupportThreads();

    if (adminSupportChannel) {
        try { sb.removeChannel(adminSupportChannel); } catch (_) {}
        adminSupportChannel = null;
    }
    adminSupportChannel = sb.channel('admin-support-msg-' + threadId)
        .on('postgres_changes', {
            event: 'INSERT',
            schema: 'public',
            table: 'support_messages',
            filter: 'thread_id=eq.' + threadId
        }, () => loadAdminSupportMessages(threadId))
        .subscribe();
}

async function loadAdminSupportMessages(threadId) {
    const box = document.getElementById('adminSupportMessages');
    const sb = getSupabaseClient();
    if (!box || !sb) return;
    const { data, error } = await sb.from('support_messages')
        .select('id,sender_role,body,image_url,created_at')
        .eq('thread_id', threadId)
        .order('created_at', { ascending: true })
        .limit(200);
    if (error) {
        box.innerHTML = `<p class="text-sm text-rose-400">${escapeSupportHtml(error.message)}</p>`;
        return;
    }
    const rows = data || [];
    box.innerHTML = rows.length ? rows.map(m => {
        const mine = m.sender_role === 'admin';
        const img = m.image_url ? `<img src="${escapeSupportHtml(m.image_url)}" class="mt-2 max-w-full rounded-lg" />` : '';
        return `<div class="flex ${mine ? 'justify-end' : 'justify-start'}">
            <div class="max-w-[85%] rounded-2xl px-3 py-2 text-sm ${mine ? 'bg-blue-600 text-white' : 'bg-slate-800 text-slate-100'}">
                <p class="text-[10px] opacity-70 mb-0.5">${m.sender_role}</p>
                <div>${escapeSupportHtml(m.body)}</div>
                ${img}
                <p class="text-[10px] opacity-60 mt-1">${new Date(m.created_at).toLocaleString('th-TH')}</p>
            </div>
        </div>`;
    }).join('') : '<p class="text-sm text-slate-500 text-center mt-8">ยังไม่มีข้อความ</p>';
    box.scrollTop = box.scrollHeight;
}

async function sendAdminSupportMessage(event) {
    event.preventDefault();
    if (!adminSupportActiveThreadId) return alert('เลือกห้องก่อน');
    const input = document.getElementById('adminSupportInput');
    const body = (input?.value || '').trim();
    if (!body) return;
    const sb = getSupabaseClient();
    const { data, error } = await sb.rpc('send_support_message', {
        p_thread_id: adminSupportActiveThreadId,
        p_body: body,
        p_image_url: null
    });
    if (error || !data?.ok) {
        alert('ส่งไม่สำเร็จ: ' + (error?.message || data?.message || ''));
        return;
    }
    input.value = '';
    await loadAdminSupportMessages(adminSupportActiveThreadId);
    await loadSupportThreads();
}

async function setSupportStatus(status) {
    if (!adminSupportActiveThreadId) return alert('เลือกห้องก่อน');
    const sb = getSupabaseClient();
    const { data, error } = await sb.rpc('set_support_thread_status', {
        p_thread_id: adminSupportActiveThreadId,
        p_status: status
    });
    if (error || !data?.ok) {
        alert('อัปเดตสถานะไม่สำเร็จ: ' + (error?.message || data?.message || ''));
        return;
    }
    await openAdminSupportThread(adminSupportActiveThreadId);
}

