// กำหนดจำนวนเครดิตฟรีสำหรับผู้สมัครใหม่ (ปรับตัวเลขได้ตามต้องการ)
const FREE_SIGNUP_CREDIT = 20;

// 1. ดึง Public IP ของเครื่องผู้ใช้
async function getClientPublicIp() {
    try {
        const res = await fetch('https://api.ipify.org?format=json', { cache: 'no-store' });
        if (res.ok) {
            const data = await res.json();
            if (data?.ip) return String(data.ip).trim();
        }
    } catch (_) {}

    // สำรองกรณี api.ipify.org ถูกบล็อก
    try {
        const res2 = await fetch('https://api64.ipify.org?format=json', { cache: 'no-store' });
        if (res2.ok) {
            const data2 = await res2.json();
            if (data2?.ip) return String(data2.ip).trim();
        }
    } catch (_) {}

    return 'unknown';
}

// 2. สร้างรหัสประจำเครื่อง/เบราว์เซอร์ (กันกรณีเปลี่ยน IP ด้วยเน็ตมือถือ)
function getClientDeviceFingerprint() {
    let savedId = localStorage.getItem('securevpn_device_id');
    if (savedId) return savedId;

    const raw = [
        navigator.userAgent,
        navigator.language,
        screen.width + 'x' + screen.height,
        screen.colorDepth,
        Intl.DateTimeFormat().resolvedOptions().timeZone || ''
    ].join('|');

    let hash = 0;
    for (let i = 0; i < raw.length; i++) {
        hash = ((hash << 5) - hash) + raw.charCodeAt(i);
        hash |= 0;
    }

    savedId = 'dev_' + Math.abs(hash).toString(36) + '_' + Date.now().toString(36);
    localStorage.setItem('securevpn_device_id', savedId);
    return savedId;
}

// 3. ตรวจสอบและแจกเครดิตฟรี 1 ครั้งต่อ 1 IP และ 1 เครื่อง
async function claimNewUserFreeCredit(sb, supaUser, currentBalance = 0) {
    if (!sb || !supaUser) return { granted: false, balance: currentBalance, ip: 'unknown', deviceId: '' };

    const ip = await getClientPublicIp();
    const deviceId = getClientDeviceFingerprint();
    const email = (supaUser.email || '').trim().toLowerCase();

    try {
        // เช็กว่าบัญชีนี้เคยรับหรือถูกบันทึกไปแล้วหรือยัง
        const { data: userLog } = await sb
            .from('signup_bonus_logs')
            .select('id')
            .eq('user_id', supaUser.id)
            .limit(1);

        if (userLog && userLog.length > 0) {
            return { granted: false, reason: 'ALREADY_PROCESSED', balance: currentBalance, ip, deviceId };
        }

        // เช็กว่า IP นี้ หรือ เครื่องนี้ เคยรับเครดิตฟรีไปแล้วหรือยัง (ไม่นับกรณี ip === 'unknown')
        let query = sb.from('signup_bonus_logs').select('id').gt('bonus_amount', 0).limit(1);
        if (ip !== 'unknown') {
            query = query.or(`ip_address.eq.${ip},device_id.eq.${deviceId}`);
        } else {
            query = query.eq('device_id', deviceId);
        }

        const { data: duplicateLogs } = await query;
        const isDuplicate = Boolean(duplicateLogs && duplicateLogs.length > 0);
        const bonusToGive = isDuplicate ? 0 : FREE_SIGNUP_CREDIT;
        const newBalance = Number(currentBalance || 0) + bonusToGive;

        // บันทึกประวัติลงตาราง (บันทึกทั้งกรณีได้ 20 และได้ 0 เพื่อไม่ให้วนเช็กซ้ำ)
        await sb.from('signup_bonus_logs').insert({
            user_id: supaUser.id,
            email,
            ip_address: ip,
            device_id: deviceId,
            bonus_amount: bonusToGive
        });

        if (bonusToGive > 0) {
            // อัปเดตยอดเงินในตาราง profiles (ปรับชื่อตาราง/คอลัมน์ให้ตรงกับฐานข้อมูลของคุณ)
            await sb.from('profiles').upsert({
                id: supaUser.id,
                email,
                balance: newBalance,
                signup_ip: ip,
                device_id: deviceId
            }, { onConflict: 'id' });

            return { granted: true, amount: bonusToGive, balance: newBalance, ip, deviceId };
        }

        return { granted: false, reason: 'DUPLICATE_IP_OR_DEVICE', balance: currentBalance, ip, deviceId };
    } catch (err) {
        return { granted: false, reason: 'ERROR', balance: currentBalance, ip, deviceId };
    }
}
