(() => {
  'use strict';

  // Canvas setup
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  // UI elements
  const collectedEl = document.getElementById('collected');
  const totalEl = document.getElementById('total');
  const winEl = document.getElementById('win');
  const restartBtn = document.getElementById('restartBtn');
  const flightTimeEl = document.getElementById('flightTime');

  // Game constants
  const GRAVITY = 2000; // px/s^2
  const MAX_RUN_SPEED = 360; // px/s
  const RUN_ACCEL = 2200; // px/s^2
  const RUN_DECEL = 2600; // px/s^2
  const JUMP_SPEED = 760; // px/s
  const WORLD_MIN_X = -500;
  const WORLD_MAX_X = 2800;
  // Flight power-up constants
  const FLIGHT_ACCEL = 2400; // upward acceleration while holding jump
  const FLIGHT_MAX_UP_SPEED = 520; // clamp upward speed while flying
  const FLIGHT_SECONDS = 6.0; // seconds of flight energy per can

  // Input state
  const input = {
    left: false,
    right: false,
    jump: false,
  };
  let wantJump = false; // edge-trigger for jump requests

  // Player state
  const player = {
    x: 40,
    y: 300,
    w: 36,
    h: 46,
    vx: 0,
    vy: 0,
    grounded: false,
    facing: 1, // 1 → right, -1 → left
    animTime: 0,
    landTimer: 0,
    flight: 0, // seconds left
  };

  // World geometry (simple platforms)
  const platforms = [
    { x: -500, y: 500, w: 3600, h: 70 }, // big ground
    { x: 220, y: 440, w: 160, h: 22 },
    { x: 480, y: 400, w: 160, h: 22 },
    { x: 760, y: 360, w: 200, h: 22 },
    { x: 1060, y: 320, w: 220, h: 22 },
    { x: 1400, y: 420, w: 260, h: 22 },
    { x: 1800, y: 360, w: 220, h: 22 },
    { x: 2100, y: 300, w: 220, h: 22 },
    { x: 2450, y: 500-80, w: 280, h: 22 },
  ];

  // Collectibles (matcha cups)
  const matcha = [
    { x: 260, y: 400 },
    { x: 540, y: 360 },
    { x: 840, y: 320 },
    { x: 1120, y: 280 },
    { x: 1510, y: 380 },
    { x: 1860, y: 320 },
    { x: 2160, y: 260 },
    { x: 2550, y: 390 },
  ].map(p => ({ ...p, r: 14, collected: false }));

  // Power-ups (Red Bull cans)
  const powerups = [
    { x: 1020, y: 250, r: 16, taken: false, type: 'redbull' },
    { x: 2050, y: 230, r: 16, taken: false, type: 'redbull' },
  ];

  // Camera
  const camera = { x: 0, y: 0 };

  // Simple audio for pickups
  let audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
    }
  }
  function playPickup() {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(740, t);
    o.frequency.exponentialRampToValueAtTime(1180, t + 0.08);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(audioCtx.destination);
    o.start(t);
    o.stop(t + 0.22);
  }
  function playPowerup() {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    const o = audioCtx.createOscillator();
    const o2 = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'square';
    o2.type = 'square';
    o.frequency.setValueAtTime(330, t);
    o2.frequency.setValueAtTime(495, t);
    o.frequency.exponentialRampToValueAtTime(660, t + 0.18);
    o2.frequency.exponentialRampToValueAtTime(990, t + 0.18);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g);
    o2.connect(g);
    g.connect(audioCtx.destination);
    o.start(t); o.stop(t + 0.32);
    o2.start(t); o2.stop(t + 0.32);
  }

  // Helpers
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const now = () => performance.now();

  function resetGame() {
    player.x = 40;
    player.y = 200;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.facing = 1;
    matcha.forEach(m => (m.collected = false));
    powerups.forEach(p => (p.taken = false));
    winEl.classList.add('hidden');
    updateHud();
  }

  function updateHud() {
    const got = matcha.filter(m => m.collected).length;
    collectedEl.textContent = String(got);
    totalEl.textContent = String(matcha.length);
    if (flightTimeEl) {
      flightTimeEl.textContent = player.flight.toFixed(1);
    }
  }

  // Input handlers
  window.addEventListener('keydown', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') input.left = true;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') input.right = true;
    if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space') {
      if (!input.jump) wantJump = true;
      input.jump = true;
    }
    if (e.code === 'KeyR') resetGame();
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') input.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') input.right = false;
    if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space') input.jump = false;
  });

  // Touch controls
  const controls = document.getElementById('controls');
  function bindControl(btn, on, off) {
    btn.addEventListener('touchstart', (e) => { e.preventDefault(); ensureAudio(); on(); }, { passive: false });
    btn.addEventListener('touchend', (e) => { e.preventDefault(); off(); }, { passive: false });
    btn.addEventListener('touchcancel', (e) => { e.preventDefault(); off(); }, { passive: false });
    btn.addEventListener('mousedown', (e) => { e.preventDefault(); ensureAudio(); on(); });
    btn.addEventListener('mouseup', (e) => { e.preventDefault(); off(); });
    btn.addEventListener('mouseleave', (e) => { e.preventDefault(); off(); });
  }
  const leftBtn = controls.querySelector('[data-dir="left"]');
  const rightBtn = controls.querySelector('[data-dir="right"]');
  const jumpBtn = controls.querySelector('[data-dir="jump"]');
  bindControl(leftBtn, () => (input.left = true), () => (input.left = false));
  bindControl(rightBtn, () => (input.right = true), () => (input.right = false));
  bindControl(jumpBtn, () => { if (!input.jump) wantJump = true; input.jump = true; }, () => (input.jump = false));

  restartBtn.addEventListener('click', resetGame);

  // Collision helpers
  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }
  function resolveCollisionsX() {
    for (const p of platforms) {
      if (rectsOverlap(player, p)) {
        if (player.vx > 0) {
          player.x = p.x - player.w;
        } else if (player.vx < 0) {
          player.x = p.x + p.w;
        }
        player.vx = 0;
      }
    }
  }
  function resolveCollisionsY() {
    for (const p of platforms) {
      if (rectsOverlap(player, p)) {
        if (player.vy > 0) {
          player.y = p.y - player.h;
          player.vy = 0;
          player.grounded = true;
        } else if (player.vy < 0) {
          player.y = p.y + p.h;
          player.vy = 0;
        }
      }
    }
  }

  function update(dt) {
    // Horizontal movement
    const movingLeft = input.left && !input.right;
    const movingRight = input.right && !input.left;
    if (movingLeft) {
      player.vx = Math.max(player.vx - RUN_ACCEL * dt, -MAX_RUN_SPEED);
      player.facing = -1;
    } else if (movingRight) {
      player.vx = Math.min(player.vx + RUN_ACCEL * dt, MAX_RUN_SPEED);
      player.facing = 1;
    } else {
      // deceleration
      if (player.vx > 0) {
        player.vx = Math.max(0, player.vx - RUN_DECEL * dt);
      } else if (player.vx < 0) {
        player.vx = Math.min(0, player.vx + RUN_DECEL * dt);
      }
    }

    // Jump from ground
    if (wantJump && player.grounded) {
      ensureAudio();
      player.vy = -JUMP_SPEED;
      player.grounded = false;
    }
    wantJump = false;

    // Flight thrust (if powered and holding jump)
    let usingFlight = false;
    if (player.flight > 0 && input.jump) {
      usingFlight = true;
    }

    // Apply gravity and optional flight thrust
    let ay = GRAVITY;
    if (usingFlight) {
      ay -= FLIGHT_ACCEL;
    }
    player.vy += ay * dt;
    if (usingFlight) {
      // Clamp ascent speed and drain energy only when used
      player.vy = Math.max(player.vy, -FLIGHT_MAX_UP_SPEED);
      player.flight = Math.max(0, player.flight - dt);
    }

    // Integrate and collide X
    player.x += player.vx * dt;
    resolveCollisionsX();

    // Integrate and collide Y
    player.y += player.vy * dt;
    let wasGrounded = player.grounded;
    player.grounded = false;
    resolveCollisionsY();
    if (!wasGrounded && player.grounded) {
      player.landTimer = 0.12; // landing squash
    }

    // Timers
    if (player.landTimer > 0) {
      player.landTimer = Math.max(0, player.landTimer - dt);
    }
    player.animTime += dt;

    // Clamp to world bounds
    player.x = clamp(player.x, WORLD_MIN_X, WORLD_MAX_X);
    if (player.y > 2000) { // fell off
      player.x = 40; player.y = 200; player.vx = 0; player.vy = 0; player.grounded = false;
    }

    // Camera follows player
    camera.x = clamp(player.x + player.w / 2 - canvas.width / 2, WORLD_MIN_X, WORLD_MAX_X - canvas.width);
    camera.y = 0;

    // Collect matcha
    for (const m of matcha) {
      if (m.collected) continue;
      // circle-rect hit test
      const cx = m.x, cy = m.y, r = m.r;
      const rx = player.x, ry = player.y, rw = player.w, rh = player.h;
      const nx = clamp(cx, rx, rx + rw);
      const ny = clamp(cy, ry, ry + rh);
      const dx = cx - nx, dy = cy - ny;
      if (dx*dx + dy*dy <= r*r) {
        m.collected = true;
        playPickup();
        updateHud();
      }
    }

    // Power-up pickups
    for (const p of powerups) {
      if (p.taken) continue;
      const cx = p.x, cy = p.y, r = p.r;
      const rx = player.x, ry = player.y, rw = player.w, rh = player.h;
      const nx = clamp(cx, rx, rx + rw);
      const ny = clamp(cy, ry, ry + rh);
      const dx = cx - nx, dy = cy - ny;
      if (dx*dx + dy*dy <= r*r) {
        p.taken = true;
        ensureAudio();
        playPowerup();
        player.flight = Math.min(player.flight + FLIGHT_SECONDS, FLIGHT_SECONDS * 2);
        updateHud();
      }
    }

    // Win check
    if (matcha.every(m => m.collected)) {
      winEl.classList.remove('hidden');
    }
  }

  function drawBackground() {
    // sky
    const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
    g.addColorStop(0, '#cfe7ff');
    g.addColorStop(1, '#eaf4ff');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // distant hills
    ctx.save();
    ctx.translate(-camera.x * 0.3, 0);
    ctx.fillStyle = '#c0e3b0';
    for (let i = -2; i < 10; i++) {
      const x = i * 400;
      ctx.beginPath();
      ctx.ellipse(x + 200, canvas.height - 60, 260, 80, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPlatforms() {
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    for (const p of platforms) {
      // dirt
      ctx.fillStyle = '#8b5a2b';
      ctx.fillRect(p.x, p.y, p.w, p.h);
      // grass top
      ctx.fillStyle = '#72bf5b';
      ctx.fillRect(p.x, p.y - 6, p.w, 10);
    }
    ctx.restore();
  }

  function drawMatcha() {
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    for (const m of matcha) {
      if (m.collected) continue;
      const bounce = Math.sin(performance.now() / 400 + m.x * 0.01) * 3;
      const x = m.x, y = m.y + bounce;

      // cup
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#2a2a2a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 12, y);
      ctx.lineTo(x + 12, y);
      ctx.lineTo(x + 9, y + 14);
      ctx.lineTo(x - 9, y + 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // tea
      ctx.fillStyle = '#66bb55';
      ctx.fillRect(x - 11, y + 1, 22, 5);

      // steam
      ctx.strokeStyle = 'rgba(100,100,100,0.5)';
      ctx.beginPath();
      ctx.moveTo(x - 4, y - 6);
      ctx.bezierCurveTo(x - 6, y - 12, x - 1, y - 16, x - 3, y - 20);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPowerups() {
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    for (const p of powerups) {
      if (p.taken) continue;
      const bounce = Math.sin(performance.now() / 500 + p.x * 0.02) * 4;
      const x = p.x, y = p.y + bounce;

      // Simple Red Bull-like can
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = '#c0c6d4';
      ctx.fillRect(-8, -18, 16, 36);
      // split colors
      ctx.fillStyle = '#d82424';
      ctx.fillRect(-8, -18, 8, 36);
      ctx.fillStyle = '#2b6bd9';
      ctx.fillRect(0, -18, 8, 36);
      // top rim
      ctx.fillStyle = '#e8edf5';
      ctx.fillRect(-8, -18, 16, 3);
      // lightning icon
      ctx.fillStyle = '#ffd24a';
      ctx.beginPath();
      ctx.moveTo(-2, -2);
      ctx.lineTo(2, -6);
      ctx.lineTo(0, 0);
      ctx.lineTo(3, 2);
      ctx.lineTo(-1, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawPurin() {
    ctx.save();
    ctx.translate(-camera.x, -camera.y);
    const x = player.x, y = player.y, w = player.w, h = player.h;
    const cx = x + w / 2;
    const cy = y + h / 2;

    // Animation state
    const speed = Math.abs(player.vx);
    const runFactor = clamp(speed / MAX_RUN_SPEED, 0, 1);
    const running = player.grounded && speed > 10;
    const jumping = !player.grounded;
    const rising = jumping && player.vy < -50;
    const falling = jumping && player.vy >= -50;
    const osc = Math.sin(player.animTime * (10 + runFactor * 6));
    const bob = running ? osc * 2 : Math.sin(player.animTime * 2) * 1.2;

    // Squash & stretch
    let scaleX = 1;
    let scaleY = 1;
    if (running) {
      scaleX *= 1 + (-osc) * 0.05;
      scaleY *= 1 + (osc) * 0.05;
    }
    if (rising) { scaleX *= 0.94; scaleY *= 1.06; }
    if (falling) { scaleX *= 1.06; scaleY *= 0.94; }
    if (player.landTimer > 0) {
      const t = player.landTimer / 0.12; // 0..1
      scaleX *= 1 + 0.10 * t;
      scaleY *= 1 - 0.12 * t;
    }

    // Local transform: center, flip, squash, bob
    ctx.translate(cx, cy + bob);
    ctx.scale(player.facing * scaleX, scaleY);

    // Colors
    const fillBody = '#f7d45a';
    const fillFeet = '#f2c83c';
    const strokeBody = '#5a3f1b';
    const fillBeret = '#6b4a21';
    const faceInk = '#3a2a14';

    // Body (rounded blob)
    ctx.fillStyle = fillBody;
    ctx.strokeStyle = strokeBody;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 4, w * 0.55, h * 0.58, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Ears (floppy)
    const earSwing = running ? osc * 0.35 : jumping ? 0.18 * (player.vy > 0 ? -1 : 1) : Math.sin(player.animTime * 2) * 0.12;
    function ear(sign) {
      ctx.save();
      ctx.translate(w * 0.34 * sign, -h * 0.06);
      ctx.rotate(earSwing * sign);
      ctx.fillStyle = fillBody;
      ctx.strokeStyle = strokeBody;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(18 * sign, 4, 26 * sign, 12);
      ctx.quadraticCurveTo(30 * sign, 18, 18 * sign, 22);
      ctx.quadraticCurveTo(6 * sign, 20, -2 * sign, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ear(1); ear(-1);

    // Wings if powered
    if (player.flight > 0) {
      const flap = Math.sin(player.animTime * (input.jump ? 18 : 12));
      function wing(sign) {
        ctx.save();
        ctx.translate(w * 0.32 * sign, -h * 0.04);
        ctx.rotate(flap * 0.3 * sign);
        // base wing
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.strokeStyle = 'rgba(70,70,90,0.7)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(16 * sign, -6, 28 * sign, -2);
        ctx.quadraticCurveTo(22 * sign, 6, 8 * sign, 10);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // feathers
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(10 * sign + i * 6 * sign, 2 + i * 2);
          ctx.quadraticCurveTo(16 * sign + i * 6 * sign, 6 + i * 2, 12 * sign + i * 6 * sign, 10 + i * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
      wing(1); wing(-1);
    }

    // Arms (small curves)
    ctx.strokeStyle = strokeBody;
    ctx.beginPath();
    ctx.moveTo(w * 0.28, h * 0.10);
    ctx.quadraticCurveTo(w * 0.36, h * 0.20, w * 0.28, h * 0.26);
    ctx.moveTo(-w * 0.28, h * 0.10);
    ctx.quadraticCurveTo(-w * 0.36, h * 0.20, -w * 0.28, h * 0.26);
    ctx.stroke();

    // Feet with stride
    const stride = running ? osc : 0;
    ctx.fillStyle = fillFeet;
    ctx.beginPath();
    ctx.ellipse(-w * 0.18 + stride * 3, h * 0.32, 8, 4.2, 0, 0, Math.PI * 2);
    ctx.ellipse(w * 0.18 - stride * 3, h * 0.32, 8, 4.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Beret
    ctx.fillStyle = fillBeret;
    ctx.beginPath();
    ctx.ellipse(0 + 2, -h * 0.36, w * 0.40, h * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = strokeBody;
    ctx.beginPath();
    ctx.moveTo(2, -h * 0.40);
    ctx.lineTo(2, -h * 0.48);
    ctx.stroke();

    // Face
    ctx.fillStyle = faceInk;
    const eyeY = -h * 0.06;
    const eyeDX = running ? osc * 1.5 : 0;
    ctx.beginPath();
    ctx.arc(-w * 0.16 + eyeDX, eyeY, 2, 0, Math.PI * 2);
    ctx.arc(w * 0.16 + eyeDX, eyeY, 2, 0, Math.PI * 2);
    ctx.fill();
    // nose + mouth
    ctx.strokeStyle = faceInk;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.02);
    ctx.lineTo(0, h * 0.02);
    ctx.moveTo(-4, h * 0.04);
    ctx.quadraticCurveTo(0, h * 0.08, 4, h * 0.04);
    ctx.stroke();

    ctx.restore();
  }

  function render() {
    drawBackground();
    drawPlatforms();
    drawPowerups();
    drawMatcha();
    drawPurin();
  }

  // Main loop
  let last = now();
  function frame() {
    const t = now();
    let dtMs = t - last;
    last = t;
    let dt = Math.min(0.033, dtMs / 1000);
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  // Initialize
  updateHud();
  resetGame();
  requestAnimationFrame(frame);
})();


