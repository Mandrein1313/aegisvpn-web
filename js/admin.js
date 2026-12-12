// ===== Live Support (Admin - Compatible with Threads RPC & Direct support_messages) =====
let adminSupportActiveThreadId = null;
let adminSupportActiveEmail = null;
let adminSupportActiveUserId = null;
let adminSupportRoomsCache = [];
let adminSupportChannel = null;
let adminSupportThreadsChannel = null;

function escapeSupportHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[ch]));
}

function formatSupportDateTime(iso) {
    if (!iso) return '';
    try {
        return new Date(iso).toLocaleString('th-TH');
    } catch (_) {
        return String(iso);
    }
}

async function loadSupportThreads() {
    const box = document.getElementById('adminSupportThreadList');
    const sb = getSupabaseClient();
    if (!box || !sb) return;

    if (!box.dataset.loadedOnce) {
        box.innerHTML = '<p class="p-3 text-sm text-slate-500">กำลังโหลด...</p>';
    }

    try {
        // 1. ลองดึงจาก support_threads ก่อน
        const { data: threadData, error: threadError } = await sb.from('support_threads')
            .select('id,user_id,status,last_message_at,last_message_preview,admin_unread,customer:profiles!support_threads_user_id_fkey(email,full_name)')
            .order('last_message_at', { ascending: false })
            .limit(50);

        if (!threadError && Array.isArray(threadData) && threadData.length > 0) {
            adminSupportRoomsCache = threadData.map(r => ({
                id: r.id,
                userId: r.user_id || null,
                email: (r.customer?.email || '').toLowerCase(),
                name: r.customer?.full_name || r.customer?.email || r.user_id,
                status: r.status || 'open',
                last_message_at: r.last_message_at,
                last_message_preview: r.last_message_preview || '',
                unread: Number(r.admin_unread || 0)
            }));

            const totalUnread = adminSupportRoomsCache.reduce((n, r) => n + r.unread, 0);
            const badge = document.getElementById('adminSupportBadge');
            if (badge) {
                if (totalUnread > 0) {
                    badge.textContent = String(totalUnread);
                    badge.classList.remove('hidden');
                } else {
                    badge.classList.add('hidden');
                }
            }

            box.innerHTML = adminSupportRoomsCache.map(r => {
                const active = adminSupportActiveThreadId && Number(r.id) === Number(adminSupportActiveThreadId);
                return `<button type="button" onclick="openAdminSupportThread(${r.id}, '${escapeSupportHtml(r.email)}')" class="w-full text-left px-3 py-3 hover:bg-slate-800/60 transition ${active ? 'bg-slate-800/80 border-l-2 border-amber-400' : ''}">
                    <div class="flex items-center justify-between gap-2">
                        <p class="text-sm font-semibold text-white truncate">${escapeSupportHtml(r.name)}</p>
                        ${r.unread ? `<span class="text-[10px] px-1.5 py-0.5 rounded-full bg-rose-500 text-white">${r.unread}</span>` : ''}
                    </div>
                    <p class="text-[11px] text-slate-400 truncate mt-0.5">${escapeSupportHtml(r.last_message_preview || '')}</p>
                    <p class="text-[10px] text-slate-500 mt-1">${escapeSupportHtml(r.status)} · ${formatSupportDateTime(r.last_message_at)}</p>
                </button>`;
            }).join('');

            box.dataset.loadedOnce = '1';
            subscribeSupportThreadList();
            return;
        }

        // 2. Fallback: จัดกลุ่มห้องสนทนาจากตาราง support_messages โดยตรง
        const { data: msgRows, error: msgError } = await sb.from('support_messages')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(200);

        if (msgError) throw msgError;

        const mapByEmail = new Map();
        (msgRows || []).forEach(m => {
            const emailKey = String(m.user_email || m.user_id || 'unknown').toLowerCase();
            const textBody = m.message ?? m.body ?? (m.image_url ? '[ส่งรูปภาพ]' : '');
            const senderRole = m.sender ?? m.sender_role ?? 'customer';
            const isUnread = senderRole !== 'admin' && !m.is_read;

            if (!mapByEmail.has(emailKey)) {
                mapByEmail.set(emailKey, {
                    id: null,
                    userId: m.user_id || null,
                    email: m.user_email || emailKey,
                    name: m.user_name || (m.user_email ? m.user_email.split('@')[0] : emailKey),
                    status: 'open',
                    last_message_at: m.created_at,
                    last_message_preview: textBody,
                    unread: isUnread ? 1 : 0
                });
            } else {
                const existing = mapByEmail.get(emailKey);
                if (!existing.userId && m.user_id) existing.userId = m.user_id;
                if (isUnread) existing.unread += 1;
            }
        });

        adminSupportRoomsCache = Array.from(mapByEmail.values());
        const totalUnread = adminSupportRoomsCache.reduce((n, r) => n + r.unread, 0);
        const badge = document.getElementById('adminSupportBadge');
        if (badge) {
            if (totalUnread > 0) {
                badge.textContent = String(totalUnread);
                badge.classList.remove('hidden');
            } else {
                badge.classList.add('hidden');
            }
        }

        if (!adminSupportRoomsCache.length) {
            box.innerHTML = '<p class="p-3 text-sm text-slate-500">ยังไม่มีห้องแชต</p>';
            box.dataset.loadedOnce = '1';
            subscribeSupportThreadList();
            return;
        }

        box.innerHTML = adminSupportRoomsCache.map(r => {
            const active = adminSupportActiveEmail && String(adminSupportActiveEmail).toLowerCase() === r.email.toLowerCase();
            return `<button type="button" onclick="openAdminSupportThread(null, '${escapeSupportHtml(r.email)}')" class="w-full text-left px-3 py-3 hover:bg-slate-800/60 transition ${active ? 'bg-slate-800/80 border-l-2 border-amber-400' : ''}">
                <div class="flex items-center justify-between gap-2">
                    <p class="text-sm font-semibold text-white truncate">${escapeSupportHtml(r.name)}</p>
                    ${r.unread ? `<span class="text-[10px] px-1.5 py-0.5 rounded-full bg-rose-500 text-white">${r.unread}</span>` : ''}
                </div>
                <p class="text-[11px] text-slate-400 truncate mt-0.5">${escapeSupportHtml(r.last_message_preview || '')}</p>
                <p class="text-[10px] text-slate-500 mt-1">${escapeSupportHtml(r.email)} · ${formatSupportDateTime(r.last_message_at)}</p>
            </button>`;
        }).join('');

        box.dataset.loadedOnce = '1';
        subscribeSupportThreadList();
    } catch (err) {
        box.innerHTML = `<p class="p-3 text-sm text-rose-400">โหลดไม่สำเร็จ: ${escapeSupportHtml(err?.message || err)}</p>`;
    }
}

