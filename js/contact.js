// SecureVPN Contact Handler (In-App Support Chat Only - Facebook Removed)
(function () {
    const LEGACY_STORAGE_KEY = 'svpn_admin_contact';

    function removeFacebookContactElements() {
        // ลบปุ่มลอยติดต่อแอดมิน Facebook เดิมถ้ามีค้างอยู่
        const legacyBtn = document.getElementById('svpnFloatingContactBtn');
        if (legacyBtn) legacyBtn.remove();

        // ลบหรือซ่อนลิงก์ Facebook ติดต่อแอดมินเดิมบนหน้าเว็บ
        document.querySelectorAll('a[href*="facebook.com"], a[href*="m.me"]').forEach(el => {
            const text = (el.textContent || '').trim();
            if (text.includes('แอดมิน') || text.includes('ติดต่อ') || text.includes('Facebook')) {
                el.remove();
            }
        });
    }

    window.getAdminContactConfig = function () {
        return {
            fbName: 'SecureVPN Support',
            fbUrl: '#support-chat'
        };
    };

    window.saveAdminContactConfig = function () {
        try {
            localStorage.removeItem(LEGACY_STORAGE_KEY);
        } catch (_) {}
    };

    window.openSupportFromContact = function (e) {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof window.openSupportChat === 'function') {
            window.openSupportChat();
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', removeFacebookContactElements);
    } else {
        removeFacebookContactElements();
    }
})();
