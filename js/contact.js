// Facebook Admin Contact Widget for SecureVPN
(function () {
    const FB_ADMIN_URL = 'https://www.facebook.com/messages'; // เปลี่ยนเป็นลิงก์เพจหรือเฟซบุ๊กแอดมินจริง เช่น https://m.me/YourPageName
    const FB_ADMIN_NAME = 'เพจ / Facebook แอดมิน SecureVPN';

    function buildAdminContactHtml() {
        return `
        <div id="fbAdminContactModal" class="hidden fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div class="w-full max-w-md rounded-3xl bg-[#0d1424] border border-slate-700/90 p-5 sm:p-6 shadow-2xl space-y-4">
                <div class="flex items-start justify-between gap-3">
                    <div class="flex items-center gap-3">
                        <div class="w-11 h-11 rounded-2xl bg-blue-600/20 border border-blue-500/40 text-blue-400 flex items-center justify-center shrink-0">
                            <svg class="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z"/>
                            </svg>
                        </div>
                        <div>
                            <h3 class="text-base sm:text-lg font-bold text-white">ติดต่อแอดมินผ่าน Facebook</h3>
                            <p class="text-xs text-slate-400">${FB_ADMIN_NAME}</p>
                        </div>
                    </div>
                    <button type="button" onclick="closeFbAdminModal()" aria-label="ปิดหน้าต่างติดต่อแอดมิน"
                        class="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center text-sm transition">
                        ✕
                    </button>
                </div>

                <div class="rounded-2xl bg-[#070b14] border border-slate-800 p-3.5 space-y-2 text-xs">
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-slate-400">ช่องทางหลัก:</span>
                        <span class="font-semibold text-blue-400">Facebook / Messenger</span>
                    </div>
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-slate-400">เวลาทำการ:</span>
                        <span class="text-emerald-400 font-medium">ดูแลทุกวัน • แจ้งปัญหาเติมเครดิต / สอบถามแพ็กเกจ</span>
                    </div>
                </div>

                <div class="space-y-2">
                    <label for="fbAdminTopicSelect" class="block text-xs text-slate-300">หัวข้อที่ต้องการติดต่อแอดมิน</label>
                    <select id="fbAdminTopicSelect" onchange="updateFbPrefillText()"
                        class="w-full px-3.5 py-2.5 rounded-xl bg-[#070b14] border border-slate-700 text-xs sm:text-sm text-white outline-none focus:border-blue-500">
                        <option value="topup">เติมเครดิตไม่เข้า / แจ้งโอนเงิน</option>
                        <option value="promo">ขอโค้ดชดเชย / สอบถามโปรโมชั่น</option>
                        <option value="config">วิธีตั้งค่าเชื่อมต่อ VPN / SSH / V2Ray</option>
                        <option value="other">สอบถามข้อมูลทั่วไป</option>
                    </select>
                </div>

                <div class="space-y-1.5">
                    <label for="fbAdminMsgInput" class="block text-xs text-slate-300">ข้อความสำหรับคัดลอกส่งให้แอดมิน</label>
                    <textarea id="fbAdminMsgInput" rows="3"
                        class="w-full px-3.5 py-2.5 rounded-xl bg-[#070b14] border border-slate-700 focus:border-blue-500 text-xs text-slate-200 outline-none"></textarea>
                </div>

                <div class="grid grid-cols-2 gap-2.5 pt-1">
                    <button type="button" onclick="copyFbAdminMessage()"
                        class="py-3 px-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs sm:text-sm font-semibold transition">
                        คัดลอกข้อความ
                    </button>
                    <a id="fbAdminDirectLink" href="${FB_ADMIN_URL}" target="_blank" rel="noopener noreferrer" onclick="if(window.playUiSound) playUiSound('soft')"
                        class="py-3 px-3 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-bold text-center shadow-lg shadow-blue-600/25 transition">
                        เปิด Facebook แอดมิน →
                    </a>
                </div>
            </div>
        </div>

        <button type="button" id="floatingFbAdminBtn" onclick="openFbAdminModal()"
            title="ติดต่อแอดมินผ่าน Facebook"
            class="fixed bottom-4 right-3 z-40 px-3 py-2 rounded-full bg-blue-600/95 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30 border border-blue-400/30 flex items-center gap-1.5 text-[11px] font-bold transition hover:scale-[1.02] active:scale-[0.98]">
            <svg class="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 24 24">
                <path d="M22 12c0-5.523-4.477-10-10-10S2 6.477 2 12c0 4.991 3.657 9.128 8.438 9.878v-6.987h-2.54V12h2.54V9.797c0-2.506 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.63.771-1.63 1.562V12h2.773l-.443 2.89h-2.33v6.988C18.343 21.128 22 16.991 22 12z"/>
            </svg>
            <span>แอดมิน</span>
        </button>`;
    }

    function getCustomerEmailLabel() {
        try {
            if (typeof getCurrentUser === 'function') {
                const u = getCurrentUser();
                if (u && u.email) return u.email;
            }
        } catch (_) {}
        return 'ลูกค้าทั่วไป';
    }

    window.updateFbPrefillText = function () {
        const topic = document.getElementById('fbAdminTopicSelect')?.value || 'topup';
        const input = document.getElementById('fbAdminMsgInput');
        if (!input) return;
        const emailLabel = getCustomerEmailLabel();

        const templates = {
            topup: `สวัสดีครับแอดมิน รบกวนตรวจสอบการเติมเครดิตให้บัญชี ${emailLabel} ด้วยครับ`,
            promo: `สวัสดีครับแอดมิน สอบถามโค้ดโปรโมชั่น / ขอโค้ดชดเชยเครดิตสำหรับบัญชี ${emailLabel} ครับ`,
            config: `สวัสดีครับแอดมิน สอบถามวิธีตั้งค่าเชื่อมต่อ VPN / เครือข่าย True, dtac, AIS ให้บัญชี ${emailLabel} ครับ`,
            other: `สวัสดีครับแอดมิน ติดต่อสอบถามข้อมูลการใช้งาน SecureVPN (บัญชี: ${emailLabel}) ครับ`
        };
        input.value = templates[topic] || templates.other;
    };

    window.openFbAdminModal = function (defaultTopic = null) {
        const modal = document.getElementById('fbAdminContactModal');
        if (!modal) return;
        if (defaultTopic) {
            const sel = document.getElementById('fbAdminTopicSelect');
            if (sel) sel.value = defaultTopic;
        }
        updateFbPrefillText();
        modal.classList.remove('hidden');
        if (window.playUiSound) playUiSound('soft');
    };

    window.closeFbAdminModal = function () {
        const modal = document.getElementById('fbAdminContactModal');
        if (modal) modal.classList.add('hidden');
    };

    window.copyFbAdminMessage = function () {
        const input = document.getElementById('fbAdminMsgInput');
        if (!input) return;
        const text = input.value.trim();
        if (!text) return;
        navigator.clipboard.writeText(text).then(() => {
            if (window.playUiSound) playUiSound('success');
            alert('คัดลอกข้อความเรียบร้อยแล้ว กด "เปิด Facebook แอดมิน" แล้ววางส่งได้เลยครับ');
        });
    };

    function mountFbAdminContact() {
        if (document.getElementById('floatingFbAdminBtn')) return;
        const wrap = document.createElement('div');
        wrap.innerHTML = buildAdminContactHtml();
        while (wrap.firstElementChild) {
            document.body.appendChild(wrap.firstElementChild);
        }
        updateFbPrefillText();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mountFbAdminContact);
    } else {
        mountFbAdminContact();
    }
})();