function subscribeSupportThreadList() {
    const sb = getSupabaseClient();
    if (!sb || adminSupportThreadsChannel) return;
    adminSupportThreadsChannel = sb.channel('admin-support-threads')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'support_threads' }, () => {
            loadSupportThreads();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages' }, () => {
            loadSupportThreads();
            if (adminSupportActiveThreadId || adminSupportActiveEmail) {
                loadAdminSupportMessages(adminSupportActiveThreadId, adminSupportActiveEmail);
            }
        })
        .subscribe();
}

async function openAdminSupportThread(threadId, userEmail = null) {
    adminSupportActiveThreadId = threadId || null;
    adminSupportActiveEmail = userEmail ? String(userEmail).toLowerCase() : null;
    adminSupportActiveUserId = null;

    const cachedRoom = adminSupportRoomsCache.find(r =>
        (threadId && Number(r.id) === Number(threadId)) ||
        (adminSupportActiveEmail && String(r.email || '').toLowerCase() === adminSupportActiveEmail)
    );
    if (cachedRoom) {
        if (!adminSupportActiveEmail && cachedRoom.email) adminSupportActiveEmail = cachedRoom.email;
        if (cachedRoom.userId) adminSupportActiveUserId = cachedRoom.userId;
    }

    const sb = getSupabaseClient();
    if (!sb) return;

    const title = document.getElementById('adminSupportChatTitle');
    const sub = document.getElementById('adminSupportChatSub');

    if (threadId) {
        const { data: thread } = await sb.from('support_threads')
            .select('id,status,user_id,customer:profiles!support_threads_user_id_fkey(email,full_name)')
            .eq('id', threadId)
            .maybeSingle();

        if (thread?.user_id) adminSupportActiveUserId = thread.user_id;
        if (thread?.customer?.email && !adminSupportActiveEmail) {
            adminSupportActiveEmail = String(thread.customer.email).toLowerCase();
        }
        if (title) title.textContent = thread?.customer?.full_name || thread?.customer?.email || ('ห้อง #' + threadId);
        if (sub) sub.textContent = (thread?.customer?.email || '') + ' · สถานะ: ' + (thread?.status || 'open');

        try {
            await sb.rpc('mark_support_read', { p_thread_id: threadId, p_as_admin: true });
        } catch (_) {}
    } else if (adminSupportActiveEmail) {
        if (title) title.textContent = cachedRoom?.name || adminSupportActiveEmail.split('@')[0];
        if (sub) sub.textContent = adminSupportActiveEmail;

        try {
            await sb
                .from('support_messages')
                .update({ is_read: true })
                .eq('user_email', adminSupportActiveEmail)
                .neq('sender', 'admin');
        } catch (_) {}
    }

    await loadAdminSupportMessages(adminSupportActiveThreadId, adminSupportActiveEmail);
    await loadSupportThreads();

    if (adminSupportChannel) {
        try { sb.removeChannel(adminSupportChannel); } catch (_) {}
        adminSupportChannel = null;
    }

    const filterStr = threadId
        ? 'thread_id=eq.' + threadId
        : (adminSupportActiveEmail ? 'user_email=eq.' + adminSupportActiveEmail : null);

    if (filterStr) {
        adminSupportChannel = sb.channel('admin-support-msg-' + (threadId || adminSupportActiveEmail))
            .on('postgres_changes', {
                event: '*',
                schema: 'public',
                table: 'support_messages',
                filter: filterStr
            }, () => loadAdminSupportMessages(adminSupportActiveThreadId, adminSupportActiveEmail))
            .subscribe();
    }
}

