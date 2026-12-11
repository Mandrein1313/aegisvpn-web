// Gentle Web Audio API UI sound synthesizer (no external mp3 required)
(function () {
    const SOUND_MUTE_KEY = 'svpn_sound_muted';
    const VOLUME_BOOST = 2.15;
    let audioCtx = null;

    function isSoundMuted() {
        return localStorage.getItem(SOUND_MUTE_KEY) === '1';
    }

    function setSoundMuted(muted) {
        localStorage.setItem(SOUND_MUTE_KEY, muted ? '1' : '0');
        updateSoundToggleButtons();
        if (!muted) playUiSound('soft');
    }

    window.toggleUiSound = function () {
        setSoundMuted(!isSoundMuted());
    };

    window.isUiSoundMuted = isSoundMuted;

    function getAudioContext() {
        if (isSoundMuted()) return null;
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return null;
        if (!audioCtx) {
            audioCtx = new AudioContextClass();
        }
        if (audioCtx.state === 'suspended') {
            audioCtx.resume().catch(() => {});
        }
        return audioCtx;
    }

    function playTone(freq, duration = 0.14, volume = 0.08, delay = 0, type = 'sine', endFreq = null) {
        const ctx = getAudioContext();
        if (!ctx) return;

        const startTime = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        const boostedVol = Math.min(0.32, volume * VOLUME_BOOST);

        osc.type = type;
        osc.frequency.setValueAtTime(freq, startTime);
        if (endFreq) {
            osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);
        }

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(2400, startTime);
        filter.Q.setValueAtTime(0.75, startTime);

        gain.gain.setValueAtTime(0.0001, startTime);
        gain.gain.linearRampToValueAtTime(boostedVol, startTime + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);

        osc.start(startTime);
        osc.stop(startTime + duration + 0.03);
    }

    window.playUiSound = function (kind = 'tap') {
        if (isSoundMuted()) return;
        switch (kind) {
            case 'soft':
                playTone(523.25, 0.16, 0.085, 0, 'sine');
                playTone(783.99, 0.22, 0.075, 0.055, 'sine');
                break;
            case 'success':
                playTone(523.25, 0.18, 0.095, 0, 'sine');
                playTone(659.25, 0.20, 0.09, 0.065, 'sine');
                playTone(783.99, 0.28, 0.09, 0.13, 'sine');
                break;
            case 'connect':
                playTone(440.0, 0.16, 0.095, 0, 'sine');
                playTone(659.25, 0.24, 0.09, 0.07, 'triangle');
                break;
            case 'disconnect':
                playTone(587.33, 0.16, 0.085, 0, 'sine');
                playTone(440.0, 0.20, 0.08, 0.065, 'sine');
                break;
            case 'tap':
            default:
                playTone(440.0, 0.09, 0.08, 0, 'sine', 493.88);
                break;
        }
    };

    function updateSoundToggleButtons() {
        const muted = isSoundMuted();
        document.querySelectorAll('[data-sound-toggle]').forEach(btn => {
            btn.setAttribute('aria-pressed', String(!muted));
            btn.title = muted ? 'เปิดเสียงกดปุ่ม' : 'ปิดเสียงกดปุ่ม';
            btn.innerHTML = muted
                ? '<span class="inline-flex items-center gap-1 text-slate-400">🔇 <span class="hidden sm:inline text-xs">เสียงปิด</span></span>'
                : '<span class="inline-flex items-center gap-1 text-emerald-300">🔊 <span class="hidden sm:inline text-xs">เสียงเปิด</span></span>';
        });
    }

    document.addEventListener('click', function (e) {
        const target = e.target.closest('button, a.btn-sound, [role="button"], select');
        if (!target) return;
        if (target.hasAttribute('data-sound-toggle')) return;
        if (target.dataset.customSound === '1') return;
        playUiSound('tap');
    }, { passive: true });

    document.addEventListener('DOMContentLoaded', updateSoundToggleButtons);
    if (document.readyState === 'interactive' || document.readyState === 'complete') {
        updateSoundToggleButtons();
    }
})();
