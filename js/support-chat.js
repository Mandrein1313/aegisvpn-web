// SecureVPN Live Customer Support Chat Widget (Supabase + Local Fallback)
(function () {
    const STORAGE_KEY_PREFIX = 'svpn_support_chat_';
    const SOUND_PREF_KEY = 'svpn_sound_enabled';
    let currentUser = null;
    let supportThreadId = null;
    let isOpen = false;
    let isExpanded = false;
    let pollTimer = null;
    let realtimeChannel = null;
    let messages = [];
    let lastSoundMsgId = null;

    function getUser() {
        if (typeof getCurrentUser === 'function') {
            return getCurrentUser();
        }
        try {
            const raw = localStorage.getItem('svpn_current_user') || sessionStorage.getItem('svpn_current_user');
            return raw ? JSON.parse(raw) : null;
        } catch (_) {
            return null;
        }
    }

    function getSb() {
        return typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function formatTime(iso) {
        if (!iso) return '';
        try {
            const d = new Date(iso);
            return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) +
                ' • ' + d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
        } catch (_) {
            return '';
        }
    }

    function playIncomingSound() {
        try {
            if (localStorage.getItem(SOUND_PREF_KEY) === 'false') return;
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            const ctx = new Ctx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(660, ctx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
            gain.gain.setValueAtTime(0.08, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.19);
        } catch (_) {}
    }

    function getLocalKey(email) {
        return STORAGE_KEY_PREFIX + String(email || 'guest').toLowerCase();
    }

    function loadLocalMessages(email) {
        try {
            const raw = localStorage.getItem(getLocalKey(email));
            return raw ? JSON.parse(raw) : [];
        } catch (_) {
            return [];
        }
    }

    function saveLocalMessages(email, list) {
        try {
            localStorage.setItem(getLocalKey(email), JSON.stringify(list.slice(-100)));
        } catch (_) {}
    }

    function injectWidget() {
        if (document.getElementById('svpnSupportWidget')) return;

        const style = document.createElement('style');
        style.textContent = `
            #svpnSupportToggle {
                position: fixed;
                right: 16px;
                bottom: 76px;
                z-index: 9998;
                width: 52px;
                height: 52px;
                border-radius: 9999px;
                background: linear-gradient(135deg, #2563eb, #1d4ed8);
                color: #fff;
                border: 1px solid rgba(147, 197, 253, 0.35);
                box-shadow: 0 10px 25px rgba(37, 99, 235, 0.45);
                display: flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                transition: transform 0.2s ease, box-shadow 0.2s ease;
            }
            @media (min-width: 768px) {
                #svpnSupportToggle {
                    bottom: 24px;
                    right: 24px;
                }
            }
            #svpnSupportToggle:hover {
                transform: translateY(-2px) scale(1.04);
            }
            #svpnSupportBadge {
                position: absolute;
                top: -4px;
                right: -4px;
                min-width: 20px;
                height: 20px;
                padding: 0 5px;
                border-radius: 9999px;
                background: #ef4444;
                color: #fff;
                font-size: 11px;
                font-weight: 700;
                display: none;
                align-items: center;
                justify-content: center;
                border: 2px solid #070b14;
            }
            #svpnSupportBox {
                position: fixed;
                right: 16px;
                bottom: 138px;
                width: min(370px, calc(100vw - 32px));
                height: 460px;
                max-height: calc(100vh - 160px);
                z-index: 9999;
                background: #0d1424;
                border: 1px solid rgba(59, 130, 246, 0.35);
                border-radius: 20px;
                box-shadow: 0 20px 50px rgba(0, 0, 0, 0.75);
                display: none;
                flex-direction: column;
                overflow: hidden;
                transition: all 0.2s ease;
            }
            @media (min-width: 768px) {
                #svpnSupportBox {
                    bottom: 88px;
                    right: 24px;
                }
            }
            #svpnSupportBox.svpn-expanded {
                inset: 12px !important;
                right: 12px !important;
                bottom: 12px !important;
                width: calc(100vw - 24px) !important;
                height: calc(100vh - 24px) !important;
                max-height: calc(100vh - 24px) !important;
                border-radius: 18px;
                z-index: 10050;
            }
            #svpnSupportMessages::-webkit-scrollbar {
                width: 5px;
            }
            #svpnSupportMessages::-webkit-scrollbar-thumb {
                background: rgba(148, 163, 184, 0.25);
                border-radius: 9999px;
            }
        `;
        document.head.appendChild(style);

        const wrap = document.createElement('div');
        wrap.id = 'svpnSupportWidget';
        wrap.innerHTML = `
            <button id="svpnSupportToggle" type="button" title="แชทติดต่อแอดมิน">
                <svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/>
                </svg>
                <span id="svpnSupportBadge">0</span>
            </button>

            <div id="svpnSupportBox">
                <div class="px-4 py-3 bg-[#111b33] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
                    <div>
                        <div class="flex items-center gap-2">
                            <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
                            <h3 class="text-sm font-bold text-white">SecureVPN Support</h3>
                        </div>
                        <p class="text-[11px] text-slate-400">ทีมงานพร้อมช่วยเหลือ</p>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <button id="svpnSupportExpandBtn" type="button" title="ขยายหน้าจอแชท" class="px-2 py-1 rounded-lg bg-slate-800/90 hover:bg-blue-600 text-slate-200 text-xs flex items-center gap-1 transition">
                            <svg id="svpnExpandIcon" class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                                <path stroke-linecap="round" stroke-linejoin="round" d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4"/>
                            </svg>
                            <span id="svpnExpandLabel">ขยาย</span>
                        </button>
                        <button id="svpnSupportCloseBtn" type="button" title="ปิดหน้าต่างแชท" class="w-7 h-7 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center text-base">×</button>
                    </div>
                </div>

                <div id="svpnSupportMessages" class="flex-1 overflow-y-auto p-3.5 space-y-3 text-sm bg-[#090f1d]"></div>

                <div class="px-3 py-1.5 bg-[#0b1326] border-t border-slate-800/80 text-[11px] text-slate-400 flex items-center justify-between shrink-0">
                    <span>ออนไลน์ • ข้อความจะถูกส่งถึงทีมงาน</span>
                </div>

                <form id="svpnSupportForm" class="p-2.5 bg-[#0d1424] border-t border-slate-800 flex items-center gap-2 shrink-0">
                    <input type="file" id="svpnSupportImageInput" accept="image/*" class="hidden">
                    <input id="svpnSupportInput" type="text" placeholder="พิมพ์ข้อความของคุณ..." autocomplete="off"
                        class="flex-1 bg-[#070b14] border border-slate-700 focus:border-blue-500 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 outline-none">
                    <button id="svpnSupportImgBtn" type="button" class="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium shrink-0">รูป</button>
                    <button type="submit" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shrink-0">ส่ง</button>
                </form>
            </div>
        `;
        document.body.appendChild(wrap);

        document.getElementById('svpnSupportToggle').addEventListener('click', () => {
            setOpen(!isOpen);
        });
        document.getElementById('svpnSupportCloseBtn').addEventListener('click', () => {
            setOpen(false);
        });
        document.getElementById('svpnSupportExpandBtn').addEventListener('click', () => {
            setExpanded(!isExpanded);
        });
        document.getElementById('svpnSupportImgBtn').addEventListener('click', () => {
            document.getElementById('svpnSupportImageInput').click();
        });
        document.getElementById('svpnSupportImageInput').addEventListener('change', handleImageUpload);
        document.getElementById('svpnSupportForm').addEventListener('submit', handleSendSubmit);
    }

    function setExpanded(expand) {
        isExpanded = Boolean(expand);
        const box = document.getElementById('svpnSupportBox');
        const label = document.getElementById('svpnExpandLabel');
        const icon = document.getElementById('svpnExpandIcon');
        if (!box) return;

        if (isExpanded) {
            box.classList.add('svpn-expanded');
            if (label) label.textContent = 'ย่อ';
            if (icon) {
                icon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>';
            }
        } else {
            box.classList.remove('svpn-expanded');
            if (label) label.textContent = 'ขยาย';
            if (icon) {
                icon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4"/>';
            }
        }
        scrollToBottom();
    }

    function setOpen(open) {
        isOpen = Boolean(open);
        const box = document.getElementById('svpnSupportBox');
        if (!box) return;
        box.style.display = isOpen ? 'flex' : 'none';
        if (isOpen) {
            markAdminMessagesRead();
            updateBadge(0);
            renderMessages();
            scrollToBottom();
        }
    }

    window.openSupportChat = function () {
        setOpen(true);
    };

    function updateBadge(count) {
        const badge = document.getElementById('svpnSupportBadge');
        if (!badge) return;
        if (count > 0 && !isOpen) {
            badge.textContent = count > 99 ? '99+' : String(count);
            badge.style.display = 'flex';
        } else {
            badge.style.display = 'none';
        }
    }

    function scrollToBottom() {
        const container = document.getElementById('svpnSupportMessages');
        if (container) {
            container.scrollTop = container.scrollHeight;
        }
    }

    function renderMessages() {
        const container = document.getElementById('svpnSupportMessages');
        if (!container) return;
        const listHtml = messages.map(m => {
            const isAdmin = m.sender_role === 'admin' || m.sender_role === 'system';
            const imgHtml = m.image_url
                ? `<a href="${escapeHtml(m.image_url)}" target="_blank" rel="noopener"><img src="${escapeHtml(m.image_url)}" alt="แนบรูป" class="mt-1.5 rounded-xl max-h-52 border border-white/10"></a>`
                : '';
            const textHtml = m.body ? `<p class="whitespace-pre-wrap break-words">${escapeHtml(m.body)}</p>` : '';
            return `
                <div class="flex ${isAdmin ? 'justify-start' : 'justify-end'}">
                    <div class="max-w-[85%] rounded-2xl ${isAdmin ? 'rounded-tl-sm bg-slate-800/95 border border-slate-700 text-slate-100' : 'rounded-tr-sm bg-blue-600 text-white'} px-3.5 py-2.5 text-xs leading-relaxed shadow">
                        <p class="font-semibold ${isAdmin ? 'text-slate-300' : 'text-blue-100'} mb-1">${m.sender_role === 'system' ? 'ระบบ' : (isAdmin ? 'แอดมิน' : 'คุณ')}</p>
                        ${textHtml}
                        ${imgHtml}
                        <div class="flex items-center justify-between gap-3 mt-1">
                            <p class="text-[10px] opacity-70">${formatTime(m.created_at)}</p>
                            ${m.sender_role === 'customer' ? `<button type="button" data-delete-message="${Number(m.id)}" class="text-[10px] text-rose-300 hover:text-rose-200 underline">ลบข้อความ</button>` : ''}
                        </div>
                    </div>
                </div>`;
        }).join('');
        container.innerHTML = listHtml || '<p class="text-xs text-slate-500 text-center mt-8">เริ่มต้นสนทนากับทีมงานได้เลยครับ</p>';
        container.querySelectorAll('[data-delete-message]').forEach(button => {
            button.addEventListener('click', () => deleteOwnMessage(button.dataset.deleteMessage));
        });
        scrollToBottom();
    }

    async function markAdminMessagesRead() {
        const sb = getSb();
        if (!sb || !supportThreadId || !isOpen) return;
        try {
            await sb.rpc('mark_support_read', { p_thread_id: supportThreadId, p_as_admin: false });
        } catch (_) {}
    }

    async function ensureSupportThread() {
        const sb = getSb();
        if (!sb) throw new Error('ไม่พบการเชื่อมต่อ Supabase');
        const { data, error } = await sb.rpc('open_support_thread');
        if (error) throw error;
        if (!data?.ok || !data?.thread_id) throw new Error(data?.message || 'เปิดห้องแชตไม่สำเร็จ');
        supportThreadId = data.thread_id;
        return supportThreadId;
    }

    async function fetchMessages() {
        if (!currentUser?.email) return;
        const sb = getSb();
        if (!sb) {
            const box = document.getElementById('svpnSupportMessages');
            if (box) box.innerHTML = '<p class="text-xs text-rose-400 text-center">ไม่สามารถเชื่อมต่อระบบแชตได้ กรุณาลองใหม่ภายหลัง</p>';
            return;
        }
        try {
            if (!supportThreadId) await ensureSupportThread();
            const { data, error } = await sb.from('support_messages')
                .select('id,thread_id,sender_id,sender_role,body,image_url,created_at')
                .eq('thread_id', supportThreadId)
                .order('created_at', { ascending: true })
                .limit(200);
            if (error) throw error;
            const previousLatest = messages.length ? messages[messages.length - 1]?.id : null;
            messages = Array.isArray(data) ? data : [];
            const latest = messages[messages.length - 1];
            if (latest && latest.sender_role === 'admin' && latest.id !== previousLatest && previousLatest !== null) playIncomingSound();
            renderMessages();
            if (isOpen) await markAdminMessagesRead();
            const { data: threadState } = await sb.from('support_threads')
                .select('user_unread').eq('id', supportThreadId).maybeSingle();
            updateBadge(isOpen ? 0 : Number(threadState?.user_unread || 0));
        } catch (err) {
            const box = document.getElementById('svpnSupportMessages');
            if (box) box.innerHTML = `<p class="text-xs text-rose-400 text-center">โหลดแชตไม่สำเร็จ: ${escapeHtml(err?.message || err)}</p>`;
        }
    }

    async function deleteOwnMessage(messageId) {
        if (!messageId || !supportThreadId) return;
        if (!window.confirm('ต้องการลบข้อความนี้ใช่ไหม? การลบไม่สามารถกู้คืนได้')) return;
        const sb = getSb();
        if (!sb) return alert('ไม่สามารถเชื่อมต่อระบบแชตได้ กรุณาลองใหม่');
        try {
            const { data, error } = await sb.rpc('delete_own_support_message', {
                p_message_id: Number(messageId)
            });
            if (error) throw error;
            if (!data?.ok) throw new Error(data?.message || 'ลบข้อความไม่สำเร็จ');
            await fetchMessages();
        } catch (err) {
            alert('ลบข้อความไม่สำเร็จ: ' + (err?.message || err));
        }
    }

    async function sendSupportMessage(text, imageUrl = null) {
        if (!currentUser?.email) {
            alert('กรุณาเข้าสู่ระบบก่อนแชทกับแอดมิน');
            window.location.href = 'login.html';
            return;
        }
        const cleanText = String(text || '').trim();
        if (!cleanText && !imageUrl) return;
        const sb = getSb();
        if (!sb) return alert('ไม่สามารถเชื่อมต่อระบบแชตได้ กรุณาลองใหม่');
        try {
            if (!supportThreadId) await ensureSupportThread();
            const { data, error } = await sb.rpc('send_support_message', {
                p_thread_id: supportThreadId,
                p_body: cleanText,
                p_image_url: imageUrl
            });
            if (error) throw error;
            if (!data?.ok) throw new Error(data?.message || 'ส่งข้อความไม่สำเร็จ');
            await fetchMessages();
        } catch (err) {
            alert('ส่งข้อความไม่สำเร็จ: ' + (err?.message || err));
        }
    }

    async function handleSendSubmit(e) {
        e.preventDefault();
        const input = document.getElementById('svpnSupportInput');
        if (!input) return;
        const val = input.value;
        if (!val.trim()) return;
        input.value = '';
        await sendSupportMessage(val, null);
    }

    function handleImageUpload(e) {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        if (!file.type.startsWith('image/')) {
            alert('กรุณาเลือกไฟล์รูปภาพเท่านั้น');
            return;
        }
        const reader = new FileReader();
        reader.onload = function (ev) {
            const img = new Image();
            img.onload = async function () {
                const canvas = document.createElement('canvas');
                const maxSide = 900;
                let w = img.width;
                let h = img.height;
                if (w > maxSide || h > maxSide) {
                    if (w > h) {
                        h = Math.round((h * maxSide) / w);
                        w = maxSide;
                    } else {
                        w = Math.round((w * maxSide) / h);
                        h = maxSide;
                    }
                }
                canvas.width = w;
                canvas.height = h;
                canvas.getContext('2d').drawImage(img, 0, 0, w, h);
                const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
                await sendSupportMessage('', dataUrl);
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    }

    function initSupportChat() {
        currentUser = getUser();
        if (!currentUser) return;

        injectWidget();
        fetchMessages();

        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(fetchMessages, 5000);

        const sb = getSb();
        if (sb) {
            ensureSupportThread().then(threadId => {
                if (realtimeChannel) { try { sb.removeChannel(realtimeChannel); } catch (_) {} }
                realtimeChannel = sb.channel('support-chat-thread-' + threadId)
                    .on('postgres_changes', {
                        event: 'INSERT', schema: 'public', table: 'support_messages',
                        filter: 'thread_id=eq.' + threadId
                    }, () => fetchMessages())
                    .subscribe();
                fetchMessages();
            }).catch(err => {
                const box = document.getElementById('svpnSupportMessages');
                if (box) box.innerHTML = `<p class="text-xs text-rose-400 text-center">เริ่มแชตไม่ได้: ${escapeHtml(err?.message || err)}</p>`;
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSupportChat);
    } else {
        initSupportChat();
    }
})();
