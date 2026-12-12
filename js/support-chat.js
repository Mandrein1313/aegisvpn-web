// SecureVPN Live Customer Support Chat Widget (Supabase + Local Fallback)
(function () {
    const STORAGE_KEY_PREFIX = 'svpn_support_chat_';
    const SOUND_PREF_KEY = 'svpn_sound_enabled';
    let currentUser = null;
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

        const welcomeHtml = `
            <div class="flex justify-start">
                <div class="max-w-[85%] rounded-2xl rounded-tl-sm bg-slate-800/90 border border-slate-700/80 px-3.5 py-2.5 text-xs text-slate-200 leading-relaxed">
                    <p class="font-semibold text-blue-300 mb-1">แอดมิน</p>
                    <p>สวัสดีครับ ยินดีต้อนรับสู่ SecureVPN Support มีอะไรให้ทีมงานช่วยเหลือไหมครับ?</p>
                </div>
            </div>
        `;

        const listHtml = messages.map(m => {
            const isAdmin = m.sender === 'admin';
            const imgHtml = m.image_url
                ? `<a href="${escapeHtml(m.image_url)}" target="_blank" rel="noopener"><img src="${escapeHtml(m.image_url)}" alt="แนบรูป" class="mt-1.5 rounded-xl max-h-52 border border-white/10"></a>`
                : '';
            const textHtml = m.message ? `<p class="whitespace-pre-wrap break-words">${escapeHtml(m.message)}</p>` : '';

            if (isAdmin) {
                return `
                    <div class="flex justify-start">
                        <div class="max-w-[85%] rounded-2xl rounded-tl-sm bg-slate-800/95 border border-slate-700 px-3.5 py-2.5 text-xs text-slate-100 leading-relaxed">
                            <p class="font-semibold text-slate-300 mb-1">แอดมิน</p>
                            ${textHtml}
                            ${imgHtml}
                            <p class="text-[10px] text-slate-400 mt-1">${formatTime(m.created_at)}</p>
                        </div>
                    </div>
                `;
            }

            return `
                <div class="flex justify-end">
                    <div class="max-w-[85%] rounded-2xl rounded-tr-sm bg-blue-600 px-3.5 py-2.5 text-xs text-white leading-relaxed shadow">
                        <p class="font-semibold text-blue-100 mb-1">คุณ</p>
                        ${textHtml}
                        ${imgHtml}
                        <p class="text-[10px] text-blue-200/80 mt-1">${formatTime(m.created_at)}</p>
                    </div>
                </div>
            `;
        }).join('');

        container.innerHTML = welcomeHtml + listHtml;
        scrollToBottom();
    }

    async function markAdminMessagesRead() {
        if (!currentUser?.email) return;
        const sb = getSb();
        if (!sb) return;
        try {
            await sb
                .from('support_messages')
                .update({ is_read: true })
                .eq('user_email', currentUser.email.toLowerCase())
                .eq('sender', 'admin')
                .eq('is_read', false);
        } catch (_) {}
    }

    async function fetchMessages() {
        if (!currentUser?.email) return;
        const email = currentUser.email.toLowerCase();
        const sb = getSb();

        if (sb) {
            try {
                const { data, error } = await sb
                    .from('support_messages')
                    .select('*')
                    .eq('user_email', email)
                    .order('created_at', { ascending: true })
                    .limit(100);

                if (!error && Array.isArray(data)) {
                    const prevCount = messages.length;
                    messages = data;
                    saveLocalMessages(email, messages);

                    const unreadAdmin = messages.filter(m => m.sender === 'admin' && !m.is_read).length;
                    updateBadge(unreadAdmin);

                    const latest = messages[messages.length - 1];
                    if (latest && latest.sender === 'admin' && latest.id !== lastSoundMsgId && prevCount > 0) {
                        lastSoundMsgId = latest.id;
                        playIncomingSound();
                    } else if (latest) {
                        lastSoundMsgId = latest.id;
                    }

                    if (isOpen) {
                        renderMessages();
                        if (unreadAdmin > 0) markAdminMessagesRead();
                    }
                    return;
                }
            } catch (_) {}
        }

        messages = loadLocalMessages(email);
        if (isOpen) renderMessages();
    }

    async function sendSupportMessage(text, imageUrl = null) {
        if (!currentUser?.email) {
            alert('กรุณาเข้าสู่ระบบก่อนแชทกับแอดมิน');
            window.location.href = 'login.html';
            return;
        }

        const cleanText = String(text || '').trim();
        if (!cleanText && !imageUrl) return;

        const email = currentUser.email.toLowerCase();
        const payload = {
            user_id: currentUser.id || null,
            user_email: email,
            user_name: currentUser.fullName || currentUser.full_name || email.split('@')[0],
            sender: 'customer',
            message: cleanText,
            image_url: imageUrl,
            is_read: false
        };

        const optimistic = {
            ...payload,
            id: 'tmp_' + Date.now(),
            created_at: new Date().toISOString()
        };
        messages.push(optimistic);
        saveLocalMessages(email, messages);
        renderMessages();

        const sb = getSb();
        if (sb) {
            try {
                await sb.from('support_messages').insert(payload);
                await fetchMessages();
            } catch (_) {}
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
        if (sb && !realtimeChannel) {
            try {
                realtimeChannel = sb
                    .channel('support-chat-' + currentUser.email.toLowerCase())
                    .on('postgres_changes', {
                        event: '*',
                        schema: 'public',
                        table: 'support_messages',
                        filter: 'user_email=eq.' + currentUser.email.toLowerCase()
                    }, () => {
                        fetchMessages();
                    })
                    .subscribe();
            } catch (_) {}
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initSupportChat);
    } else {
        initSupportChat();
    }
})();
