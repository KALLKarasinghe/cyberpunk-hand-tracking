/* ============================================
   CYBERHANDS — Script
   Real-time hand tracking with cyberpunk visuals
   ============================================ */

(() => {
  'use strict';

  // ---- DOM refs ----
  const videoEl = document.getElementById('webcam');
  const canvasEl = document.getElementById('output-canvas');
  const ctx = canvasEl.getContext('2d');
  const loadingOverlay = document.getElementById('loading-overlay');

  // HUD elements
  const hudStatus = document.getElementById('hud-status');
  const hudHands = document.getElementById('hud-hands');
  const hudSpread = document.getElementById('hud-spread');
  const hudFps = document.getElementById('hud-fps');
  const hudSpreadBar = document.getElementById('hud-spread-bar');

  // ---- Constants ----
  // MediaPipe hand landmark indices
  const WRIST = 0;
  const THUMB_TIP = 4;
  const INDEX_TIP = 8;
  const MIDDLE_TIP = 12;
  const RING_TIP = 16;
  const PINKY_TIP = 20;

  const FINGERTIP_INDICES = [THUMB_TIP, INDEX_TIP, MIDDLE_TIP, RING_TIP, PINKY_TIP];

  // Palm base landmarks (MCP joints + wrist) for cage effect
  const PALM_BASE_INDICES = [WRIST, 5, 9, 13, 17]; // wrist, index_mcp, middle_mcp, ring_mcp, pinky_mcp

  // Neon color palette
  const NEON_COLORS = {
    cyan:    { r: 0,   g: 255, b: 247 },
    magenta: { r: 255, g: 0,   b: 255 },
    lime:    { r: 57,  g: 255, b: 20  },
    hotPink: { r: 255, g: 45,  b: 123 },
    blue:    { r: 0,   g: 170, b: 255 },
  };

  const INTER_HAND_COLORS = ['#00fff7', '#ff00ff', '#39ff14', '#0af', '#ff2d7b'];
  const CAGE_COLORS_LEFT  = ['#00fff7', '#00ddd6', '#00bbb5', '#009994', '#007773'];
  const CAGE_COLORS_RIGHT = ['#ff00ff', '#dd00dd', '#bb00bb', '#990099', '#770077'];

  // ---- State ----
  let lastFrameTime = performance.now();
  let fps = 0;
  let frameCount = 0;
  let fpsAccum = 0;
  let animationPhase = 0;
  let loadingDismissed = false;

  // ---- Canvas sizing ----
  function resizeCanvas() {
    canvasEl.width = window.innerWidth;
    canvasEl.height = window.innerHeight;
  }
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  // ---- Utility functions ----
  function landmarkToPixel(lm) {
    return {
      x: lm.x * canvasEl.width,
      y: lm.y * canvasEl.height,
    };
  }

  function distance(p1, p2) {
    const dx = p1.x - p2.x;
    const dy = p1.y - p2.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function midpoint(p1, p2) {
    return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  }

  // ---- Drawing helpers ----
  function drawNeonLine(x1, y1, x2, y2, color, shadowColor, lineWidth = 2, blur = 15) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.shadowBlur = blur;
    ctx.shadowColor = shadowColor;
    ctx.lineCap = 'round';
    ctx.stroke();
    // Double-draw for brighter glow core
    ctx.shadowBlur = blur * 0.4;
    ctx.lineWidth = lineWidth * 0.5;
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = 0.4;
    ctx.stroke();
    ctx.restore();
  }

  function drawNeonDot(x, y, radius, color, shadowColor) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.shadowBlur = 20;
    ctx.shadowColor = shadowColor;
    ctx.fill();
    // Bright core
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.7;
    ctx.shadowBlur = 5;
    ctx.fill();
    ctx.restore();
  }

  function drawPulsingRing(x, y, baseRadius, color, phase) {
    const pulseRadius = baseRadius + Math.sin(phase) * 4;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, pulseRadius, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.shadowBlur = 12;
    ctx.shadowColor = color;
    ctx.globalAlpha = 0.4 + Math.sin(phase) * 0.2;
    ctx.stroke();
    ctx.restore();
  }

  // ---- Draw the geometric cage for a single hand ----
  function drawHandCage(landmarks, colors, phase) {
    const tips = FINGERTIP_INDICES.map(i => landmarkToPixel(landmarks[i]));
    const bases = PALM_BASE_INDICES.map(i => landmarkToPixel(landmarks[i]));
    const wrist = landmarkToPixel(landmarks[WRIST]);

    // Draw cage lines: each fingertip to each palm base point
    for (let t = 0; t < tips.length; t++) {
      for (let b = 0; b < bases.length; b++) {
        const alpha = 0.15 + 0.1 * Math.sin(phase + t + b);
        ctx.save();
        ctx.globalAlpha = alpha;
        drawNeonLine(
          tips[t].x, tips[t].y,
          bases[b].x, bases[b].y,
          colors[t], colors[t], 1, 10
        );
        ctx.restore();
      }
    }

    // Draw lines connecting consecutive fingertips (pentagon top)
    for (let i = 0; i < tips.length; i++) {
      const next = (i + 1) % tips.length;
      drawNeonLine(
        tips[i].x, tips[i].y,
        tips[next].x, tips[next].y,
        colors[i], colors[i], 1.5, 12
      );
    }

    // Draw lines connecting consecutive palm bases (pentagon bottom)
    for (let i = 0; i < bases.length; i++) {
      const next = (i + 1) % bases.length;
      ctx.save();
      ctx.globalAlpha = 0.4;
      drawNeonLine(
        bases[i].x, bases[i].y,
        bases[next].x, bases[next].y,
        colors[0], colors[0], 1, 8
      );
      ctx.restore();
    }

    // Draw dots at fingertips
    for (let i = 0; i < tips.length; i++) {
      drawNeonDot(tips[i].x, tips[i].y, 5, colors[i], colors[i]);
      drawPulsingRing(tips[i].x, tips[i].y, 12, colors[i], phase + i);
    }

    // Draw wrist dot
    drawNeonDot(wrist.x, wrist.y, 4, colors[0], colors[0]);
  }

  // ---- Draw inter-hand connections ----
  function drawInterHandConnections(landmarks1, landmarks2, phase) {
    const tips1 = FINGERTIP_INDICES.map(i => landmarkToPixel(landmarks1[i]));
    const tips2 = FINGERTIP_INDICES.map(i => landmarkToPixel(landmarks2[i]));

    for (let i = 0; i < tips1.length; i++) {
      const color = INTER_HAND_COLORS[i];
      const pulseWidth = 2 + Math.sin(phase * 2 + i) * 0.8;
      drawNeonLine(
        tips1[i].x, tips1[i].y,
        tips2[i].x, tips2[i].y,
        color, color, pulseWidth, 15
      );

      // Draw a midpoint energy node
      const mid = midpoint(tips1[i], tips2[i]);
      const nodeSize = 2.5 + Math.sin(phase * 3 + i * 0.7) * 1.5;
      drawNeonDot(mid.x, mid.y, nodeSize, color, color);
    }

    // Draw cross-connections for extra visual complexity (thumb to pinky, etc.)
    const crossPairs = [[0, 4], [1, 3], [2, 2], [3, 1], [4, 0]];
    for (const [a, b] of crossPairs) {
      ctx.save();
      ctx.globalAlpha = 0.12 + 0.05 * Math.sin(phase + a + b);
      drawNeonLine(
        tips1[a].x, tips1[a].y,
        tips2[b].x, tips2[b].y,
        '#ff00ff', '#ff00ff', 0.8, 8
      );
      ctx.restore();
    }
  }

  // ---- Calculate spread percentage ----
  function calculateSpread(landmarks1, landmarks2) {
    const wrist1 = landmarkToPixel(landmarks1[WRIST]);
    const wrist2 = landmarkToPixel(landmarks2[WRIST]);
    const dist = distance(wrist1, wrist2);
    const maxDist = Math.sqrt(canvasEl.width ** 2 + canvasEl.height ** 2) * 0.6;
    return Math.min(100, Math.max(0, (dist / maxDist) * 100));
  }

  // ---- Draw vignette effect ----
  function drawVignette() {
    const gradient = ctx.createRadialGradient(
      canvasEl.width / 2, canvasEl.height / 2, canvasEl.height * 0.3,
      canvasEl.width / 2, canvasEl.height / 2, canvasEl.height * 0.9
    );
    gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0.6)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);
  }

  // ---- Draw ambient particles ----
  const particles = Array.from({ length: 40 }, () => ({
    x: Math.random(),
    y: Math.random(),
    speed: 0.0002 + Math.random() * 0.0005,
    size: 0.5 + Math.random() * 1.5,
    opacity: 0.1 + Math.random() * 0.3,
  }));

  function drawParticles(phase) {
    for (const p of particles) {
      p.y -= p.speed;
      if (p.y < -0.01) { p.y = 1.01; p.x = Math.random(); }
      const px = p.x * canvasEl.width;
      const py = p.y * canvasEl.height;
      const flickerOpacity = p.opacity * (0.7 + 0.3 * Math.sin(phase * 3 + p.x * 10));
      ctx.save();
      ctx.globalAlpha = flickerOpacity;
      ctx.beginPath();
      ctx.arc(px, py, p.size, 0, Math.PI * 2);
      ctx.fillStyle = '#00fff7';
      ctx.shadowBlur = 6;
      ctx.shadowColor = '#00fff7';
      ctx.fill();
      ctx.restore();
    }
  }

  // ---- Main result callback ----
  function onResults(results) {
    const now = performance.now();
    const delta = now - lastFrameTime;
    lastFrameTime = now;
    frameCount++;
    fpsAccum += delta;
    if (fpsAccum >= 500) {
      fps = Math.round((frameCount / fpsAccum) * 1000);
      frameCount = 0;
      fpsAccum = 0;
    }
    animationPhase += delta * 0.003;

    // Dismiss loading overlay on first successful frame
    if (!loadingDismissed) {
      loadingDismissed = true;
      loadingOverlay.classList.add('hidden');
    }

    // ---- Draw camera feed ----
    ctx.save();
    // Mirror the canvas horizontally for selfie view
    ctx.translate(canvasEl.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(results.image, 0, 0, canvasEl.width, canvasEl.height);
    ctx.restore();

    // Darken the feed slightly for contrast
    ctx.fillStyle = 'rgba(0, 0, 10, 0.35)';
    ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);

    // Draw vignette
    drawVignette();

    // Draw ambient particles
    drawParticles(animationPhase);

    const numHands = results.multiHandLandmarks ? results.multiHandLandmarks.length : 0;

    // ---- Update HUD ----
    hudHands.textContent = numHands;
    hudFps.textContent = fps;

    if (numHands === 0) {
      hudStatus.textContent = 'SCANNING';
      hudStatus.className = 'hud-value warning';
      hudSpread.textContent = '—';
      hudSpreadBar.style.width = '0%';
    } else if (numHands === 1) {
      hudStatus.textContent = 'TRACKING';
      hudStatus.className = 'hud-value active';
      hudSpread.textContent = '—';
      hudSpreadBar.style.width = '0%';
    } else {
      hudStatus.textContent = 'DUAL LOCK';
      hudStatus.className = 'hud-value active';
    }

    // ---- Draw hand geometry ----
    if (numHands >= 1) {
      // We need to mirror the landmarks since our canvas is mirrored
      const mirroredLandmarks = results.multiHandLandmarks.map(hand =>
        hand.map(lm => ({ ...lm, x: 1 - lm.x }))
      );

      // Draw cage for each hand
      drawHandCage(mirroredLandmarks[0], CAGE_COLORS_LEFT, animationPhase);

      if (numHands >= 2) {
        drawHandCage(mirroredLandmarks[1], CAGE_COLORS_RIGHT, animationPhase);

        // Draw inter-hand connections
        drawInterHandConnections(mirroredLandmarks[0], mirroredLandmarks[1], animationPhase);

        // Calculate & display spread
        const spread = calculateSpread(mirroredLandmarks[0], mirroredLandmarks[1]);
        hudSpread.textContent = `${spread.toFixed(1)}%`;
        hudSpreadBar.style.width = `${spread}%`;
      }
    }

    // ---- Draw grid overlay (subtle) ----
    drawGrid(animationPhase);
  }

  // ---- Subtle grid overlay ----
  function drawGrid(phase) {
    ctx.save();
    ctx.globalAlpha = 0.03 + 0.01 * Math.sin(phase * 0.5);
    ctx.strokeStyle = '#00fff7';
    ctx.lineWidth = 0.5;
    const spacing = 60;
    for (let x = 0; x < canvasEl.width; x += spacing) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvasEl.height);
      ctx.stroke();
    }
    for (let y = 0; y < canvasEl.height; y += spacing) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvasEl.width, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---- Initialize MediaPipe Hands ----
  async function init() {
    const hands = new Hands({
      locateFile: (file) => {
        return `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`;
      }
    });

    hands.setOptions({
      maxNumHands: 2,
      modelComplexity: 1,
      minDetectionConfidence: 0.7,
      minTrackingConfidence: 0.5,
    });

    hands.onResults(onResults);

    // Enumerate video devices and pick the laptop camera (skip phone cameras)
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoDevices = devices.filter(d => d.kind === 'videoinput');
    console.log('Available cameras:', videoDevices.map(d => `${d.label} [${d.deviceId.slice(0,8)}]`));

    // Prefer a device whose label does NOT contain phone-related keywords
    const phoneKeywords = /redmi|android|droid|iphone|phone|mobile|sm-|galaxy|pixel|oneplus|oppo|vivo|realme|poco/i;
    const laptopCam = videoDevices.find(d => !phoneKeywords.test(d.label)) || videoDevices[0];

    const constraints = {
      video: {
        deviceId: laptopCam ? { exact: laptopCam.deviceId } : undefined,
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    };

    console.log('Selected camera:', laptopCam?.label || 'default');
    const stream = await navigator.mediaDevices.getUserMedia(constraints);

    videoEl.srcObject = stream;
    await videoEl.play();

    // Manual frame loop instead of MediaPipe Camera utility
    async function processFrame() {
      if (videoEl.readyState >= 2) {
        await hands.send({ image: videoEl });
      }
      requestAnimationFrame(processFrame);
    }
    requestAnimationFrame(processFrame);
  }

  init().catch((err) => {
    console.error('CyberHands init error:', err);
    hudStatus.textContent = 'ERROR';
    hudStatus.className = 'hud-value warning';
    const loaderText = document.querySelector('.loader-text');
    if (loaderText) {
      loaderText.textContent = 'INITIALIZATION FAILED';
      loaderText.style.color = '#ff2d7b';
    }
    const loaderSub = document.querySelector('.loader-sub');
    if (loaderSub) {
      loaderSub.textContent = 'Camera access denied or unavailable. Please allow camera permissions.';
    }
  });
})();
