(() => {
  "use strict";

  const STORE_KEY = "rider-neon-run-v1";
  const GRAVITY = 760;
  const RAMP_LAUNCH_SPEED = 450;
  const SAFE_FLIGHT_TIME = (RAMP_LAUNCH_SPEED + Math.sqrt(RAMP_LAUNCH_SPEED ** 2 + 2 * GRAVITY * 28)) / GRAVITY;
  const bikes = [
    { name: "VECTOR", color: "#54f5e8", price: 0, style: "01 / STARTER", shape: "street" },
    { name: "PULSE", color: "#f65bdb", price: 50, style: "02 / AFTERGLOW", shape: "sport" },
    { name: "NOVA", color: "#aa85ff", price: 100, style: "03 / NIGHTSHIFT", shape: "tron" },
    { name: "SOLAR", color: "#ffd66e", price: 200, style: "04 / SUNRUNNER", shape: "chopper" },
    { name: "TITAN", color: "#79ff86", price: 350, style: "05 / OVERDRIVE", shape: "buggy" },
    { name: "PHANTOM", color: "#ff8068", price: 500, style: "06 / AFTERBURN", shape: "racer" },
  ];
  const featureCycle = ["straight", "hill", "climb", "descent", "ramp", "gap", "platform", "hill", "straight", "gap", "ramp", "descent"];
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
  let garageSelection = profile.selected;
  let width = 0;
  let height = 0;
  let mode = "home";
  let lastTime = 0;
  let audio = null;
  let terrain = [];
  let particles = [];
  let rider;
  let cameraX = 0;
  let cameraZoom = 1;
  let targetCameraX = 0;
  let score = 0;
  let bonusScore = 0;
  let runCoins = 0;
  let distanceAtStart = 0;
  let lastSegmentX = 0;
  let currentGroundY = 0;
  let segmentIndex = 0;
  let featureOffset = 0;
  let settingsReturnScreen = "home";
  let highestTrackY = 0;
  let boostTimer = 0;
  let trailTimer = 0;
  let popups = [];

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
    popups = [];
    cameraX = 0;
    targetCameraX = 0;
    cameraZoom = 1;
    score = 0;
    bonusScore = 0;
    runCoins = 0;
    distanceAtStart = 0;
    boostTimer = 0;
    trailTimer = 0;
    const baseY = height * 0.72;
    rider = {
      x: 120,
      y: baseY - 18,
      vx: 0,
      vy: 0,
      angle: 0,
      angularVelocity: 0,
      grounded: true,
      airTime: 0,
      rotationTotal: 0,
      creditedFlips: 0,
      suspension: [0, 0],
      lastGroundSlope: 0,
      lastGroundRamp: false,
    };
    distanceAtStart = rider.x;
    terrain.push({ x: -220, y: baseY, gap: false });
    terrain.push({ x: 1100, y: baseY, gap: false });
    lastSegmentX = 1100;
    currentGroundY = baseY;
    highestTrackY = baseY;
    segmentIndex = 0;
    featureOffset = Math.floor(Math.random() * featureCycle.length);
    while (segmentIndex < 4) addTerrainSegment();
  }

  function addTerrainSegment() {
    const difficulty = Math.min(1, Math.max(0, score / 14000));
    let feature = segmentIndex < 4
      ? ["straight", "hill", "straight", "climb"][segmentIndex]
      : featureCycle[(segmentIndex - 4 + featureOffset) % featureCycle.length];
    if (["gap", "ramp", "platform"].includes(feature) && rider.vx < 175) feature = "hill";
    segmentIndex += 1;
    const startX = lastSegmentX;
    const startY = currentGroundY;
    const length = feature === "hill" ? randomBetween(420, 560) : randomBetween(320, 450);
    const point = (x, y, extra = {}) => terrain.push({ x, y, gap: false, ...extra });
    const clampY = (y) => Math.max(height * 0.42, Math.min(height * 0.82, y));
    let endX = startX + length;
    let endY = startY;
    let gapCollectible = null;

    if (feature === "hill") {
      const rise = randomBetween(22, 42);
      point(startX + length * 0.35, clampY(startY - rise));
      point(startX + length * 0.68, clampY(startY - rise * 0.42));
    } else if (feature === "climb") {
      endY = clampY(startY - randomBetween(32, 68));
      point(startX + length * 0.5, (startY + endY) * 0.5);
    } else if (feature === "descent") {
      endY = clampY(startY + randomBetween(32, 68));
      point(startX + length * 0.5, (startY + endY) * 0.5);
    } else if (feature === "ramp" || feature === "gap" || feature === "platform") {
      const runUp = feature === "ramp" ? randomBetween(220, 280) : randomBetween(210, 260);
      const takeoffY = clampY(startY - randomBetween(22, feature === "ramp" ? 38 : 32));
      const takeoffX = startX + runUp;
      point(startX + runUp * 0.58, startY + (takeoffY - startY) * 0.35);
      point(takeoffX, takeoffY, { ramp: true, feature });
      const launchSpeed = Math.max(175, rider.vx);
      const safeGapLength = Math.max(42, launchSpeed * SAFE_FLIGHT_TIME - 58);
      const gapLength = feature === "ramp"
        ? Math.min(randomBetween(55, 90), safeGapLength * 0.58)
        : Math.min(randomBetween(105, 160 + difficulty * 20), safeGapLength * 0.72);
      endX = takeoffX + gapLength;
      endY = clampY(takeoffY + randomBetween(5, 28));
      if (feature === "gap" || feature === "platform") {
        gapCollectible = {
          x: takeoffX + gapLength * 0.5,
          y: Math.min(takeoffY, endY) - randomBetween(55, 90),
        };
      }
      terrain.push({ x: endX, y: endY, gap: true });
      point(endX, endY, { platform: feature === "platform" });
      if (feature === "platform") {
        endX += randomBetween(95, 140);
        point(endX, endY, { platform: true });
      }
    }

    if (feature !== "ramp" && feature !== "gap") point(endX, endY);
    currentGroundY = endY;
    lastSegmentX = endX;
    highestTrackY = Math.max(highestTrackY, startY, endY);

    if (gapCollectible) {
      particles.push({ ...gapCollectible, coin: true, phase: Math.random() * 6.28, collected: false });
    } else if (Math.random() < 0.42) {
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
    inputs.clear();
    keys.held = false;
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
    inputs.clear();
    setHeld(false);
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
    score = Math.floor(Math.max(0, rider.x - distanceAtStart) / 250) + bonusScore;
    profile.coins += runCoins;
    const newRecord = score > profile.best;
    profile.best = Math.max(profile.best, score);
    saveProfile();
    $("#game-hud").hidden = true;
    $("#game-hint").hidden = true;
    $("#settings-button").hidden = false;
    $("#final-score").textContent = formatScore(score);
    $("#final-best").textContent = formatScore(profile.best);
    $("#final-coins").textContent = String(runCoins);
    $("#record-message").hidden = !newRecord;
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
    $("#home-coins").textContent = String(profile.coins);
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
    if (!rider) return;
    if (mode !== "playing") {
      if (mode === "over") {
        animateParticles(Math.min(dt, 0.05));
        animatePopups(Math.min(dt, 0.05));
      }
      return;
    }
    const frameStep = Math.min(dt, 0.05);
    const substeps = Math.max(8, Math.ceil(frameStep * 480));
    const step = frameStep / substeps;
    for (let i = 0; i < substeps && mode === "playing"; i += 1) {
      simulatePhysicsStep(step);
    }
    if (mode !== "playing") return;
    targetCameraX = Math.max(0, rider.x - width * (0.34 + (cameraZoom < 0.92 ? 0.04 : 0)));
    cameraX += (targetCameraX - cameraX) * Math.min(1, frameStep * 5);
    const zoomTarget = rider.vx > 300 || rider.airTime > 0.35 ? 0.88 : 1;
    cameraZoom += (zoomTarget - cameraZoom) * Math.min(1, frameStep * 1.8);
    const travelled = Math.max(0, rider.x - distanceAtStart);
    const checkpoints = Math.floor(travelled / 250);
    score = checkpoints + bonusScore;
    const nextTerrainX = cameraX + width / cameraZoom + 1000;
    while (lastSegmentX < nextTerrainX) addTerrainSegment();
    const terrainCutoff = cameraX - 500;
    while (terrain.length > 2 && terrain[1].x < terrainCutoff) terrain.shift();
    collectCoins();
    animateParticles(frameStep);
    animatePopups(frameStep);
    if (audio?.engine) audio.engine.osc.frequency.setTargetAtTime(42 + rider.vx * 0.24, audio.currentTime, 0.08);
    updateHud();
  }

  function simulatePhysicsStep(dt) {
    const oldGrounded = rider.grounded;
    const wheelRadius = 11;
    const wheelBase = 46;
    rider.suspension[0] *= Math.exp(-9 * dt);
    rider.suspension[1] *= Math.exp(-9 * dt);
    if (rider.grounded) {
      rider.vx += (keys.held ? 360 : -115) * dt;
      rider.vx = Math.max(0, Math.min(430, rider.vx));
      if (boostTimer > 0 && keys.held) rider.vx = Math.min(430, rider.vx + 60 * dt);
    }
    ensureGapIsReachable();
    rider.x += rider.vx * dt;
    rider.vy += GRAVITY * dt;
    rider.y += rider.vy * dt;
    if (keys.held && !rider.grounded) rider.angularVelocity = Math.max(-15, rider.angularVelocity - 22 * dt);
    else if (!rider.grounded) rider.angularVelocity *= Math.exp(-11 * dt);
    rider.angle += rider.angularVelocity * dt;
    if (!rider.grounded) {
      rider.airTime += dt;
      rider.rotationTotal += rider.angularVelocity * dt;
      const completedFlips = Math.floor(Math.max(0, -rider.rotationTotal) / (Math.PI * 2));
      if (completedFlips > rider.creditedFlips) {
        const earned = completedFlips - rider.creditedFlips;
        rider.creditedFlips = completedFlips;
        bonusScore += earned;
        const flipLabel = earned === 1 ? "FLIP!" : earned === 2 ? "DOUBLE FLIP!" : `MULTI FLIP! ×${earned}`;
        showPopup(flipLabel, rider.x, rider.y - 40, "#f65bdb");
        playTone(690 + earned * 90, 0.16, "sine", 0.07);
        score = Math.floor(Math.max(0, rider.x - distanceAtStart) / 250) + bonusScore;
      }
    }
    const wheels = [
      worldPoint(rider, -wheelBase / 2, 7 - rider.suspension[0]),
      worldPoint(rider, wheelBase / 2, 7 - rider.suspension[1]),
    ];
    if (chassisCollides()) {
      crashAt(rider.x, rider.y);
      return;
    }
    let contacts = [];
    let contactRamp = false;
    for (let index = 0; index < wheels.length; index += 1) {
      const wheel = wheels[index];
      const ground = groundAt(wheel.x);
      if (ground) {
        const normalScale = Math.max(0.5, Math.cos(ground.slope));
        const penetration = wheelRadius - (ground.y - wheel.y) * normalScale;
        if (penetration < 0) continue;
        contacts.push({
          ground,
          penetration,
          normalScale,
          index,
          compressionAtContact: rider.suspension[index],
        });
        contactRamp ||= ground.ramp;
      }
    }
    if (contacts.length && rider.vy >= 0) {
      const trackSlope = contacts.reduce((sum, contact) => sum + contact.ground.slope, 0) / contacts.length;
      const isLanding = !oldGrounded && rider.airTime > 0.035;
      if (isLanding) {
        const landingAngle = normalizeAngle(rider.angle - trackSlope);
        const normalImpactSpeed = Math.max(0, -rider.vx * Math.sin(trackSlope) + rider.vy * Math.cos(trackSlope));
        const safeAngle = Math.abs(landingAngle) <= 35 * Math.PI / 180;
        const safeSpeed = normalImpactSpeed < 570;
        const safeSpin = Math.abs(rider.angularVelocity) < 5;
        if (!safeAngle || !safeSpeed || !safeSpin) {
          crashAt(rider.x, rider.y);
          return;
        }
        const compression = Math.min(5, normalImpactSpeed * 0.008);
        for (const contact of contacts) {
          rider.suspension[contact.index] = Math.max(rider.suspension[contact.index], compression);
        }
        rider.grounded = true;
        rider.vy = 0;
        rider.angle = trackSlope;
        rider.lastGroundSlope = trackSlope;
        rider.lastGroundRamp = false;
        const perfect = rider.airTime >= 0.3
          && Math.abs(landingAngle) < 0.065
          && Math.abs(rider.angularVelocity) < 1.1;
        if (perfect) {
          bonusScore += 2;
          rider.vx = Math.min(430, rider.vx + 90);
          boostTimer = 0.7;
          showPopup("PERFECT!", rider.x, rider.y - 65, "#54f5e8");
          burstParticles(rider.x, rider.y, bikes[profile.selected].color, 12);
          playTone(880, 0.12, "sine", 0.07);
        } else {
          rider.vx = Math.max(0, rider.vx - rider.vy * 0.06);
          playTone(480, 0.09, "triangle", 0.05);
        }
        score = Math.floor(Math.max(0, rider.x - distanceAtStart) / 250) + bonusScore;
        rider.angularVelocity = 0;
        rider.airTime = 0;
        rider.rotationTotal = 0;
        rider.creditedFlips = 0;
      } else {
        rider.grounded = true;
        rider.angle += (trackSlope - rider.angle) * 0.22;
        rider.lastGroundSlope = trackSlope;
        rider.lastGroundRamp = contactRamp;
        rider.angularVelocity *= 0.7;
      }
      const bodyShifts = contacts.map((contact) => {
        const compressionDelta = rider.suspension[contact.index] - contact.compressionAtContact;
        return compressionDelta - contact.penetration / contact.normalScale;
      });
      rider.y += bodyShifts.reduce((sum, shift) => sum + shift, 0) / bodyShifts.length;
      if (!isLanding) rider.vy = 0;
      if (chassisCollides()) {
        crashAt(rider.x, rider.y);
        return;
      }
    } else {
      rider.grounded = false;
      if (oldGrounded) {
        rider.airTime = 0;
        rider.rotationTotal = 0;
        rider.creditedFlips = 0;
        if (rider.lastGroundRamp && rider.vx >= 155) rider.vy = Math.min(rider.vy, -RAMP_LAUNCH_SPEED);
        else if (rider.lastGroundSlope < -0.52 && rider.vx >= 125) rider.vy = Math.min(rider.vy, -220);
        rider.lastGroundRamp = false;
        playTone(320, 0.1, "triangle", 0.035);
      }
    }
    if (boostTimer > 0) {
      boostTimer -= dt;
    }
    if (rider.y > Math.max(height + 80, highestTrackY + 150) || rider.x < cameraX - 100) crashAt(rider.x, rider.y);
    if (rider.grounded && keys.held && profile.effects && trailTimer <= 0) {
      const rearWheel = worldPoint(rider, -wheelBase / 2, 7 - rider.suspension[0]);
      burstParticles(rearWheel.x, rearWheel.y, bikes[profile.selected].color, 1);
      trailTimer = 0.035;
    }
    trailTimer -= dt;
  }

  function ensureGapIsReachable() {
    const minLaunchSpeedForSafeLanding = 155;
    for (let i = 0; i < terrain.length - 1; i += 1) {
      const takeoff = terrain[i];
      const gap = terrain[i + 1];
      if (!takeoff.ramp || !gap.gap || rider.x < takeoff.x - 45 || rider.x >= gap.x) continue;
      const neededSpeed = (gap.x - takeoff.x + 58) / SAFE_FLIGHT_TIME;
      if (rider.vx < Math.max(minLaunchSpeedForSafeLanding, neededSpeed)) gap.gap = false;
    }
  }

  function worldPoint(body, localX, localY) {
    const cosine = Math.cos(body.angle);
    const sine = Math.sin(body.angle);
    return {
      x: body.x + localX * cosine - localY * sine,
      y: body.y + localX * sine + localY * cosine,
    };
  }

  function chassisCollides() {
    const hull = [
      { x: -15, y: -7 },
      { x: 12, y: -7 },
      { x: 18, y: -4 },
      { x: 10, y: -12 },
      { x: 4, y: -17 },
      { x: 0, y: -19 },
      { x: -5, y: -16 },
    ];
    for (let i = 0; i < hull.length; i += 1) {
      const start = hull[i];
      const end = hull[(i + 1) % hull.length];
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      const samples = Math.max(1, Math.ceil(length / 4));
      for (let sample = 0; sample <= samples; sample += 1) {
        const t = sample / samples;
        const point = worldPoint(rider, start.x + (end.x - start.x) * t, start.y + (end.y - start.y) * t);
        const ground = groundAt(point.x);
        const normalScale = ground ? Math.max(0.5, Math.cos(ground.slope)) : 1;
        if (ground && (ground.y - point.y) * normalScale <= 2.5) return true;
      }
    }
    const head = worldPoint(rider, 0, -19);
    const headGround = groundAt(head.x);
    const headNormalScale = headGround ? Math.max(0.5, Math.cos(headGround.slope)) : 1;
    if (headGround && (headGround.y - head.y) * headNormalScale <= 5) return true;
    return false;
  }

  function crashAt(x, y) {
    if (mode !== "playing") return;
    burstParticles(x, y, "#ff5abf", 34);
    finishGame();
  }

  function showPopup(text, x, y, color) {
    popups.push({ text, x, y, color, life: 0.9 });
  }

  function animatePopups(dt) {
    popups = popups.filter((popup) => {
      popup.life -= dt;
      popup.y -= dt * 22;
      return popup.life > 0;
    });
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
        burstParticles(coin.x, coin.y, "#ffe487", 7);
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
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(cameraZoom, cameraZoom);
    ctx.translate(-width / 2, -height / 2);
    drawTerrain();
    drawCoins(time);
    drawParticles();
    if (rider) drawBike(ctx, rider.x - cameraX, rider.y, rider.angle, bikes[profile.selected].color, 1, bikes[profile.selected], rider.suspension);
    if (mode === "home" && !rider) {
      const demoX = width * 0.72 + Math.sin(time * 0.0007) * 12;
      const demoY = height * 0.68 + Math.sin(time * 0.0015) * 7;
      drawBike(ctx, demoX, demoY, Math.sin(time * 0.00045) * 0.08, bikes[profile.selected].color, 1.08, bikes[profile.selected]);
    }
    ctx.restore();
  }

  function drawBackground(time) {
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, "#050510");
    gradient.addColorStop(0.62, "#0d1020");
    gradient.addColorStop(1, "#050510");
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
    const parallaxX = (cameraX * 0.035) % 18;
    for (let i = -10; i <= 10; i += 1) {
      ctx.beginPath();
      ctx.moveTo(width / 2 + i * 18 - parallaxX, horizon);
      ctx.lineTo(width / 2 + i * width * 0.12 - parallaxX, height);
      ctx.stroke();
    }
    for (let y = horizon - (cameraX * 0.01) % 24; y < height; y += 24) {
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
      const palette = ["#54f5e8", "#f65bdb", "#79ff86", "#aa85ff"];
      const trackColor = a.platform || b.platform
        ? "#79ff86"
        : a.ramp || b.ramp
          ? "#f65bdb"
          : palette[Math.floor(score / 25) % palette.length];
      ctx.shadowColor = trackColor;
      ctx.shadowBlur = 17;
      ctx.strokeStyle = trackColor;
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
    for (const popup of popups) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, popup.life * 1.5);
      ctx.fillStyle = popup.color;
      ctx.shadowColor = popup.color;
      ctx.shadowBlur = 12;
      ctx.font = "bold 15px 'Courier New', monospace";
      ctx.textAlign = "center";
      ctx.fillText(popup.text, popup.x - cameraX, popup.y);
      ctx.restore();
    }
  }

  function drawBike(target, x, y, angle, color, scale = 1, bike = bikes[profile.selected], suspension = [0, 0]) {
    target.save();
    target.translate(x, y);
    target.rotate(angle);
    target.scale(scale, scale);
    target.lineCap = "round";
    target.lineJoin = "round";
    const frame = target.createLinearGradient(-24, -10, 23, 8);
    frame.addColorStop(0, color);
    frame.addColorStop(1, "#f65bdb");
    for (const [index, wx] of [-23, 23].entries()) {
      const wheelY = 7 - suspension[index];
      target.save();
      target.shadowColor = color;
      target.shadowBlur = 17;
      target.strokeStyle = color;
      target.lineWidth = 2;
      target.beginPath();
      target.arc(wx, wheelY, 11, 0, Math.PI * 2);
      target.stroke();
      target.shadowBlur = 0;
      target.strokeStyle = "#c5d3eb";
      target.lineWidth = 1;
      target.beginPath();
      target.arc(wx, wheelY, 6, 0, Math.PI * 2);
      target.stroke();
      target.restore();
    }
    target.shadowColor = color;
    target.shadowBlur = 12;
    target.strokeStyle = frame;
    target.lineWidth = 3;
    target.beginPath();
    if (bike.shape === "chopper") {
      target.moveTo(-23, 7);
      target.lineTo(-7, -4);
      target.lineTo(4, 3);
      target.lineTo(22, -5);
      target.lineTo(23, 7);
      target.moveTo(10, -9);
      target.lineTo(23, -5);
      target.lineTo(23, 7);
      target.moveTo(-7, -4);
      target.lineTo(9, -8);
    } else if (bike.shape === "sport" || bike.shape === "racer") {
      target.moveTo(-23, 7);
      target.lineTo(-11, -8);
      target.lineTo(3, 4);
      target.lineTo(13, -9);
      target.lineTo(23, 7);
      target.lineTo(16, -5);
      target.lineTo(0, -10);
      target.lineTo(-11, -8);
      if (bike.shape === "racer") {
        target.moveTo(-13, -8);
        target.lineTo(-4, -15);
        target.lineTo(9, -13);
        target.lineTo(19, -5);
      }
    } else if (bike.shape === "tron") {
      target.moveTo(-23, 7);
      target.lineTo(-15, -10);
      target.lineTo(12, -10);
      target.lineTo(23, 7);
      target.lineTo(8, 3);
      target.lineTo(-4, 3);
      target.closePath();
    } else if (bike.shape === "buggy") {
      target.moveTo(-23, 7);
      target.lineTo(-15, -4);
      target.lineTo(-9, -13);
      target.lineTo(10, -13);
      target.lineTo(19, -4);
      target.lineTo(23, 7);
      target.lineTo(8, 1);
      target.lineTo(-7, 1);
      target.closePath();
    } else {
      target.moveTo(-23, 7);
      target.lineTo(-8, -8);
      target.lineTo(7, 7);
      target.lineTo(17, -8);
      target.lineTo(23, 7);
      target.moveTo(-8, -8);
      target.lineTo(14, -8);
    }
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
    drawBike(previewCtx, w / 2, h * 0.64, -0.07, bikes[garageSelection].color, 1.8, bikes[garageSelection]);
    previewCtx.save();
    previewCtx.shadowColor = bikes[garageSelection].color;
    previewCtx.shadowBlur = 12;
    previewCtx.strokeStyle = bikes[garageSelection].color;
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
    $("#bike-label").textContent = bikes[garageSelection].style;
    $("#bike-name").textContent = bikes[garageSelection].name;
    const picker = $("#bike-picker");
    picker.replaceChildren();
    bikes.forEach((bike, index) => {
      const button = document.createElement("button");
      button.className = `bike-choice${garageSelection === index ? " active" : ""}${profile.unlocked.includes(index) ? "" : " locked"}`;
      button.type = "button";
      button.setAttribute("aria-label", `${bike.name}${profile.unlocked.includes(index) ? "" : `, gesperrt, ${bike.price} Diamanten`}`);
      button.setAttribute("aria-pressed", String(garageSelection === index));
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.style.color = bike.color;
      swatch.style.backgroundColor = bike.color;
      button.append(swatch);
      button.addEventListener("click", () => {
        garageSelection = index;
        renderGarage();
      });
      picker.append(button);
    });
    const action = $("#garage-action");
    const unlocked = profile.unlocked.includes(garageSelection);
    action.innerHTML = unlocked
      ? 'AUSWÄHLEN <i>↗</i>'
      : `FÜR ${bikes[garageSelection].price} DIAMANTEN FREISCHALTEN <i>↗</i>`;
    action.disabled = !unlocked && profile.coins < bikes[garageSelection].price;
    action.style.opacity = action.disabled ? "0.48" : "1";
    $("#garage-note").textContent = unlocked
      ? `Ausgewählt: ${bikes[garageSelection].name}. Viel Spaß auf der Strecke.`
      : profile.coins < bikes[garageSelection].price
        ? `Noch ${bikes[garageSelection].price - profile.coins} Diamanten bis zum neuen Bike.`
        : "Diamanten sammelst du während deiner Runs.";
    drawPreview();
  }

  function openGarage() {
    mode = "garage";
    garageSelection = profile.selected;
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
    const selected = garageSelection;
    if (profile.unlocked.includes(selected)) {
      profile.selected = selected;
      saveProfile();
      announce(`${bikes[selected].name} ausgewählt.`);
      closeGarage();
      return;
    }
    const price = bikes[selected].price;
    if (profile.coins < price) return;
    profile.coins -= price;
    profile.unlocked.push(selected);
    profile.selected = selected;
    saveProfile();
    refreshBest();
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
  const inputs = new Set();
  function setInput(source, pressed) {
    if (pressed) inputs.add(source);
    else inputs.delete(source);
    setHeld(inputs.size > 0);
  }

  function setHeld(held) {
    if (keys.held === held || mode !== "playing") return;
    keys.held = held;
    if (held) {
      ensureAudio();
      if (!rider.grounded) rider.angularVelocity = Math.min(0, rider.angularVelocity) - 0.5;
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
    setInput("pointer", true);
  });
  $("#game-canvas").addEventListener("pointerup", () => setInput("pointer", false));
  $("#game-canvas").addEventListener("pointercancel", () => setInput("pointer", false));
  canvas.addEventListener("touchstart", (event) => {
    if (mode !== "playing") return;
    event.preventDefault();
    setInput("touch", true);
  }, { passive: false });
  canvas.addEventListener("touchend", (event) => {
    event.preventDefault();
    setInput("touch", false);
  }, { passive: false });
  canvas.addEventListener("touchcancel", () => setInput("touch", false), { passive: false });
  window.addEventListener("keydown", (event) => {
    if (event.code === "Space" && mode === "playing") {
      event.preventDefault();
      setInput("keyboard", true);
    } else if (event.code === "Escape") {
      if (mode === "playing") pauseGame();
      else if (mode === "paused") resumeGame();
      else if (mode === "garage") closeGarage();
      else if (mode === "settings") closeSettings();
    }
  });
  window.addEventListener("keyup", (event) => { if (event.code === "Space") setInput("keyboard", false); });
  window.addEventListener("blur", () => { inputs.clear(); setHeld(false); if (mode === "playing") pauseGame(); });
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", () => { if (document.hidden && mode === "playing") pauseGame(); });

  function loop(now) {
    const dt = lastTime ? (now - lastTime) / 1000 : 0;
    lastTime = now;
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
