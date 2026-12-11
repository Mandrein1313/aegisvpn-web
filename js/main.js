const servers = [
    { name: '🇹🇭 Thailand - Bangkok #1', ip: '103.253.72.18', ping: '12 ms', load: 28, tag: 'แนะนำ' },
    { name: '🇸🇬 Singapore - Jurong #2', ip: '128.199.140.91', ping: '24 ms', load: 41, tag: 'เล่นเกม' },
    { name: '🇯🇵 Japan - Tokyo #1', ip: '45.32.55.102', ping: '68 ms', load: 35, tag: 'สตรีมมิ่ง' },
    { name: '🇺🇸 USA - Los Angeles #1', ip: '104.238.151.44', ping: '165 ms', load: 52, tag: 'Global' }
];

let isConnected = false;
let selectedServer = servers[0];

function renderServers() {
    const el = document.getElementById('serverList');
    if (!el) return;
    el.innerHTML = servers.map((s, idx) => {
        const active = selectedServer.name === s.name;
        return `
        <button onclick="selectServer(${idx})" class="text-left p-5 rounded-3xl bg-[#0d1424] border ${active ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-800'} hover:border-blue-500/60 transition space-y-3">
            <div class="flex items-center justify-between gap-2">
                <span class="px-2.5 py-0.5 rounded-full text-[11px] font-medium ${active ? 'bg-blue-500/20 text-blue-300' : 'bg-slate-800 text-slate-400'}">${s.tag}</span>
                <span class="text-xs font-mono font-bold text-emerald-400">${s.ping}</span>
            </div>
            <div class="font-bold text-white text-sm sm:text-base">${s.name}</div>
            <div class="space-y-1.5">
                <div class="flex justify-between text-[11px] text-slate-400">
                    <span>โหลดเซิร์ฟเวอร์</span>
                    <span>${s.load}%</span>
                </div>
                <div class="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div class="h-full bg-gradient-to-r from-blue-500 to-cyan-400 rounded-full" style="width: ${s.load}%"></div>
                </div>
            </div>
        </button>`;
    }).join('');
}

function selectServer(idx) {
    selectedServer = servers[idx];
    document.getElementById('simServer').textContent = selectedServer.name;
    document.getElementById('simPing').textContent = selectedServer.ping;
    if (isConnected) {
        document.getElementById('simIp').textContent = selectedServer.ip + ' (VPN)';
    }
    renderServers();
}

function toggleSimConnection() {
    isConnected = !isConnected;
    const statusText = document.getElementById('simStatusText');
    const badge = document.getElementById('simBadge');
    const btn = document.getElementById('simToggleBtn');
    const btnLabel = document.getElementById('simBtnLabel');
    const ipEl = document.getElementById('simIp');

    if (isConnected) {
        if (window.playUiSound) playUiSound('connect');
        statusText.textContent = 'เชื่อมต่อปลอดภัยแล้ว (Protected)';
        statusText.className = 'text-base font-bold text-emerald-400 mt-0.5';
        badge.textContent = 'CONNECTED';
        badge.className = 'px-3 py-1 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/25';
        btn.className = 'w-28 h-28 rounded-full bg-blue-600/20 border-4 border-emerald-400 flex flex-col items-center justify-center transition-all duration-300 shadow-xl shadow-emerald-500/20';
        btnLabel.textContent = 'ตัดการเชื่อมต่อ';
        ipEl.textContent = selectedServer.ip + ' (VPN)';

        const u = getCurrentUser();
        const logs = JSON.parse(localStorage.getItem('svpn_connection_logs') || '[]');
        const nowStr = new Date().toLocaleString('sv-SE') + ' +07';
        logs.unshift({
            sessionId: 'SES-' + Math.floor(10000 + Math.random() * 90000),
            user: u ? u.email : 'guest_visitor@securevpn.local',
            authMethod: u ? (u.provider || 'Email') : 'Guest Simulator',
            startTime: nowStr,
            endTime: 'กำลังเชื่อมต่อ',
            clientIp: '184.22.104.88:' + Math.floor(40000 + Math.random() * 20000),
            server: selectedServer.ip + ':51820',
            protocol: 'WireGuard / SSH (UDP/TCP)',
            traffic: '12.4 MB / 2.1 MB',
            status: 'CONNECTED'
        });
        localStorage.setItem('svpn_connection_logs', JSON.stringify(logs.slice(0, 50)));
    } else {
        if (window.playUiSound) playUiSound('disconnect');
        statusText.textContent = 'ไม่ได้ป้องกัน (Unprotected)';
        statusText.className = 'text-base font-bold text-rose-400 mt-0.5';
        badge.textContent = 'OFFLINE';
        badge.className = 'px-3 py-1 rounded-full text-[11px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/25';
        btn.className = 'w-28 h-28 rounded-full bg-[#0d1424] border-4 border-slate-700 hover:border-blue-500 flex flex-col items-center justify-center transition-all duration-300 shadow-lg';
        btnLabel.textContent = 'เชื่อมต่อ';
        ipEl.textContent = '184.22.xx.xx (จริง)';
    }
}

const currentUser = getCurrentUser();
if (currentUser) {
    const navAuth = document.getElementById('navAuthArea');
    if (navAuth) {
        const bal = Number(currentUser.balance || 0).toFixed(2);
        navAuth.className = 'flex items-center gap-2';
        navAuth.innerHTML = `
            <a href="topup.html" id="navCreditBadge" title="คลิกเพื่อเติมเงิน" class="px-3 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-xs sm:text-sm font-bold hover:bg-emerald-500/25 transition whitespace-nowrap">
                ฿${bal}
            </a>
            <a href="dashboard.html" class="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold shadow-lg shadow-blue-600/25 transition whitespace-nowrap">
                แดชบอร์ด
            </a>
        `;
    }
}

renderServers();