async function loadAdminSupportMessages(threadId, userEmail = null) {
    const box = document.getElementById('adminSupportMessages');
    const sb = getSupabaseClient();
    if (!box || !sb) return;

    let rows = [];
    if (threadId) {
        const res = await sb.from('support_messages')
            .select('*')
            .eq('thread_id', threadId)
            .order('created_at', { ascending: true })
            .limit(200);
        if (!res.error && Array.isArray(res.data) && res.data.length > 0) {
            rows = res.data;
        }
    }

    if (!rows.length && userEmail) {
        const resByEmail = await sb.from('support_messages')
            .select('*')
            .eq('user_email', String(userEmail).toLowerCase())
            .order('created_at', { ascending: true })
            .limit(200);
        if (resByEmail.error) {
            box.innerHTML = `<p class="text-sm text-rose-400">${escapeSupportHtml(resByEmail.error.message)}</p>`;
            return;
        }
        rows = resByEmail.data || [];
    }

    box.innerHTML = rows.length ? rows.map(m => {
        const role = m.sender_role ?? m.sender ?? 'customer';
        const mine = role === 'admin';
        const label = mine ? 'แอดมิน' : (role === 'system' ? 'ระบบ' : 'ลูกค้า');
        const textVal = m.body ?? m.message ?? '';
        const img = m.image_url
            ? `<a href="${escapeSupportHtml(m.image_url)}" target="_blank" rel="noopener"><img src="${escapeSupportHtml(m.image_url)}" class="mt-2 max-h-60 rounded-xl border border-white/10" /></a>`
            : '';

        return `<div class="flex ${mine ? 'justify-end' : 'justify-start'}">
            <div class="max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${mine ? 'bg-blue-600 text-white rounded-tr-sm' : 'bg-slate-800 text-slate-100 rounded-tl-sm'}">
                <p class="text-[11px] font-semibold opacity-80 mb-0.5">${escapeSupportHtml(label)}</p>
                ${textVal ? `<div class="whitespace-pre-wrap break-words">${escapeSupportHtml(textVal)}</div>` : ''}
                ${img}
                <p class="text-[10px] opacity-60 mt-1">${formatSupportDateTime(m.created_at)}</p>
            </div>
        </div>`;
    }).join('') : '<p class="text-sm text-slate-500 text-center mt-8">ยังไม่มีข้อความ</p>';
    box.scrollTop = box.scrollHeight;
}

async function sendAdminSupportMessage(event) {
    event.preventDefault();
    if (!adminSupportActiveThreadId && !adminSupportActiveEmail) return alert('เลือกห้องก่อน');
    const input = document.getElementById('adminSupportInput');
    const body = (input?.value || '').trim();
    if (!body) return;
    const sb = getSupabaseClient();

    if (adminSupportActiveThreadId) {
        const { data, error } = await sb.rpc('send_support_message', {
            p_thread_id: adminSupportActiveThreadId,
            p_body: body,
            p_image_url: null
        });
        if (!error && data?.ok) {
            input.value = '';
            await loadAdminSupportMessages(adminSupportActiveThreadId, adminSupportActiveEmail);
            await loadSupportThreads();
            return;
        }
    }

    if (adminSupportActiveEmail) {
        const insertPayload = {
            user_email: adminSupportActiveEmail,
            sender: 'admin',
            message: body,
            is_read: false
        };
        if (adminSupportActiveUserId) {
            insertPayload.user_id = adminSupportActiveUserId;
        }

        const { error: insErr } = await sb.from('support_messages').insert(insertPayload);
        if (insErr) {
            alert('ส่งไม่สำเร็จ: ' + insErr.message);
            return;
        }
        input.value = '';
        await loadAdminSupportMessages(adminSupportActiveThreadId, adminSupportActiveEmail);
        await loadSupportThreads();
    }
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
    await openAdminSupportThread(adminSupportActiveThreadId, adminSupportActiveEmail);
}
