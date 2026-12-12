// SecureVPN Live Support — customer floating chat widget
(function () {
    if (window.__svpnSupportChatLoaded) return;
    window.__svpnSupportChatLoaded = true;

    const GREET_SHOWN_KEY = 'svpn_support_greet_v1';

    function getSb() {
        if (typeof getSupabaseClient === 'function') return getSupabaseClient();
        return window._securevpnSbClient || window.supabaseClient || null;
    }

    function esc(s) {
        return String(s ?? '').replace(/[&<>"']/g, (c) => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
        ));
    }

    function fmtTime(iso) {
        try {
            return new Date(iso).toLocaleString('th-TH', {
                hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short'
            });
        } catch (_) {
            return '';
        }
    }

    const state = {
        open: false,
        threadId: null,
        loading: false,
        messages: [],
        channel: null,
        unread: 0
    };

    function ensureUi() {
        if (document.getElementById('svpnSupportRoot')) return;

        const root = document.createElement('div');
        root.id = 'svpnSupportRoot';
        root.innerHTML = `
<style>
#svpnSupportRoot{position:fixed;right:16px;bottom:16px;z-index:9999;font-family:Prompt,system-ui,sans-serif}
#svpnSupportBtn{width:56px;height:56px;border-radius:9999px;border:0;background:linear-gradient(135deg,#2563eb,#7c3aed);color:#fff;box-shadow:0 10px 30px rgba(37,99,235,.45);cursor:pointer;display:flex;align-items:center;justify-content:center;position:relative}
#svpnSupportBtn:hover{filter:brightness(1.08)}
#svpnSupportBadge{position:absolute;top:-4px;right:-4px;min-width:20px;height:20px;padding:0 6px;border-radius:9999px;background:#f43f5e;color:#fff;font-size:11px;font-weight:700;display:none;align-items:center;justify-content:center}
#svpnSupportPanel{width:min(360px,calc(100vw - 24px));height:min(520px,calc(100vh - 100px));background:#0d1424;border:1px solid #1e293b;border-radius:20px;box-shadow:0 20px 50px rgba(0,0,0,.45);display:none;flex-direction:column;overflow:hidden;margin-bottom:12px}
#svpnSupportPanel.open{display:flex}
#svpnSupportHead{padding:14px 16px;background:#111827;border-bottom:1px solid #1f2937;display:flex;align-items:center;justify-content:space-between;gap:8px}
#svpnSupportHead h3{margin:0;color:#fff;font-size:14px;font-weight:700}
#svpnSupportHead p{margin:2px 0 0;color:#94a3b8;font-size:11px}
#svpnSupportClose{border:0;background:transparent;color:#94a3b8;cursor:pointer;font-size:18px;line-height:1}
#svpnSupportBody{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px;background:#070b14}
.svpn-msg-row{display:flex;width:100%}
.svpn-msg-row.customer{justify-content:flex-end}
.svpn-msg-row.admin,.svpn-msg-row.system{justify-content:flex-start}
.svpn-msg{max-width:85%;padding:8px 12px;border-radius:14px;font-size:13px;line-height:1.45;word-break:break-word}
.svpn-msg.customer{background:#2563eb;color:#fff;border-bottom-right-radius:4px}
.svpn-msg.admin{background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-bottom-left-radius:4px}
.svpn-msg.system{background:#0f172a;color:#93c5fd;border:1px dashed #334155;border-bottom-left-radius:4px;font-size:12px}
.svpn-msg .who{display:block;font-size:10px;font-weight:700;margin-bottom:2px;opacity:.85}
.svpn-msg .meta{display:block;margin-top:4px;font-size:10px;opacity:.7}
.svpn-msg img{display:block;max-width:100%;border-radius:10px;margin-top:6px}
#svpnSupportForm{display:flex;gap:8px;padding:10px;border-top:1px solid #1e293b;background:#0d1424}
#svpnSupportInput{flex:1;border:1px solid #334155;background:#070b14;color:#fff;border-radius:12px;padding:10px 12px;font-size:13px;outline:none}
#svpnSupportInput:focus{border-color:#3b82f6}
#svpnSupportSend,#svpnSupportImgBtn{border:0;border-radius:12px;padding:0 12px;cursor:pointer;font-size:12px;font-weight:700}
#svpnSupportSend{background:#2563eb;color:#fff}
#svpnSupportImgBtn{background:#1e293b;color:#cbd5e1}
#svpnSupportStatus{font-size:11px;color:#64748b;padding:0 12px 8px;background:#0d1424}
</style>
<div id="svpnSupportPanel" aria-live="polite">
  <div id="svpnSupportHead">
    <div>
      <h3>SecureVPN Support</h3>
      <p id="svpnSupportOnline">ทีมงานพร้อมช่วยเหลือ</p>
    </div>
    <button type="button" id="svpnSupportClose" aria-label="ปิด">×</button>
  </div>
  <div id="svpnSupportBody"></div>
  <div id="svpnSupportStatus">เข้าสู่ระบบเพื่อคุยกับแอดมิน</div>
  <form id="svpnSupportForm">
    <input id="svpnSupportInput" type="text" maxlength="2000" placeholder="พิมพ์ข้อความของคุณ..." autocomplete="off" />
    <button type="button" id="svpnSupportImgBtn" title="แนบลิงก์รูป">รูป</button>
    <button type="submit" id="svpnSupportSend">ส่ง</button>
  </form>
</div>
<button type="button" id="svpnSupportBtn" aria-label="แชตกับแอดมิน">
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a4 4 0 01-4 4H8l-5 3V7a4 4 0 014-4h10a4 4 0 014 4z"/></svg>
  <span id="svpnSupportBadge">0</span>
</button>`;
        document.body.appendChild(root);

        document.getElementById('svpnSupportBtn').onclick = () => togglePanel(true);
        document.getElementById('svpnSupportClose').onclick = () => togglePanel(false);
        document.getElementById('svpnSupportForm').onsubmit = onSend;
        document.getElementById('svpnSupportImgBtn').onclick = onAttachImage;
    }

    function setBadge(n) {
        state.unread = n;
        const badge = document.getElementById('svpnSupportBadge');
        if (!badge) return;
        if (n > 0) {
            badge.style.display = 'flex';
            badge.textContent = String(n > 99 ? '99+' : n);
        } else {
            badge.style.display = 'none';
        }
    }

    function renderMessages() {
        const body = document.getElementById('svpnSupportBody');
        if (!body) return;
        if (!state.messages.length) {
            body.innerHTML = '<p style="color:#64748b;font-size:12px;text-align:center;margin-top:24px">ยังไม่มีข้อความ</p>';
            return;
        }
        body.innerHTML = state.messages.map((m) => {
            const role = m.sender_role || 'system';
            const who = role === 'customer' ? 'คุณ' : (role === 'admin' ? 'แอดมิน' : 'ระบบ');
            const img = m.image_url
                ? `<img src="${esc(m.image_url)}" alt="แนบมา" loading="lazy" />`
                : '';
            return `<div class="svpn-msg-row ${esc(role)}"><div class="svpn-msg ${esc(role)}"><span class="who">${who}</span>${esc(m.body)}${img}<span class="meta">${fmtTime(m.created_at)}</span></div></div>`;
        }).join('');
        body.scrollTop = body.scrollHeight;
    }

    async function ensureAuthUser() {
        const sb = getSb();
        if (!sb) return null;
        const { data } = await sb.auth.getSession();
        return data?.session?.user || null;
    }

    async function openThread() {
        const sb = getSb();
        const user = await ensureAuthUser();
        const status = document.getElementById('svpnSupportStatus');
        if (!sb || !user) {
            if (status) status.textContent = 'กรุณาเข้าสู่ระบบก่อนเริ่มแชตกับแอดมิน';
            return false;
        }
        if (status) status.textContent = 'เชื่อมต่อห้องแชต...';
        const { data, error } = await sb.rpc('open_support_thread');
        if (error || !data?.ok) {
            if (status) status.textContent = 'เปิดห้องแชตไม่สำเร็จ: ' + (error?.message || data?.message || '');
            return false;
        }
        state.threadId = data.thread_id;
        setBadge(Number(data.user_unread || 0));
        if (status) status.textContent = 'ออนไลน์ • ข้อความจะถูกส่งถึงทีมงาน';
        await loadMessages();
        await subscribeRealtime();
        await sb.rpc('mark_support_read', { p_thread_id: state.threadId, p_as_admin: false });
        setBadge(0);
        return true;
    }

    async function loadMessages() {
        const sb = getSb();
        if (!sb || !state.threadId) return;
        const { data, error } = await sb
            .from('support_messages')
            .select('id,sender_role,body,image_url,created_at')
            .eq('thread_id', state.threadId)
            .order('created_at', { ascending: true })
            .limit(100);
        if (error) return;
        state.messages = data || [];
        renderMessages();
    }

    async function subscribeRealtime() {
        const sb = getSb();
        if (!sb || !state.threadId) return;
        if (state.channel) {
            try { sb.removeChannel(state.channel); } catch (_) {}
            state.channel = null;
        }
        state.channel = sb
            .channel('support-msg-' + state.threadId)
            .on('postgres_changes', {
                event: 'INSERT',
                schema: 'public',
                table: 'support_messages',
                filter: 'thread_id=eq.' + state.threadId
            }, (payload) => {
                const row = payload.new;
                if (!row) return;
                if (state.messages.some((m) => Number(m.id) === Number(row.id))) return;
                state.messages.push(row);
                renderMessages();
                if (!state.open && row.sender_role === 'admin') {
                    setBadge((state.unread || 0) + 1);
                }
                if (state.open && row.sender_role === 'admin') {
                    const sbc = getSb();
                    if (sbc) sbc.rpc('mark_support_read', { p_thread_id: state.threadId, p_as_admin: false });
                    setBadge(0);
                }
            })
            .subscribe();
    }

    async function togglePanel(forceOpen) {
        ensureUi();
        const panel = document.getElementById('svpnSupportPanel');
        state.open = typeof forceOpen === 'boolean' ? forceOpen : !state.open;
        if (state.open) {
            panel.classList.add('open');
            await openThread();
        } else {
            panel.classList.remove('open');
        }
    }

    async function onSend(e) {
        e.preventDefault();
        const input = document.getElementById('svpnSupportInput');
        const body = (input?.value || '').trim();
        if (!body) return;
        if (!state.threadId) {
            const ok = await openThread();
            if (!ok) return;
        }
        const sb = getSb();
        const { data, error } = await sb.rpc('send_support_message', {
            p_thread_id: state.threadId,
            p_body: body,
            p_image_url: null
        });
        if (error || !data?.ok) {
            alert('ส่งไม่สำเร็จ: ' + (error?.message || data?.message || ''));
            return;
        }
        input.value = '';
        // realtime will append; optimistic if needed
        await loadMessages();
    }

    function onAttachImage() {
        const url = prompt('วางลิงก์รูปภาพ (เช่น สลิปจากไดรฟ์/โฮสต์รูป)');
        if (!url || !/^https?:\/\//i.test(url.trim())) {
            if (url !== null) alert('กรุณาใส่ลิงก์ที่ขึ้นต้นด้วย http');
            return;
        }
        const input = document.getElementById('svpnSupportInput');
        if (input && !input.value.trim()) input.value = 'ส่งรูปสลิป/หลักฐาน';
        const body = (document.getElementById('svpnSupportInput')?.value || 'ส่งรูปภาพ').trim();
        (async () => {
            if (!state.threadId) {
                const ok = await openThread();
                if (!ok) return;
            }
            const sb = getSb();
            const { data, error } = await sb.rpc('send_support_message', {
                p_thread_id: state.threadId,
                p_body: body,
                p_image_url: url.trim()
            });
            if (error || !data?.ok) {
                alert('ส่งรูปไม่สำเร็จ: ' + (error?.message || data?.message || ''));
                return;
            }
            const inputEl = document.getElementById('svpnSupportInput');
            if (inputEl) inputEl.value = '';
            await loadMessages();
        })();
    }

    function boot() {
        ensureUi();
        // soft greet once per browser
        try {
            if (!sessionStorage.getItem(GREET_SHOWN_KEY)) {
                sessionStorage.setItem(GREET_SHOWN_KEY, '1');
                // do not auto-open aggressively; just keep badge clear
            }
        } catch (_) {}
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.svpnOpenSupportChat = () => togglePanel(true);
})();
