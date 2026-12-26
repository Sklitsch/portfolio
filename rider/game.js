(() => {
  "use strict";

  const STORE_KEY = "rider-neon-run-v1";
  const bikes = [
    { name: "VECTOR", color: "#54f5e8", price: 0, style: "01 / STARTER" },
    { name: "PULSE", color: "#f65bdb", price: 80, style: "02 / AFTERGLOW" },
    { name: "NOVA", color: "#aa85ff", price: 180, style: "03 / NIGHTSHIFT" },
    { name: "SOLAR", color: "#ffd66e", price: 350, style: "04 / SUNRUNNER" },
  ];
  const featureCycle = ["straight", "hill", "climb", "descent", "ramp", "gap", "hill", "straight", "gap", "ramp", "descent"];
  const $ = (selector) => document.querySelector(selector);
  const canvas = $("#game-canvas");
  const ctx = canvas.getContext("2d");
  const preview = $("#bike-preview");
  const previewCtx = preview.getContext("2d");
  const screens = {
    home: $("#home-screen"),
    pause: $("#pause-screen"),
    over: $("#over-screen"),
    garage: $("#garage-screen"),
    settings: $("#settings-screen"),
  };
  const newProfile = () => ({ best: 0, coins: 0, unlocked: [0], selected: 0, sound: true, effects: true });
  let profile = loadProfile();
  let width = 0;
  let height = 0;
  let mode = "home";
  let frameTime = 0;
  let lastTime = 0;
  let audio = null;
  let terrain = [];
  let particles = [];
  let rider;
  let cameraX = 0;
  let score = 0;
  let runCoins = 0;
  let distanceAtStart = 0;
  let lastSegmentX = 0;
  let currentGroundY = 0;
  let segmentIndex = 0;
  let featureOffset = 0;
  let settingsReturnScreen = "home";

  function loadProfile() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (!saved || typeof saved !== "object") return newProfile();
      const unlocked = Array.isArray(saved.unlocked)
        ? saved.unlocked.filter((id) => Number.isInteger(id) && id >= 0 && id < bikes.length)
        : [0];
      if (!unlocked.includes(0)) unlocked.unshift(0);
      return {
        best: Math.max(0, Number(saved.best) || 0),
        coins: Math.max(0, Number(saved.coins) || 0),
        unlocked,
        selected: unlocked.includes(saved.selected) ? saved.selected : 0,
        sound: saved.sound !== false,
        effects: saved.effects !== false,
      };
    } catch (error) {
      return newProfile();
    }
  }

  function saveProfile() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(profile));
    } catch (error) {
      announce("Speichern nicht möglich. Prüfe den verfügbaren Browser-Speicher.");
    }
  }

  function announce(message) {
    let status = $("#live-status");
    if (!status) {
      status = document.createElement("span");
      status.id = "live-status";
      status.setAttribute("aria-live", "polite");
      status.className = "visually-hidden";
      document.body.append(status);
    }
    status.textContent = message;
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    preview.width = Math.round(preview.clientWidth * ratio);
    preview.height = Math.round(preview.clientHeight * ratio);
    previewCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (mode === "home") drawScene(0);
  }

  function randomBetween(min, max) {
    return min + Math.random() * (max - min);
  }

  function resetRun() {
    terrain = [];
    particles = [];
    cameraX = 0;
    score = 0;
    runCoins = 0;
    distanceAtStart = 0;
    const baseY = height * 0.72;
    rider = {
      x: 120,
      y: baseY - 13,
      vx: 220,
      vy: 0,
      angle: 0,
      angularVelocity: 0,
      grounded: true,
      airTime: 0,
      rotationTotal: 0,
      lastGroundSlope: 0,
      lastGroundRamp: false,
    };
    terrain.push({ x: -220, y: baseY, gap: false });
    terrain.push({ x: 1100, y: baseY, gap: false });
    lastSegmentX = 1100;
    currentGroundY = baseY;
    segmentIndex = 0;
    featureOffset = Math.floor(Math.random() * featureCycle.length);
    while (lastSegmentX < width + 1800) addTerrainSegment();
  }

  function addTerrainSegment() {
    const difficulty = Math.min(1, Math.max(0, score / 14000));
    const feature = segmentIndex < 4
      ? ["straight", "hill", "straight", "climb"][segmentIndex]
      : featureCycle[(segmentIndex - 4 + featureOffset) % featureCycle.length];
    segmentIndex += 1;
    const startX = lastSegmentX;
    const startY = currentGroundY;
    const length = feature === "hill" ? randomBetween(360, 480) : randomBetween(260, 390);
    const point = (x, y, extra = {}) => terrain.push({ x, y, gap: false, ...extra });
    const clampY = (y) => Math.max(height * 0.42, Math.min(height * 0.82, y));
    let endX = startX + length;
    let endY = startY;

    if (feature === "hill") {
      const rise = randomBetween(25, 48);
      point(startX + length * 0.35, clampY(startY - rise));
      point(startX + length * 0.68, clampY(startY - rise * 0.42));
    } else if (feature === "climb") {
      endY = clampY(startY - randomBetween(32, 68));
      point(startX + length * 0.5, (startY + endY) * 0.5);
    } else if (feature === "descent") {
      endY = clampY(startY + randomBetween(32, 68));
      point(startX + length * 0.5, (startY + endY) * 0.5);
    } else if (feature === "ramp" || feature === "gap") {
      const runUp = feature === "ramp" ? randomBetween(190, 245) : randomBetween(170, 230);
      const takeoffY = clampY(startY - randomBetween(22, feature === "ramp" ? 38 : 32));
      const takeoffX = startX + runUp;
      point(startX + runUp * 0.58, startY + (takeoffY - startY) * 0.35);
      point(takeoffX, takeoffY, { ramp: true, feature });
      const gapLength = feature === "ramp"
        ? randomBetween(55, 90)
        : randomBetween(135, 205 + difficulty * 25);
      endX = takeoffX + gapLength;
      endY = clampY(takeoffY + randomBetween(5, 28));
      terrain.push({ x: endX, y: endY, gap: true });
      point(endX, endY);
    }

    if (feature !== "ramp" && feature !== "gap") point(endX, endY);
    currentGroundY = endY;
    lastSegmentX = endX;

    if (feature !== "gap" && Math.random() < 0.42) {
      const coinX = startX + (endX - startX) * randomBetween(0.3, 0.78);
      const coinGround = startY + (endY - startY) * ((coinX - startX) / Math.max(1, endX - startX));
      particles.push({ x: coinX, y: Math.min(startY, coinGround) - randomBetween(45, 80), coin: true, phase: Math.random() * 6.28, collected: false });
    }
  }

  function groundAt(x) {
    for (let i = 0; i < terrain.length - 1; i += 1) {
      const a = terrain[i];
      const b = terrain[i + 1];
      if (x >= a.x && x <= b.x && !b.gap) {
        const ratio = (x - a.x) / Math.max(1, b.x - a.x);
        return {
          y: a.y + (b.y - a.y) * ratio,
          slope: Math.atan2(b.y - a.y, b.x - a.x),
          ramp: Boolean(a.ramp || b.ramp),
        };
      }
    }
    return null;
  }

  function startGame() {
    ensureAudio();
    resetRun();
    mode = "playing";
    showScreen(null);
    $("#game-hud").hidden = false;
    $("#game-hint").hidden = false;
    $("#settings-button").hidden = true;
    setSound(true);
    updateHud();
  }

  function showScreen(name) {
    Object.entries(screens).forEach(([key, element]) => { element.hidden = key !== name; });
  }

  function pauseGame() {
    if (mode !== "playing") return;
    mode = "paused";
    showScreen("pause");
    $("#game-hud").hidden = true;
    $("#game-hint").hidden = true;
    setSound(false);
  }

  function resumeGame() {
    if (mode !== "paused") return;
    mode = "playing";
    showScreen(null);
    $("#game-hud").hidden = false;
    $("#game-hint").hidden = false;
    setSound(true);
    lastTime = performance.now();
  }

  function finishGame() {
    if (mode !== "playing") return;
    mode = "over";
    setSound(false);
    profile.coins += runCoins;
    profile.best = Math.max(profile.best, score);
    saveProfile();
    $("#game-hud").hidden = true;
    $("#game-hint").hidden = true;
    $("#settings-button").hidden = false;
    $("#final-score").textContent = formatScore(score);
    $("#final-best").textContent = formatScore(profile.best);
    $("#final-coins").textContent = String(runCoins);
    showScreen("over");
    refreshBest();
    playTone(110, 0.28, "sawtooth", 0.13);
    window.setTimeout(() => playTone(68, 0.42, "triangle", 0.08), 90);
  }

  function updateHud() {
    $("#score").textContent = formatScore(score);
    $("#hud-best").textContent = formatScore(profile.best);
    $("#run-coins").textContent = String(runCoins);
  }

  function formatScore(value) {
    return Math.max(0, Math.floor(value)).toString().padStart(6, "0");
  }

  function refreshBest() {
    $("#home-best").textContent = formatScore(profile.best);
  }

  function beginAudio() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    audio = new AudioContext();
  }

  function ensureAudio() {
    if (!audio) beginAudio();
    if (audio?.state === "suspended") audio.resume();
  }

  function playTone(frequency, duration = 0.11, type = "sine", volume = 0.06) {
    if (!profile.sound || !audio) return;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, audio.currentTime);
    gain.gain.setValueAtTime(volume, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + duration);
  }

  function setSound(on) {
    if (!profile.sound || !audio) return;
    if (on && mode === "playing") {
      if (!audio.engine) {
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = "sawtooth";
        osc.frequency.value = 52;
        gain.gain.value = 0.018;
        osc.connect(gain);
        gain.connect(audio.destination);
        osc.start();
        audio.engine = { osc, gain };
      }
      audio.engine.gain.gain.setTargetAtTime(0.018, audio.currentTime, 0.08);
    } else if (audio.engine) {
      audio.engine.gain.gain.setTargetAtTime(0.001, audio.currentTime, 0.05);
    }
  }

  function update(dt) {
    if (mode !== "playing" || !rider) return;
    const step = Math.min(dt, 0.04);
    const oldGrounded = rider.grounded;
    rider.vx += (rider.grounded ? 7 : 3) * step;
    rider.vx = Math.min(330, rider.vx);
    rider.x += rider.vx * step;
    rider.vy += 760 * step;
    rider.y += rider.vy * step;
    if (keys.held && !rider.grounded) rider.angularVelocity -= 9.5 * step;
    else if (!rider.grounded) rider.angularVelocity += -rider.angularVelocity * 2 * step;
    rider.angularVelocity = Math.max(-7.8, Math.min(7.8, rider.angularVelocity));
    const previousAngle = rider.angle;
    rider.angle += rider.angularVelocity * step;
    if (!rider.grounded) {
      rider.airTime += step;
      rider.rotationTotal += rider.angle - previousAngle;
    }
    const c = Math.cos(rider.angle);
    const s = Math.sin(rider.angle);
    const wheelRadius = 13;
    const wheelBase = 44;
    const wheels = [
      { x: rider.x - c * wheelBase / 2, y: rider.y - s * wheelBase / 2 },
      { x: rider.x + c * wheelBase / 2, y: rider.y + s * wheelBase / 2 },
    ];
    let penetration = 0;
    let contacts = 0;
    let contactSlope = 0;
    let contactRamp = false;
    for (const wheel of wheels) {
      const ground = groundAt(wheel.x);
      if (ground && wheel.y + wheelRadius > ground.y) {
        penetration = Math.max(penetration, wheel.y + wheelRadius - ground.y);
        contacts += 1;
        contactSlope += ground.slope;
        contactRamp ||= ground.ramp;
      }
    }
    if (penetration > 0 && rider.vy >= 0) {
      rider.y -= penetration;
      if (!oldGrounded && rider.airTime > 0.08) {
        const landingAngle = normalizeAngle(rider.angle - contactSlope / Math.max(1, contacts));
        const safeAngle = Math.abs(landingAngle) < 0.48;
        const safeSpeed = rider.vy < 490;
        const safeSpin = Math.abs(rider.angularVelocity) < 4.5;
        if (!safeAngle || !safeSpeed || !safeSpin) {
          rider.grounded = false;
          crashParticles(rider.x, rider.y);
          finishGame();
          return;
        }
        rider.grounded = true;
        rider.vy = 0;
        rider.angle = contactSlope / Math.max(1, contacts);
        rider.lastGroundSlope = contactSlope / Math.max(1, contacts);
        rider.lastGroundRamp = false;
        const flips = Math.floor(Math.abs(rider.rotationTotal) / (Math.PI * 2));
        const perfect = Math.abs(landingAngle) < 0.14 && Math.abs(rider.angularVelocity) < 1.5;
        if (flips) score += flips * 250;
        if (perfect) {
          score += 100;
          burstParticles(rider.x, rider.y, bikes[profile.selected].color, 12);
          playTone(880, 0.12, "sine", 0.07);
        } else playTone(480, 0.09, "triangle", 0.05);
        if (flips) playTone(690, 0.13, "sine", 0.07);
        rider.angularVelocity *= 0.15;
        rider.airTime = 0;
        rider.rotationTotal = 0;
        rider.vx = Math.max(220, rider.vx);
      } else {
        rider.grounded = true;
        rider.vy = 0;
        rider.angle += (contactSlope / Math.max(1, contacts) - rider.angle) * 0.22;
        rider.lastGroundSlope = contactSlope / Math.max(1, contacts);
        rider.lastGroundRamp = contactRamp;
        rider.angularVelocity *= 0.7;
      }
    } else {
      rider.grounded = false;
      if (oldGrounded) {
        rider.airTime = 0;
        rider.rotationTotal = 0;
        if (rider.lastGroundRamp) rider.vy = Math.min(rider.vy, -460);
        else if (rider.lastGroundSlope < -0.52) rider.vy = Math.min(rider.vy, -260);
        rider.lastGroundRamp = false;
        playTone(320, 0.1, "triangle", 0.035);
      }
    }
    if (rider.y > height + 160 || rider.x < cameraX - 100) {
      crashParticles(rider.x, rider.y);
      finishGame();
      return;
    }
    cameraX = Math.max(0, rider.x - width * 0.32);
    score = Math.max(score, Math.floor((rider.x - distanceAtStart) / 5));
    const nextTerrainX = cameraX + width + 1200;
    while (lastSegmentX < nextTerrainX) addTerrainSegment();
    const terrainCutoff = cameraX - 400;
    while (terrain.length > 2 && terrain[1].x < terrainCutoff) terrain.shift();
    collectCoins();
    animateParticles(step);
    if (audio?.engine) audio.engine.osc.frequency.setTargetAtTime(45 + rider.vx * 0.055, audio.currentTime, 0.12);
    if (Math.floor(frameTime / 0.15) !== Math.floor((frameTime - step) / 0.15)) updateHud();
  }

  function normalizeAngle(angle) {
    while (angle > Math.PI) angle -= Math.PI * 2;
    while (angle < -Math.PI) angle += Math.PI * 2;
    return angle;
  }

  function collectCoins() {
    const visible = particles.filter((particle) => particle.coin && !particle.collected);
    for (const coin of visible) {
      if (Math.hypot(coin.x - rider.x, coin.y - rider.y) < 39) {
        coin.collected = true;
        runCoins += 1;
        playTone(1040, 0.08, "sine", 0.055);
        updateHud();
      }
    }
  }

  function burstParticles(x, y, color, count) {
    if (!profile.effects) return;
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = randomBetween(35, 160);
      particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: randomBetween(0.25, 0.7), maxLife: 0.7, color });
    }
  }

  function crashParticles(x, y) {
    burstParticles(x, y, "#ff5abf", 28);
  }

  function animateParticles(dt) {
    particles = particles.filter((particle) => {
      if (particle.coin) return !particle.collected && particle.x > cameraX - 100;
      particle.life -= dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 220 * dt;
      return particle.life > 0;
    });
  }

  function drawScene(time) {
    if (!width || !height) return;
    ctx.clearRect(0, 0, width, height);
    drawBackground(time);
    drawTerrain();
    drawCoins(time);
    drawParticles();
    if (rider) drawBike(ctx, rider.x - cameraX, rider.y, rider.angle, bikes[profile.selected].color, 1);
    if (mode === "home" && !rider) {
      const demoX = width * 0.72 + Math.sin(time * 0.0007) * 12;
      const demoY = height * 0.68 + Math.sin(time * 0.0015) * 7;
      drawBike(ctx, demoX, demoY, Math.sin(time * 0.00045) * 0.08, bikes[profile.selected].color, 1.08);
    }
  }

  function drawBackground(time) {
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, "#0b1020");
    gradient.addColorStop(0.62, "#11152a");
    gradient.addColorStop(1, "#0b0d18");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    const glow = ctx.createRadialGradient(width * 0.73, height * 0.35, 0, width * 0.73, height * 0.35, width * 0.45);
    glow.addColorStop(0, "#23224855");
    glow.addColorStop(1, "#0b0d1800");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.strokeStyle = "#7982b00c";
    ctx.lineWidth = 1;
    const horizon = height * 0.57;
    for (let i = -10; i <= 10; i += 1) {
      ctx.beginPath();
      ctx.moveTo(width / 2 + i * 18, horizon);
      ctx.lineTo(width / 2 + i * width * 0.12, height);
      ctx.stroke();
    }
    for (let y = horizon; y < height; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.restore();
    for (let i = 0; i < 38; i += 1) {
      const x = (i * 197 + 37) % width;
      const y = (i * 83 + 25) % Math.floor(height * 0.57);
      const shimmer = 0.2 + (Math.sin(time * 0.001 + i) + 1) * 0.25;
      ctx.fillStyle = `rgba(150, 178, 255, ${shimmer})`;
      ctx.fillRect(x, y, i % 7 === 0 ? 2 : 1, i % 7 === 0 ? 2 : 1);
    }
    ctx.fillStyle = "#080a14";
    ctx.beginPath();
    ctx.moveTo(0, height * 0.55);
    for (let x = 0; x <= width + 20; x += 50) {
      const y = height * (0.52 + Math.sin((x + cameraX * 0.15) * 0.005) * 0.035 + Math.sin(x * 0.019) * 0.012);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, height * 0.69);
    ctx.lineTo(0, height * 0.69);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#45426c66";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawTerrain() {
    if (!terrain.length) {
      const y = height * 0.72;
      ctx.save();
      ctx.shadowColor = "#54f5e8";
      ctx.shadowBlur = 18;
      ctx.strokeStyle = "#54f5e8";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width * 0.33, y);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#f65bdb";
      ctx.beginPath();
      ctx.moveTo(width * 0.78, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.lineJoin = "round";
    for (let i = 0; i < terrain.length - 1; i += 1) {
      const a = terrain[i];
      const b = terrain[i + 1];
      const ax = a.x - cameraX;
      const bx = b.x - cameraX;
      if (bx < -20 || ax > width + 20) continue;
      if (b.gap) {
        ctx.save();
        ctx.shadowColor = "#f65bdb";
        ctx.shadowBlur = 9;
        ctx.strokeStyle = "#f65bdb";
        ctx.fillStyle = "#f65bdb";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ax, a.y);
        ctx.lineTo(ax, a.y + 13);
        ctx.moveTo(bx, b.y);
        ctx.lineTo(bx, b.y + 13);
        ctx.stroke();
        ctx.setLineDash([5, 7]);
        ctx.globalAlpha = 0.6;
        ctx.beginPath();
        ctx.moveTo(ax + 5, a.y - 7);
        ctx.lineTo(bx - 5, b.y - 7);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
        ctx.font = "9px 'Courier New', monospace";
        ctx.textAlign = "center";
        ctx.fillText("SPRUNG", (ax + bx) / 2, Math.min(a.y, b.y) - 18);
        ctx.restore();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(ax, a.y);
      ctx.lineTo(bx, b.y);
      ctx.shadowColor = a.ramp || b.ramp ? "#f65bdb" : "#54f5e8";
      ctx.shadowBlur = 17;
      ctx.strokeStyle = a.ramp || b.ramp ? "#f65bdb" : "#54f5e8";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "#c9fffa";
      ctx.lineWidth = 1;
      ctx.stroke();
      const fill = ctx.createLinearGradient(0, a.y, 0, height);
      fill.addColorStop(0, "#32d7d31a");
      fill.addColorStop(1, "#090c1800");
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(ax, a.y);
      ctx.lineTo(bx, b.y);
      ctx.lineTo(bx, height);
      ctx.lineTo(ax, height);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawCoins(time) {
    if (!profile.effects) return;
    for (const coin of particles) {
      if (!coin.coin || coin.collected) continue;
      const x = coin.x - cameraX;
      if (x < -20 || x > width + 20) continue;
      const y = coin.y + Math.sin(time * 0.003 + coin.phase) * 5;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(time * 0.002 + coin.phase) * 0.25);
      ctx.shadowColor = "#ffd66e";
      ctx.shadowBlur = 14;
      ctx.strokeStyle = "#ffe487";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(7, 0);
      ctx.lineTo(0, 8);
      ctx.lineTo(-7, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawParticles() {
    if (!profile.effects) return;
    for (const particle of particles) {
      if (particle.coin) continue;
      ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
      ctx.fillStyle = particle.color;
      ctx.shadowColor = particle.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(particle.x - cameraX, particle.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  function drawBike(target, x, y, angle, color, scale = 1) {
    target.save();
    target.translate(x, y);
    target.rotate(angle);
    target.scale(scale, scale);
    target.lineCap = "round";
    target.lineJoin = "round";
    const frame = target.createLinearGradient(-24, -10, 23, 8);
    frame.addColorStop(0, color);
    frame.addColorStop(1, "#f65bdb");
    for (const wx of [-23, 23]) {
      target.save();
      target.shadowColor = color;
      target.shadowBlur = 17;
      target.strokeStyle = color;
      target.lineWidth = 2;
      target.beginPath();
      target.arc(wx, 7, 11, 0, Math.PI * 2);
      target.stroke();
      target.shadowBlur = 0;
      target.strokeStyle = "#c5d3eb";
      target.lineWidth = 1;
      target.beginPath();
      target.arc(wx, 7, 6, 0, Math.PI * 2);
      target.stroke();
      target.restore();
    }
    target.shadowColor = color;
    target.shadowBlur = 12;
    target.strokeStyle = frame;
    target.lineWidth = 3;
    target.beginPath();
    target.moveTo(-23, 7);
    target.lineTo(-8, -8);
    target.lineTo(7, 7);
    target.lineTo(17, -8);
    target.lineTo(23, 7);
    target.moveTo(-8, -8);
    target.lineTo(14, -8);
    target.stroke();
    target.shadowBlur = 0;
    target.fillStyle = "#eaf7ff";
    target.beginPath();
    target.moveTo(-7, -13);
    target.quadraticCurveTo(3, -22, 14, -13);
    target.lineTo(10, -8);
    target.lineTo(-5, -8);
    target.closePath();
    target.fill();
    target.strokeStyle = color;
    target.lineWidth = 2;
    target.beginPath();
    target.moveTo(-2, -13);
    target.lineTo(8, -13);
    target.stroke();
    target.fillStyle = "#b9c9e8";
    target.beginPath();
    target.arc(0, -19, 4, 0, Math.PI * 2);
    target.fill();
    target.restore();
  }

  function drawPreview() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const rect = preview.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    preview.width = Math.round(w * ratio);
    preview.height = Math.round(h * ratio);
    previewCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
    previewCtx.clearRect(0, 0, w, h);
    drawBike(previewCtx, w / 2, h * 0.64, -0.07, bikes[profile.selected].color, 1.8);
    previewCtx.save();
    previewCtx.shadowColor = bikes[profile.selected].color;
    previewCtx.shadowBlur = 12;
    previewCtx.strokeStyle = bikes[profile.selected].color;
    previewCtx.globalAlpha = 0.7;
    previewCtx.lineWidth = 2;
    previewCtx.beginPath();
    previewCtx.moveTo(w * 0.1, h * 0.84);
    previewCtx.lineTo(w * 0.9, h * 0.84);
    previewCtx.stroke();
    previewCtx.restore();
  }

  function renderGarage() {
    $("#wallet").textContent = String(profile.coins);
    $("#bike-label").textContent = bikes[profile.selected].style;
    $("#bike-name").textContent = bikes[profile.selected].name;
    const picker = $("#bike-picker");
    picker.replaceChildren();
    bikes.forEach((bike, index) => {
      const button = document.createElement("button");
      button.className = `bike-choice${profile.selected === index ? " active" : ""}${profile.unlocked.includes(index) ? "" : " locked"}`;
      button.type = "button";
      button.setAttribute("aria-label", `${bike.name}${profile.unlocked.includes(index) ? "" : `, gesperrt, ${bike.price} Münzen`}`);
      button.setAttribute("aria-pressed", String(profile.selected === index));
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.style.color = bike.color;
      swatch.style.backgroundColor = bike.color;
      button.append(swatch);
      button.addEventListener("click", () => {
        profile.selected = index;
        renderGarage();
      });
      picker.append(button);
    });
    const action = $("#garage-action");
    const unlocked = profile.unlocked.includes(profile.selected);
    action.innerHTML = unlocked
      ? 'AUSWÄHLEN <i>↗</i>'
      : `FÜR ${bikes[profile.selected].price} MÜNZEN FREISCHALTEN <i>↗</i>`;
    action.disabled = !unlocked && profile.coins < bikes[profile.selected].price;
    action.style.opacity = action.disabled ? "0.48" : "1";
    $("#garage-note").textContent = unlocked
      ? `Ausgewählt: ${bikes[profile.selected].name}. Viel Spaß auf der Strecke.`
      : profile.coins < bikes[profile.selected].price
        ? `Noch ${bikes[profile.selected].price - profile.coins} Münzen bis zum neuen Bike.`
        : "Münzen sammelst du während deiner Runs.";
    drawPreview();
  }

  function openGarage() {
    mode = "garage";
    $("#settings-button").hidden = true;
    showScreen("garage");
    renderGarage();
  }

  function closeGarage() {
    mode = "home";
    $("#settings-button").hidden = false;
    showScreen("home");
    drawScene(performance.now());
  }

  function handleGarageAction() {
    const selected = profile.selected;
    if (profile.unlocked.includes(selected)) {
      announce(`${bikes[selected].name} ausgewählt.`);
      closeGarage();
      return;
    }
    const price = bikes[selected].price;
    if (profile.coins < price) return;
    profile.coins -= price;
    profile.unlocked.push(selected);
    saveProfile();
    renderGarage();
    playTone(760, 0.15, "sine", 0.06);
  }

  function openSettings() {
    settingsReturnScreen = mode === "over" ? "over" : "home";
    mode = "settings";
    $("#settings-button").hidden = true;
    $("#settings-sound").checked = profile.sound;
    $("#settings-effects").checked = profile.effects;
    showScreen("settings");
  }

  function closeSettings() {
    mode = settingsReturnScreen;
    $("#settings-button").hidden = false;
    showScreen(settingsReturnScreen);
    if (settingsReturnScreen === "home") drawScene(performance.now());
  }

  const keys = { held: false };
  function setHeld(held) {
    if (keys.held === held || mode !== "playing") return;
    keys.held = held;
    if (held) {
      ensureAudio();
      if (rider.grounded) {
        rider.vy = -480 - Math.min(100, (rider.vx - 200) * 0.3);
        rider.grounded = false;
        rider.airTime = 0;
        rider.rotationTotal = 0;
        rider.angularVelocity = -0.4;
      }
      rider.angularVelocity -= 0.7;
    } else if (!rider?.grounded) {
      rider.angularVelocity = Math.max(1, Math.abs(rider.angularVelocity) * 0.25);
    }
  }

  $("#play-button").addEventListener("click", startGame);
  $("#retry-button").addEventListener("click", startGame);
  $("#pause-button").addEventListener("click", pauseGame);
  $("#resume-button").addEventListener("click", resumeGame);
  $("#pause-home-button").addEventListener("click", () => {
    mode = "home";
    showScreen("home");
    $("#settings-button").hidden = false;
    $("#game-hud").hidden = true;
    drawScene(performance.now());
  });
  $("#over-home-button").addEventListener("click", () => {
    mode = "home";
    showScreen("home");
    drawScene(performance.now());
  });
  $("#garage-button").addEventListener("click", openGarage);
  $("#garage-close").addEventListener("click", closeGarage);
  $("#garage-action").addEventListener("click", handleGarageAction);
  $("#settings-button").addEventListener("click", openSettings);
  $("#settings-close").addEventListener("click", closeSettings);
  $("#settings-sound").addEventListener("change", (event) => {
    profile.sound = event.target.checked;
    saveProfile();
    $("#sound-toggle").textContent = profile.sound ? "♫" : "♩";
    $("#sound-toggle").setAttribute("aria-label", profile.sound ? "Sound ausschalten" : "Sound einschalten");
    if (profile.sound) { ensureAudio(); playTone(660); }
    else if (audio?.engine) audio.engine.gain.gain.setTargetAtTime(0.001, audio.currentTime, 0.05);
  });
  $("#settings-effects").addEventListener("change", (event) => {
    profile.effects = event.target.checked;
    saveProfile();
  });
  $("#sound-toggle").addEventListener("click", () => {
    profile.sound = !profile.sound;
    $("#sound-toggle").textContent = profile.sound ? "♫" : "♩";
    $("#sound-toggle").setAttribute("aria-label", profile.sound ? "Sound ausschalten" : "Sound einschalten");
    $("#settings-sound").checked = profile.sound;
    saveProfile();
    if (profile.sound) { ensureAudio(); playTone(660); }
    else if (audio?.engine) audio.engine.gain.gain.setTargetAtTime(0.001, audio.currentTime, 0.05);
  });
  document.addEventListener("click", (event) => {
    if (event.target.closest("button")) playTone(520, 0.045, "sine", 0.018);
  });
  $("#game-canvas").addEventListener("pointerdown", (event) => {
    if (mode !== "playing" || event.button !== 0 || event.target.closest("button")) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    setHeld(true);
  });
  $("#game-canvas").addEventListener("pointerup", () => setHeld(false));
  $("#game-canvas").addEventListener("pointercancel", () => setHeld(false));
  window.addEventListener("keydown", (event) => {
    if (event.code === "Space" && mode === "playing") {
      event.preventDefault();
      setHeld(true);
    } else if (event.code === "Escape") {
      if (mode === "playing") pauseGame();
      else if (mode === "paused") resumeGame();
      else if (mode === "garage") closeGarage();
      else if (mode === "settings") closeSettings();
    }
  });
  window.addEventListener("keyup", (event) => { if (event.code === "Space") setHeld(false); });
  window.addEventListener("blur", () => { setHeld(false); if (mode === "playing") pauseGame(); });
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", () => { if (document.hidden && mode === "playing") pauseGame(); });

  function loop(now) {
    const dt = lastTime ? (now - lastTime) / 1000 : 0;
    lastTime = now;
    frameTime = now;
    update(dt);
    drawScene(now);
    requestAnimationFrame(loop);
  }

  refreshBest();
  $("#sound-toggle").textContent = profile.sound ? "♫" : "♩";
  $("#sound-toggle").setAttribute("aria-label", profile.sound ? "Sound ausschalten" : "Sound einschalten");
  resize();
  requestAnimationFrame(loop);
})();
