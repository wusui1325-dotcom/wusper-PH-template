(() => {
  const DEFAULTS = {
    left: 'Wusper',
    right: 'hub',
    sub: 'community',
    rec: 'REC',
    anim: 'original',
    ratio: '16:9',
    colorLeft: '#ffffff',
    colorBadge: '#ff9000',
    colorRight: '#000000',
    colorBg: '#000000',
    size: 100,
    speed: 100,
    sound: true,
  };

  const RATIOS = {
    '16:9': { w: 1280, h: 720, cls: '' },
    '9:16': { w: 720, h: 1280, cls: 'ratio-9-16' },
    '1:1':  { w: 1080, h: 1080, cls: 'ratio-1-1' },
  };

  const BASE_DURATION = 2.95; // exact duration matching original intro clip

  const state = { ...DEFAULTS };
  let playing = false;
  let recording = false;
  let progress = 1.0;
  let rafId = null;
  let lastFrameTime = 0;

  // Audio state (loads intro.mp3 with fallback)
  let audioCtx = null;
  let audioBuffer = null;
  let audioLoading = null;
  let activeSource = null;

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
  const inputSub = document.getElementById('inputSub');
  const inputRec = document.getElementById('inputRec');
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
  const rangeSpeed = document.getElementById('rangeSpeed');
  const valSize = document.getElementById('valSize');
  const valSpeed = document.getElementById('valSpeed');

  const btnExportVideo = document.getElementById('btnExportVideo');
  const exportVideoLabel = document.getElementById('exportVideoLabel');
  const btnExportPng = document.getElementById('btnExportPng');
  const btnReset = document.getElementById('btnReset');

  function getDuration() {
    const base = state.anim === 'logo' ? 1.15 : BASE_DURATION;
    return base / (state.speed / 100);
  }

  // Math & easing helpers
  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function easeOutCubic(t) {
    t = clamp01(t);
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInCubic(t) {
    t = clamp01(t);
    return t * t * t;
  }

  function easeInOutCubic(t) {
    t = clamp01(t);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function easeOutBack(t, overshoot = 1.70158) {
    t = clamp01(t);
    const c3 = overshoot + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + overshoot * Math.pow(t - 1, 2);
  }

  function roundRectPath(c, x, y, w, h, r) {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath();
    c.moveTo(x + rad, y);
    c.arcTo(x + w, y, x + w, y + h, rad);
    c.arcTo(x + w, y + h, x, y + h, rad);
    c.arcTo(x, y + h, x, y, rad);
    c.arcTo(x, y, x + w, y, rad);
    c.closePath();
  }

  // Audio Engine (loads real intro.mp3)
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

  async function loadAudioBuffer() {
    if (audioBuffer) return audioBuffer;
    if (audioLoading) return audioLoading;
    audioLoading = (async () => {
      try {
        const res = await fetch('intro.mp3');
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const ac = ensureAudioCtx();
        audioBuffer = await ac.decodeAudioData(arr);
        return audioBuffer;
      } catch {
        return null;
      }
    })();
    return audioLoading;
  }

  function stopAudio() {
    if (activeSource) {
      try { activeSource.stop(); } catch {}
      try { activeSource.disconnect(); } catch {}
      activeSource = null;
    }
  }

  async function startAudio(destNode, startProgress = 0) {
    stopAudio();
    if (!state.sound) return;
    const ac = ensureAudioCtx();
    const buf = await loadAudioBuffer();
    if (!buf) return;

    const src = ac.createBufferSource();
    src.buffer = buf;
    const rate = state.speed / 100;
    src.playbackRate.value = rate;

    if (destNode) {
      src.connect(destNode);
    }
    src.connect(ac.destination);

    const startOffset = state.anim === 'logo'
      ? Math.min(buf.duration - 0.05, 1.80 + startProgress * 1.15)
      : Math.min(buf.duration - 0.05, startProgress * BASE_DURATION);

    src.start(0, Math.max(0, startOffset));
    activeSource = src;
  }

  // =========================================================
  // STAGE 1: ● REC Blinking & Vertical Drop-Squash (0.00 - 0.85s)
  // =========================================================
  function drawStageRec(t, W, H, unit) {
    const recText = (state.rec || 'REC').trim() || 'REC';
    const fontSize = unit * 0.135;
    const font = `800 ${fontSize}px "Helvetica Neue", Arial, "Inter", "Noto Sans TC", sans-serif`;
    ctx.font = font;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    const textW = ctx.measureText(recText).width;
    const dotR = fontSize * 0.36;
    const gap = fontSize * 0.24;
    const totalW = dotR * 2 + gap + textW;
    const cx = W / 2;
    const cy = H / 2;

    // Fade in 0.00 -> 0.22
    const fadeIn = t < 0.22 ? lerp(0.45, 1.0, easeOutCubic(t / 0.22)) : 1.0;

    // Dot blink schedule matching reference clip:
    // OFF 0.00-0.28, ON 0.28-0.50, OFF 0.50-0.65, ON 0.65-0.85
    const dotOn = (t >= 0.28 && t < 0.50) || (t >= 0.65);

    // Drop & squash transition 0.76 -> 0.85
    const dropT = clamp01((t - 0.76) / 0.09);
    const dropY = easeInCubic(dropT) * (unit * 0.16);
    const scaleY = lerp(1.0, 0.22, easeInCubic(dropT));
    const scaleX = lerp(1.0, 1.25, easeInCubic(dropT));
    const alpha = fadeIn * lerp(1.0, 0.15, easeInCubic(dropT));

    ctx.save();
    ctx.translate(cx, cy + dropY);
    ctx.scale(scaleX, scaleY);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = state.colorBadge;

    // Subtle vertical motion-blur ghost during drop
    if (dropT > 0.05) {
      ctx.save();
      ctx.globalAlpha = alpha * 0.35;
      for (const dy of [-10, -5, 5]) {
        if (dotOn) {
          ctx.beginPath();
          ctx.arc(-totalW / 2 + dotR, dy, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillText(recText, -totalW / 2 + dotR * 2 + gap, dy);
      }
      ctx.restore();
    }

    if (dotOn) {
      ctx.beginPath();
      ctx.arc(-totalW / 2 + dotR, 0, dotR, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillText(recText, -totalW / 2 + dotR * 2 + gap, fontSize * 0.03);
    ctx.restore();
  }

  // =========================================================
  // STAGE 2: Laptop + Upload Circle Arrow (0.85 - 1.48s)
  // =========================================================
  function drawStageLaptop(t, W, H, unit) {
    const cx = W / 2;
    const cy = H / 2;
    const lw = unit * 0.34;
    const lh = unit * 0.22;
    const baseW = lw * 1.24;
    const strokeW = Math.max(4, unit * 0.015);
    const baseY = cy + lh / 2;

    // 0.85-0.94: unfold laptop
    const openT = easeOutBack(clamp01((t - 0.85) / 0.09), 1.1);
    // 0.94-1.06: circle rises inside screen
    const circleRiseT = easeOutCubic(clamp01((t - 0.94) / 0.11));
    // 1.04-1.15: arrow punches up inside circle
    const arrowT = easeOutBack(clamp01((t - 1.04) / 0.11), 1.3);
    // 1.34-1.48: laptop walls collapse & morph into play circle
    const collapseT = easeInCubic(clamp01((t - 1.34) / 0.14));

    ctx.save();

    // Laptop frame (screen + base)
    const wallAlpha = 1 - collapseT;
    if (wallAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = wallAlpha;
      ctx.strokeStyle = state.colorBadge;
      ctx.fillStyle = state.colorBadge;
      ctx.lineWidth = strokeW;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      const curH = lh * Math.max(0.05, openT) * (1 - collapseT * 0.35);
      const curW = lw * (1 - collapseT * 0.45);
      const sx = cx - curW / 2;
      const sy = baseY - curH;

      // Screen frame
      roundRectPath(ctx, sx, sy, curW, curH, strokeW * 1.3);
      ctx.stroke();

      // Laptop base bar
      const curBaseW = baseW * (1 - collapseT * 0.55);
      roundRectPath(ctx, cx - curBaseW / 2, baseY - strokeW * 0.25, curBaseW, strokeW * 1.45, strokeW * 0.7);
      ctx.fill();
      ctx.restore();
    }

    // Solid orange circle + black upload arrow inside
    if (t >= 0.93) {
      const circleR = unit * 0.078 * lerp(1.0, 0.92, collapseT);
      const screenClipTop = baseY - lh + strokeW * 0.6;
      const screenClipBottom = baseY - strokeW * 0.4;

      ctx.save();
      if (collapseT < 0.15) {
        ctx.beginPath();
        ctx.rect(cx - lw / 2, screenClipTop, lw, screenClipBottom - screenClipTop);
        ctx.clip();
      }

      const startY = baseY + circleR * 0.85;
      const targetY = cy + lh * 0.05;
      const curY = lerp(startY, targetY, circleRiseT);

      ctx.translate(cx, curY);

      // Motion blur vertical smear during collapse->morph
      if (collapseT > 0.2) {
        const stretch = 1 + collapseT * 0.38;
        ctx.scale(1 / Math.sqrt(stretch), stretch);
      }

      // Solid circle
      ctx.fillStyle = state.colorBadge;
      ctx.beginPath();
      ctx.arc(0, 0, circleR, 0, Math.PI * 2);
      ctx.fill();

      // Black upward upload arrow inside circle
      if (t >= 1.02) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(0, 0, circleR * 0.96, 0, Math.PI * 2);
        ctx.clip();

        const arrowOffsetY = lerp(circleR * 1.5, 0, arrowT);
        ctx.translate(0, arrowOffsetY);
        ctx.rotate(collapseT * Math.PI * 0.5); // rotates toward play triangle!

        ctx.fillStyle = state.colorBg;
        const aw = circleR * 0.92;
        const ah = circleR * 0.96;
        // Arrowhead + stem
        ctx.beginPath();
        ctx.moveTo(0, -ah * 0.58);
        ctx.lineTo(aw * 0.56, ah * 0.06);
        ctx.lineTo(aw * 0.24, ah * 0.06);
        ctx.lineTo(aw * 0.24, ah * 0.62);
        ctx.lineTo(-aw * 0.24, ah * 0.62);
        ctx.lineTo(-aw * 0.24, ah * 0.06);
        ctx.lineTo(-aw * 0.56, ah * 0.06);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
    }

    ctx.restore();
  }

  // =========================================================
  // STAGE 3: Play Button + Cursor Click (1.48 - 1.98s)
  // =========================================================
  function drawStagePlay(t, W, H, unit) {
    const cx = W / 2;
    const cy = H / 2;
    const r = unit * 0.095;
    const strokeW = Math.max(3.5, unit * 0.012);

    const enterT = easeOutCubic(clamp01((t - 1.48) / 0.08));
    // Cursor moves in from bottom-right 1.48 -> 1.80
    const cursorMoveT = easeInOutCubic(clamp01((t - 1.50) / 0.30));
    // Click compression 1.80 -> 1.91
    const clickT = clamp01((t - 1.80) / 0.11);
    const clickScale = clickT > 0
      ? (clickT < 0.45 ? lerp(1.0, 0.86, clickT / 0.45) : lerp(0.86, 1.06, (clickT - 0.45) / 0.55))
      : 1.0;
    // Exit 1.92 -> 1.98
    const exitT = clamp01((t - 1.92) / 0.06);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = enterT * (1 - exitT);

    // Play circle + triangle
    ctx.save();
    ctx.scale(clickScale * lerp(0.85, 1.0, enterT) * lerp(1.0, 1.25, exitT),
              clickScale * lerp(0.85, 1.0, enterT) * lerp(1.0, 1.25, exitT));

    ctx.strokeStyle = state.colorBadge;
    ctx.lineWidth = strokeW;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    // Solid play triangle
    ctx.fillStyle = state.colorBadge;
    const triR = r * 0.44;
    ctx.beginPath();
    ctx.moveTo(-triR * 0.58, -triR * 0.85);
    ctx.lineTo(triR * 1.02, 0);
    ctx.lineTo(-triR * 0.58, triR * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Outlined orange mouse cursor pointer moving to center
    const startX = r * 1.45;
    const startY = r * 1.45;
    const endX = r * 0.16;
    const endY = r * 0.18;
    const curX = lerp(startX, endX, cursorMoveT);
    const curY = lerp(startY, endY, cursorMoveT);
    const cSize = unit * 0.068 * (clickT > 0 && clickT < 0.5 ? 0.9 : 1.0);

    ctx.save();
    ctx.translate(curX, curY);
    ctx.fillStyle = state.colorBg;
    ctx.strokeStyle = state.colorBadge;
    ctx.lineWidth = Math.max(2.5, unit * 0.008);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, cSize * 1.12);
    ctx.lineTo(cSize * 0.30, cSize * 0.84);
    ctx.lineTo(cSize * 0.54, cSize * 1.26);
    ctx.lineTo(cSize * 0.72, cSize * 1.16);
    ctx.lineTo(cSize * 0.48, cSize * 0.74);
    ctx.lineTo(cSize * 0.86, cSize * 0.74);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  // =========================================================
  // STAGE 4: Iconic Logo Reveal + Badge Swing + Wide Subtitle (1.98 - 2.95s)
  // =========================================================
  function drawStageLogo(t, W, H, unit) {
    const leftText = state.left || ' ';
    const rightText = state.right || ' ';
    const subText = (state.sub || '').trim();

    let fontSize = Math.round(unit * 0.185 * (state.size / 100));
    const fontFamily = '"Helvetica Neue", Arial, "Inter", "Noto Sans TC", "PingFang TC", sans-serif';
    ctx.font = `800 ${fontSize}px ${fontFamily}`;

    let leftW = ctx.measureText(leftText).width;
    let rightW = ctx.measureText(rightText).width;

    const calcMetrics = (fs) => {
      ctx.font = `800 ${fs}px ${fontFamily}`;
      const lw = ctx.measureText(leftText).width;
      const rw = ctx.measureText(rightText).width;
      const padX = fs * 0.135;
      const padY = fs * 0.105;
      const gap = fs * 0.08;
      const bw = rw + padX * 2;
      const bh = fs + padY * 2;
      return { lw, rw, padX, padY, gap, bw, bh, fullW: lw + gap + bw };
    };

    let m = calcMetrics(fontSize);
    const maxW = W * 0.84;
    if (m.fullW > maxW && m.fullW > 0) {
      fontSize = Math.max(24, Math.floor(fontSize * (maxW / m.fullW)));
      m = calcMetrics(fontSize);
    }

    const radius = fontSize * 0.115;
    const subFontSize = Math.max(12, Math.round(fontSize * 0.295));
    const subGap = subText ? fontSize * 0.36 : 0;
    const totalBlockH = m.bh + (subText ? subGap + subFontSize : 0);

    const startX = (W - m.fullW) / 2;
    const topY = (H - totalBlockH) / 2;
    const logoCenterY = topY + m.bh / 2;
    const badgeX = startX + m.lw + m.gap;
    const badgeY = topY;

    // Local timeline inside Stage 4 (0.00s -> 0.97s)
    const lt = Math.max(0, t - 1.98);
    // Left text wipe reveal: 0.00 -> 0.25s
    const wipeT = easeOutCubic(clamp01(lt / 0.25));
    // Subtitle reveal: 0.04 -> 0.34s
    const subRevealT = easeOutCubic(clamp01((lt - 0.04) / 0.30));
    // Right badge swing-lock: 0.20 -> 0.42s
    const badgeT = clamp01((lt - 0.20) / 0.22);

    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    // 1. Left Text with left-to-right wipe + orange leading slash
    if (wipeT > 0.001) {
      const clipW = m.lw * wipeT;
      ctx.save();
      ctx.beginPath();
      ctx.rect(startX - 8, topY - 12, clipW + 8, m.bh + 24);
      ctx.clip();

      ctx.font = `800 ${fontSize}px ${fontFamily}`;
      ctx.fillStyle = state.colorLeft;
      ctx.fillText(leftText, startX, logoCenterY + fontSize * 0.03);
      ctx.restore();

      // Leading-edge orange accent during active wipe (matches frames 25-27!)
      if (wipeT > 0.02 && wipeT < 0.98) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(startX + clipW - fontSize * 0.14, topY - 8, fontSize * 0.16, m.bh + 16);
        ctx.clip();
        ctx.font = `800 ${fontSize}px ${fontFamily}`;
        ctx.fillStyle = state.colorBadge;
        ctx.fillText(leftText, startX, logoCenterY + fontSize * 0.03);
        ctx.restore();
      }
    }

    // 2. Right Badge with snappy rotational swing-in & motion blur
    if (badgeT > 0.001) {
      const bScale = badgeT < 1 ? lerp(0.75, 1.0, easeOutBack(badgeT, 1.4)) : 1.0;
      const bAngle = badgeT < 1
        ? (badgeT < 0.65
          ? lerp(-0.24, 0.045, easeOutCubic(badgeT / 0.65))
          : lerp(0.045, 0, (badgeT - 0.65) / 0.35))
        : 0;
      const bAlpha = clamp01(badgeT / 0.25);

      const drawBadge = (alpha, angleOffset, xOffset) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(badgeX + m.bw / 2 + xOffset, badgeY + m.bh / 2);
        ctx.rotate(bAngle + angleOffset);
        ctx.scale(bScale, bScale);
        ctx.translate(-m.bw / 2, -m.bh / 2);

        ctx.fillStyle = state.colorBadge;
        roundRectPath(ctx, 0, 0, m.bw, m.bh, radius);
        ctx.fill();

        ctx.font = `800 ${fontSize}px ${fontFamily}`;
        ctx.fillStyle = state.colorRight;
        ctx.fillText(rightText, m.padX, m.bh / 2 + fontSize * 0.03);
        ctx.restore();
      };

      // Motion-blur trails while swinging
      if (badgeT > 0.05 && badgeT < 0.78) {
        drawBadge(bAlpha * 0.24, -0.09, -6);
        drawBadge(bAlpha * 0.16, -0.15, -12);
      }
      drawBadge(bAlpha, 0, 0);
    }

    // 3. Wide-tracked Subtitle ("c o m m u n i t y") aligned across logo width
    if (subText && subRevealT > 0.001) {
      const chars = Array.from(subText);
      ctx.font = `600 ${subFontSize}px ${fontFamily}`;
      const subY = topY + m.bh + subGap + subFontSize * 0.35;

      // Spread characters cleanly across ~92% of logo width
      const targetSpan = m.fullW * 0.94;
      const totalCharsW = chars.reduce((acc, ch) => acc + ctx.measureText(ch).width, 0);
      const spacing = chars.length > 1
        ? Math.max(subFontSize * 0.18, (targetSpan - totalCharsW) / (chars.length - 1))
        : 0;
      const actualSpan = totalCharsW + spacing * Math.max(0, chars.length - 1);
      let cursorX = W / 2 - actualSpan / 2;

      const visibleCount = Math.ceil(chars.length * subRevealT);
      ctx.fillStyle = state.colorLeft;

      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        const cw = ctx.measureText(ch).width;
        if (i < visibleCount) {
          const charAlpha = i === visibleCount - 1
            ? clamp01((subRevealT * chars.length) - i)
            : 1;
          ctx.save();
          ctx.globalAlpha = charAlpha;
          ctx.fillText(ch, cursorX, subY);
          ctx.restore();
        }
        cursorX += cw + spacing;
      }
    }

    ctx.restore();
  }

  // Master frame renderer
  function renderFrame(p) {
    const W = canvas.width;
    const H = canvas.height;
    const unit = Math.min(W, H);

    ctx.fillStyle = state.colorBg;
    ctx.fillRect(0, 0, W, H);

    if (state.anim === 'logo') {
      // Map 0..1 directly to Stage 4 (1.98 -> 2.95s)
      const t = 1.98 + p * (BASE_DURATION - 1.98);
      drawStageLogo(t, W, H, unit);
      return;
    }

    const t = p * BASE_DURATION;
    if (t < 0.85) {
      drawStageRec(t, W, H, unit);
    } else if (t < 1.48) {
      drawStageLaptop(t, W, H, unit);
    } else if (t < 1.98) {
      drawStagePlay(t, W, H, unit);
    } else {
      drawStageLogo(t, W, H, unit);
    }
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
    valSpeed.textContent = `${(state.speed / 100).toFixed(1)}x`;
    btnSound.classList.toggle('active', state.sound);
  }

  function stopPlayback() {
    playing = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    stopAudio();
    syncUI();
  }

  async function startPlayback(fromStart = false, audioDest = null, onComplete = null) {
    if (fromStart || progress >= 0.995) {
      progress = 0;
    }
    playing = true;
    await startAudio(audioDest, progress);
    lastFrameTime = performance.now();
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
        stopAudio();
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

  // Export WebM video with original audio track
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
      await loadAudioBuffer();
      const videoStream = canvas.captureStream(60);
      let combinedStream = videoStream;
      let audioDest = null;

      if (state.sound && audioBuffer) {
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
      const recorder = new MediaRecorder(
        combinedStream,
        mimeType ? { mimeType, videoBitsPerSecond: 6000000 } : undefined
      );
      const chunks = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const donePromise = new Promise((resolve) => {
        recorder.onstop = resolve;
      });

      recorder.start();
      await startPlayback(true, audioDest, () => {
        setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, 160);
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
    if (playing) stopPlayback();
    else startPlayback(false);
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
    if (!state.sound) stopAudio();
    syncUI();
  });

  btnFullscreen.addEventListener('click', () => {
    if (!document.fullscreenElement) stageFrame.requestFullscreen?.();
    else document.exitFullscreen?.();
  });

  inputLeft.addEventListener('input', () => {
    state.left = inputLeft.value;
    renderFrame(progress);
  });

  inputRight.addEventListener('input', () => {
    state.right = inputRight.value;
    renderFrame(progress);
  });

  inputSub.addEventListener('input', () => {
    state.sub = inputSub.value;
    renderFrame(progress);
  });

  inputRec.addEventListener('input', () => {
    state.rec = inputRec.value;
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

  rangeSpeed.addEventListener('input', () => {
    state.speed = Number(rangeSpeed.value);
    syncUI();
  });

  btnExportVideo.addEventListener('click', exportVideo);
  btnExportPng.addEventListener('click', exportPng);

  btnReset.addEventListener('click', () => {
    stopPlayback();
    Object.assign(state, DEFAULTS);
    inputLeft.value = state.left;
    inputRight.value = state.right;
    inputSub.value = state.sub;
    inputRec.value = state.rec;
    colorLeft.value = state.colorLeft;
    colorBadge.value = state.colorBadge;
    colorRight.value = state.colorRight;
    colorBg.value = state.colorBg;
    rangeSize.value = state.size;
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
