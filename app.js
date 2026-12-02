(() => {
  const DEFAULTS = {
    left: 'Wusper',
    right: 'Hub',
    anim: 'classic',
    ratio: '16:9',
    colorLeft: '#ffffff',
    colorBadge: '#ff9000',
    colorRight: '#000000',
    colorBg: '#000000',
    size: 100,
    radius: 16,
    speed: 100,
    vertical: false,
    sound: true,
  };

  const RATIOS = {
    '16:9': { w: 1280, h: 720, cls: '' },
    '9:16': { w: 720, h: 1280, cls: 'ratio-9-16' },
    '1:1':  { w: 1080, h: 1080, cls: 'ratio-1-1' },
  };

  const BASE_DURATION = 3.2; // seconds at 1.0x

  const state = { ...DEFAULTS };
  let playing = false;
  let recording = false;
  let progress = 1.0; // 0..1 (default to final frame so logo is immediately visible)
  let rafId = null;
  let lastFrameTime = 0;

  // Audio state
  let audioCtx = null;
  let scheduledTimers = [];

  // Elements
  const canvas = document.getElementById('stageCanvas');
  const ctx = canvas.getContext('2d');
  const stageFrame = document.getElementById('stageFrame');
  const recBadge = document.getElementById('recBadge');

  const btnTheme = document.getElementById('btnTheme');
  const btnPlay = document.getElementById('btnPlay');
  const playLabel = document.getElementById('playLabel');
  const btnReplay = document.getElementById('btnReplay');
  const timeline = document.getElementById('timeline');
  const timecode = document.getElementById('timecode');
  const btnSound = document.getElementById('btnSound');
  const btnFullscreen = document.getElementById('btnFullscreen');

  const inputLeft = document.getElementById('inputLeft');
  const inputRight = document.getElementById('inputRight');
  const animGroup = document.getElementById('animGroup');
  const ratioGroup = document.getElementById('ratioGroup');

  const colorLeft = document.getElementById('colorLeft');
  const colorBadge = document.getElementById('colorBadge');
  const colorRight = document.getElementById('colorRight');
  const colorBg = document.getElementById('colorBg');
  const swatchLeft = document.getElementById('swatchLeft');
  const swatchBadge = document.getElementById('swatchBadge');
  const swatchRight = document.getElementById('swatchRight');
  const swatchBg = document.getElementById('swatchBg');

  const rangeSize = document.getElementById('rangeSize');
  const rangeRadius = document.getElementById('rangeRadius');
  const rangeSpeed = document.getElementById('rangeSpeed');
  const valSize = document.getElementById('valSize');
  const valRadius = document.getElementById('valRadius');
  const valSpeed = document.getElementById('valSpeed');

  const btnExportVideo = document.getElementById('btnExportVideo');
  const exportVideoLabel = document.getElementById('exportVideoLabel');
  const btnExportPng = document.getElementById('btnExportPng');
  const btnLayout = document.getElementById('btnLayout');
  const layoutLabel = document.getElementById('layoutLabel');
  const btnReset = document.getElementById('btnReset');

  function getDuration() {
    return BASE_DURATION / (state.speed / 100);
  }

  // Easing helpers
  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function easeOutCubic(t) {
    t = clamp01(t);
    return 1 - Math.pow(1 - t, 3);
  }

  function easeOutBack(t) {
    t = clamp01(t);
    const c1 = 1.9;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  function easeInOutQuad(t) {
    t = clamp01(t);
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  // Rounded rect helper
  function roundRectPath(c, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rad, y);
    c.arcTo(x + w, y, x + w, y + h, rad);
    c.arcTo(x + w, y + h, x, y + h, rad);
    c.arcTo(x, y + h, x, y, rad);
    c.arcTo(x, y, x + w, y, rad);
    c.closePath();
  }

  // Procedural Web Audio API iconic drum groove
  function ensureAudioCtx() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    return audioCtx;
  }

  function makeNoiseBuffer(ac, dur) {
    const len = Math.floor(ac.sampleRate * dur);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  function triggerKick(ac, dest, t, gainVal = 0.95) {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.085);
    gain.gain.setValueAtTime(gainVal, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + 0.25);

    // Subtle beater click
    const clickOsc = ac.createOscillator();
    const clickGain = ac.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(900, t);
    clickOsc.frequency.exponentialRampToValueAtTime(120, t + 0.015);
    clickGain.gain.setValueAtTime(gainVal * 0.28, t);
    clickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.02);
    clickOsc.connect(clickGain);
    clickGain.connect(dest);
    clickOsc.start(t);
    clickOsc.stop(t + 0.025);
  }

  function triggerSnare(ac, dest, t, gainVal = 0.72) {
    // Noise snap
    const noise = ac.createBufferSource();
    noise.buffer = makeNoiseBuffer(ac, 0.2);
    const hp = ac.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1850, t);
    hp.Q.setValueAtTime(0.85, t);
    const nGain = ac.createGain();
    nGain.gain.setValueAtTime(gainVal, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(dest);
    noise.start(t);
    noise.stop(t + 0.17);

    // Body tone
    const osc = ac.createOscillator();
    const oGain = ac.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, t);
    osc.frequency.exponentialRampToValueAtTime(130, t + 0.06);
    oGain.gain.setValueAtTime(gainVal * 0.55, t);
    oGain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(oGain);
    oGain.connect(dest);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  function triggerHiHat(ac, dest, t, open = false, gainVal = 0.26) {
    const dur = open ? 0.22 : 0.055;
    const noise = ac.createBufferSource();
    noise.buffer = makeNoiseBuffer(ac, dur + 0.02);
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(open ? 6500 : 8200, t);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(gainVal, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    noise.connect(hp);
    hp.connect(gain);
    gain.connect(dest);
    noise.start(t);
    noise.stop(t + dur + 0.01);
  }

  function triggerCrash(ac, dest, t, gainVal = 0.35) {
    const dur = 0.75;
    const noise = ac.createBufferSource();
    noise.buffer = makeNoiseBuffer(ac, dur);
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(4800, t);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(gainVal, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    noise.connect(hp);
    hp.connect(gain);
    gain.connect(dest);
    noise.start(t);
    noise.stop(t + dur);
  }

  function scheduleDrumIntro(destNode, startProgress = 0) {
    if (!state.sound) return;
    const ac = ensureAudioCtx();
    const dest = destNode || ac.destination;
    const dur = getDuration();
    const step = (dur * 0.68) / 16; // 16-step funky groove over first 68% of clip
    const offsetSec = startProgress * dur;
    const now = ac.currentTime + 0.02;

    // 16-step funky groove pattern (classic tight drum intro feel)
    const pattern = [
      { s: 0,  kick: 0.95, hh: 0.25 },
      { s: 2,  hh: 0.20 },
      { s: 3,  kick: 0.70 },
      { s: 4,  snare: 0.78, hh: 0.24 },
      { s: 6,  kick: 0.80, openHH: 0.25 },
      { s: 7,  snare: 0.28 },
      { s: 8,  kick: 0.92, hh: 0.24 },
      { s: 9,  snare: 0.25 },
      { s: 10, kick: 0.85, hh: 0.22 },
      { s: 11, hh: 0.26 },
      { s: 12, snare: 0.86, hh: 0.28 },
      { s: 14, kick: 0.75, openHH: 0.26 },
      { s: 15, snare: 0.42 },
      { s: 16, kick: 1.0, crash: 0.36 },
    ];

    for (const hit of pattern) {
      const hitTime = hit.s * step;
      if (hitTime < offsetSec - 0.02) continue;
      const t = now + (hitTime - offsetSec);
      if (hit.kick) triggerKick(ac, dest, t, hit.kick);
      if (hit.snare) triggerSnare(ac, dest, t, hit.snare);
      if (hit.hh) triggerHiHat(ac, dest, t, false, hit.hh);
      if (hit.openHH) triggerHiHat(ac, dest, t, true, hit.openHH);
      if (hit.crash) triggerCrash(ac, dest, t, hit.crash);
    }
  }

  function clearAudioTimers() {
    for (const id of scheduledTimers) clearTimeout(id);
    scheduledTimers = [];
  }

  // Render single frame at normalized progress p in [0, 1]
  function renderFrame(p) {
    const W = canvas.width;
    const H = canvas.height;

    // Background
    ctx.save();
    ctx.fillStyle = state.colorBg;
    ctx.fillRect(0, 0, W, H);

    // Subtle rhythmic flash pulse on drum hits during intro
    const beatFlash =
      (p > 0.16 && p < 0.21 ? (1 - Math.abs(p - 0.185) / 0.025) * 0.05 : 0) +
      (p > 0.48 && p < 0.54 ? (1 - Math.abs(p - 0.51) / 0.03) * 0.06 : 0) +
      (p > 0.66 && p < 0.74 ? (1 - Math.abs(p - 0.70) / 0.04) * 0.08 : 0);

    if (beatFlash > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${beatFlash.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }

    const leftText = state.left || ' ';
    const rightText = state.right || ' ';

    // Dynamic base font size scaled to canvas
    const minDim = Math.min(W, H);
    let fontSize = Math.round(minDim * 0.175 * (state.size / 100));
    const fontFamily = '"Arial Black", "Helvetica Neue", "Inter", "Noto Sans TC", "PingFang TC", sans-serif';
    ctx.font = `900 ${fontSize}px ${fontFamily}`;

    let leftW = ctx.measureText(leftText).width;
    let rightW = ctx.measureText(rightText).width;

    // Auto-fit if text overflows width
    const padX = fontSize * 0.20;
    const padY = fontSize * 0.13;
    const gap = fontSize * 0.12;
    const maxContentW = W * 0.86;
    const totalW = state.vertical
      ? Math.max(leftW, rightW + padX * 2)
      : leftW + gap + rightW + padX * 2;

    if (totalW > maxContentW && totalW > 0) {
      const shrink = maxContentW / totalW;
      fontSize = Math.max(24, Math.floor(fontSize * shrink));
      ctx.font = `900 ${fontSize}px ${fontFamily}`;
      leftW = ctx.measureText(leftText).width;
      rightW = ctx.measureText(rightText).width;
    }

    const finalPadX = fontSize * 0.19;
    const finalPadY = fontSize * 0.13;
    const finalGap = fontSize * 0.11;
    const badgeW = rightW + finalPadX * 2;
    const badgeH = fontSize + finalPadY * 2;
    const radius = (state.radius / 16) * (fontSize * 0.13);

    // Compute final positions centered on canvas
    let leftX, leftY, badgeX, badgeY, rightX, rightY;
    if (!state.vertical) {
      const fullW = leftW + finalGap + badgeW;
      const startX = (W - fullW) / 2;
      leftX = startX;
      leftY = H / 2;
      badgeX = startX + leftW + finalGap;
      badgeY = H / 2 - badgeH / 2;
      rightX = badgeX + finalPadX;
      rightY = H / 2;
    } else {
      const vGap = fontSize * 0.22;
      const fullH = fontSize + vGap + badgeH;
      const topY = (H - fullH) / 2;
      leftX = (W - leftW) / 2;
      leftY = topY + fontSize / 2;
      badgeX = (W - badgeW) / 2;
      badgeY = topY + fontSize + vGap;
      rightX = badgeX + finalPadX;
      rightY = badgeY + badgeH / 2;
    }

    // Animation parameters per style
    // Timeline:
    // 0.00 - 0.15: anticipation dark beat
    // 0.15 - 0.42: left text entrance
    // 0.44 - 0.72: right badge slam/lock-in (peak impact at 0.68)
    // 0.72 - 1.00: clean hold + subtle gloss sweep
    let leftAlpha = 1, leftScale = 1, leftOx = 0, leftOy = 0;
    let rightAlpha = 1, rightScale = 1, rightOx = 0, rightOy = 0;
    let stageScale = 1, shakeX = 0, shakeY = 0;
    let glitchOffset = 0;
    let sheenT = -1;

    if (p < 0.995) {
      const tLeft = clamp01((p - 0.14) / 0.22);
      const tRight = clamp01((p - 0.46) / 0.22);
      const tImpact = clamp01((p - 0.67) / 0.08);
      sheenT = p > 0.72 && p < 0.92 ? (p - 0.72) / 0.20 : -1;

      if (state.anim === 'classic') {
        leftAlpha = easeOutCubic(tLeft);
        leftScale = 0.55 + 0.45 * easeOutBack(tLeft);
        rightAlpha = easeOutCubic(tRight);
        rightScale = 1.65 - 0.65 * easeOutBack(tRight);
        if (p >= 0.66 && p <= 0.74) {
          const decay = 1 - tImpact;
          shakeX = Math.sin(p * 420) * 7 * decay;
          shakeY = Math.cos(p * 370) * 5 * decay;
        }
      } else if (state.anim === 'slide') {
        leftAlpha = easeOutCubic(tLeft);
        leftOx = -(1 - easeOutCubic(tLeft)) * (W * 0.18);
        rightAlpha = easeOutCubic(tRight);
        rightOx = (1 - easeOutBack(tRight)) * (W * 0.22);
      } else if (state.anim === 'glitch') {
        leftAlpha = tLeft > 0 ? (tLeft < 0.35 ? (Math.sin(p * 260) > 0 ? 1 : 0.2) : 1) : 0;
        rightAlpha = tRight > 0 ? (tRight < 0.4 ? (Math.cos(p * 310) > 0 ? 1 : 0.15) : 1) : 0;
        if ((p > 0.15 && p < 0.34) || (p > 0.47 && p < 0.71)) {
          glitchOffset = Math.sin(p * 520) * 9;
          shakeX = Math.cos(p * 410) * 4;
        }
      } else if (state.anim === 'zoom') {
        leftAlpha = easeOutCubic(tLeft);
        rightAlpha = easeOutCubic(tRight);
        stageScale = 0.78 + 0.22 * easeInOutQuad(clamp01((p - 0.12) / 0.60));
        rightScale = 0.3 + 0.7 * easeOutBack(tRight);
      }
    }

    // Apply stage transform
    ctx.translate(W / 2 + shakeX, H / 2 + shakeY);
    ctx.scale(stageScale, stageScale);
    ctx.translate(-W / 2, -H / 2);

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    // Draw Left Text
    if (leftAlpha > 0.001) {
      ctx.save();
      ctx.globalAlpha = leftAlpha;
      const cx = leftX + leftW / 2 + leftOx;
      const cy = leftY + leftOy;
      ctx.translate(cx, cy);
      ctx.scale(leftScale, leftScale);
      ctx.translate(-leftW / 2, 0);

      if (glitchOffset !== 0) {
        ctx.fillStyle = 'rgba(255, 60, 60, 0.7)';
        ctx.fillText(leftText, -glitchOffset, 0);
        ctx.fillStyle = 'rgba(60, 220, 255, 0.7)';
        ctx.fillText(leftText, glitchOffset, 0);
      }

      ctx.fillStyle = state.colorLeft;
      ctx.fillText(leftText, 0, 0);
      ctx.restore();
    }

    // Draw Right Badge + Text
    if (rightAlpha > 0.001) {
      ctx.save();
      ctx.globalAlpha = rightAlpha;
      const bcx = badgeX + badgeW / 2 + rightOx;
      const bcy = badgeY + badgeH / 2 + rightOy;
      ctx.translate(bcx, bcy);
      ctx.scale(rightScale, rightScale);
      ctx.translate(-badgeW / 2, -badgeH / 2);

      if (glitchOffset !== 0) {
        ctx.fillStyle = 'rgba(255, 144, 0, 0.45)';
        roundRectPath(ctx, glitchOffset, 0, badgeW, badgeH, radius);
        ctx.fill();
      }

      // Badge fill
      ctx.fillStyle = state.colorBadge;
      roundRectPath(ctx, 0, 0, badgeW, badgeH, radius);
      ctx.fill();

      // Subtle glossy sheen sweep on lock-in
      if (sheenT >= 0 && sheenT <= 1) {
        ctx.save();
        roundRectPath(ctx, 0, 0, badgeW, badgeH, radius);
        ctx.clip();
        const sx = -badgeW * 0.4 + sheenT * (badgeW * 1.8);
        const grad = ctx.createLinearGradient(sx - 40, 0, sx + 40, badgeH);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(0.5, 'rgba(255,255,255,0.28)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, badgeW, badgeH);
        ctx.restore();
      }

      // Badge text
      ctx.fillStyle = state.colorRight;
      ctx.fillText(rightText, finalPadX, badgeH / 2 + fontSize * 0.02);
      ctx.restore();
    }

    ctx.restore();
  }

  function syncUI() {
    timeline.value = Math.round(progress * 1000);
    timecode.textContent = `${(progress * getDuration()).toFixed(1)}s`;
    btnPlay.classList.toggle('playing', playing);
    playLabel.textContent = playing ? '暫停' : '播放';
    swatchLeft.style.background = state.colorLeft;
    swatchBadge.style.background = state.colorBadge;
    swatchRight.style.background = state.colorRight;
    swatchBg.style.background = state.colorBg;
    valSize.textContent = `${state.size}%`;
    valRadius.textContent = `${state.radius}px`;
    valSpeed.textContent = `${(state.speed / 100).toFixed(1)}x`;
    layoutLabel.textContent = state.vertical ? '直排' : '橫排';
    btnSound.classList.toggle('active', state.sound);
  }

  function stopPlayback() {
    playing = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    clearAudioTimers();
    syncUI();
  }

  function startPlayback(fromStart = false, audioDest = null, onComplete = null) {
    if (fromStart || progress >= 0.995) {
      progress = 0;
    }
    playing = true;
    lastFrameTime = performance.now();
    scheduleDrumIntro(audioDest, progress);
    syncUI();

    function loop(now) {
      if (!playing) return;
      const dt = (now - lastFrameTime) / 1000;
      lastFrameTime = now;
      progress = Math.min(1, progress + dt / getDuration());
      renderFrame(progress);
      syncUI();

      if (progress >= 1) {
        playing = false;
        rafId = null;
        syncUI();
        if (onComplete) onComplete();
        return;
      }
      rafId = requestAnimationFrame(loop);
    }

    rafId = requestAnimationFrame(loop);
  }

  function setRatio(ratioKey) {
    const r = RATIOS[ratioKey] || RATIOS['16:9'];
    state.ratio = ratioKey;
    canvas.width = r.w;
    canvas.height = r.h;
    stageFrame.className = `stage-frame ${r.cls}`.trim();
    renderFrame(progress);
  }

  // Export WebM video with synthesized audio
  async function exportVideo() {
    if (recording) return;
    if (typeof MediaRecorder === 'undefined') {
      exportPng();
      return;
    }

    stopPlayback();
    recording = true;
    recBadge.hidden = false;
    btnExportVideo.disabled = true;
    exportVideoLabel.textContent = '錄製中…';

    try {
      const videoStream = canvas.captureStream(60);
      let combinedStream = videoStream;
      let audioDest = null;

      if (state.sound) {
        const ac = ensureAudioCtx();
        audioDest = ac.createMediaStreamDestination();
        combinedStream = new MediaStream([
          ...videoStream.getVideoTracks(),
          ...audioDest.stream.getAudioTracks(),
        ]);
      }

      const mimeCandidates = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ];
      const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const recorder = new MediaRecorder(combinedStream, mimeType ? { mimeType, videoBitsPerSecond: 6000000 } : undefined);
      const chunks = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const donePromise = new Promise((resolve) => {
        recorder.onstop = resolve;
      });

      recorder.start();
      startPlayback(true, audioDest, () => {
        setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, 180);
      });

      await donePromise;
      const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = `${state.left}-${state.right}`.replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]/g, '') || 'ph-intro';
      a.download = `${slug}.webm`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } finally {
      recording = false;
      recBadge.hidden = true;
      btnExportVideo.disabled = false;
      exportVideoLabel.textContent = '匯出影片';
    }
  }

  function exportPng() {
    renderFrame(1);
    const a = document.createElement('a');
    const slug = `${state.left}-${state.right}`.replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]/g, '') || 'ph-logo';
    a.download = `${slug}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
    renderFrame(progress);
  }

  // Event bindings
  btnTheme.addEventListener('click', () => {
    const html = document.documentElement;
    html.dataset.theme = html.dataset.theme === 'dark' ? 'light' : 'dark';
  });

  btnPlay.addEventListener('click', () => {
    if (playing) {
      stopPlayback();
    } else {
      startPlayback(false);
    }
  });

  btnReplay.addEventListener('click', () => {
    stopPlayback();
    startPlayback(true);
  });

  timeline.addEventListener('input', () => {
    stopPlayback();
    progress = Number(timeline.value) / 1000;
    renderFrame(progress);
    syncUI();
  });

  btnSound.addEventListener('click', () => {
    state.sound = !state.sound;
    syncUI();
  });

  btnFullscreen.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      stageFrame.requestFullscreen?.();
    } else {
      document.exitFullscreen?.();
    }
  });

  inputLeft.addEventListener('input', () => {
    state.left = inputLeft.value;
    renderFrame(progress);
  });

  inputRight.addEventListener('input', () => {
    state.right = inputRight.value;
    renderFrame(progress);
  });

  animGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    animGroup.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.anim = btn.dataset.anim;
    stopPlayback();
    startPlayback(true);
  });

  ratioGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    ratioGroup.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    setRatio(btn.dataset.ratio);
  });

  colorLeft.addEventListener('input', () => {
    state.colorLeft = colorLeft.value;
    syncUI();
    renderFrame(progress);
  });

  colorBadge.addEventListener('input', () => {
    state.colorBadge = colorBadge.value;
    syncUI();
    renderFrame(progress);
  });

  colorRight.addEventListener('input', () => {
    state.colorRight = colorRight.value;
    syncUI();
    renderFrame(progress);
  });

  colorBg.addEventListener('input', () => {
    state.colorBg = colorBg.value;
    syncUI();
    renderFrame(progress);
  });

  rangeSize.addEventListener('input', () => {
    state.size = Number(rangeSize.value);
    syncUI();
    renderFrame(progress);
  });

  rangeRadius.addEventListener('input', () => {
    state.radius = Number(rangeRadius.value);
    syncUI();
    renderFrame(progress);
  });

  rangeSpeed.addEventListener('input', () => {
    state.speed = Number(rangeSpeed.value);
    syncUI();
  });

  btnLayout.addEventListener('click', () => {
    state.vertical = !state.vertical;
    syncUI();
    renderFrame(progress);
  });

  btnExportVideo.addEventListener('click', exportVideo);
  btnExportPng.addEventListener('click', exportPng);

  btnReset.addEventListener('click', () => {
    stopPlayback();
    Object.assign(state, DEFAULTS);
    inputLeft.value = state.left;
    inputRight.value = state.right;
    colorLeft.value = state.colorLeft;
    colorBadge.value = state.colorBadge;
    colorRight.value = state.colorRight;
    colorBg.value = state.colorBg;
    rangeSize.value = state.size;
    rangeRadius.value = state.radius;
    rangeSpeed.value = state.speed;
    animGroup.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.anim === state.anim);
    });
    ratioGroup.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.ratio === state.ratio);
    });
    setRatio(state.ratio);
    progress = 1.0;
    syncUI();
    renderFrame(progress);
  });

  // Spacebar play/pause shortcut
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && document.activeElement.tagName !== 'INPUT') {
      e.preventDefault();
      if (playing) stopPlayback();
      else startPlayback(false);
    }
  });

  // Init
  setRatio(state.ratio);
  syncUI();
  renderFrame(progress);
})();
