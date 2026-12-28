/* =========================================================
   RUNEGUN MOD · LIBRARY OF RUINA
   Floor-based background music from Library of Ruina, plus THE BLUE
   REVERBERATION (Argalia) as a playable warden:

      · GEBURA BATTLE 1 — floors 1–4   (depth 0–3)
      · GEBURA BATTLE 2 — floors 5–8   (depth 4–7)
      · GEBURA BATTLE 3 — floor 9+     (depth 8+)

   Themes play only when wielding GEBURA or KALI (Red Mist). Red Mist's
   E.G.O. music takes priority over these neutral themes. Music continues
   through rune pick / held screens and stops on the main menu, death, or
   cutscenes.

   When the horrors OVERRUN her — swarmed nearby, or cornered while bleeding
   out — an ENEMY BATTLE THEME takes over until the pressure eases off, then
   the floor theme resumes. The three enemy themes mirror the Sephirah tiers
   (depth) and climb with the wave (emotion), quieter than the floor themes.
   E.G.O. still overrides. Wardens with no Sephirah theme of their own (Roland, gunsmith, …) get the
   enemy themes the same way while overrun, instead of silence. A separate
   MUSIC slider in Settings scales all of this music (× the master VOLUME)
   without touching the sound effects.

   ARGALIA (Vibration / Resonance / Distortion) lives at the bottom of this
   file — his kit needs no extra files, so he rides along in the bundle.
   ========================================================= */
(function () {
  "use strict";

  const MUSIC_DIR = "https://raw.githubusercontent.com/sixhypen6/library-of-ruina/main/music/gebura/";
  const TRACKS = [
    { id: 1, file: "Gebura%20battle%201.mp3", fromDepth: 0 },   // floors 1–4
    { id: 2, file: "Gebura%20battle%202.mp3", fromDepth: 4 },   // floors 5–8
    { id: 3, file: "Gebura%20battle%203.mp3", fromDepth: 8 },   // floor 9+
  ];

  /* ENEMY BATTLE THEMES — they take over while the horrors overpower her.
     Quieter than the Sephirah floor themes: they are the warning layer under
     the fight, not the feature. Their TIERS mirror Gebura 1–3, driven by the
     swarm's "emotion" (pressure) instead of floor depth — tier 1 when they
     first press in, tier 2 when they are winning, tier 3 when the room is
     theirs — and once raised a tier holds until the pressure breaks. */
  const ENEMY_MUSIC_DIR = "https://raw.githubusercontent.com/sixhypen6/library-of-ruina/main/music/enemy/";
  const ENEMY_GAIN = 0.5;
  const ENEMY_TRACKS = [
    { id: 11, dir: ENEMY_MUSIC_DIR, file: "Enemy%20Battle%20Theme%201.mp3", gain: ENEMY_GAIN },
    { id: 12, dir: ENEMY_MUSIC_DIR, file: "Enemy%20Battle%20Theme%202.mp3", gain: ENEMY_GAIN },
    { id: 13, dir: ENEMY_MUSIC_DIR, file: "Enemy%20Battle%20Theme%203.mp3", gain: ENEMY_GAIN },
  ];
  /* pressure tuning: horrors within radius weigh in (bosses count double);
     low vitality while they close in adds the rest. The theme engages once
     pressure holds at/over ENTER for ENTER_HOLD seconds and only releases
     after pressure stays at/under EXIT for EXIT_HOLD seconds — no flapping
     on a single horror wandering in or out of range. */
  const ENEMY_PRESSURE_RADIUS = 280;
  const ENEMY_PRESSURE_ENTER = 4;
  const ENEMY_PRESSURE_EXIT = 2;
  const ENEMY_ENTER_HOLD = 1.2;
  const ENEMY_EXIT_HOLD = 2.5;
  /* the horde's emotion tiers, mirroring the Sephirah themes 1–3 */
  const ENEMY_WAVE_TIER_2 = 3;
  const ENEMY_WAVE_TIER_3 = 6;

  /* ---- MUSIC volume: its own slider, multiplied on top of master VOLUME ----
     The base slider drives AudioFX.setVolume() → Meta.volume (the SFX gain).
     These tracks are separate HTMLAudio elements, so they get their own level:
     effective = Meta.volume × MUSIC setting. Persisted under our own key
     because metaLoad() drops unknown Meta fields on load; the Red Mist mod
     reads the same key so its E.G.O. track follows this slider too. */
  const MUSIC_VOL_KEY = "runegun.musicVolume";
  function clamp01(v) { return Math.max(0, Math.min(1, v)); }
  let musicVolSetting = 1;
  try {
    const savedMusicVol = parseFloat(localStorage.getItem(MUSIC_VOL_KEY));
    if (isFinite(savedMusicVol)) musicVolSetting = clamp01(savedMusicVol);
  } catch (e) {}
  try { if (typeof Meta !== "undefined") Meta.musicVolume = musicVolSetting; } catch (e) {}

  let currentTrackId = 0;
  let currentAudio = null;
  let currentGain = 1;
  let lastDepth = -1;
  let lastMusicState = null;

  function trackForDepth(depth) {
    let t = TRACKS[0];
    for (const track of TRACKS) {
      if (depth >= track.fromDepth) t = track;
    }
    return t;
  }

  /* ---- EMOTION — Ruina's coin ladder drives the theme's tier ----
     A kill pays 3 positive coins; levels need 3/3/5/7/9 and excess beyond a
     level-up is spent (it does not carry into the next gauge), exactly the
     wiki's table. The floor sets the level you start the scene at (the deeper
     the act, the higher the allowed emotion), then kills climb it to V —
     the Sephirah theme follows: I–II → battle 1, III–IV → battle 2, V → 3. */
  const EMOTION_NEED = [3, 3, 5, 7, 9];
  const EMOTION_KILL_COINS = 3;
  let emoLevel = 1, emoCoins = 0;

  function emotionStartLevel(d) {
    return d >= 8 ? 5 : d >= 6 ? 4 : d >= 4 ? 3 : d >= 2 ? 2 : 1;
  }
  function resetEmotion(d) { emoLevel = emotionStartLevel(d); emoCoins = 0; }
  function addEmotionCoins(n) {
    if (!(n > 0)) return;
    emoCoins += n;
    while (emoLevel < 5 && emoCoins >= EMOTION_NEED[emoLevel - 1]) {
      emoLevel++;
      emoCoins = 0;                 /* excess does not carry over */
    }
  }
  function emotionTier() { return emoLevel >= 5 ? 3 : emoLevel >= 3 ? 2 : 1; }
  function trackForEmotion() { return TRACKS[emotionTier() - 1] || TRACKS[0]; }

  function playTrack(track) {
    if (currentTrackId === track.id) return;
    stopMusic();
    currentTrackId = track.id;
    currentGain = track.gain || 1;
    try {
      const audio = new Audio((track.dir || MUSIC_DIR) + track.file);
      audio.loop = true;
      audio.volume = clampNum(getMusicVol() * currentGain, 0, 1);
      audio.play().catch(e => {});
      currentAudio = audio;
      lorSnap();   /* the theme turns over — snap */
    } catch (e) {}
  }

  function stopMusic() {
    if (currentAudio) {
      try { currentAudio.pause(); currentAudio.src = ""; } catch (e) {}
      currentAudio = null;
      lorSnap();   /* the phase ends, the music falls away — snap */
    }
    currentTrackId = 0;
    currentGain = 1;
  }

  function updateVolume() {
    if (!currentAudio) return;
    try { currentAudio.volume = clampNum(getMusicVol() * currentGain, 0, 1); } catch (e) {}
  }

  /* The Ruina finger-snap: it clicks when a die settles and reveals its
     result, when the combat phase turns over, and when the theme changes —
     and against the Black Silence it NEVER sounds (the gloves erase it).
     Here those beats are: a track starting or stopping, a new floor of the
     descent beginning, and the rune-roll choice being revealed. Roland
     wearing the Black Silence's Page stays silent, exactly as canon. */
  const SNAP_SRC = "https://raw.githubusercontent.com/sixhypen6/library-of-ruina/main/sfx/finger-snap.mp3";
  let snapAudio = null;
  let snapLastAt = 0;
  function lorSnap() {
    try {
      const LP = (typeof localPlayer === "function") ? localPlayer() : null;
      if (LP && LP.char === "roland" && LP.mods && LP.mods.bsGloves) return;
      const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
      if (now - snapLastAt < 160) return;
      snapLastAt = now;
      if (!snapAudio) { snapAudio = new Audio(SNAP_SRC); snapAudio.preload = "auto"; }
      snapAudio.pause();
      try { snapAudio.currentTime = 0; } catch (e) {}
      snapAudio.volume = Math.max(0, Math.min(0.85, getMasterVol() * 0.8));
      const pr = snapAudio.play();
      if (pr && pr.catch) pr.catch(function () {});
    } catch (e) {}
  }

  /* The master VOLUME slider writes Meta.volume via AudioFX.setVolume()
     (AudioFX itself carries no readable .volume field — reading it first
     was dead code). 0 is a real setting, so test typeof, never truthiness. */
  function getMasterVol() {
    try {
      if (typeof Meta !== "undefined" && typeof Meta.volume === "number")
        return clampNum(Meta.volume, 0, 1);
    } catch (e) {}
    return 0.8;
  }

  /* effective track level: master VOLUME × the MUSIC slider */
  function getMusicVol() {
    return clampNum(getMasterVol() * musicVolSetting, 0, 1);
  }

  function setMusicVol(v, persist) {
    musicVolSetting = clampNum(v, 0, 1);
    try { if (typeof Meta !== "undefined") Meta.musicVolume = musicVolSetting; } catch (e) {}
    if (persist) {
      try { localStorage.setItem(MUSIC_VOL_KEY, String(musicVolSetting)); } catch (e) {}
    }
    updateVolume();
  }

  const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /* Red Mist in E.G.O. plays its own track — every Ruina theme stands down */
  function egoSuppress(P) {
    return !!P && P.char === "redmist" && !!P.rmEgo;
  }

  /* Sephirah (Patron Librarian) floor themes: Gebura/Kali only. Every other
     warden has no floor theme here — silence, unless the enemy themes are
     filling in while the horrors overrun them. */
  function hasSephirahTheme(P) {
    if (!P || egoSuppress(P)) return false;
    return P.char === "gebura" || P.char === "redmist";
  }

  /* In-run states where the neutral theme keeps playing. This mirrors the
     `inGame` set in ui/hud.js setState() — boss reward (`choice`) included.
     The update wrapper reads Game.state AFTER update() returns, and the boss
     kill flips it to "choice" inside that call: a missing state here would
     stop the track the instant the reward screen opens. */
  const MUSIC_STATES = new Set(["play", "pause", "held", "rune", "choice", "wait", "blackjack"]);
  function isMusicState(state) {
    return MUSIC_STATES.has(state);
  }

  /* ---- overpower pressure: how badly the horrors are winning right now ---- */
  let enemyActive = false;
  let enemyTrack = null;
  let enemyTier = 1;
  let enemyPressureSince = -1;
  let enemyReliefSince = -1;
  let enemyPressuring = [];   // Ruina enemies near the player this frame

  /* each Ruina enemy type carries a fixed emotion level (ZAYIN→ALEPH → 1→3).
     Cheap: a static table lookup, not a per-enemy dynamic stat. Only Ruina
     enemies have emotion tiers; base-game horrors stay at 1. */
  const ENEMY_EMOTION = {
    redmistboss: 3, blacksilenceboss: 3, bsangelica: 2, bsimage: 2,
  };
  function enemyEmotionOf(e) {
    return e && typeof ENEMY_EMOTION[e.type] === "number" ? ENEMY_EMOTION[e.type] : 1;
  }

  function enemyPressure(P) {
    enemyPressuring = [];
    if (!P || typeof enemies === "undefined" || !Array.isArray(enemies)) return 0;
    let w = 0;
    for (const e of enemies) {
      if (!e || e.dead || e.ghost || e.spawnT > 0 || e.team === "p") continue;
      const dx = e.x - P.x, dy = e.y - P.y;
      if (dx * dx + dy * dy > ENEMY_PRESSURE_RADIUS * ENEMY_PRESSURE_RADIUS) continue;
      enemyPressuring.push(e);
      w += e.boss ? 2 : 1;
    }
    /* cornered while bleeding out counts as overrun long before the swarm peaks */
    const hpFrac = P.maxHp > 0 ? P.hp / P.maxHp : 1;
    if (w >= 2 && hpFrac <= 0.35) w += 2;
    return w;
  }

  /* the horde's emotion tier right now: the strongest pressuring Ruina enemy's
     static tier, raised by the act (depth) and by the wave within it. Never
     falls while the theme is sounding — the hold-until-relief hysteresis lives
     in syncMusic. */
  function enemyEmotionTier() {
    let top = 1;
    for (const e of enemyPressuring) {
      const t = enemyEmotionOf(e);
      if (t > top) top = t;
    }
    const d = (typeof depth === "function") ? depth() : 0;
    const w = (typeof Game !== "undefined" && Game.wave) ? (Game.wave | 0) : 1;
    const depthTier = d >= 8 ? 3 : d >= 4 ? 2 : 1;
    const waveTier = w >= ENEMY_WAVE_TIER_3 ? 3 : w >= ENEMY_WAVE_TIER_2 ? 2 : 1;
    return Math.max(top, depthTier, waveTier);
  }
  function enemyTrackForTier(tier) {
    return ENEMY_TRACKS[Math.max(0, Math.min(ENEMY_TRACKS.length, tier) - 1)] || ENEMY_TRACKS[0];
  }

  function resetEnemyPressure() {
    enemyActive = false;
    enemyTrack = null;
    enemyTier = 1;
    enemyPressureSince = -1;
    enemyReliefSince = -1;
  }

  /* one state machine, two seams (see the wrappers at the bottom).
     Priority: Red Mist E.G.O. track > enemy theme while overrun (any warden)
     > Sephirah floor theme (Gebura/Kali) > silence. */
  function syncMusic() {
    const st = typeof Game !== "undefined" && Game.state ? Game.state : null;
    const P = typeof localPlayer === "function" ? localPlayer() : null;
    if (st !== lastMusicState) {
      if (st === "choice" || st === "rune") lorSnap();   /* the roll settles — runes revealed */
      lastMusicState = st;
    }
    if (isMusicState(st) && P && !egoSuppress(P)) {
      const d = typeof depth === "function" ? depth() : 0;
      const now = (typeof Game !== "undefined" && typeof Game.time === "number")
        ? Game.time : performance.now() / 1000;
      if (enemyPressureSince > now) enemyPressureSince = now;   // clock reset between runs
      if (enemyReliefSince > now) enemyReliefSince = now;
      const pressure = enemyPressure(P);
      if (!enemyActive) {
        if (pressure >= ENEMY_PRESSURE_ENTER) {
          if (enemyPressureSince < 0) enemyPressureSince = now;
          if (now - enemyPressureSince >= ENEMY_ENTER_HOLD) {
            enemyActive = true;
            enemyTier = enemyEmotionTier();
            enemyTrack = enemyTrackForTier(enemyTier);
            enemyReliefSince = -1;
          }
        } else enemyPressureSince = -1;
      } else if (pressure <= ENEMY_PRESSURE_EXIT) {
        if (enemyReliefSince < 0) enemyReliefSince = now;
        if (now - enemyReliefSince >= ENEMY_EXIT_HOLD) resetEnemyPressure();
      } else {
        enemyReliefSince = -1;
        /* their emotion only climbs through the fight: a deeper floor or a
           later wave escalates the warning theme, it never steps back down */
        const wantTier = enemyEmotionTier();
        if (wantTier > enemyTier) {
          enemyTier = wantTier;
          enemyTrack = enemyTrackForTier(enemyTier);
        }
      }

      /* pick the one track that should be sounding right now */
      let desired = null;
      if (enemyActive && enemyTrack) desired = enemyTrack;
      else if (hasSephirahTheme(P)) desired = trackForDepth(d);
      if (desired) {
        if (currentTrackId !== desired.id) playTrack(desired);
        if (d !== lastDepth) lorSnap();   /* a new floor of the descent — the next scene begins */
        lastDepth = d;
      } else {
        if (currentAudio) stopMusic();   /* no Sephirah theme, no swarm: silence */
        lastDepth = -1;
      }
      updateVolume();
    } else {
      /* not in a music state, no local warden, or redmist ego — stop everything */
      if (currentAudio) stopMusic();
      lastDepth = -1;
      resetEnemyPressure();
    }
  }

  function hash01(n) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  }

  /* Gebura/Kali-only industrial heat treatment.
     The treatment lives IN THE WORLD now: scorched plates, molten seams
     riding the arena's own 90px floor grid, jagged cracks and rising embers
     are all drawn in world space (camera transform rebuilt), so the ground
     itself burns under her feet. A whisper of screen-space gloom stays on
     top for the foundry air — but no more gradient pretending to be floor. */
  /* the transform the base draw is using this frame (camera × ZOOM × DPR ×
     shake × drunk roll), captured from inside draw() so the floor treatment
     rides every screen-shake instead of sitting still under it */
  let rmWorldXf = null, rmWantXf = false;

  function drawRuinaFloorOverlay() {
    const P = typeof localPlayer === "function" ? localPlayer() : null;
    if (!P || (P.char !== "gebura" && P.char !== "redmist")) return;
    if (!Game || Game.inSaloon || Game.inUnknown || !isMusicState(Game.state)) return;
    if (typeof cx === "undefined" || typeof W !== "number" || typeof H !== "number") return;
    if (typeof MAP === "undefined" || !Game.cam) return;

    const idx = Math.max(0, Math.min(7, Game.mapIdx | 0));
    const loop = Math.max(0, Game.loop | 0);
    const heat = Math.min(1.35, 0.78 + idx * 0.06 + loop * 0.035);
    const t = typeof Game.time === "number" ? Game.time : 0;
    const zoom = (typeof ZOOM === "number" && ZOOM > 0) ? ZOOM : 1;
    const vw = (typeof VW === "number" && VW > 0) ? VW : W / zoom;
    const vh = (typeof VH === "number" && VH > 0) ? VH : H / zoom;
    const vx0 = Math.max(30, Game.cam.x - 60), vy0 = Math.max(30, Game.cam.y - 60);
    const vx1 = Math.min(MAP.w - 30, Game.cam.x + vw + 60), vy1 = Math.min(MAP.h - 30, Game.cam.y + vh + 60);

    /* ---------- world space: the floor itself, heated ---------- */
    cx.save();
    if (rmWorldXf) {
      cx.setTransform(rmWorldXf.a, rmWorldXf.b, rmWorldXf.c,
                      rmWorldXf.d, rmWorldXf.e, rmWorldXf.f);
    } else {
      cx.scale(zoom, zoom);
      cx.translate(-Game.cam.x, -Game.cam.y);
    }

    /* arena-wide scorch wash inside the walls */
    cx.globalAlpha = 1;
    cx.fillStyle = "rgba(46,8,10," + (0.17 * heat).toFixed(3) + ")";
    cx.fillRect(30, 30, MAP.w - 60, MAP.h - 60);

    const TILE = 90;   // the base floor grid's own tile size (render/draw.js)
    const tx0 = Math.floor(vx0 / TILE), tx1 = Math.floor(vx1 / TILE);
    const ty0 = Math.floor(vy0 / TILE), ty1 = Math.floor(vy1 / TILE);

    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const px = tx * TILE, py = ty * TILE;
        const h1 = hash01(tx * 127.1 + ty * 311.7 + idx * 17.3);
        const h2 = hash01(tx * 269.5 + ty * 183.1 + idx * 41.7);
        const h3 = hash01(tx * 113.7 + ty * 419.3 + idx * 7.9);

        /* scorched plate */
        if (h1 < 0.52) {
          cx.fillStyle = "rgba(14,3,5," + ((0.16 + h1 * 0.30) * heat).toFixed(3) + ")";
          cx.fillRect(px, py, TILE, TILE);
        }
        /* heat-buckled plate: its seams catch the light */
        if (h2 > 0.74) {
          cx.strokeStyle = "rgba(255,130,50," + ((0.10 + (h2 - 0.74) * 0.5) * heat).toFixed(3) + ")";
          cx.lineWidth = 1.6;
          cx.strokeRect(px + 3, py + 3, TILE - 6, TILE - 6);
        }
        /* a molten pool eating through the stone */
        if (h3 > 0.86) {
          const ex = px + TILE * (0.3 + h1 * 0.4), ey = py + TILE * (0.3 + h2 * 0.4);
          const erx = 24 + h1 * 26, ery = 11 + h2 * 12;
          const ea = h3 * 6.283 + t * 0.05;
          cx.fillStyle = "rgba(70,14,4,0.55)";
          cx.beginPath(); cx.ellipse(ex, ey, erx * 1.35, ery * 1.35, ea, 0, Math.PI * 2); cx.fill();
          const pulse = 0.75 + 0.25 * Math.sin(t * 3.1 + tx * 7 + ty * 13);
          cx.fillStyle = "rgba(255," + Math.round(105 + 30 * pulse) + ",30," + (0.34 * heat * pulse).toFixed(3) + ")";
          cx.beginPath(); cx.ellipse(ex, ey, erx, ery, ea, 0, Math.PI * 2); cx.fill();
          cx.fillStyle = "rgba(255,210,80," + (0.30 * heat * pulse).toFixed(3) + ")";
          cx.beginPath(); cx.ellipse(ex, ey, erx * 0.45, ery * 0.45, ea, 0, Math.PI * 2); cx.fill();
        }
        /* jagged molten crack crawling out of this tile */
        if (h1 > 0.58 && h2 < 0.80) {
          const sx = px + 12 + h2 * (TILE - 24), sy = py + 12 + h3 * (TILE - 24);
          const ang = h1 * 6.283 + idx;
          const step = 15 + h3 * 14;
          const flick = 0.65 + 0.35 * Math.sin(t * 5.3 + tx * 3.1 + ty * 5.7);
          cx.lineCap = "round"; cx.lineJoin = "round";
          cx.beginPath();
          let cxx = sx, cyy = sy;
          cx.moveTo(cxx, cyy);
          for (let sLine = 1; sLine <= 5; sLine++) {
            const ja = ang + (hash01(tx * 31 + ty * 57 + sLine * 13 + idx) - 0.5) * 1.5;
            cxx += Math.cos(ja) * step; cyy += Math.sin(ja) * step;
            cx.lineTo(cxx, cyy);
          }
          cx.strokeStyle = "rgba(16,3,2,0.65)";
          cx.lineWidth = 5.5;
          cx.stroke();
          cx.shadowColor = "#ff6a1f"; cx.shadowBlur = 9 * heat;
          cx.strokeStyle = "rgba(255,112,30," + (0.55 * heat * flick).toFixed(3) + ")";
          cx.lineWidth = 2.2;
          cx.stroke();
          cx.shadowBlur = 0;
          cx.strokeStyle = "rgba(255,205,90," + (0.5 * heat * flick).toFixed(3) + ")";
          cx.lineWidth = 0.9;
          cx.stroke();
          cx.lineCap = "butt";
        }
      }
    }

    /* molten seams running ALONG the floor grid, tile edge to tile edge */
    cx.lineWidth = 2;
    cx.shadowColor = "#ff6a1f"; cx.shadowBlur = 7 * heat;
    for (let gx = tx0; gx <= tx1 + 1; gx++) {
      for (let ty = ty0; ty <= ty1; ty++) {
        if (hash01(gx * 911.3 + ty * 37.7 + idx * 3.1) < 0.78) continue;
        const flick = 0.6 + 0.4 * Math.sin(t * 4.7 + gx * 2.3 + ty * 4.1);
        cx.strokeStyle = "rgba(255,120,35," + (0.30 * heat * flick).toFixed(3) + ")";
        cx.beginPath();
        cx.moveTo(gx * TILE, ty * TILE);
        cx.lineTo(gx * TILE, Math.min(ty * TILE + TILE, MAP.h - 30));
        cx.stroke();
      }
    }
    for (let gy = ty0; gy <= ty1 + 1; gy++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (hash01(tx * 53.9 + gy * 733.1 + idx * 5.3) < 0.78) continue;
        const flick = 0.6 + 0.4 * Math.sin(t * 4.1 + tx * 3.7 + gy * 2.9);
        cx.strokeStyle = "rgba(255,120,35," + (0.30 * heat * flick).toFixed(3) + ")";
        cx.beginPath();
        cx.moveTo(tx * TILE, gy * TILE);
        cx.lineTo(Math.min(tx * TILE + TILE, MAP.w - 30), gy * TILE);
        cx.stroke();
      }
    }
    cx.shadowBlur = 0;

    /* embers rising off the hot ground, world-anchored */
    for (let i = 0; i < 70; i++) {
      const ax = hash01(i * 17.31 + idx * 3) * MAP.w;
      const ay = 60 + hash01(i * 29.77 + idx * 5) * (MAP.h - 120);
      if (ax < vx0 - 20 || ax > vx1 + 20 || ay < vy0 - 20 || ay > vy1 + 260) continue;
      const rise = ((t * (16 + hash01(i * 7.7) * 26) + hash01(i * 13.3) * 300) % 260);
      const ey = ay - rise;
      const fade = 1 - rise / 260;
      cx.globalAlpha = Math.max(0, fade) * (0.35 + 0.55 * hash01(i * 3.9)) * heat;
      cx.fillStyle = hash01(i * 5.1) > 0.7 ? "#ffd23d" : "#ff7a2f";
      cx.beginPath();
      cx.arc(ax + Math.sin(t * 2 + i * 1.7) * 4, ey, 1.2 + hash01(i * 9.4) * 1.8, 0, Math.PI * 2);
      cx.fill();
    }
    cx.globalAlpha = 1;
    cx.restore();

    /* ---------- screen space: foundry air only (kept faint) ---------- */
    cx.save();
    cx.setTransform(1, 0, 0, 1, 0, 0);
    let grad = cx.createLinearGradient(0, 0, 0, 130);
    grad.addColorStop(0, "rgba(12,3,5," + (0.34 * heat).toFixed(3) + ")");
    grad.addColorStop(1, "rgba(12,3,5,0)");
    cx.fillStyle = grad;
    cx.fillRect(0, 0, W, 130);

    grad = cx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.38, W / 2, H / 2, Math.max(W, H) * 0.74);
    grad.addColorStop(0, "rgba(24,2,4,0)");
    grad.addColorStop(1, "rgba(24,2,4," + (0.10 + heat * 0.10).toFixed(3) + ")");
    cx.fillStyle = grad;
    cx.fillRect(0, 0, W, H);
    cx.restore();
    cx.globalAlpha = 1;
  }

  (function (ModAPI) {
    if (window.__lorInstalled) return;
    window.__lorInstalled = true;

    /* volume is synced every frame via syncMusic() → updateVolume();
       reading Meta.volume directly (window "volumechange" only fires on
       HTMLMediaElement objects, so listening here would never fire).
       BUT the main loop only calls update() in the "play" state (main.js),
       so behind pause/settings the sync never ticks and a VOLUME drag left
       the track at its old level until resume — re-apply the moment the
       base slider moves, via its own setVolume entry point. */
    if (typeof AudioFX !== "undefined" && AudioFX &&
        typeof AudioFX.setVolume === "function" && !AudioFX.__lorVolPatched) {
      const origSetVol = AudioFX.setVolume;
      AudioFX.setVolume = function (v) {
        const r = origSetVol.apply(this, arguments);
        try { updateVolume(); } catch (e) {}
        return r;
      };
      AudioFX.__lorVolPatched = true;
    }

    /* ---------- a MUSIC slider of its own, beside the master VOLUME ---------- */
    function syncMusicSliderUI() {
      const el = document.getElementById("lorMusicVol");
      if (el) el.value = Math.round(musicVolSetting * 100);
    }
    function injectMusicSlider() {
      try {
        if (document.getElementById("lorMusicVol")) return true;
        const vol = document.getElementById("volSettings");
        if (!vol) return false;
        const row = document.createElement("div");
        row.className = "vol-row";
        row.style.justifyContent = "center";
        row.innerHTML = "<label>MUSIC</label>" +
          '<input type="range" id="lorMusicVol" min="0" max="100" value="' +
          Math.round(musicVolSetting * 100) + '">';
        const host = (vol.closest && vol.closest(".vol-row")) || vol.parentNode;
        if (host && host.parentNode) host.parentNode.insertBefore(row, host.nextSibling);
        else if (vol.parentNode) vol.parentNode.insertBefore(row, vol.nextSibling);
        else return false;
        const el = document.getElementById("lorMusicVol");
        /* input = live (no save churn while dragging), change = persist */
        el.addEventListener("input", e => setMusicVol(e.target.value / 100, false));
        el.addEventListener("change", e => setMusicVol(e.target.value / 100, true));
        return true;
      } catch (e) { return false; }
    }
    if (!injectMusicSlider()) {
      let tries = 0;
      const iv = setInterval(() => { if (injectMusicSlider() || ++tries > 20) clearInterval(iv); }, 250);
    }
    if (typeof window.openSettings === "function") {
      const origOpenSettings = window.openSettings;
      window.openSettings = function () {
        const r = origOpenSettings.apply(this, arguments);
        try {
          if (!document.getElementById("lorMusicVol")) injectMusicSlider();
          syncMusicSliderUI();
        } catch (e) {}
        return r;
      };
    }

    /* the base toast lives inside #hud (z-index 5), beneath the Library
       overlay (z-index 25): lift it to <body> and above every overlay so
       SEALED / LOCKED answers are actually seen while the Library is open */
    try {
      const toastEl = document.getElementById("toast");
      if (toastEl && document.body && toastEl.parentElement &&
          toastEl.parentElement.id === "hud") document.body.appendChild(toastEl);
      if (toastEl) toastEl.style.zIndex = "60";
    } catch (e) {}

    /* Two seams, one state machine: update() catches floor changes, setState()
       catches every overlay / menu transition — pause, boss choice, death,
       vault, menu — even when update() never runs again behind that screen. */
    if (typeof window.update === "function") {
      const origTick = window.update;
      window.update = function (dt) {
        const r = origTick.apply(this, arguments);
        syncMusic();
        try { rmReceptionTick(); } catch (e) {}
        try { rmVictoryTick(dt); } catch (e) {}
        try { bsReceptionTick(); } catch (e) {}
        try { bsVictoryTick(dt); } catch (e) {}
        try { bsDebuffTick(dt); } catch (e) {}
        return r;
      };
    }
    if (typeof window.setState === "function") {
      const origSetState = window.setState;
      window.setState = function (s) {
        const r = origSetState.apply(this, arguments);
        syncMusic();
        if (s === "menu" && Game) { Game.rmReceptionPending = false; Game.bsReceptionPending = false; }
        if (s === "choice" || s === "rune") lorSnap();   /* the roll settles — runes revealed */
        return r;
      };
    }
    /* capture the exact camera matrix the base pass draws the world under —
       shake, drunk roll and all — so the floor treatment cannot slide free
       of the floor when a blow rings the screen. drawDeepUnder is called
       once per base pass, already inside the camera transform. */
    if (typeof window.drawDeepUnder === "function" && !window.drawDeepUnder.__rmXfWrapped) {
      const origDeepUnder = window.drawDeepUnder;
      window.drawDeepUnder = function () {
        try {
          if (rmWantXf && typeof cx !== "undefined" && cx && typeof cx.getTransform === "function") {
            rmWorldXf = cx.getTransform(); rmWantXf = false;
          }
        } catch (err) {}
        return origDeepUnder.apply(this, arguments);
      };
      window.drawDeepUnder.__rmXfWrapped = true;
    }
    let lorFloorViaApi = false;
    if (typeof window.draw === "function") {
      const origDraw = window.draw;
      window.draw = function () {
        rmWantXf = true;
        const r = origDraw.apply(this, arguments);
        rmWantXf = false;
        /* draw() still runs behind pause/rune/held overlays where update()
           doesn't — keep the track level glued to the sliders there too */
        try { updateVolume(); } catch (e) {}
        /* both floor treatments normally ride the ModAPI seam below; the direct
           calls remain as a fallback for a loader without registerFloorTreatment */
        if (!lorFloorViaApi) {
          try { drawRuinaFloorOverlay(); } catch (e) {}
          try { drawBsPhase2Floor(); } catch (e) {}
          try { drawBsPhase3Floor(); } catch (e) {}
          try { drawBsPhase45Floor(); } catch (e) {}
          try { drawLorGeneralWorksFloor(); } catch (e) {}
        }
        return r;
      };
    }
    /* Custom floors via the ModAPI seam (world-space, rides camera shake):
       Gebura/Kali's foundry plates, and the Black Silence reception's
       Phase 2 grate. Any character mod can register its own the same way. */
    try {
      if (typeof ModAPI !== "undefined" && ModAPI && typeof ModAPI.registerFloorTreatment === "function") {
        ModAPI.registerFloorTreatment({
          id: "lor-foundry",
          draw: function () { drawRuinaFloorOverlay(); }
        });
        ModAPI.registerFloorTreatment({
          id: "lor-bs-phase2-grate",
          draw: function () { drawBsPhase2Floor(); }
        });
        ModAPI.registerFloorTreatment({
          id: "lor-bs-phase3-melt",
          draw: function () { drawBsPhase3Floor(); }
        });
        ModAPI.registerFloorTreatment({
          id: "lor-bs-phase45-stone",
          draw: function () { drawBsPhase45Floor(); }
        });
        ModAPI.registerFloorTreatment({
          id: "lor-genworks-floor",
          draw: function () { drawLorGeneralWorksFloor(); }
        });
        lorFloorViaApi = true;
      }
    } catch (e) { lorFloorViaApi = false; }

    /* =========================================================
       THE LIBRARY — Books, Key Pages, Combat Pages, Passives & E.G.O.
       -----------------------------------------
       A Book drops from a Guest you put down (a view over Meta.slain, so old
       saves already own what they earned). Burning a Book rolls eight Pages
       out of its pool and spends them; an emptied pool restocks.

         · a KEY PAGE     — vitality, stagger, speed, resistances, range and
                            a passive. Equip one; it folds into the warden.
         · COMBAT PAGES   — a separate nine-card deck beside the runes.
         · PASSIVES       — borrowed from other realized Key Pages under a
                            transfer-cost budget (attribution).
         · an E.G.O. PAGE — a Warden's manifest, charged by nine kills.

       Pages never touch the rune economy. Meta.lor is optional, so a save
       without it is simply an empty Library.
       ========================================================= */
    const DECK_MAX = 9;
    const DECK_COPY_MAX = 3;
    const ATTR_MAX = 4;
    const BURN_DRAWS = 8;
    /* bump when the realized page set changes: pools are re-rolled, not migrated */
    const LOR_VERSION = 2;

    /* the four Library rarity grades and how many copies of a Page they allow */
    const RARITY = {
      paperback: { name: "PAPERBACK",   copies: 5 },
      hardcover: { name: "HARDCOVER",   copies: 4 },
      limited:   { name: "LIMITED",     copies: 3 },
      objet:     { name: "OBJET D'ART", copies: 1 },
    };
    /* horrors with a trick or a bad temper get a Hardcover Book */
    const ELITE = { drifter: 1, penitent: 1, angler: 1, lapse: 1, phylactery: 1,
      carrion: 1, riptide: 1, slag: 1, mourner: 1, cinder: 1 };

    /* guest archetypes — a guest's roll decides its Key Page stats/passive and
       the Combat Pages its Book realizes. Unlisted/modded guests use default. */
    const ROLE_OF = {
      chaser: "swift", dasher: "swift", shade: "swift", slagling: "swift",
      riptide: "swift", carrion: "swift",
      gunner: "aimed", wisp: "aimed", angler: "aimed", lumen: "aimed", drifter: "aimed",
      slammer: "bulwark", slag: "bulwark", penitent: "bulwark",
      spitter: "venom",
      summoner: "arcane", lapse: "arcane", phylactery: "arcane",
      cinder: "ember", mourner: "frost",
    };

    function die(type, min, max) { return { type: type, min: min, max: max }; }

    const ROLES = {
      swift: {
        stats: { hp: 26, stagger: 12, speed: [2, 5], resist: { slash: 1, pierce: 1.5, blunt: 2 }, range: "melee" },
        passive: { id: "p:fleet", name: "FLEET", cost: 2, mods: { moveMul: 1.06, dashCdMul: 0.94 } },
        combat: [
          { name: "LIGHT ATTACK", cost: 1, range: "melee", rarity: "paperback",
            dice: [die("slash", 3, 7)], mods: { dmg: 1.05 } },
          { name: "LIGHT DEFENSE", cost: 1, range: "melee", rarity: "paperback",
            dice: [die("block", 2, 5)], mods: { hpBonus: 8 } },
          { name: "FLEET FOOTWORK", cost: 1, range: "melee", rarity: "hardcover",
            dice: [die("evade", 2, 6)], mods: { dashCdMul: 0.93 } },
        ],
      },
      aimed: {
        stats: { hp: 24, stagger: 10, speed: [1, 4], resist: { slash: 1.5, pierce: 1, blunt: 2 }, range: "ranged" },
        passive: { id: "p:aim", name: "STEADY AIM", cost: 2, mods: { rateMul: 1.06, size: 0.4 } },
        combat: [
          { name: "FOCUSED STRIKES", cost: 1, range: "ranged", rarity: "paperback",
            dice: [die("pierce", 4, 8)], mods: { rateMul: 1.06 } },
          { name: "CHARGE AND COVER", cost: 1, range: "ranged", rarity: "paperback",
            dice: [die("block", 3, 6)], mods: { moveMul: 1.05 } },
          { name: "STEADY AIM", cost: 1, range: "ranged", rarity: "hardcover",
            dice: [die("pierce", 3, 7)], mods: { size: 0.4, dmg: 1.03 } },
        ],
      },
      bulwark: {
        stats: { hp: 40, stagger: 22, speed: [1, 3], resist: { slash: 0.5, pierce: 1, blunt: 2 }, range: "melee" },
        passive: { id: "p:unshaken", name: "UNSHAKEN", cost: 2, mods: { hpBonus: 14, moveMul: 0.97 } },
        combat: [
          { name: "UPSTANDING SLASH", cost: 1, range: "melee", rarity: "paperback",
            dice: [die("slash", 5, 10)], mods: { dmg: 1.07 } },
          { name: "FOCUS SPIRIT", cost: 1, range: "melee", rarity: "paperback",
            dice: [die("block", 4, 8)], mods: { hpBonus: 12 } },
          { name: "SHIELD BASH", cost: 2, range: "melee", rarity: "hardcover",
            dice: [die("blunt", 3, 6)], mods: { thorns: 0.35, dr: 0.03 } },
        ],
      },
      venom: {
        stats: { hp: 28, stagger: 14, speed: [2, 4], resist: { slash: 1, pierce: 1.5, blunt: 1.5 }, range: "ranged" },
        passive: { id: "p:caustic", name: "CAUSTIC", cost: 2, mods: { venom: 1 } },
        combat: [
          { name: "SPITTER'S FAN", cost: 2, range: "ranged", rarity: "paperback",
            dice: [die("pierce", 3, 8)], mods: { venom: 1 } },
          { name: "LIGHT DEFENSE", cost: 1, range: "melee", rarity: "paperback",
            dice: [die("block", 2, 5)], mods: { hpBonus: 8 } },
          { name: "CAUSTIC TRAIL", cost: 2, range: "ranged", rarity: "hardcover",
            dice: [die("pierce", 4, 7)], mods: { slime: 1 } },
        ],
      },
      arcane: {
        stats: { hp: 22, stagger: 12, speed: [1, 5], resist: { slash: 2, pierce: 1, blunt: 1.5 }, range: "ranged" },
        passive: { id: "p:arcane", name: "ARCANE", cost: 3, mods: { dmg: 1.07 } },
        combat: [
          { name: "FOCUSED STRIKES", cost: 1, range: "ranged", rarity: "paperback",
            dice: [die("pierce", 4, 8)], mods: { rateMul: 1.06 } },
          { name: "ARC LIGHT", cost: 2, range: "ranged", rarity: "hardcover",
            dice: [die("pierce", 5, 9)], mods: { storm: 1 } },
          { name: "LIGHT ATTACK", cost: 1, range: "melee", rarity: "paperback",
            dice: [die("slash", 3, 7)], mods: { dmg: 1.05 } },
        ],
      },
      ember: {
        stats: { hp: 30, stagger: 15, speed: [1, 4], resist: { slash: 1.5, pierce: 2, blunt: 1 }, range: "melee" },
        passive: { id: "p:emberheart", name: "EMBERHEART", cost: 2, mods: { ember: 1 } },
        combat: [
          { name: "SEARING STRIKE", cost: 2, range: "melee", rarity: "paperback",
            dice: [die("slash", 4, 9)], mods: { ember: 1 } },
          { name: "LIGHT DEFENSE", cost: 1, range: "melee", rarity: "paperback",
            dice: [die("block", 2, 5)], mods: { hpBonus: 8 } },
          { name: "EMBER CROWN", cost: 2, range: "melee", rarity: "hardcover",
            dice: [die("blunt", 5, 8)], mods: { ember: 1, dmg: 1.04 } },
        ],
      },
      frost: {
        stats: { hp: 28, stagger: 16, speed: [1, 4], resist: { slash: 1, pierce: 1, blunt: 1 }, range: "ranged" },
        passive: { id: "p:rime", name: "RIME", cost: 2, mods: { frost: 1 } },
        combat: [
          { name: "FOCUS SPIRIT", cost: 1, range: "melee", rarity: "paperback",
            dice: [die("block", 3, 6)], mods: { hpBonus: 10 } },
          { name: "RIME TOUCH", cost: 2, range: "melee", rarity: "paperback",
            dice: [die("pierce", 4, 8)], mods: { frost: 1 } },
          { name: "LIGHT ATTACK", cost: 1, range: "melee", rarity: "paperback",
            dice: [die("slash", 3, 7)], mods: { dmg: 1.05 } },
        ],
      },
      default: {
        stats: { hp: 30, stagger: 15, speed: [1, 4], resist: { slash: 1, pierce: 1, blunt: 1 }, range: "ranged" },
        passive: { id: "p:guest", name: "GUEST", cost: 1, mods: { dmg: 1.05 } },
        combat: [
          { name: "LIGHT ATTACK", cost: 1, range: "melee", rarity: "paperback",
            dice: [die("slash", 3, 7)], mods: { dmg: 1.05 } },
          { name: "LIGHT DEFENSE", cost: 1, range: "melee", rarity: "paperback",
            dice: [die("block", 2, 5)], mods: { hpBonus: 8 } },
        ],
      },
    };

    function bossKind(entry) {
      const m = /^boss:(\d+)$/.exec(entry.key || "");
      return m ? +m[1] : 0;
    }
    function rarityOf(entry) {
      if (entry.tier === "boss") return bossKind(entry) >= 5 ? "objet" : "limited";
      return ELITE[entry.key] ? "hardcover" : "paperback";
    }
    function roleOf(entry) { return ROLES[ROLE_OF[entry.key]] || ROLES.default; }

    /* wardens get their own stat line — deeper wardens are simply bigger */
    function bossStats(entry) {
      const k = bossKind(entry);
      return { hp: 60 + k * 8, stagger: 30 + k * 4,
        speed: [1, 5 + Math.min(4, Math.ceil(k / 2))],
        resist: { slash: 0.5, pierce: 0.5, blunt: 0.5 }, range: "ranged" };
    }
    function bossPassive(entry) {
      const k = bossKind(entry);
      return { id: "p:warden:" + entry.key, key: entry.key, name: entry.name, cost: 4,
        mods: { dmg: 1.06 + 0.01 * k, hpBonus: 10 + 2 * k, rateMul: 1.02 } };
    }
    /* ---------------------------------------------------------
       COMBAT PAGES · picked from the enemy-only Library pool
       ---------------------------------------------------------
       Each guest now realizes pages that belong to IT, not a shared
       archetype. Names and dice come from real enemy-only Library of Ruina
       cards (tiphereth.zasz.su card database); the printed effect is rewritten
       into a RUNEGUN warden mod. Kali's Great Split pages stay with Kali —
       a Warden gets a page that reads like the Warden.
       --------------------------------------------------------- */
    function combatPage(name, cost, range, rarity, dice, mods) {
      return { name: name, cost: cost, range: range, rarity: rarity, dice: dice, mods: mods };
    }

    const GUEST_CARDS = {
      /* REVENANT — dying hunger that never stops coming */
      chaser: [
        combatPage("FIERCE CHARGE", 1, "melee", "paperback",
          [die("slash", 4, 10)], { dmg: 1.06 }),
        combatPage("GUT-HARVESTING", 1, "melee", "hardcover",
          [die("slash", 1, 2), die("slash", 1, 2), die("slash", 1, 2)], { leech: 0.5 }),
      ],
      /* BONECASTER — bolts out of the dark, then a quiet reload */
      gunner: [
        combatPage("HOLLOW-POINT SHELL", 1, "ranged", "hardcover",
          [die("pierce", 4, 8)], { pierce: 1, dmg: 1.05 }),
        combatPage("SURPRISE FIRE", 1, "ranged", "paperback",
          [die("pierce", 4, 9)], { rateMul: 1.08 }),
      ],
      /* STALKER — one committed lunge, then a second */
      dasher: [
        combatPage("AMBUSH", 1, "melee", "hardcover",
          [die("slash", 6, 10)], { dashCdMul: 0.9, dmg: 1.04 }),
        combatPage("PURSUER", 1, "melee", "paperback",
          [die("slash", 4, 8), die("slash", 3, 7), die("slash", 3, 5)],
          { moveMul: 1.07, rateMul: 1.04 }),
      ],
      /* BRUTE — a fist the size of a door */
      slammer: [
        combatPage("SLAM DOWN", 1, "melee", "paperback",
          [die("block", 3, 8), die("blunt", 3, 6)], { thorns: 0.4 }),
        combatPage("SHOCKWAVE", 2, "melee", "hardcover",
          [die("blunt", 10, 16)], { knockMul: 1.5, dmg: 1.06 }),
      ],
      /* SPITTER — everything it eats comes back up */
      spitter: [
        combatPage("VOMIT", 2, "ranged", "hardcover",
          [die("pierce", 3, 7), die("pierce", 3, 8), die("pierce", 3, 7)], { venom: 2 }),
        combatPage("REGURGITATION", 2, "melee", "paperback",
          [die("blunt", 6, 9)], { venom: 1, slime: 1 }),
      ],
      /* WISP — five small lights, then gone */
      wisp: [
        combatPage("STAR SHOWER", 1, "ranged", "hardcover",
          [die("pierce", 3, 6), die("pierce", 3, 6), die("pierce", 3, 6)], { twin: 2 }),
        combatPage("DAZZLE", 1, "ranged", "paperback",
          [die("pierce", 1, 1), die("block", 15, 15), die("block", 15, 15)],
          { fear: 0.2, fearDur: 1.2 }),
      ],
      /* NECROMANCER — the dead are ammunition */
      summoner: [
        combatPage("RISE, MINIONS!", 2, "ranged", "hardcover",
          [die("blunt", 12, 12)], { splinter: 2 }),
        combatPage("POWDER OF LIFE", 2, "ranged", "limited",
          [die("blunt", 15, 15)], { nova: 2 }),
      ],
      /* SHADE — it stands where you are not looking */
      shade: [
        combatPage("SHADOW IMAGE", 2, "melee", "hardcover",
          [die("block", 3, 10), die("slash", 6, 8)], { mirror: 1 }),
        combatPage("SHADED STRIKE", 1, "melee", "paperback",
          [die("slash", 4, 8), die("slash", 4, 8), die("slash", 3, 7)],
          { pierce: 1, dmg: 1.05 }),
      ],
      /* CINDER — a coal that will not go out */
      cinder: [
        combatPage("EMBER", 1, "melee", "paperback",
          [die("slash", 3, 7), die("slash", 3, 7)], { ember: 2 }),
        combatPage("IGNITE", 2, "melee", "hardcover",
          [die("slash", 5, 9)], { ember: 3, dmg: 1.03 }),
      ],
      /* SLAGHULK — throws its own body, then refuses to stay whole */
      slag: [
        combatPage("CASUAL TOSS", 1, "ranged", "paperback",
          [die("blunt", 3, 8), die("blunt", 3, 7)], { knockMul: 1.4, dmg: 1.04 }),
        combatPage("CRUMBLING LIFE", 2, "ranged", "hardcover",
          [die("blunt", 3, 7), die("blunt", 3, 7), die("blunt", 3, 7)], { splinter: 2 }),
      ],
      /* SLAGLING — a hot, hopping shard */
      slagling: [
        combatPage("SPARKLING STRIKE", 1, "melee", "paperback",
          [die("slash", 6, 10), die("block", 3, 5), die("block", 3, 5)],
          { dmg: 1.05, dashCdMul: 0.95 }),
        combatPage("CRACKLE", 1, "melee", "paperback",
          [die("blunt", 2, 6), die("blunt", 2, 6)], { ember: 1, rateMul: 1.05 }),
      ],
      /* ANGLER — the light is the hook */
      angler: [
        combatPage("HUNGER", 1, "melee", "paperback",
          [die("pierce", 3, 8), die("pierce", 4, 7)], { homing: 1 }),
        combatPage("PREDATION", 1, "melee", "hardcover",
          [die("pierce", 6, 10), die("block", 6, 6)], { leech: 0.5, dmg: 1.04 }),
      ],
      /* RIPTIDE — the water decides where you end up */
      riptide: [
        combatPage("SINKING", 2, "ranged", "limited",
          [die("blunt", 25, 25)], { execute: 0.25 }),
        combatPage("DELUGE OF BRACHIAL QUIETUSES", 2, "ranged", "hardcover",
          [die("pierce", 5, 8), die("pierce", 4, 7), die("pierce", 3, 7)], { count: 3 }),
      ],
      /* MOURNER — cold that arrives before the body does */
      mourner: [
        combatPage("BITTER COLD", 1, "ranged", "paperback",
          [die("block", 8, 8)], { frost: 2 }),
        combatPage("FRIGID GAZE", 2, "melee", "hardcover",
          [die("pierce", 6, 10), die("block", 4, 8)], { frost: 1, fear: 0.2 }),
      ],
      /* LAPSE — a stopped moment, spilled */
      lapse: [
        combatPage("BACKLASH OF TIME", 1, "melee", "hardcover",
          [die("slash", 5, 8), die("block", 3, 7), die("block", 3, 7)], { timeField: 1 }),
        combatPage("TORRENT OF HOURS", 1, "melee", "paperback",
          [die("slash", 3, 8), die("slash", 3, 9), die("block", 3, 7)],
          { timeField: 1, rateMul: 1.05 }),
      ],
      /* LUMEN — a line drawn before the light arrives */
      lumen: [
        combatPage("LET THY LIGHT LEAD ME", 1, "ranged", "paperback",
          [die("pierce", 4, 7), die("pierce", 4, 7)], { homing: 2 }),
        combatPage("LIGHT OF HATRED", 1, "ranged", "hardcover",
          [die("pierce", 4, 8), die("pierce", 7, 13)], { leech: 0.5, dmg: 1.05 }),
      ],
      /* PENITENT — strike the mirror and meet your own shot */
      penitent: [
        combatPage("MAGIC: DEFLECTION", 1, "melee", "hardcover",
          [die("block", 7, 10), die("pierce", 3, 8), die("pierce", 3, 7)], { bounce: 2 }),
        combatPage("UNJUST SCALE", 1, "melee", "paperback",
          [die("slash", 5, 8), die("slash", 8, 10)], { thorns: 0.35 }),
      ],
      /* DRIFTER — six in the iron, then the walk back */
      drifter: [
        combatPage("BULLET SHOWER", 2, "ranged", "limited",
          [die("pierce", 3, 7), die("pierce", 3, 7), die("pierce", 3, 7)], { count: 3 }),
        combatPage("LINE", 2, "ranged", "hardcover",
          [die("pierce", 11, 16), die("block", 5, 6)], { pierce: 2, dmg: 1.06 }),
      ],
      /* CARRION — whatever glitters, carried off */
      carrion: [
        combatPage("CATCHING FOOD", 1, "melee", "paperback",
          [die("pierce", 10, 10)], { midas: 0.34 }),
        combatPage("SNATCH GIFT", 1, "melee", "hardcover",
          [die("pierce", 4, 10)], { midas: 0.5 }),
      ],
      /* PHYLACTERY — a soul in a jar, spending others */
      phylactery: [
        combatPage("SIPHON", 1, "ranged", "paperback",
          [die("pierce", 5, 8), die("pierce", 5, 8)], { leech: 0.5 }),
        combatPage("REVERBERATION OF SOULS", 2, "ranged", "hardcover",
          [die("pierce", 3, 5), die("pierce", 2, 4)], { execute: 0.15 }),
      ],
    };

    const BOSS_CARDS = {
      /* THE CHAINED WARDEN — locks, cages, and a grudge held past death */
      "boss:0": [
        combatPage("RESTRAIN", 2, "melee", "limited",
          [die("block", 3, 9), die("slash", 8, 10)], { timeField: 2 }),
        combatPage("BIRDCAGE", 3, "ranged", "limited",
          [die("pierce", 6, 10), die("pierce", 8, 13)], { fear: 0.35, fearDur: 1.8 }),
        combatPage("CHAINED WRATH", 2, "melee", "hardcover",
          [die("slash", 6, 12)], { wrath: 0.5 }),
      ],
      /* THE MARROW KING — bone, theft, and the dead standing back up */
      "boss:1": [
        combatPage("BONY BARBS", 1, "melee", "hardcover",
          [die("slash", 3, 6), die("slash", 3, 7)], { thorns: 0.6 }),
        combatPage("RISE AND SERVE ME", 3, "ranged", "limited",
          [die("blunt", 7, 7)], { execute: 0.2 }),
        combatPage("SIPHON", 2, "melee", "hardcover",
          [die("pierce", 5, 8), die("pierce", 5, 8)], { leech: 1, regen: 1 }),
      ],
      /* THE FORGE TYRANT — the floor is the weapon */
      "boss:2": [
        combatPage("SCORCHING DESPERATION", 4, "melee", "limited",
          [die("slash", 14, 20)], { ember: 4, dmg: 1.1 }),
        combatPage("HEATED WEAPON", 2, "melee", "hardcover",
          [die("block", 7, 9), die("blunt", 4, 8), die("blunt", 4, 8)],
          { ember: 2, knockMul: 1.3 }),
        combatPage("COMBUSTING COURAGE", 3, "melee", "hardcover",
          [die("slash", 5, 9), die("slash", 5, 9), die("slash", 4, 8)],
          { ember: 2, nova: 1 }),
      ],
      /* THE DROWNED MONARCH — undertow, deluge, and the weight of water */
      "boss:3": [
        combatPage("TORRENT OF HOURS", 2, "ranged", "hardcover",
          [die("pierce", 3, 8), die("pierce", 3, 9), die("pierce", 3, 7)],
          { knockMul: 1.5, moveMul: 1.04 }),
        combatPage("SINKING", 4, "ranged", "limited",
          [die("blunt", 25, 25)], { execute: 0.25 }),
        combatPage("DELUGE OF BRACHIAL QUIETUSES", 3, "ranged", "limited",
          [die("pierce", 5, 8), die("pierce", 5, 8), die("pierce", 4, 7)],
          { count: 3, homing: 1 }),
      ],
      /* THE EVENT HORIZON — nothing thrown at it ever comes back straight */
      "boss:4": [
        combatPage("VOID", 3, "melee", "limited",
          [die("slash", 5, 8), die("slash", 5, 8), die("slash", 5, 7)], { vortex: 1 }),
        combatPage("DEVOUR", 2, "melee", "hardcover",
          [die("slash", 5, 8), die("slash", 5, 8)], { leech: 1, dmg: 1.05 }),
        combatPage("ASSAILING PULLS", 2, "ranged", "hardcover",
          [die("pierce", 4, 6), die("pierce", 3, 6)], { homing: 3 }),
      ],
      /* THE HOURGLASS SAINT — the hour stops; the saint does not */
      "boss:5": [
        combatPage("BACKLASH OF TIME", 3, "melee", "limited",
          [die("slash", 5, 8), die("block", 3, 7), die("block", 3, 7)], { timeField: 3 }),
        combatPage("TORRENT OF HOURS", 2, "melee", "hardcover",
          [die("slash", 3, 8), die("slash", 3, 9), die("block", 3, 7)],
          { timeField: 1, rateMul: 1.06 }),
        combatPage("FINAL IMPROMPTU", 4, "melee", "limited",
          [die("slash", 7, 10), die("slash", 8, 14), die("slash", 8, 14),
            die("slash", 8, 14), die("block", 8, 16)],
          { rateMul: 1.08, crit: 0.15 }),
      ],
      /* THE THOUSANDFOLD — light, glass, and a body made of reflections */
      "boss:6": [
        combatPage("WALTZ IN WHITE", 3, "melee", "limited",
          [die("slash", 6, 9), die("slash", 6, 9), die("slash", 8, 12)], { bounce: 3 }),
        combatPage("BRIMMING LIGHT", 2, "ranged", "hardcover",
          [die("pierce", 3, 6), die("pierce", 3, 6)], { shield: 2 }),
        combatPage("OVERWHELMING LUSTER", 3, "melee", "hardcover",
          [die("slash", 3, 7), die("slash", 5, 11)], { dmg: 1.1, pierce: 1 }),
      ],
      /* THE OTHER GUNSLINGERS — they fight the way you do, but together */
      "boss:7": [
        combatPage("MAGIC BULLET", 2, "ranged", "hardcover",
          [die("pierce", 5, 9)], { homing: 2, dmg: 1.06 }),
        combatPage("INEVITABLE BULLET", 3, "ranged", "limited",
          [die("pierce", 10, 12)], { execute: 0.18 }),
        combatPage("SILENT BULLET", 3, "ranged", "limited",
          [die("pierce", 13, 13)], { ember: 2, crit: 0.12 }),
      ],
      /* THE UNKNOWN — it learned every rune by watching you use them */
      "boss:8": [
        combatPage("MIMIC", 3, "melee", "limited",
          [die("slash", 4, 8), die("slash", 4, 8), die("slash", 3, 7)], { mirror: 2 }),
        combatPage("ECHOES FROM THE BEYOND", 3, "ranged", "hardcover",
          [die("pierce", 8, 8), die("pierce", 8, 8), die("pierce", 8, 8)],
          { bounce: 2, pierce: 1 }),
        combatPage("WILL OF NIHIL", 4, "ranged", "limited",
          [die("blunt", 15, 15)], { execute: 0.3, dmg: 1.1 }),
      ],
    };

    /* a modded Warden without a hand-picked set borrows its archetype's pages */
    function bossCombat(entry) {
      return roleOf(entry).combat;
    }

    /* the three printed stats fold into RUNEGUN's own numbers:
       vitality → max HP · stagger + resistances → damage taken · speed → move + rate */
    function keyStatMods(stats) {
      const m = {};
      m.hpBonus = Math.round(stats.hp * 0.45);
      const avgRes = (stats.resist.slash + stats.resist.pierce + stats.resist.blunt) / 3;
      const avgSpd = (stats.speed[0] + stats.speed[1]) / 2;
      m.dr = clamp(0.09 / avgRes - 0.09 + stats.stagger * 0.0008, -0.06, 0.2);
      m.moveMul = clamp(1 + (avgSpd - 2.5) * 0.018, 0.94, 1.14);
      m.rateMul = clamp(1 + (avgSpd - 2.5) * 0.01, 0.96, 1.08);
      return m;
    }

    function keyPageForGuest(entry) {
      const boss = entry.tier === "boss";
      const role = roleOf(entry);
      const stats = boss ? bossStats(entry) : role.stats;
      const passive = boss ? bossPassive(entry) : role.passive;
      const r = stats.resist;
      return {
        id: "key:" + entry.key, kind: "key",
        name: entry.name + " PAGE", glyph: entry.glyph, color: entry.color,
        rarity: rarityOf(entry), range: stats.range, stats: stats, passive: passive,
        statsMods: keyStatMods(stats),
        desc: (boss ? "WARDEN KEY PAGE" : "GUEST KEY PAGE") +
          " · HP " + stats.hp + " · STAGGER " + stats.stagger +
          " · SPEED " + stats.speed[0] + "~" + stats.speed[1] +
          " · " + stats.range.toUpperCase() +
          " · RESIST ×" + r.slash + "/" + r.pierce + "/" + r.blunt +
          " · PASSIVE " + passive.name + " — " + describeMods(passive.mods) +
          " · " + describeMods(keyStatMods(stats)),
      };
    }

    function diceText(list) {
      return (list || []).map(function (d) {
        return d.type.toUpperCase() + " " + d.min + "~" + d.max;
      }).join(" · ");
    }

    function combatForGuest(entry) {
      const list = entry.tier === "boss"
        ? (BOSS_CARDS[entry.key] || bossCombat(entry))
        : (GUEST_CARDS[entry.key] || roleOf(entry).combat);
      return list.map(function (c, i) {
        return Object.assign({}, c, {
          id: "c:" + entry.key + ":" + i, glyph: entry.glyph, color: entry.color,
          desc: "COST " + c.cost + " · " + c.range.toUpperCase() + " · " +
            diceText(c.dice) + " · " + describeMods(c.mods),
        });
      });
    }

    /* E.G.O. Pages — one per Warden, named for the Abnormality it remembers.
       `floor` is the Library floor that E.G.O. belongs to (wiki.gg / Tiphereth
       floor filter), kept for the later Patron Librarian / floor slices:
         Mimicry → Floor of Language · Nihil → Floor of Natural Sciences */
    const EGO_OF = {
      "boss:0": { name: "FOURTH MATCH FLAME", ab: "SCORCHED GIRL", floor: "FLOOR OF HISTORY",
        color: "#ff8a3d", mods: { ember: 1, dmg: 1.05 }, burst: { mul: 4, r: 260 } },
      "boss:1": { name: "MAGIC BULLET", ab: "DER FREISCHÜTZ", floor: "FLOOR OF TECHNOLOGICAL SCIENCES",
        color: "#b8d68a", mods: { pierce: 1, execute: 0.15 }, burst: { mul: 3.5, r: 300 } },
      "boss:2": { name: "GRINDER MK. 5-2", ab: "ALL-AROUND HELPER", floor: "FLOOR OF TECHNOLOGICAL SCIENCES",
        color: "#ff8a3d", mods: { dmg: 1.05, slime: 1 }, burst: { mul: 4, r: 240 } },
      "boss:3": { name: "GREEN STEM", ab: "SNOW WHITE'S APPLE", floor: "FLOOR OF HISTORY",
        color: "#7de8e0", mods: { venom: 1 }, burst: { mul: 3.5, r: 280 } },
      "boss:4": { name: "THE FORGOTTEN", ab: "HAPPY TEDDY BEAR", floor: "FLOOR OF HISTORY",
        color: "#c9b8ff", mods: { execute: 0.2, dmg: 1.06 }, burst: { mul: 4, r: 320 } },
      "boss:5": { name: "HORNET", ab: "QUEEN BEE", floor: "FLOOR OF HISTORY",
        color: "#e6c27a", mods: { dmg: 1.08, pierce: 1 }, burst: { mul: 4, r: 260 } },
      "boss:6": { name: "WINGBEAT", ab: "FAIRY FESTIVAL", floor: "FLOOR OF HISTORY",
        color: "#eef2ff", mods: { leech: 1, regen: 1 }, burst: { mul: 3, r: 300 } },
      "boss:7": { name: "RED EYES", ab: "SPIDER BUD", floor: "FLOOR OF LITERATURE",
        color: "#ff5470", mods: { fear: 0.35, fearDur: 1.6 }, burst: { mul: 3.5, r: 300 } },
      "boss:8": { name: "MIMICRY", ab: "NOTHING THERE", floor: "FLOOR OF LANGUAGE",
        color: "#c9b8ff", mods: { dmg: 1.1, hpBonus: 20 }, burst: { mul: 4.5, r: 340 } },
    };
    function egoForGuest(entry) {
      const e = EGO_OF[entry.key];
      if (!e) return null;
      return { id: "e:" + entry.key, kind: "ego", name: e.name, glyph: "◉", color: e.color,
        rarity: "objet", charge: 9, mods: Object.assign({}, e.mods), burst: e.burst || { mul: 4, r: 240 },
        ab: e.ab, floor: e.floor,
        desc: "E.G.O. PAGE · " + e.ab + " · " + e.floor +
          " · manifests at 9 kills · " + describeMods(e.mods) };
    }

    /* ---------- Patron Librarians & their signature Key Pages ----------
       A Patron is a playable warden (registered below); their Key Page is
       theirs alone, and applyPages refuses to fold it into anyone else:
       THE BLACK SILENCE'S PAGE answers only Roland (gloves flags
       bsGloves/bsThird, folded by applyBundle, that only Roland's
       fireWeapon/draw code knows how to use) and THE RED MIST'S PAGE only
       Gebura — and equipping hers puts RED MIST on stage outright (the
       recalc wrapper turns her into the redmist warden; her Retaliate
       counter comes with the form). Range "hybrid" bars nothing
       from the deck: melee and ranged pages both answer. Canon lines:
       Roland HP 106 · Stagger 56 · Speed 2~7 (wiki.gg, Roland#Combat
       Info); Gebura HP 105 · Stagger 57 · Speed 1~8, Slash/Pierce
       normal, Blunt endured (The Red Mist's Page). */
    const LIBKEY_OF = {
      roland: {
        name: "THE BLACK SILENCE'S PAGE", glyph: "\u16a8", color: "#9aa0ad",
        rarity: "objet", range: "hybrid",
        stats: { hp: 106, stagger: 56, speed: [2, 7],
          resist: { slash: 1, pierce: 1, blunt: 0.5 }, range: "hybrid" },
        passive: { id: "p:blacksilence", key: "roland", name: "THE BLACK SILENCE", cost: 4,
          mods: { bsGloves: 1, bsThird: 1, dmg: 1.06, rateMul: 1.04 } },
      },
      gebura: {
        name: "THE RED MIST'S PAGE", glyph: "\u16b7", color: "#e8453a",
        rarity: "objet", range: "melee",
        stats: { hp: 105, stagger: 57, speed: [1, 8],
          resist: { slash: 1, pierce: 1, blunt: 0.5 }, range: "melee" },
        passive: { id: "p:redmist", key: "gebura", name: "THE RED MIST", cost: 3,
          mods: { rmPage: 1, dmg: 1.07, rateMul: 1.03 } },
      },
    };
    function libKeyPageFor(charId) {
      const k = LIBKEY_OF[charId];
      if (!k) return null;
      const s = k.stats;
      return {
        id: "libkey:" + charId, kind: "libkey", key: charId,
        name: k.name, glyph: k.glyph, color: k.color, rarity: k.rarity, range: s.range,
        stats: s, passive: k.passive, statsMods: keyStatMods(s),
        desc: "PATRON KEY PAGE · HP " + s.hp + " · STAGGER " + s.stagger +
          " · SPEED " + s.speed[0] + "~" + s.speed[1] + " · " + s.range.toUpperCase() +
          " · RESIST ×" + s.resist.slash + "/" + s.resist.pierce + "/" + s.resist.blunt +
          " · PASSIVE " + k.passive.name + " — " + describeMods(k.passive.mods),
      };
    }

    /* ---------- state ---------- */
    let lorTab = "title";
    let lorLastDraw = null;
    let lorKeyOpt = null;   // key id being option-edited (equip / clear deck / edit passive)
    let lorBurnSel = {};
    let lorLibTab = "chars"; // title sub-tab: chars | combat | keys | info
    let lorReveal = null;
    let lorBookFilter = "all";
    let lorPageFilter = "all";
    let lorKeyFilter = "all";

    function lorState() {
      if (!Meta.lor || typeof Meta.lor !== "object") Meta.lor = {};
      const L = Meta.lor;
      if (!L.burned || typeof L.burned !== "object") L.burned = {};
      if (!L.owned || typeof L.owned !== "object") L.owned = {};
      /* v1 of this mod kept a set of realized pages; fold it into copy counts */
      if (L.pages && typeof L.pages === "object") {
        for (const id in L.pages) if (L.pages[id] && !L.owned[id]) L.owned[id] = 1;
        delete L.pages;
      }
      if (!L.pools || typeof L.pools !== "object") L.pools = {};
      /* page data changed (v2 gave every guest its own cards) — old pools may
         name pages that no longer exist, so let them restock from scratch, and
         drop realized pages the current card set can no longer define */
      if (L.v !== LOR_VERSION) {
        L.v = LOR_VERSION;
        L.pools = {};
        for (const id in L.owned) if (!pageById(id)) delete L.owned[id];
      }
      if (typeof L.keyPage !== "string" || !pageById(L.keyPage)) L.keyPage = null;
      if (!Array.isArray(L.deck)) L.deck = [];
      L.deck = L.deck.filter(function (id) { return !!pageById(id); }).slice(0, DECK_MAX);
      if (!Array.isArray(L.attr)) L.attr = [];
      L.attr = L.attr.filter(function (id) { return !!passiveById(id); }).slice(0, ATTR_MAX);
      if (typeof L.ego !== "string") L.ego = null;
      if (L.ego) { const e = pageById(L.ego); if (!e || e.kind !== "ego") L.ego = null; }
      /* kill → book economy (misc-fixes): every weighted kill banks toward a
         burnable book; booksFromKills is how many have already been cashed in */
      if (typeof L.bookKills !== "number") L.bookKills = 0;
      if (typeof L.booksFromKills !== "number") L.booksFromKills = 0;
      /* Patron Key Pages are realized from the first descent — Roland
         arrives carrying the Black Silence, whatever the save's age. The
         Red Mist's Page is the exception: it is sealed until her Reception
         is won (old saves that already realized it keep their copy). */
      for (const cid in LIBKEY_OF) {
        const id = "libkey:" + cid;
        if (cid === "gebura" && !L.rmReceptionWon && !(L.owned[id] > 0)) continue;
        if (!L.owned[id]) L.owned[id] = 1;
      }
      if (L.keyPage === "libkey:gebura" && !(L.owned["libkey:gebura"] > 0)) L.keyPage = null;
      /* corner-button state on the Key Page shelves: favorites + whether
         the equipped page's appearance projection is drawn in-run */
      if (!L.favs || typeof L.favs !== "object") L.favs = {};
      for (const id in L.favs) if (!pageById(id)) delete L.favs[id];
      L.projOff = !!L.projOff;
      return L;
    }

    function guestByKey(key) {
      for (const b of BESTIARY) if (b.key === key) return b;
      return null;
    }

    function parseId(id) {
      if (typeof id !== "string") return null;
      if (id.indexOf("libkey:") === 0) return { kind: "libkey", key: id.slice(7) };
      if (id.indexOf("c:") === 0) {
        const i = id.lastIndexOf(":");
        if (i <= 2) return null;
        return { kind: "c", key: id.slice(2, i), idx: parseInt(id.slice(i + 1), 10) };
      }
      if (id.indexOf("key:") === 0) return { kind: "key", key: id.slice(4) };
      if (id.indexOf("e:") === 0) return { kind: "e", key: id.slice(2) };
      return null;
    }

    function pageById(id) {
      const p = parseId(id);
      if (!p) return null;
      if (p.kind === "libkey") return libKeyPageFor(p.key);
      const entry = guestByKey(p.key);
      if (!entry) return null;
      if (p.kind === "key") return keyPageForGuest(entry);
      if (p.kind === "c") return combatForGuest(entry)[p.idx] || null;
      return egoForGuest(entry);
    }

    function rarityOfPage(id) {
      const p = parseId(id);
      if (!p) return "paperback";
      if (p.kind === "e" || p.kind === "libkey") return "objet";
      const entry = guestByKey(p.key);
      if (!entry) return "paperback";
      if (p.kind === "key") return rarityOf(entry);
      const cp = combatForGuest(entry)[p.idx];
      return (cp && cp.rarity) || "paperback";
    }

    /* every passive in the bestiary, indexed once (BESTIARY may grow by mods) */
    let passiveCache = { len: -1, list: [], byId: {} };
    function allPassives() {
      if (passiveCache.len === BESTIARY.length) return passiveCache;
      const list = [], byId = {};
      for (const b of BESTIARY) {
        if (b.tier !== "enemy" && b.tier !== "boss") continue;
        const pas = keyPageForGuest(b).passive;
        if (!pas || byId[pas.id]) continue;
        const copy = Object.assign({}, pas, { key: b.key });
        byId[copy.id] = copy;
        list.push(copy);
      }
      passiveCache = { len: BESTIARY.length, list: list, byId: byId };
      return passiveCache;
    }
    function passiveById(id) { return allPassives().byId[id] || null; }

    function bossesFelled() {
      let n = 0;
      for (const k in Meta.slain) if (k.indexOf("boss:") === 0 && Meta.slain[k]) n++;
      return n;
    }
    function attrBudget() { return 6 + 2 * Math.min(3, bossesFelled()); }

    /* ---------- Book pools ---------- */
    function poolFor(entry) {
      const pool = {};
      pool["key:" + entry.key] = RARITY[rarityOf(entry)].copies;
      for (const cp of combatForGuest(entry)) pool[cp.id] = RARITY[cp.rarity || "paperback"].copies;
      const ego = egoForGuest(entry);
      if (ego) pool[ego.id] = 1;
      return pool;
    }
    function poolLeft(pool) {
      let n = 0;
      for (const id in pool) n += pool[id];
      return n;
    }
    /* a Key Page stops dropping once its inventory limit is reached */
    function keyPageMaxed(L, id) {
      return id.indexOf("key:") === 0 &&
        (L.owned[id] || 0) >= RARITY[rarityOfPage(id)].copies;
    }
    function restockPool(L, key) {
      const entry = guestByKey(key);
      const pool = entry ? poolFor(entry) : {};
      for (const id in pool) if (keyPageMaxed(L, id)) pool[id] = 0;
      return pool;
    }
    function ensurePool(L, key) {
      let pool = L.pools[key];
      if (!pool || typeof pool !== "object") {
        pool = restockPool(L, key);
        /* v1 saves already realized one of each page — take those off the pool */
        for (const id in pool) pool[id] = Math.max(0, pool[id] - (L.owned[id] || 0));
        L.pools[key] = pool;
      }
      return pool;
    }

    function burnBook(key) {
      const L = lorState();
      const entry = guestByKey(key);
      if (!entry || !Meta.slain[key]) return null;
      let pool = ensurePool(L, key);
      if (poolLeft(pool) <= 0) pool = L.pools[key] = restockPool(L, key);
      const draws = [];
      /* the Red Mist's Book is famously thin; ours is the Unknown's */
      const n = key === "boss:8" ? 4 : BURN_DRAWS;
      for (let i = 0; i < n; i++) {
        const ids = [];
        for (const id in pool) {
          if (pool[id] <= 0) continue;
          if (keyPageMaxed(L, id)) { pool[id] = 0; continue; }
          ids.push(id);
        }
        if (!ids.length) break;
        let total = 0;
        for (const id of ids) total += pool[id];
        let roll = Math.random() * total, chosen = ids[0];
        for (const id of ids) { roll -= pool[id]; if (roll <= 0) { chosen = id; break; } }
        pool[chosen]--;
        L.owned[chosen] = (L.owned[chosen] || 0) + 1;
        draws.push(chosen);
      }
      L.burned[key] = (typeof L.burned[key] === "number" ? L.burned[key] : (L.burned[key] ? 1 : 0)) + 1;
      metaSave();
      try { if (typeof AudioFX !== "undefined" && AudioFX && AudioFX.equip) AudioFX.equip(); } catch (e) {}
      return draws;
    }

    /* ---------- slaughter books ----------
       Books earned from kill weight (misc-fixes) are not tied to any one guest.
       Burning one slaughters a page from the pooled drops of every realized
       guest — the Library's own slush fund of pages bought with blood. */
    function slaughterPool() {
      const pool = {};
      for (const b of BESTIARY) {
        if (b.tier !== "enemy" && b.tier !== "boss") continue;
        if (!Meta.slain[b.key]) continue;
        const p = poolFor(b);
        for (const id in p) {
          /* slaughter books pay out combat pages — Key Pages and E.G.O. stay
             tied to receptions and the ninth kill */
          if (id.indexOf("key:") === 0 || id.indexOf("e:") === 0) continue;
          pool[id] = (pool[id] || 0) + p[id];
        }
      }
      return pool;
    }
    function burnSlaughterBook() {
      const L = lorState();
      if ((L.booksFromKills || 0) <= 0) return null;
      const pool = slaughterPool();
      let total = 0;
      for (const id in pool) { if (keyPageMaxed(L, id)) pool[id] = 0; else total += pool[id]; }
      if (!total) return null;
      L.booksFromKills--;
      const draws = [];
      for (let i = 0; i < BURN_DRAWS && total > 0; i++) {
        const ids = [];
        for (const id in pool) if (pool[id] > 0) ids.push(id);
        if (!ids.length) break;
        total = 0;
        for (const id of ids) total += pool[id];
        let roll = Math.random() * total, chosen = ids[0];
        for (const id of ids) { roll -= pool[id]; if (roll <= 0) { chosen = id; break; } }
        pool[chosen]--;
        L.owned[chosen] = (L.owned[chosen] || 0) + 1;
        draws.push(chosen);
      }
      metaSave();
      try { if (typeof AudioFX !== "undefined" && AudioFX && AudioFX.equip) AudioFX.equip(); } catch (e) {}
      return draws;
    }

    /* ---------- deck ---------- */
    function deckCopies(L, id) {
      let n = 0;
      for (const x of L.deck) if (x === id) n++;
      return n;
    }
    function copyMaxFor(id) { return rarityOfPage(id) === "objet" ? 1 : DECK_COPY_MAX; }
    function legalInDeck(L, id) {
      const cp = pageById(id);
      if (!cp || cp.kind === "ego") return false;
      const kp = L.keyPage ? pageById(L.keyPage) : null;
      const kr = kp ? kp.range : "ranged";
      if (kr === "melee" && cp.range === "ranged") return false;
      if (kr === "rangedonly" && cp.range !== "ranged") return false;
      return true;
    }
    function addDeck(id) {
      const L = lorState();
      const n = deckCopies(L, id);
      if (L.deck.length >= DECK_MAX) return "the deck is full (9)";
      if ((L.owned[id] || 0) <= n) return "no spare copy";
      if (n >= copyMaxFor(id)) return "copy limit reached";
      if (!legalInDeck(L, id)) return "your Key Page's range bars that page";
      L.deck.push(id);
      metaSave(); recalcLocal();
      return null;
    }
    function removeDeck(id) {
      const L = lorState();
      const i = L.deck.lastIndexOf(id);
      if (i >= 0) L.deck.splice(i, 1);
      metaSave(); recalcLocal();
    }

    /* ---------- folding pages onto a warden ---------- */
    function describeMods(m) {
      const out = [];
      if (!m) return "no bonus";
      /* a delta that rounds to 0% is noise on the card — hide it */
      const pct = function (v) {
        if (typeof v !== "number" || !isFinite(v) || v === 1) return "";
        const d = Math.round((v - 1) * 100);
        return d === 0 ? "" : (d > 0 ? "+" : "") + d + "%";
      };
      if (pct(m.dmg)) out.push(pct(m.dmg) + " damage");
      if (pct(m.rateMul)) out.push(pct(m.rateMul) + " fire rate");
      if (m.hpBonus) out.push("+" + m.hpBonus + " vitality");
      if (pct(m.moveMul)) out.push(pct(m.moveMul) + " move");
      if (m.size) out.push("+" + m.size + " shot size");
      if (m.dashCdMul && Math.round((1 - m.dashCdMul) * 100))
        out.push(Math.round((1 - m.dashCdMul) * 100) + "% faster dash");
      if (m.dr && Math.round(m.dr * 100))
        out.push((m.dr > 0 ? "\u2212" : "+") + Math.abs(Math.round(m.dr * 100)) + "% damage taken");
      if (m.pierce) out.push("+" + m.pierce + " pierce");
      if (m.bounce) out.push("+" + m.bounce + " bounce");
      if (m.homing) out.push("+" + m.homing + " homing");
      if (m.count && m.count !== 1) out.push("+" + (m.count - 1) + " bullets / shot");
      if (m.twin) out.push("+" + m.twin + " parallel shot");
      if (m.mirror) out.push("+" + m.mirror + " rear shot");
      if (m.speed) out.push("+" + m.speed + " bullet speed");
      if (m.leech) out.push("+" + m.leech + " vitality / kill");
      if (m.venom) out.push("poison pools (" + m.venom + ")");
      if (m.ember) out.push("burn stacks (" + m.ember + ")");
      if (m.frost) out.push("chill stacks (" + m.frost + ")");
      if (m.storm) out.push("arc lightning (" + m.storm + ")");
      if (m.nova) out.push("corpse blast (" + m.nova + ")");
      if (m.splinter) out.push("death shards (" + m.splinter + ")");
      if (m.execute) out.push("reap under " + Math.round(m.execute * 100) + "%");
      if (m.midas) out.push("+" + Math.round(m.midas * 100) + "% souls");
      if (m.thorns) out.push("thorn burst (" + m.thorns + ")");
      if (m.regen) out.push("regen " + m.regen + "/s");
      if (m.crit) out.push(Math.round(m.crit * 100) + "% crit");
      if (m.shield) out.push("shield " + m.shield);
      if (m.slime) out.push("caustic trail (" + m.slime + ")");
      if (m.vortex) out.push("slain foes pull the crowd");
      if (m.fear) out.push("terrify " + Math.round(m.fear * 100) + "%" +
        (m.fearDur ? " for " + m.fearDur + "s" : ""));
      if (m.timeField) out.push("time-slow aura");
      if (m.bsGloves) out.push("gloves spawn an array of weapons");
      if (m.bsThird) out.push("every 3rd attack empowered");
      if (m.rmPage) out.push("retaliate — struck foes take a counter slash");
      if (m.knockMul) out.push("+" + Math.round((m.knockMul - 1) * 100) + "% knockback");
      return out.join(" · ") || "no bonus";
    }

    function applyBundle(p, mods) {
      const m = p && p.mods;
      if (!m || !mods) return;
      if (mods.dmg) m.dmg *= mods.dmg;
      if (mods.rateMul) m.rate *= mods.rateMul;
      if (mods.size) m.size += mods.size;
      if (mods.moveMul) m.moveMul *= mods.moveMul;
      if (mods.dashCdMul) m.dashCdMul *= mods.dashCdMul;
      if (mods.hpBonus) m.hpBonus = (m.hpBonus || 0) + mods.hpBonus;
      if (mods.dr) m.dr = clamp((m.dr || 0) + mods.dr, -0.2, 0.5);
      if (mods.pierce) m.pierce = (m.pierce || 0) + mods.pierce;
      if (mods.bounce) m.bounce = (m.bounce || 0) + mods.bounce;
      if (mods.homing) m.homing = (m.homing || 0) + mods.homing;
      if (mods.count) m.count = (m.count || 1) + mods.count;
      if (mods.twin) m.twin = Math.min(6, (m.twin || 0) + mods.twin);
      if (mods.mirror) m.mirror = (m.mirror || 0) + mods.mirror;
      if (mods.speed) m.speed = (m.speed || 540) + mods.speed;
      if (mods.spread) m.spread = (m.spread || 0) + mods.spread;
      if (mods.knock) m.knock = (m.knock || 0) + mods.knock;
      if (mods.leech) m.leech = Math.min(1, (m.leech || 0) + mods.leech);
      if (mods.venom) m.venom = (m.venom || 0) + mods.venom;
      if (mods.ember) m.ember = (m.ember || 0) + mods.ember;
      if (mods.frost) m.frost = (m.frost || 0) + mods.frost;
      if (mods.storm) m.storm = (m.storm || 0) + mods.storm;
      if (mods.nova) m.nova = (m.nova || 0) + mods.nova;
      if (mods.splinter) m.splinter = (m.splinter || 0) + mods.splinter;
      if (mods.slime) m.slime = (m.slime || 0) + mods.slime;
      if (mods.thorns) m.thorns = (m.thorns || 0) + mods.thorns;
      if (mods.regen) m.regen = (m.regen || 0) + mods.regen;
      if (mods.crit) m.crit = (m.crit || 0) + mods.crit;
      if (mods.shield) m.shield = (m.shield || 0) + mods.shield;
      if (mods.fear) m.fear = (m.fear || 0) + mods.fear;
      if (mods.fearDur) m.fearDur = Math.max(m.fearDur || 0, mods.fearDur);
      if (mods.vortex) m.vortex = (m.vortex || 0) + mods.vortex;
      if (mods.timeField) {
        m.timeField = Math.min(3, (m.timeField || 0) + mods.timeField);
        m.timeR = Math.max(m.timeR || 0, 110 + 42 * m.timeField);
        m.timeMul = Math.min(m.timeMul || 0.6, Math.max(0.35, 0.6 - 0.08 * m.timeField));
      }
      if (mods.midas) m.midas = (m.midas || 0) + mods.midas;
      if (mods.execute) m.execute = Math.max(m.execute || 0, mods.execute);
      if (mods.prey) m.prey = (m.prey || 1) * mods.prey;
      if (mods.knockMul) m.knock = (m.knock || 0) * mods.knockMul;
      /* Patron kit flags — the Black Silence's gloves answer only Roland,
         the Red Mist's Page only Gebura; read by their owners' own
         wrappers, never by the gun */
      if (mods.bsGloves && p.char === "roland") m.bsGloves = 1;
      if (mods.bsThird && p.char === "roland") m.bsThird = 1;
      if (mods.rmPage && (p.char === "gebura" || p.char === "redmist")) m.rmPage = 1;
    }

    function applyPages(p) {
      const L = lorState();
      const kp = L.keyPage ? pageById(L.keyPage) : null;
      /* Patron signature pages are exclusive to their Patron — the Black
         Silence's Page folds into Roland alone; the Red Mist's Page folds
         into Gebura, who the recalc wrapper has already turned into RED
         MIST, so it answers redmist too. On anyone else: inert paper */
      const patronOk = !kp || kp.kind !== "libkey" || kp.key === p.char ||
        (kp.key === "gebura" && p.char === "redmist");
      if (kp && patronOk) {
        applyBundle(p, kp.statsMods);
        if (kp.passive) applyBundle(p, kp.passive.mods);
      }
      for (const pid of L.attr) {
        const pas = passiveById(pid);
        if (pas) applyBundle(p, pas.mods);
      }
      for (const id of L.deck) {
        const cp = pageById(id);
        if (cp) applyBundle(p, cp.mods);
      }
      if (L.ego) {
        const ego = pageById(L.ego);
        if (ego) applyBundle(p, ego.mods);
      }
      const m = p.mods;
      if (m) {
        /* re-apply the engine's caps: pages are folded on AFTER recalc(),
           so nothing has clamped these yet */
        m.rate = clamp(m.rate, 0.8, 20);
        m.count = Math.min(m.count || 1, 40);
        m.twin = Math.min(m.twin || 0, 6);
        m.size = clamp(m.size || 4, 2, 26);
        m.speed = clamp(m.speed || 540, 120, 1600);
        m.shieldMax = Math.min(m.shield || 0, 3);
        m.shieldDmg = m.shieldMax > 0 ? 30 + 18 * (m.shieldMax - 1) : 0;
        m.shieldR = 130;
        m.leech = Math.min(m.leech || 0, 1);
      }
    }

    function recalcLocal() {
      try {
        const lp = (typeof localPlayer === "function") ? localPlayer() : null;
        if (lp && typeof recalc === "function") recalc(lp);
      } catch (e) {}
    }

    /* =========================================================
       LIBRARIANS — Roland, Patron of the Floor of General Works
       ---------------------------------------------------------
       The first Librarian. Base form is his Patron page: a black baton
       and the four generic cards (Light Attack, Light Defense, Charge
       and Cover, Focused Strikes). Equip THE BLACK SILENCE'S PAGE in
       the Library and the gloves answer — every other swing becomes a
       spectral shot, every third attack is empowered, and WHEELS
       INDUSTRY unlocks. The assistant uniform is a Vault warpaint
       (skin:assistant): worn by any warden, trimmed coat + ribbon on
       Roland himself.
       ========================================================= */
    const ROLAND_COLOR = "#cfd3da";
    const ROLAND_GLYPH = "\u16a8";
    try {
      if (typeof SKINS !== "undefined" && !SKINS.assistant) {
        SKINS.assistant = {
          name: "ASSISTANT UNIFORM", color: "#24242c", cost: 0,
          desc: "The Library assistant's dress uniform — black coat, white trim, ribbon at the throat. Roland wears it trimmed; everyone else just wears the dark." };
      }
      if (typeof Meta !== "undefined") {
        Meta.unlocked["char:roland"] = true;       /* the first Librarian is never locked */
        Meta.unlocked["skin:assistant"] = true;
      }
    } catch (e) {}

    ModAPI.registerPackage({
      characters: {
        roland: {
          name: "ROLAND", glyph: ROLAND_GLYPH, color: ROLAND_COLOR, cost: 0,
          desc: "Roland, Patron Librarian of the Floor of General Works — Angela's servant, formerly the Black Silence. 110 vitality and a black baton, no gun: every third swing lands a FOCUSED STRIKE. CHARGE AND COVER (Q) rushes a short line and guards you after. Equip THE BLACK SILENCE'S PAGE in the Library and his gloves spawn an array of weapons — baton swings alternate with spectral shots, every third attack bites harder, and WHEELS INDUSTRY (R) calls the whole workshop down. That's that, and this is this.",
          hp: 110, speed: 265, dashCd: 1.05, dashDur: 0.2,
          type: "melee",
          startRunes: 0, rerolls: 3, runeSlots: 4,
          weaponBase: { dmg: 20, rate: 2.3, size: 5, knock: 120 }
        }
      }
    });
    try { ModAPI.registerSaloonCharacter({
      id: "roland", char: "roland", skin: "assistant",
      x: 880, y: 760, aim: -Math.PI / 2,
      lines: [
        "That's that, and this is this.",
        "Let's go easy now. Best not to complicate things too much.",
        "I'll do my best, and you do your best. Each of us has duties to fulfill.",
        "My shoulders are aching... If only Miss Director noticed half my hard work~"
      ]
    }); } catch (e) {}
    try { metaSave(); } catch (e) {}

    const RO_SWING_T = 0.14;
    const RO_COVER_CD = 5, RO_WORKSHOP_CD = 7;
    const roNormAng = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
    const roClamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    function roMods(p) { return p.mods || (p.mods = buildWeaponModsFrom(p.runes || {}, p.char)); }
    function roIsBS(p) { return !!(p && p.mods && p.mods.bsGloves); }

    /* one baton/phantom hit — rune elements ride the blow like every melee */
    function roHit(p, e, mult, opts) {
      opts = opts || {};
      const m = roMods(p);
      const bs = !!m.bsGloves;
      let dmg = m.dmg * 1.7 * mult * (bs ? 1.15 : 1) * (1 + (m.meleeDmgMul || 0));
      if (typeof curseActive === "function" && curseActive(p, "jam")) dmg *= 0.75;
      const crit = m.crit && Math.random() < m.crit;
      if (crit) { dmg *= m.critMul; Game.shake = Math.max(Game.shake, 5);
        if (typeof AudioFX !== "undefined" && AudioFX && AudioFX.crit) AudioFX.crit(); }
      const src = { owner: p, x: e.x, y: e.y, knock: (opts.knock !== undefined ? opts.knock : m.knock || 100) * (bs ? 1.1 : 1), melee: true, critHit: crit };
      damageEnemy(e, dmg, src);
      if (e.dead) return true;
      if (m.ember) { e.burnT = Math.max(e.burnT || 0, 2 + m.ember); e.burnDps = Math.max(e.burnDps || 0, 2 + 2 * m.ember); e.burnBy = p; }
      if (m.frost) e.slowT = Math.max(e.slowT || 0, 1 + 0.7 * m.frost);
      if (m.storm && typeof chainStorm === "function") chainStorm(e, m.storm, new Set([e]), p);
      const venom = (typeof Net === "undefined" || Net.role !== "guest") ? (m.venom || 0) : 0;
      if (venom && puddles.length < 140) {
        puddles.push({ x: e.x, y: e.y, r: 18 + 8 * venom, t: 0, life: 2.2,
          team: "p", dmg: 3 + 2 * venom, color: "#7dff5e", tickMap: {}, owner: p });
      }
      if (opts.slow) e.slowT = Math.max(e.slowT || 0, opts.slow);
      return false;
    }
    function roConeHits(p, range, arc, mult, opts) {
      let hits = 0;
      for (const e of enemies) {
        if (!e || e.dead || e.ghost || e.spawnT > 0 || e.team === "p") continue;
        if (dist2(p.x, p.y, e.x, e.y) > (range + e.r) ** 2) continue;
        const da = Math.abs(roNormAng(angTo(p.x, p.y, e.x, e.y) - p.aim));
        if (da > arc / 2) continue;
        hits++;
        roHit(p, e, mult, opts);
      }
      return hits;
    }

    /* the baton — and, with the Black Silence page equipped, a phantom
       shot on every even count: the gloves answer the page you played */
    function roSwing(p) {
      const m = roMods(p);
      const bs = !!m.bsGloves;
      p.roCount = (p.roCount || 0) + 1;
      const third = p.roCount % 3 === 0;
      const mult = third ? (bs ? 1.5 : 1.3) : 1;
      p.roSwingDir = p.aim;
      p.roSwingT = RO_SWING_T;
      p.roEmpowered = third;
      let hits = 0;
      if (bs && p.roCount % 2 === 0) {
        p.roPhantomT = 0.18; p.roPhantomDir = p.aim; p.roSwingArc = 0.5;
        p.roRangeLast = 380;
        hits = roConeHits(p, 380, 0.5, 0.9 * mult, { knock: (m.knock || 100) * 0.7 });
        if (particles.length < 460) for (let k = 0; k < 5; k++) {
          const d = 30 + k * 70;
          particles.push({ x: p.x + Math.cos(p.aim) * d, y: p.y + Math.sin(p.aim) * d,
            vx: rnd(-40, 40), vy: rnd(-40, 40), t: 0, life: rnd(0.12, 0.25), r: rnd(1.5, 3),
            color: pick(["#cfd3da", "#f2f4f8", "#8a8f9a"]) });
        }
      } else {
        const range = 92 + (m.size || 5) * 2 + (m.meleeReach || 0);
        p.roSwingArc = 2.0; p.roRangeLast = range;
        hits = roConeHits(p, range, 2.0, mult, {});
      }
      if (hits > 0) p.roQuiet = 0;
      p.kickT = 0.07;
      Game.shake = Math.max(Game.shake, third ? 5 : 3);
      if (typeof AudioFX !== "undefined" && AudioFX && AudioFX.shoot) AudioFX.shoot();
      if (particles.length < 460) for (let k = 0; k < 4; k++) {
        const a = p.aim + rnd(-0.7, 0.7);
        particles.push({ x: p.x + Math.cos(p.aim) * 24, y: p.y + Math.sin(p.aim) * 24,
          vx: Math.cos(a) * rnd(110, 280), vy: Math.sin(a) * rnd(110, 280),
          t: 0, life: rnd(0.12, 0.26), r: rnd(1.5, 3), color: pick(["#e8e9ec", "#9aa0ad"]) });
      }
    }

    /* CHARGE AND COVER (Q) — Pierce 3~6, Block 2~6 on his Patron page:
       a short committed rush-line, then the guard for two seconds */
    function roCover(p) {
      p.roCoverCd = RO_COVER_CD;
      p.roGuardT = 2;
      p.roCoverFx = 0.3; p.roCoverDir = p.aim;
      p.iframes = Math.max(p.iframes || 0, 0.35);
      const a = p.aim, ca = Math.cos(a), sa = Math.sin(a);
      let hits = 0;
      for (const e of enemies) {
        if (!e || e.dead || e.ghost || e.spawnT > 0 || e.team === "p") continue;
        const dx = e.x - p.x, dy = e.y - p.y;
        const along = dx * ca + dy * sa;
        const perp = Math.abs(-dx * sa + dy * ca);
        if (along < -10 || along > 180 + e.r) continue;
        if (perp > 28 + e.r) continue;
        hits++;
        roHit(p, e, 1.6, { knock: 170, slow: 0.6 });
      }
      if (hits > 0) p.roQuiet = 0;
      Game.shake = Math.max(Game.shake, 4);
      if (typeof floatText === "function") floatText(p.x, p.y - 42, "CHARGE AND COVER", "#e8e9ec", 13);
      if (typeof AudioFX !== "undefined" && AudioFX && AudioFX.waveUp) AudioFX.waveUp();
    }

    /* WHEELS INDUSTRY (R, Black Silence only) — the gloves haul the whole
       workshop out at once: a radial ringing of spectral weapons */
    function roWorkshop(p) {
      if (!roIsBS(p)) return false;
      p.roWorkshopCd = RO_WORKSHOP_CD;
      p.roWorkshopFx = 0.4;
      const R = 200;
      let hits = 0;
      for (const e of enemies) {
        if (!e || e.dead || e.ghost || e.spawnT > 0 || e.team === "p") continue;
        if (dist2(p.x, p.y, e.x, e.y) > (R + e.r) ** 2) continue;
        hits++;
        roHit(p, e, 2.0, { knock: 230 });
      }
      if (hits > 0) p.roQuiet = 0;
      Game.shake = Math.max(Game.shake, 7);
      if (typeof floatText === "function" && hits > 0) floatText(p.x, p.y - 46, "WHEELS INDUSTRY", "#cfd3da", 14);
      if (typeof AudioFX !== "undefined" && AudioFX) {
        if (AudioFX.crit) AudioFX.crit(); else if (AudioFX.nova) AudioFX.nova();
      }
      if (particles.length < 460) for (let k = 0; k < 16; k++) {
        const a = k / 16 * TAU + Game.time;
        particles.push({ x: p.x + Math.cos(a) * R * 0.7, y: p.y + Math.sin(a) * R * 0.7,
          vx: Math.cos(a) * rnd(120, 280), vy: Math.sin(a) * rnd(120, 280),
          t: 0, life: rnd(0.18, 0.4), r: rnd(1.5, 3.5), color: pick(["#cfd3da", "#f2f4f8", "#5a5e68"]) });
      }
      return true;
    }

    if (typeof window.fireWeapon === "function") {
      const origRoFire = window.fireWeapon;
      window.fireWeapon = function (p, inp, dt) {
        if (!p || p.char !== "roland") return origRoFire.apply(this, arguments);
        const m = roMods(p);
        p.fireT -= dt;
        let firing = false;
        if (inp.touchMode) {
          if (inp.aimMode === "auto") { if (p.autoFire) firing = true; }
          else if (inp.aiming) { p.aim = Math.atan2(inp.aimY, inp.aimX); firing = true; }
        } else if (inp.deskMode === "auto") { if (p.autoFire) firing = true; }
        else if (inp.deskMode === "cursor") { firing = true; }
        else if (inp.mouseDown) { firing = true; }
        if (Game.inSaloon) {
          if (inp.mouseDown || (inp.touchMode && inp.aiming)) { if (typeof saloonHolster === "function") saloonHolster(p); }
          return;
        }
        if (!firing || p.fireT > 0) return;
        const jamMul = (typeof curseActive === "function" && curseActive(p, "jam")) ? 0.5 : 1;
        p.fireT = 1 / ((m.rate || 2.3) * jamMul);
        roSwing(p);
      };
    }
    if (typeof window.hurtPlayer === "function") {
      const origRoHurt = window.hurtPlayer;
      window.hurtPlayer = function (p, dmg, src) {
        if (p && p.char === "roland" && p.hp > 0 && (p.roGuardT || 0) > 0)
          dmg = Math.max(1, Math.round(dmg * 0.55));   /* Charge and Cover's guard */
        return origRoHurt.call(this, p, dmg, src);
      };
    }
    if (typeof window.updatePlayer === "function") {
      const origRoUpdate = window.updatePlayer;
      window.updatePlayer = function (p, inp, dt) {
        const r = origRoUpdate.apply(this, arguments);
        if (p && p.char === "roland") {
          if (p.roCoverCd > 0) p.roCoverCd = Math.max(0, p.roCoverCd - dt);
          if (p.roWorkshopCd > 0) p.roWorkshopCd = Math.max(0, p.roWorkshopCd - dt);
          if (p.roGuardT > 0) p.roGuardT = Math.max(0, p.roGuardT - dt);
          if (p.roSwingT > 0) p.roSwingT = Math.max(0, p.roSwingT - dt);
          if (p.roPhantomT > 0) p.roPhantomT = Math.max(0, p.roPhantomT - dt);
          if (p.roCoverFx > 0) p.roCoverFx = Math.max(0, p.roCoverFx - dt);
          if (p.roWorkshopFx > 0) p.roWorkshopFx = Math.max(0, p.roWorkshopFx - dt);
          if (!p.downed && p.hp > 0) {
            if (inp && inp.coverTap && (p.roCoverCd || 0) <= 0) roCover(p);
            if (inp && inp.workshopTap && (p.roWorkshopCd || 0) <= 0) roWorkshop(p);
          }
        }
        if (p === localPlayer()) updateRolandCue(p);
        return r;
      };
    }

/* ---------- DRAWN — Roland: suit, baton, the Black Silence gloves ---------- */
    function drawRolandWarden(P) {
      const isLocal = P === localPlayer();
      const m = P.mods || {};
      const bs = roIsBS(P);
      const aim = P.aim || 0;
      const blink = P.iframes > 0 && Math.floor(Game.time * 14) % 2 === 0;
      const assistant = P.skin === "assistant";

      if (!blink && P.veilT > 0) {
        cx.globalAlpha = 0.3; cx.strokeStyle = "#cfd3da"; cx.lineWidth = 2;
        cx.setLineDash([3, 7]);
        cx.beginPath(); cx.arc(P.x, P.y, P.r + 3 + Math.sin(Game.time * 22) * 2, 0, TAU); cx.stroke();
        cx.setLineDash([]); cx.globalAlpha = 1;
      }
      if (!blink && P.veilT <= 0) {
        const px = P.x, py = P.y, now = Game.time;

        /* swing arc */
        if (P.roSwingT > 0) {
          const prog = 1 - P.roSwingT / RO_SWING_T;
          const dir = P.roSwingDir || aim;
          const R = Math.min(P.roRangeLast || 100, 125);
          const arc = P.roSwingArc || 2.0;
          cx.save(); cx.translate(px, py);
          cx.globalAlpha = (1 - prog) * 0.55;
          cx.strokeStyle = P.roEmpowered ? "#e8c87a" : "#cfd3da";
          cx.lineWidth = 7 * (1 - prog) + 2; cx.lineCap = "round";
          cx.shadowColor = P.roEmpowered ? "#d8b269" : "#8a8f9a"; cx.shadowBlur = 12;
          cx.beginPath(); cx.arc(0, 0, R * 0.9, dir - arc / 2, dir + arc / 2); cx.stroke();
          cx.restore(); cx.globalAlpha = 1; cx.shadowBlur = 0; cx.lineCap = "butt";
        }
        /* phantom shot tracer */
        if (P.roPhantomT > 0) {
          const t = P.roPhantomT / 0.18, dir = P.roPhantomDir || aim;
          cx.save(); cx.translate(px, py); cx.rotate(dir);
          cx.globalAlpha = t * 0.8; cx.strokeStyle = "#f2f4f8"; cx.lineWidth = 3;
          cx.shadowColor = "#cfd3da"; cx.shadowBlur = 10; cx.lineCap = "round";
          cx.beginPath(); cx.moveTo(18, 0); cx.lineTo(380, 0); cx.stroke();
          cx.restore(); cx.globalAlpha = 1; cx.shadowBlur = 0; cx.lineCap = "butt";
        }
        /* Charge and Cover rush-line */
        if (P.roCoverFx > 0) {
          const t = 1 - P.roCoverFx / 0.3, dir = P.roCoverDir || aim;
          cx.save(); cx.translate(px, py); cx.rotate(dir);
          cx.globalAlpha = (1 - t) * 0.7; cx.fillStyle = "#e8e9ec";
          cx.shadowColor = "#cfd3da"; cx.shadowBlur = 12;
          cx.beginPath(); cx.moveTo(10, -14); cx.lineTo(180, -2); cx.lineTo(180, 2); cx.lineTo(10, 14); cx.closePath(); cx.fill();
          cx.restore(); cx.globalAlpha = 1; cx.shadowBlur = 0;
        }
        /* Wheels Industry ring */
        if (P.roWorkshopFx > 0) {
          const t = 1 - P.roWorkshopFx / 0.4;
          cx.save(); cx.translate(px, py);
          cx.globalAlpha = (1 - t) * 0.75; cx.strokeStyle = "#cfd3da"; cx.lineWidth = 6 * (1 - t) + 1;
          cx.shadowColor = "#9aa0ad"; cx.shadowBlur = 14;
          cx.beginPath(); cx.arc(0, 0, 200 * (0.35 + t * 0.65), 0, TAU); cx.stroke();
          cx.restore(); cx.globalAlpha = 1; cx.shadowBlur = 0;
        }

        /* the Black Silence array — spectral weapons circling the gloves */
        if (bs) {
          cx.save(); cx.translate(px, py);
          for (let i = 0; i < 3; i++) {
            const a = now * 1.7 + i * TAU / 3;
            const ox = Math.cos(a) * (P.r + 14), oy = Math.sin(a) * (P.r + 14);
            cx.save(); cx.translate(ox, oy); cx.rotate(a + Math.PI / 2);
            cx.globalAlpha = 0.85; cx.strokeStyle = "#cfd3da"; cx.lineWidth = 2.2; cx.lineCap = "round";
            cx.fillStyle = "#d6dae2";
            if (i === 0) { /* baton */ cx.beginPath(); cx.moveTo(0, -7); cx.lineTo(0, 7); cx.stroke(); }
            else if (i === 1) { /* pistol */ cx.beginPath(); cx.moveTo(-6, 0); cx.lineTo(6, 0); cx.moveTo(5, 0); cx.lineTo(7, 5); cx.stroke(); }
            else { /* blade */ cx.beginPath(); cx.moveTo(0, 7); cx.lineTo(-2.4, -3); cx.lineTo(0, -8); cx.lineTo(2.4, -3); cx.closePath(); cx.fill(); }
            cx.restore();
          }
          cx.restore(); cx.globalAlpha = 1; cx.lineCap = "butt";
        }

        /* body — the suit (a silvery rim-glow keeps black-on-black readable,
           the same halo every other warden's silhouette carries) */
        cx.save(); cx.translate(px, py);
        cx.shadowColor = "#aeb4c0"; cx.shadowBlur = 13;
        /* torso: black suit coat */
        cx.fillStyle = "#141419";
        cx.beginPath();
        cx.moveTo(-8.5, -2); cx.lineTo(8.5, -2); cx.lineTo(9.5, 13); cx.lineTo(-9.5, 13);
        cx.closePath(); cx.fill();
        cx.shadowBlur = 0;
        cx.strokeStyle = "#4a4f5c"; cx.lineWidth = 1.2;
        cx.beginPath();
        cx.moveTo(-8.5, -2); cx.lineTo(8.5, -2); cx.lineTo(9.5, 13); cx.lineTo(-9.5, 13);
        cx.closePath(); cx.stroke();
        /* lapels */
        cx.fillStyle = "#2e3038";
        cx.beginPath(); cx.moveTo(-8.5, -2); cx.lineTo(-1.5, -2); cx.lineTo(-4.5, 6); cx.closePath(); cx.fill();
        cx.beginPath(); cx.moveTo(8.5, -2); cx.lineTo(1.5, -2); cx.lineTo(4.5, 6); cx.closePath(); cx.fill();
        /* shirt + tie (assistant uniform swaps the tie for the ribbon) */
        cx.fillStyle = "#eceae4";
        cx.beginPath(); cx.moveTo(-2.6, -2); cx.lineTo(2.6, -2); cx.lineTo(0, 5); cx.closePath(); cx.fill();
        if (assistant) {
          cx.fillStyle = "#e8e9ec";
          cx.beginPath(); cx.moveTo(-0.8, 0.5); cx.lineTo(-4.2, -1.4); cx.lineTo(-4.2, 2.4); cx.closePath(); cx.fill();
          cx.beginPath(); cx.moveTo(0.8, 0.5); cx.lineTo(4.2, -1.4); cx.lineTo(4.2, 2.4); cx.closePath(); cx.fill();
          cx.fillRect(-1, -0.4, 2, 1.8);
        } else {
          cx.fillStyle = "#101014";
          cx.beginPath(); cx.moveTo(-0.9, -1.6); cx.lineTo(0.9, -1.6); cx.lineTo(0.6, 4.6); cx.lineTo(0, 5.6); cx.lineTo(-0.6, 4.6); cx.closePath(); cx.fill();
        }
        cx.fillStyle = "#3a3a44"; cx.beginPath(); cx.arc(0, 8.5, 1, 0, TAU); cx.fill();
        if (assistant) {
          cx.strokeStyle = "#e8e9ec"; cx.lineWidth = 1.2;
          cx.beginPath(); cx.moveTo(-9.5, 13); cx.lineTo(-8.5, -2); cx.moveTo(9.5, 13); cx.lineTo(8.5, -2); cx.stroke();
          cx.fillStyle = "#e8e9ec"; cx.fillRect(-9.5, 11.4, 19, 1.6);
        }

/* the baton, aimed — hilt & guard at the hand like the chibi sprite, sweeping on attack */
        cx.save();
        const swingProg = (P.roSwingT > 0) ? (1 - P.roSwingT / RO_SWING_T) : 0;
        const swingOffset = (P.roSwingT > 0) ? Math.sin(swingProg * Math.PI) * 0.65 - 0.25 : 0;
        cx.translate(2, 6);
        cx.rotate(aim + swingOffset);
        const batonLen = 34 + (P.roSwingT > 0 ? Math.sin(swingProg * Math.PI) * 6 : 0);
        /* dark shaft */
        cx.fillStyle = "#18181e";
        cx.beginPath();
        cx.moveTo(4, -2); cx.lineTo(batonLen, -1.3); cx.lineTo(batonLen, 1.3); cx.lineTo(4, 2);
        cx.closePath(); cx.fill();
        cx.strokeStyle = "#484d59"; cx.lineWidth = 0.8; cx.stroke();
        /* collared hilt / grip band */
        cx.fillStyle = "#2c2f38";
        cx.fillRect(2.5, -3.2, 5.5, 6.4);
        cx.strokeStyle = "#8a8f9a"; cx.lineWidth = 0.8;
        cx.strokeRect(2.5, -3.2, 5.5, 6.4);
        /* tip cap */
        cx.fillStyle = bs ? "#d6dae2" : "#8a8f9a";
        cx.fillRect(batonLen - 4, -1.4, 3, 2.8);
        cx.restore();

        /* head — pale, tired, half-lidded eyes; featureless black mask when Black Silence is active */
        cx.fillStyle = "#e9e2d6";
        cx.beginPath(); cx.arc(0, -7.5, 5.5, 0, TAU); cx.fill();
        cx.fillStyle = "#17171c";
        cx.beginPath();
        cx.moveTo(-6.2, -8.5);
        cx.quadraticCurveTo(-4.5, -14.2, 0, -14.2);
        cx.quadraticCurveTo(4.5, -14.2, 6.2, -8.5);
        cx.lineTo(4.4, -10.6); cx.lineTo(2, -9.2); cx.lineTo(0.4, -11);
        cx.lineTo(-1.6, -9.2); cx.lineTo(-4.4, -10.6);
        cx.closePath(); cx.fill();
        if (bs) {
          cx.fillStyle = "#0b0b0e";
          cx.beginPath();
          cx.ellipse(0, -7.2, 5.0, 4.4, 0, 0, TAU);
          cx.fill();
          cx.strokeStyle = "#3a3e48"; cx.lineWidth = 0.9; cx.stroke();
        } else {
          cx.strokeStyle = "#2a2a30"; cx.lineWidth = 1.1; cx.lineCap = "round";
          cx.beginPath(); cx.moveTo(-3.6, -6.6); cx.lineTo(-1.2, -6.4); cx.moveTo(1.2, -6.4); cx.lineTo(3.6, -6.6); cx.stroke();
          cx.lineCap = "butt";
          cx.fillStyle = "#1a1a1e";
          cx.beginPath(); cx.arc(-2.1, -6.2, 0.8, 0, TAU); cx.arc(2.1, -6.2, 0.8, 0, TAU); cx.fill();
          cx.strokeStyle = "#8a7f72"; cx.lineWidth = 0.9;
          cx.beginPath(); cx.moveTo(-0.9, -3.8); cx.lineTo(1.1, -3.8); cx.stroke();
        }
        /* Charge and Cover guard shimmer */
        if ((P.roGuardT || 0) > 0) {
          cx.globalAlpha = 0.35 + 0.15 * Math.sin(now * 9);
          cx.strokeStyle = "#e8e9ec"; cx.lineWidth = 1.6;
          cx.beginPath(); cx.arc(0, 0, P.r + 6, 0, TAU); cx.stroke();
          cx.globalAlpha = 1;
        }
        cx.restore();
        cx.shadowBlur = 0;

        /* dash cooldown arc (local only) */
        if (isLocal && P.dashT <= 0) {
          const rr = P.r + 9;
          const cdFrac = P.dashCdBase > 0 ? clamp(P.dashCd / P.dashCdBase, 0, 1) : 0;
          if (cdFrac > 0) {
            cx.globalAlpha = 0.25; cx.strokeStyle = "#cfd3da"; cx.lineWidth = 3;
            cx.beginPath(); cx.arc(px, py, rr, 0, TAU); cx.stroke();
            cx.globalAlpha = 0.95; cx.lineWidth = 3; cx.lineCap = "round";
            cx.beginPath(); cx.arc(px, py, rr, -Math.PI / 2, -Math.PI / 2 + (1 - cdFrac) * TAU); cx.stroke();
            cx.lineCap = "butt"; cx.globalAlpha = 1;
          }
        }
      }

      if (P.shield > 0) {
        const rr = P.r + 15, pulse = 0.55 + 0.25 * Math.sin(Game.time * 5);
        cx.save();
        cx.shadowColor = "#cfd3da"; cx.shadowBlur = 14;
        cx.globalAlpha = pulse; cx.strokeStyle = "#cfd3da"; cx.lineWidth = 2.5;
        cx.beginPath(); cx.arc(P.x, P.y, rr, 0, TAU); cx.stroke();
        cx.globalAlpha = pulse * 0.18; cx.fillStyle = "#cfd3da";
        cx.beginPath(); cx.arc(P.x, P.y, rr, 0, TAU); cx.fill();
        cx.shadowBlur = 8; cx.globalAlpha = 1; cx.fillStyle = "#f2f4f8";
        for (let i = 0; i < P.shield; i++) {
          const a = -Math.PI / 2 + i / Math.max(P.shieldMax, 1) * TAU + Game.time * 0.9;
          cx.beginPath(); cx.arc(P.x + Math.cos(a) * rr, P.y + Math.sin(a) * rr, 3.2, 0, TAU); cx.fill();
        }
        cx.restore();
      }
      if (m.timeField) {
        const R = m.timeR;
        cx.save(); cx.translate(P.x, P.y);
        cx.globalAlpha = 0.08; cx.fillStyle = "#6be0d4";
        cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.fill();
        cx.globalAlpha = 0.35 + 0.15 * Math.sin(Game.time * 2);
        cx.strokeStyle = "#6be0d4"; cx.lineWidth = 1.5; cx.setLineDash([3, 9]);
        cx.rotate(Game.time * 0.3);
        cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
        cx.setLineDash([]); cx.restore(); cx.globalAlpha = 1;
      }
      if (m.prickle) {
        const R = m.prickleR, spikes = 22 + Math.round(m.prickle * 6);
        cx.save(); cx.translate(P.x, P.y); cx.rotate(Game.time * 0.6);
        cx.strokeStyle = "#d6e85a"; cx.globalAlpha = 0.5 + 0.2 * Math.sin(Game.time * 5);
        cx.lineWidth = 1.5; cx.shadowColor = "#d6e85a"; cx.shadowBlur = 6;
        cx.beginPath();
        for (let k = 0; k < spikes; k++) {
          const a = k / spikes * TAU;
          cx.moveTo(Math.cos(a) * (R - 7), Math.sin(a) * (R - 7));
          cx.lineTo(Math.cos(a) * (R + 4), Math.sin(a) * (R + 4));
        }
        cx.stroke();
        cx.globalAlpha = 0.16;
        cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
        cx.restore(); cx.shadowBlur = 0; cx.globalAlpha = 1;
      }
    }

    if (typeof window.drawWarden === "function") {
      const origRoDraw = window.drawWarden;
      window.drawWarden = function (P) {
        if (!P || P.char !== "roland" || P.gone || P.downed)
          return origRoDraw.apply(this, arguments);
        drawRolandWarden(P);
      };
    }

/* ---------- cutscene silhouette (also feeds the Library portraits) ---------- */
    if (typeof window.cutDrawChar === "function") {
      const origRoCut = window.cutDrawChar;
      window.cutDrawChar = function (x, y, rot, sx, sy, col, alpha, flame, charType) {
        if (charType !== "roland") return origRoCut.apply(this, arguments);
        const bsEquipped = !!(Meta && Meta.lor && Meta.lor.keyPage === "libkey:roland");
        cx.save();
        cx.translate(x, y); cx.rotate(rot); cx.scale(sx, sy);
        cx.globalAlpha = alpha;
        if (flame > 0) {
          const f = 14 + Math.random() * 12 * flame;
          cx.fillStyle = "#ffd23d"; cx.shadowColor = "#ff5e2e"; cx.shadowBlur = 14;
          cx.beginPath(); cx.moveTo(-11, -4); cx.lineTo(-11 - f, 0); cx.lineTo(-11, 4); cx.closePath(); cx.fill();
          cx.shadowBlur = 0;
        }
        /* trousers */
        cx.fillStyle = "#0e0e12"; cx.strokeStyle = "#3b3f4a"; cx.lineWidth = 1;
        cx.beginPath(); cx.moveTo(-6.2, 10); cx.lineTo(-1.2, 10); cx.lineTo(-1.8, 21); cx.lineTo(-6.8, 21); cx.closePath(); cx.fill(); cx.stroke();
        cx.beginPath(); cx.moveTo(1.2, 10); cx.lineTo(6.2, 10); cx.lineTo(6.8, 21); cx.lineTo(1.8, 21); cx.closePath(); cx.fill(); cx.stroke();
        /* suit coat */
        cx.fillStyle = "#141419"; cx.strokeStyle = "#484d59"; cx.lineWidth = 1.1;
        cx.beginPath(); cx.moveTo(-8, -3); cx.lineTo(8, -3); cx.lineTo(8.6, 11.5); cx.lineTo(-8.6, 11.5); cx.closePath(); cx.fill(); cx.stroke();
        /* shirt + tie */
        cx.fillStyle = "#eceae4";
        cx.beginPath(); cx.moveTo(-3.1, -3); cx.lineTo(3.1, -3); cx.lineTo(0, 5.5); cx.closePath(); cx.fill();
        cx.fillStyle = "#101014";
        cx.beginPath(); cx.moveTo(-1, -2.5); cx.lineTo(1, -2.5); cx.lineTo(0.7, 4.4); cx.lineTo(0, 5.4); cx.lineTo(-0.7, 4.4); cx.closePath(); cx.fill();
        /* neck & head */
        cx.fillStyle = "#dfd7ca"; cx.fillRect(-2.1, -4.6, 4.2, 2.2);
        cx.fillStyle = "#e9e2d6"; cx.beginPath(); cx.arc(0, -9, 5.2, 0, TAU); cx.fill();
        if (bsEquipped) {
          cx.fillStyle = "#08080b";
          cx.beginPath(); cx.ellipse(0, -8.6, 4.9, 5.4, 0, 0, TAU); cx.fill();
          cx.strokeStyle = "#3a3e48"; cx.lineWidth = 0.9; cx.stroke();
        } else {
          cx.fillStyle = "#1a1a1e";
          cx.beginPath(); cx.arc(-2.1, -7.8, 0.8, 0, TAU); cx.arc(2.1, -7.8, 0.8, 0, TAU); cx.fill();
        }
        /* hair */
        cx.fillStyle = "#15151a";
        cx.beginPath();
        cx.moveTo(-5.8, -9.2);
        cx.quadraticCurveTo(-5.6, -15.2, 0, -15.4);
        cx.quadraticCurveTo(5.6, -15.2, 5.8, -9.2);
        cx.lineTo(4.7, -10.8); cx.lineTo(3.2, -9.4); cx.lineTo(1.4, -11.5);
        cx.lineTo(-0.4, -9.2); cx.lineTo(-2.2, -11.2); cx.lineTo(-4.3, -9.5);
        cx.closePath(); cx.fill();
        /* gloved hand + compact baton/blade */
        cx.save(); cx.rotate(-0.35);
        cx.fillStyle = "#eceae4"; cx.fillRect(5, -2.1, 2.2, 4.2);
        cx.fillStyle = "#111116"; cx.beginPath(); cx.arc(8.2, 0, 2.3, 0, TAU); cx.fill();
        cx.fillStyle = "#18181e";
        cx.beginPath(); cx.moveTo(9.5, -1.7); cx.lineTo(24, -1.3); cx.lineTo(24, 1.3); cx.lineTo(9.5, 1.7); cx.closePath(); cx.fill();
        cx.fillStyle = "#8a8f9a"; cx.fillRect(20, -1.4, 2.2, 2.8);
        cx.restore();
        cx.restore(); cx.globalAlpha = 1;
      };
    }
    
    /* ---------- HUD + two ability binds: COVER (Q), WORKSHOP (R) ---------- */
    function injectRolandStyles() {
      if (document.getElementById("roland-style")) return;
      const st = document.createElement("style");
      st.id = "roland-style";
      st.textContent =
        "#rolandCue{display:none;margin-top:6px;font-size:calc(10px * var(--text-scale, 1));letter-spacing:.14em;" +
        "color:#cfd3da;font-variant-numeric:tabular-nums;text-shadow:0 0 8px rgba(207,211,218,.45)}" +
        "#rolandCue.on{display:block}" +
        "#rolandCue.bs{color:#f2f4f8;text-shadow:0 0 10px rgba(207,211,218,.7)}";
      (document.head || document.documentElement).appendChild(st);
    }
    function injectRolandDom() {
      if (!document.getElementById("rolandCue")) {
        const cue = document.createElement("div");
        cue.id = "rolandCue";
        const hpWrap = document.querySelector("#hud .hp-wrap");
        if (hpWrap) hpWrap.appendChild(cue); else document.body.appendChild(cue);
      }
      const bar = document.querySelector(".tbtns");
      const mk = (id, text, tap) => {
        if (document.getElementById(id)) return;
        const b = document.createElement("button");
        b.className = "tbtn"; b.id = id; b.textContent = text;
        b.style.cssText = "display:none;border-color:#cfd3da;color:#e8e9ec";
        b.addEventListener("click", () => { if (Game.state === "play") Input[tap] = true; });
        if (bar) bar.appendChild(b); else document.body.appendChild(b);
      };
      mk("btnCover", "COVER", "coverTap");
      mk("btnWorkshop", "WORKS", "workshopTap");
    }
    let lastRolandCue = null;
    function updateRolandCue(p) {
      const el = document.getElementById("rolandCue");
      const isR = !!(p && p.char === "roland");
      const bc = document.getElementById("btnCover"), bw = document.getElementById("btnWorkshop");
      if (bc) bc.style.display = (isR || (p && p.char === "gebura")) ? "flex" : "none";
      if (bw) {
        bw.style.display = isR ? "flex" : "none";
        bw.style.opacity = (isR && !roIsBS(p)) ? "0.45" : "";   // WORKSHOP is Black-Silence-locked
      }
      if (!el) return;
      if (!isR) {
        if (lastRolandCue !== "") { lastRolandCue = ""; el.textContent = ""; el.className = ""; }
        return;
      }
      const bs = roIsBS(p);
      const form = bs ? "BLACK SILENCE" : "PATRON";
      const c = (p.roCoverCd || 0) > 0 ? Math.ceil(p.roCoverCd) + "s" : "READY";
      const w = !bs ? "LOCKED"
        : ((p.roWorkshopCd || 0) > 0 ? Math.ceil(p.roWorkshopCd) + "s" : "READY");
      const kb = !Input.touchMode && typeof bindLabel === "function";
      const ck = kb && bindLabel("cover"), wk = kb && bindLabel("workshop");
      const txt = form + " \u00b7 " + (ck ? "C[" + ck + "]" : "C") + " " + c +
        " \u00b7 " + (wk ? "W[" + wk + "]" : "W") + " " + w;
      const cls = "on" + (bs ? " bs" : "");
      if (lastRolandCue !== txt + cls) {
        lastRolandCue = txt + cls;
        el.textContent = txt;
        el.className = cls;
      }
    }
    function extendRolandInput() {
      Input.coverTap = Input.coverTap || false;
      Input.workshopTap = Input.workshopTap || false;
      try {
        if (typeof KEY_ACTIONS !== "undefined" && !KEY_ACTIONS.includes("cover")) KEY_ACTIONS.push("cover", "workshop");
        if (typeof KEY_DEFAULTS !== "undefined") {
          if (!KEY_DEFAULTS.cover) KEY_DEFAULTS.cover = ["KeyQ", null];
          if (!KEY_DEFAULTS.workshop) KEY_DEFAULTS.workshop = ["KeyR", null];
        }
        if (typeof PAD_ACTIONS !== "undefined" && !PAD_ACTIONS.includes("cover")) PAD_ACTIONS.push("cover", "workshop");
        if (typeof PAD_DEFAULTS !== "undefined") {
          if (PAD_DEFAULTS.cover === undefined) PAD_DEFAULTS.cover = 2;    // X
          if (PAD_DEFAULTS.workshop === undefined) PAD_DEFAULTS.workshop = 3; // Y
        }
      } catch (e) {}
      window.addEventListener("keydown", e => {
        if (Game.state !== "play" || e.repeat) return;
        if (typeof keyBound !== "function") return;
        if (keyBound("cover", e.code)) Input.coverTap = true;
        if (keyBound("workshop", e.code)) Input.workshopTap = true;
      });
    }
    if (typeof window.localInputFrame === "function") {
      const origRoLIF = window.localInputFrame;
      window.localInputFrame = function () {
        const c = !!Input.coverTap, w = !!Input.workshopTap;
        const f = origRoLIF.apply(this, arguments);
        f.coverTap = c; f.workshopTap = w;
        Input.coverTap = false; Input.workshopTap = false;
        return f;
      };
    }
    injectRolandStyles();
    injectRolandDom();
    extendRolandInput();

    /* =========================================================
       GEBURA — Patron Librarian of the Floor of Language
       ---------------------------------------------------------
       The second Librarian, in her Patron form (wiki.gg: HP 30 ·
       Stagger 15 · Speed 1~4 · Slash Normal / Pierce Weak / Blunt
       Fatal — player damage-type resist has no RUNEGUN equivalent
       and is dropped, as with every other warden here). Her weapon
       is the blunt, saw-edged baton-sword the Patron page carries,
       not a gun: every third swing lands a FOCUSED STRIKE, and
       CHARGE AND COVER (Q) is on her bookshelf too — same card,
       same bind as Roland's. The patron passive "The Red Mist"
       is a "???" on the wiki; here she wears it as the focused
       strikes staggering (slow) under heavier blunt knockback.
       Her Kali form — 105 vitality, Mimicry, Great Split, the
       manifested E.G.O. — is the separate RED MIST warden.
       ========================================================= */
    const GEBURA_COLOR = "#b03030";
    const GEBURA_GLYPH = "\u16b7";
    try {
      if (typeof Meta !== "undefined") {
        Meta.unlocked["char:gebura"] = true;       /* the Librarians are never locked */
      }
    } catch (e) {}

    ModAPI.registerPackage({
      characters: {
        gebura: {
          name: "GEBURA", glyph: GEBURA_GLYPH, color: GEBURA_COLOR, cost: 0,
          desc: "Gebura, Patron Librarian of the Floor of Language — Kali, once the Red Mist, now 'a hollow shell' with a cigarette and a blunt saw-edged baton, no gun. Every third swing lands a FOCUSED STRIKE (THE RED MIST: heavier knock, a staggering slow). CHARGE AND COVER (Q) rushes a short line and guards you after. Feeling the opponent's rhythm and keeping up with it — that's the whole fight.",
          hp: 115, speed: 260, dashCd: 1.1, dashDur: 0.2,
          type: "melee",
          startRunes: 0, rerolls: 3, runeSlots: 4,
          weaponBase: { dmg: 24, rate: 2.0, size: 6, knock: 170 }
        }
      }
    });
    try { ModAPI.registerSaloonCharacter({
      id: "gebura", char: "gebura",
      x: 1030, y: 860, aim: -Math.PI / 2,
      lines: [
        "Everyone ready? Let's beat those guys to submission.",
        "I don't have nearly as much strength as before… I still can't get used to it.",
        "The most important thing is feeling the opponent's rhythm — and keeping up with it.",
        "Now that the fight is over… guess I'll cop a nap. Meditating with my eyes closed."
      ]
    }); } catch (e) {}
    try { metaSave(); } catch (e) {}

    const GB_SWING_T = 0.16;
    const GB_COVER_CD = 5;
    const gbNormAng = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
    const gbClamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    function gbMods(p) { return p.mods || (p.mods = buildWeaponModsFrom(p.runes || {}, p.char)); }

    /* one blunt baton hit — rune elements ride the blow like every melee */
    function gbHit(p, e, mult, opts) {
      opts = opts || {};
      const m = gbMods(p);
      let dmg = m.dmg * 1.7 * mult * (1 + (m.meleeDmgMul || 0));
      if (typeof curseActive === "function" && curseActive(p, "jam")) dmg *= 0.75;
      const crit = m.crit && Math.random() < m.crit;
      if (crit) { dmg *= m.critMul; Game.shake = Math.max(Game.shake, 5);
        if (typeof AudioFX !== "undefined" && AudioFX && AudioFX.crit) AudioFX.crit(); }
      const src = { owner: p, x: e.x, y: e.y, knock: (opts.knock !== undefined ? opts.knock : m.knock || 100), melee: true, critHit: crit };
      damageEnemy(e, dmg, src);
      if (e.dead) return true;
      if (m.ember) { e.burnT = Math.max(e.burnT || 0, 2 + m.ember); e.burnDps = Math.max(e.burnDps || 0, 2 + 2 * m.ember); e.burnBy = p; }
      if (m.frost) e.slowT = Math.max(e.slowT || 0, 1 + 0.7 * m.frost);
      if (m.storm && typeof chainStorm === "function") chainStorm(e, m.storm, new Set([e]), p);
      const venom = (typeof Net === "undefined" || Net.role !== "guest") ? (m.venom || 0) : 0;
      if (venom && puddles.length < 140) {
        puddles.push({ x: e.x, y: e.y, r: 18 + 8 * venom, t: 0, life: 2.2,
          team: "p", dmg: 3 + 2 * venom, color: "#7dff5e", tickMap: {}, owner: p });
      }
      if (opts.slow) e.slowT = Math.max(e.slowT || 0, opts.slow);
      return false;
    }
    function gbConeHits(p, range, arc, mult, opts) {
      let hits = 0;
      for (const e of enemies) {
        if (!e || e.dead || e.ghost || e.spawnT > 0 || e.team === "p") continue;
        if (dist2(p.x, p.y, e.x, e.y) > (range + e.r) ** 2) continue;
        const da = Math.abs(gbNormAng(angTo(p.x, p.y, e.x, e.y) - p.aim));
        if (da > arc / 2) continue;
        hits++;
        gbHit(p, e, mult, opts);
      }
      return hits;
    }

    /* the blunt baton — every third swing is a Focused Strike:
       heavier damage and knock, and it staggers them (slow) */
    function gbSwing(p) {
      const m = gbMods(p);
      p.gbCount = (p.gbCount || 0) + 1;
      const third = p.gbCount % 3 === 0;
      const mult = third ? 1.5 : 1;
      p.gbSwingDir = p.aim;
      p.gbSwingT = GB_SWING_T;
      p.gbEmpowered = third;
      const range = 94 + (m.size || 6) * 2 + (m.meleeReach || 0);
      p.gbSwingArc = 2.0; p.gbRangeLast = range;
      const hits = gbConeHits(p, range, 2.0, mult,
        third ? { knock: (m.knock || 100) * 1.5, slow: 0.9 } : {});
      if (hits > 0) {
        p.gbQuiet = 0;
        if (third && typeof floatText === "function")
          floatText(p.x, p.y - 42, "FOCUSED STRIKE", "#e8a33d", 13);
      }
      Game.shake = Math.max(Game.shake, third ? 6 : 3);
      if (typeof AudioFX !== "undefined" && AudioFX && AudioFX.shoot) AudioFX.shoot();
      if (particles.length < 460) for (let k = 0; k < 4; k++) {
        const a = p.aim + rnd(-0.7, 0.7);
        particles.push({ x: p.x + Math.cos(p.aim) * 24, y: p.y + Math.sin(p.aim) * 24,
          vx: Math.cos(a) * rnd(110, 280), vy: Math.sin(a) * rnd(110, 280),
          t: 0, life: rnd(0.12, 0.26), r: rnd(1.5, 3), color: pick(["#ffb59d", "#e8e9ec", "#c0453a"]) });
      }
    }

    /* CHARGE AND COVER (Q) — Pierce 3~6, Block 2~6 on her Patron page:
       a short committed rush-line, then the guard for two seconds */
    function gbCover(p) {
      p.gbCoverCd = GB_COVER_CD;
      p.gbGuardT = 2;
      p.gbCoverFx = 0.3; p.gbCoverDir = p.aim;
      p.iframes = Math.max(p.iframes || 0, 0.35);
      const a = p.aim, ca = Math.cos(a), sa = Math.sin(a);
      let hits = 0;
      for (const e of enemies) {
        if (!e || e.dead || e.ghost || e.spawnT > 0 || e.team === "p") continue;
        const dx = e.x - p.x, dy = e.y - p.y;
        const along = dx * ca + dy * sa;
        const perp = Math.abs(-dx * sa + dy * ca);
        if (along < -10 || along > 180 + e.r) continue;
        if (perp > 28 + e.r) continue;
        hits++;
        gbHit(p, e, 1.6, { knock: 190, slow: 0.6 });
      }
      if (hits > 0) p.gbQuiet = 0;
      Game.shake = Math.max(Game.shake, 4);
      if (typeof floatText === "function") floatText(p.x, p.y - 42, "CHARGE AND COVER", "#ffb59d", 13);
      if (typeof AudioFX !== "undefined" && AudioFX && AudioFX.waveUp) AudioFX.waveUp();
    }

    if (typeof window.fireWeapon === "function") {
      const origGbFire = window.fireWeapon;
      window.fireWeapon = function (p, inp, dt) {
        if (!p || p.char !== "gebura") return origGbFire.apply(this, arguments);
        const m = gbMods(p);
        p.fireT -= dt;
        let firing = false;
        if (inp.touchMode) {
          if (inp.aimMode === "auto") { if (p.autoFire) firing = true; }
          else if (inp.aiming) { p.aim = Math.atan2(inp.aimY, inp.aimX); firing = true; }
        } else if (inp.deskMode === "auto") { if (p.autoFire) firing = true; }
        else if (inp.deskMode === "cursor") { firing = true; }
        else if (inp.mouseDown) { firing = true; }
        if (Game.inSaloon) {
          if (inp.mouseDown || (inp.touchMode && inp.aiming)) { if (typeof saloonHolster === "function") saloonHolster(p); }
          return;
        }
        if (!firing || p.fireT > 0) return;
        const jamMul = (typeof curseActive === "function" && curseActive(p, "jam")) ? 0.5 : 1;
        p.fireT = 1 / ((m.rate || 2.0) * jamMul);
        gbSwing(p);
      };
    }
    if (typeof window.hurtPlayer === "function") {
      const origGbHurt = window.hurtPlayer;
      window.hurtPlayer = function (p, dmg, src) {
        const hpBefore = (p && p.char === "gebura") ? p.hp : 0;
        if (p && p.char === "gebura" && p.hp > 0 && (p.gbGuardT || 0) > 0)
          dmg = Math.max(1, Math.round(dmg * 0.55));   /* Charge and Cover's guard */
        const r = origGbHurt.call(this, p, dmg, src);
        /* RETALIATE (The Red Mist's Page): the counter die answers whoever
           struck her — a slash back at the attacker, scaled by her mods */
        if (p && p.char === "gebura" && p.mods && p.mods.rmPage && hpBefore > 0 && p.hp < hpBefore &&
            src && src.owner && src.owner !== p && src.owner.team !== "p" &&
            typeof src.owner.spawnT === "number" && !src.owner.dead && src.owner.hp > 0 &&
            Number.isFinite(src.owner.x) && Number.isFinite(src.owner.y) &&
            typeof damageEnemy === "function") {
          const m = p.mods;
          const baseDmg = (typeof CHARS !== "undefined" && CHARS.gebura && CHARS.gebura.weaponBase && CHARS.gebura.weaponBase.dmg) || 24;
          const retDmg = (4 + Math.random() * 4) * ((m.dmg || baseDmg) / baseDmg);
          damageEnemy(src.owner, retDmg,
            { owner: p, x: src.owner.x, y: src.owner.y, knock: (m.knock || 100) * 0.5, melee: true });
          if (typeof floatText === "function")
            floatText(p.x, p.y - 42, "RETALIATE", "#ff5e4d", 12);
        }
        return r;
      };
    }
    if (typeof window.updatePlayer === "function") {
      const origGbUpdate = window.updatePlayer;
      window.updatePlayer = function (p, inp, dt) {
        const r = origGbUpdate.apply(this, arguments);
        if (p && p.char === "gebura") {
          if (p.gbCoverCd > 0) p.gbCoverCd = Math.max(0, p.gbCoverCd - dt);
          if (p.gbGuardT > 0) p.gbGuardT = Math.max(0, p.gbGuardT - dt);
          if (p.gbSwingT > 0) p.gbSwingT = Math.max(0, p.gbSwingT - dt);
          if (p.gbCoverFx > 0) p.gbCoverFx = Math.max(0, p.gbCoverFx - dt);
          /* the cigarette breathes smoke while she stands around */
          p.gbSmokeT = (p.gbSmokeT || 0) - dt;
          if (p.gbSmokeT <= 0 && !p.downed && p.hp > 0) {
            p.gbSmokeT = rnd(0.5, 0.9);
            if (particles.length < 460) {
              const mx = p.x + Math.cos(p.aim || 0) * 7, my = p.y - 3 + Math.sin(p.aim || 0) * 7;
              particles.push({ x: mx, y: my, vx: rnd(-6, 14), vy: rnd(-34, -20),
                t: 0, life: rnd(0.6, 1.1), r: rnd(1.2, 2.4), color: "#b9bec9" });
            }
          }
          if (!p.downed && p.hp > 0) {
            if (inp && inp.coverTap && (p.gbCoverCd || 0) <= 0) gbCover(p);
          }
        }
        if (p === localPlayer()) updateGeburaCue(p);
        return r;
      };
    }

/* ---------- DRAWN — Gebura: ponytail, maroon suit, blunt baton ---------- */
    function drawGeburaWarden(P) {
      const isLocal = P === localPlayer();
      const m = P.mods || {};
      const aim = P.aim || 0;
      const blink = P.iframes > 0 && Math.floor(Game.time * 14) % 2 === 0;

      if (!blink && P.veilT > 0) {
        cx.globalAlpha = 0.3; cx.strokeStyle = "#ff5e4d"; cx.lineWidth = 2;
        cx.setLineDash([3, 7]);
        cx.beginPath(); cx.arc(P.x, P.y, P.r + 3 + Math.sin(Game.time * 22) * 2, 0, TAU); cx.stroke();
        cx.setLineDash([]); cx.globalAlpha = 1;
      }
      if (!blink && P.veilT <= 0) {
        const px = P.x, py = P.y, now = Game.time;
        const spd = Math.hypot(P.vx || 0, P.vy || 0);
        const moveAmt = gbClamp(spd / 240, 0, 1);
        const stepPh = Math.sin(now * 14) * moveAmt;

        /* swing arc */
        if (P.gbSwingT > 0) {
          const prog = 1 - P.gbSwingT / GB_SWING_T;
          const dir = P.gbSwingDir || aim;
          const R = Math.min(P.gbRangeLast || 100, 125);
          const arc = P.gbSwingArc || 2.0;
          cx.save(); cx.translate(px, py);
          cx.globalAlpha = (1 - prog) * 0.55;
          cx.strokeStyle = P.gbEmpowered ? "#e8a33d" : "#ff5e4d";
          cx.lineWidth = 7 * (1 - prog) + 2; cx.lineCap = "round";
          cx.shadowColor = P.gbEmpowered ? "#d8b269" : "#a52a24"; cx.shadowBlur = 12;
          cx.beginPath(); cx.arc(0, 0, R * 0.9, dir - arc / 2, dir + arc / 2); cx.stroke();
          cx.restore(); cx.globalAlpha = 1; cx.shadowBlur = 0; cx.lineCap = "butt";
        }
        /* Charge and Cover rush-line */
        if (P.gbCoverFx > 0) {
          const t = 1 - P.gbCoverFx / 0.3, dir = P.gbCoverDir || aim;
          cx.save(); cx.translate(px, py); cx.rotate(dir);
          cx.globalAlpha = (1 - t) * 0.7; cx.fillStyle = "#ffb59d";
          cx.shadowColor = "#ff5e4d"; cx.shadowBlur = 12;
          cx.beginPath(); cx.moveTo(10, -14); cx.lineTo(180, -2); cx.lineTo(180, 2); cx.lineTo(10, 14); cx.closePath(); cx.fill();
          cx.restore(); cx.globalAlpha = 1; cx.shadowBlur = 0;
        }

        cx.save(); cx.translate(px, py);
        cx.shadowColor = "#a52a24"; cx.shadowBlur = 13;

        /* the enormous ponytail — trailing opposite her aim, drooping and
           curling at the tip, three separated strands over a dark undermass */
        const bx = -Math.cos(aim), by = -Math.sin(aim);
        const sway = Math.sin(now * 3.1) * (2 + 4 * moveAmt);
        const strand = (spread, lenK, wdt, col) => {
          const pxn = -by, pyn = bx;                       // perpendicular to the trail
          const ox = bx * 2 + pxn * spread, oy = -11 + by * 2 + pyn * spread;
          const mxp = bx * 19 * lenK - by * sway * 0.4 + pxn * spread * 1.4;
          const myp = by * 19 * lenK + bx * sway * 0.4 + pyn * spread * 1.4 + 9;
          const txp = bx * 37 * lenK - by * sway + pxn * spread * 1.8 + bx * 5;
          const typ = by * 37 * lenK + bx * sway + pyn * spread * 1.8 + 31;
          cx.fillStyle = col;
          cx.beginPath();
          cx.moveTo(ox - pxn * wdt, oy - pyn * wdt);
          cx.quadraticCurveTo(mxp - pxn * wdt * 1.7, myp - pyn * wdt * 1.7, txp, typ);
          cx.quadraticCurveTo(mxp + pxn * wdt * 1.7, myp + pyn * wdt * 1.7, ox + pxn * wdt, oy + pyn * wdt);
          cx.closePath(); cx.fill();
        };
        strand(0, 1, 5.2, "#5e171d");
        strand(-3.4, 0.92, 2.6, "#8f2a22");
        strand(3.2, 0.86, 2.2, "#8f2a22");
        strand(0.6, 0.97, 1.5, "#b03a30");
        cx.shadowBlur = 0;

        /* leggings + loafers, stepping */
        cx.fillStyle = "#3a2326";
        cx.beginPath(); cx.moveTo(-6, 12); cx.lineTo(-1, 12); cx.lineTo(-1.6 - stepPh * 2, 21); cx.lineTo(-6.4 - stepPh * 2, 21); cx.closePath(); cx.fill();
        cx.beginPath(); cx.moveTo(1, 12); cx.lineTo(6, 12); cx.lineTo(6.4 + stepPh * 2, 21); cx.lineTo(1.6 + stepPh * 2, 21); cx.closePath(); cx.fill();
        cx.fillStyle = "#141014";
        cx.fillRect(-7.2 - stepPh * 2, 20.4, 6, 2.4);
        cx.fillRect(1.4 + stepPh * 2, 20.4, 6, 2.4);

        /* torso: maroon Patron jacket, white piping, black tie + red gem brooch */
        cx.fillStyle = "#6e2226";
        cx.beginPath();
        cx.moveTo(-8.5, -2); cx.lineTo(8.5, -2); cx.lineTo(9.5, 13); cx.lineTo(-9.5, 13);
        cx.closePath(); cx.fill();
        cx.fillStyle = "#571a20";
        cx.beginPath(); cx.moveTo(3, -2); cx.lineTo(8.5, -2); cx.lineTo(9.5, 13); cx.lineTo(4.5, 13); cx.closePath(); cx.fill();
        cx.strokeStyle = "#3d1216"; cx.lineWidth = 1.2;
        cx.beginPath();
        cx.moveTo(-8.5, -2); cx.lineTo(8.5, -2); cx.lineTo(9.5, 13); cx.lineTo(-9.5, 13);
        cx.closePath(); cx.stroke();
        /* high collar */
        cx.fillStyle = "#4e171c";
        cx.beginPath(); cx.moveTo(-5.5, -3.4); cx.lineTo(5.5, -3.4); cx.lineTo(4.4, -1); cx.lineTo(-4.4, -1); cx.closePath(); cx.fill();
        /* black shirt + tie */
        cx.fillStyle = "#141014";
        cx.beginPath(); cx.moveTo(-2.6, -2); cx.lineTo(2.6, -2); cx.lineTo(0, 6); cx.closePath(); cx.fill();
        cx.beginPath(); cx.moveTo(-1, -2.2); cx.lineTo(1, -2.2); cx.lineTo(0.7, 4.4); cx.lineTo(0, 5.6); cx.lineTo(-0.7, 4.4); cx.closePath(); cx.fill();
        /* glossy red brooch at the throat */
        cx.fillStyle = "#d92323";
        cx.beginPath(); cx.arc(0, -0.6, 2, 0, TAU); cx.fill();
        cx.fillStyle = "#ff9d7a";
        cx.beginPath(); cx.arc(-0.6, -1.3, 0.7, 0, TAU); cx.fill();
        /* white piping down the coat fronts and hem */
        cx.strokeStyle = "#e8e4da"; cx.lineWidth = 1.3;
        cx.beginPath();
        cx.moveTo(-3.4, -1.6); cx.lineTo(-8.6, 12.4);
        cx.moveTo(3.4, -1.6); cx.lineTo(8.6, 12.4);
        cx.moveTo(-9.5, 12.2); cx.lineTo(9.5, 12.2);
        cx.stroke();
        cx.globalAlpha = 0.8; cx.lineWidth = 1;
        cx.beginPath(); cx.moveTo(-8.5, -2); cx.lineTo(-9.3, 11); cx.moveTo(8.5, -2); cx.lineTo(9.3, 11); cx.stroke();
        cx.globalAlpha = 1;

        /* the blunt baton — saw-edged, knob-tipped, aimed and sweeping */
        cx.save();
        const swingProg = (P.gbSwingT > 0) ? (1 - P.gbSwingT / GB_SWING_T) : 0;
        const swingOffset = (P.gbSwingT > 0) ? Math.sin(swingProg * Math.PI) * 0.65 - 0.25 : 0;
        cx.translate(2, 6);
        cx.rotate(aim + swingOffset);
        const batonLen = 36 + (P.gbSwingT > 0 ? Math.sin(swingProg * Math.PI) * 6 : 0);
        cx.fillStyle = "#1c1c22";
        cx.beginPath();
        cx.moveTo(4, -2.3); cx.lineTo(batonLen - 5, -1.9); cx.lineTo(batonLen - 5, 1.9); cx.lineTo(4, 2.3);
        cx.closePath(); cx.fill();
        cx.strokeStyle = "#5c4a44"; cx.lineWidth = 0.8; cx.stroke();
        /* saw teeth along the top edge */
        cx.fillStyle = "#2c2c34";
        for (let i = 0; i < 4; i++) {
          const sx = 10 + i * 6;
          cx.beginPath(); cx.moveTo(sx, -2); cx.lineTo(sx + 2, -4); cx.lineTo(sx + 4, -2); cx.closePath(); cx.fill();
        }
        /* grip bands */
        cx.fillStyle = "#3a2326";
        cx.fillRect(7, -2.4, 2.4, 4.8);
        cx.fillRect(17, -2.2, 2, 4.4);
        /* blunt knob tip */
        cx.fillStyle = P.gbEmpowered && P.gbSwingT > 0 ? "#e8a33d" : "#4a4a52";
        cx.beginPath(); cx.roundRect(batonLen - 6, -3.4, 7, 6.8, 2); cx.fill();
        cx.strokeStyle = "#8a8f9a"; cx.lineWidth = 0.8; cx.stroke();
        /* collared grip */
        cx.fillStyle = "#2c1518";
        cx.fillRect(1.5, -3.4, 5, 6.8);
        cx.strokeStyle = "#8a8f9a"; cx.strokeRect(1.5, -3.4, 5, 6.8);
        cx.restore();

        /* head — pale, scarred cheek, heterochromia (right grey-blue, left amber) */
        cx.fillStyle = "#ead9c8";
        cx.beginPath(); cx.arc(0, -7.5, 5.5, 0, TAU); cx.fill();
        /* hair cap + ponytail knot */
        cx.fillStyle = "#8f2a22";
        cx.beginPath();
        cx.moveTo(-6.2, -8.5);
        cx.quadraticCurveTo(-5.2, -14.6, 0, -14.8);
        cx.quadraticCurveTo(5.2, -14.6, 6.2, -8.5);
        cx.lineTo(4.6, -10.2); cx.lineTo(2.4, -9); cx.lineTo(0.2, -10.6);
        cx.lineTo(-1.8, -9); cx.lineTo(-4.6, -10.2);
        cx.closePath(); cx.fill();
        cx.fillStyle = "#6e1f1f";
        cx.beginPath(); cx.arc(bx * 2.5, -13.4 + by * 2.5, 2.6, 0, TAU); cx.fill();
        /* the two fringes framing her face — thinner, ending at the jaw */
        cx.fillStyle = "#9e2b25";
        cx.beginPath(); cx.moveTo(-6.3, -9); cx.lineTo(-4.7, -9.5); cx.lineTo(-5.1, -2.6); cx.lineTo(-6.2, -3.2); cx.closePath(); cx.fill();
        cx.beginPath(); cx.moveTo(6.3, -9); cx.lineTo(4.7, -9.5); cx.lineTo(5.1, -2.6); cx.lineTo(6.2, -3.2); cx.closePath(); cx.fill();
        cx.fillStyle = "#b03a30";
        cx.beginPath(); cx.moveTo(-6.2, -9); cx.lineTo(-5.4, -9.3); cx.lineTo(-5.8, -3); cx.lineTo(-6.2, -3.2); cx.closePath(); cx.fill();
        /* brows, eyes — heterochromia, pupils dark */
        cx.strokeStyle = "#4a2c22"; cx.lineWidth = 1.1; cx.lineCap = "round";
        cx.beginPath(); cx.moveTo(-4.2, -8.2); cx.lineTo(-1.4, -8.6); cx.moveTo(1.4, -8.6); cx.lineTo(4.2, -8.2); cx.stroke();
        cx.lineCap = "butt";
        cx.fillStyle = "#9fb4b8";
        cx.beginPath(); cx.arc(-2.1, -6.6, 1.05, 0, TAU); cx.fill();
        cx.fillStyle = "#e09a1f";
        cx.beginPath(); cx.arc(2.1, -6.6, 1.05, 0, TAU); cx.fill();
        cx.fillStyle = "#14060a";
        cx.beginPath(); cx.arc(-2.1, -6.6, 0.42, 0, TAU); cx.arc(2.1, -6.6, 0.42, 0, TAU); cx.fill();
        /* the scar on her cheek */
        cx.strokeStyle = "#b98d72"; cx.lineWidth = 0.9;
        cx.beginPath(); cx.moveTo(3.6, -5.2); cx.lineTo(4.4, -3.6); cx.stroke();
        /* cigarette — white stick toward her aim, ember breathing */
        const ca = Math.cos(aim), sa = Math.sin(aim);
        cx.strokeStyle = "#e8e4da"; cx.lineWidth = 1.6; cx.lineCap = "round";
        cx.beginPath(); cx.moveTo(0.4, -3.4); cx.lineTo(0.4 + ca * 6.4, -3.4 + sa * 6.4); cx.stroke();
        cx.lineCap = "butt";
        cx.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(now * 3.7));
        cx.fillStyle = "#ff8c2e"; cx.shadowColor = "#ff6a00"; cx.shadowBlur = 6;
        cx.beginPath(); cx.arc(0.4 + ca * 7, -3.4 + sa * 7, 1.15, 0, TAU); cx.fill();
        cx.shadowBlur = 0; cx.globalAlpha = 1;
        /* Charge and Cover guard shimmer */
        if ((P.gbGuardT || 0) > 0) {
          cx.globalAlpha = 0.35 + 0.15 * Math.sin(now * 9);
          cx.strokeStyle = "#ff8a75"; cx.lineWidth = 1.6;
          cx.beginPath(); cx.arc(0, 0, P.r + 6, 0, TAU); cx.stroke();
          cx.globalAlpha = 1;
        }
        cx.restore();
        cx.shadowBlur = 0;

        /* dash cooldown arc (local only) */
        if (isLocal && P.dashT <= 0) {
          const rr = P.r + 9;
          const cdFrac = P.dashCdBase > 0 ? gbClamp(P.dashCd / P.dashCdBase, 0, 1) : 0;
          if (cdFrac > 0) {
            cx.globalAlpha = 0.25; cx.strokeStyle = "#ff5e4d"; cx.lineWidth = 3;
            cx.beginPath(); cx.arc(px, py, rr, 0, TAU); cx.stroke();
            cx.globalAlpha = 0.95; cx.lineWidth = 3; cx.lineCap = "round";
            cx.beginPath(); cx.arc(px, py, rr, -Math.PI / 2, -Math.PI / 2 + (1 - cdFrac) * TAU); cx.stroke();
            cx.lineCap = "butt"; cx.globalAlpha = 1;
          }
        }
      }

      if (P.shield > 0) {
        const rr = P.r + 15, pulse = 0.55 + 0.25 * Math.sin(Game.time * 5);
        cx.save();
        cx.shadowColor = "#ff5e4d"; cx.shadowBlur = 14;
        cx.globalAlpha = pulse; cx.strokeStyle = "#ff5e4d"; cx.lineWidth = 2.5;
        cx.beginPath(); cx.arc(P.x, P.y, rr, 0, TAU); cx.stroke();
        cx.globalAlpha = pulse * 0.18; cx.fillStyle = "#ff5e4d";
        cx.beginPath(); cx.arc(P.x, P.y, rr, 0, TAU); cx.fill();
        cx.shadowBlur = 8; cx.globalAlpha = 1; cx.fillStyle = "#ffb59d";
        for (let i = 0; i < P.shield; i++) {
          const a = -Math.PI / 2 + i / Math.max(P.shieldMax, 1) * TAU + Game.time * 0.9;
          cx.beginPath(); cx.arc(P.x + Math.cos(a) * rr, P.y + Math.sin(a) * rr, 3.2, 0, TAU); cx.fill();
        }
        cx.restore();
      }
      if (m.timeField) {
        const R = m.timeR;
        cx.save(); cx.translate(P.x, P.y);
        cx.globalAlpha = 0.08; cx.fillStyle = "#6be0d4";
        cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.fill();
        cx.globalAlpha = 0.35 + 0.15 * Math.sin(Game.time * 2);
        cx.strokeStyle = "#6be0d4"; cx.lineWidth = 1.5; cx.setLineDash([3, 9]);
        cx.rotate(Game.time * 0.3);
        cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
        cx.setLineDash([]); cx.restore(); cx.globalAlpha = 1;
      }
      if (m.prickle) {
        const R = m.prickleR, spikes = 22 + Math.round(m.prickle * 6);
        cx.save(); cx.translate(P.x, P.y); cx.rotate(Game.time * 0.6);
        cx.strokeStyle = "#d6e85a"; cx.globalAlpha = 0.5 + 0.2 * Math.sin(Game.time * 5);
        cx.lineWidth = 1.5; cx.shadowColor = "#d6e85a"; cx.shadowBlur = 6;
        cx.beginPath();
        for (let k = 0; k < spikes; k++) {
          const a = k / spikes * TAU;
          cx.moveTo(Math.cos(a) * (R - 7), Math.sin(a) * (R - 7));
          cx.lineTo(Math.cos(a) * (R + 4), Math.sin(a) * (R + 4));
        }
        cx.stroke();
        cx.globalAlpha = 0.16;
        cx.beginPath(); cx.arc(0, 0, R, 0, TAU); cx.stroke();
        cx.restore(); cx.shadowBlur = 0; cx.globalAlpha = 1;
      }
    }

    if (typeof window.drawWarden === "function") {
      const origGbDraw = window.drawWarden;
      window.drawWarden = function (P) {
        if (!P || P.char !== "gebura" || P.gone || P.downed)
          return origGbDraw.apply(this, arguments);
        drawGeburaWarden(P);
      };
    }

/* ---------- cutscene silhouette (also feeds the Library portraits) ---------- */
    if (typeof window.cutDrawChar === "function") {
      const origGbCut = window.cutDrawChar;
      window.cutDrawChar = function (x, y, rot, sx, sy, col, alpha, flame, charType) {
        if (charType !== "gebura") return origGbCut.apply(this, arguments);
        cx.save();
        cx.translate(x, y); cx.rotate(rot); cx.scale(sx, sy);
        cx.globalAlpha = alpha;
        if (flame > 0) {
          const f = 14 + Math.random() * 12 * flame;
          cx.fillStyle = "#ffd23d"; cx.shadowColor = "#ff5e2e"; cx.shadowBlur = 14;
          cx.beginPath(); cx.moveTo(-11, -4); cx.lineTo(-11 - f, 0); cx.lineTo(-11, 4); cx.closePath(); cx.fill();
          cx.shadowBlur = 0;
        }
        /* ponytail mass, down her back to the thighs */
        cx.fillStyle = "#7e1f1f";
        cx.beginPath();
        cx.moveTo(-3, -13);
        cx.quadraticCurveTo(-17, -6, -19, 12);
        cx.quadraticCurveTo(-13, 20, -8, 13);
        cx.quadraticCurveTo(-7, -2, -3, -13);
        cx.closePath(); cx.fill();
        cx.fillStyle = "#a52a24";
        cx.beginPath();
        cx.moveTo(-4.5, -12);
        cx.quadraticCurveTo(-15, -4, -16.5, 10);
        cx.quadraticCurveTo(-11, 16, -8.5, 10);
        cx.quadraticCurveTo(-8, -3, -4.5, -12);
        cx.closePath(); cx.fill();
        /* maroon leggings + loafers */
        cx.fillStyle = "#3a2326"; cx.strokeStyle = "#571a20"; cx.lineWidth = 1;
        cx.beginPath(); cx.moveTo(-6.2, 10); cx.lineTo(-1.2, 10); cx.lineTo(-1.8, 21); cx.lineTo(-6.8, 21); cx.closePath(); cx.fill(); cx.stroke();
        cx.beginPath(); cx.moveTo(1.2, 10); cx.lineTo(6.2, 10); cx.lineTo(6.8, 21); cx.lineTo(1.8, 21); cx.closePath(); cx.fill(); cx.stroke();
        cx.fillStyle = "#141014";
        cx.fillRect(-7.4, 20.4, 6.4, 2.4); cx.fillRect(1, 20.4, 6.4, 2.4);
        /* Patron jacket, white piping */
        cx.fillStyle = "#6e2226"; cx.strokeStyle = "#3d1216"; cx.lineWidth = 1.1;
        cx.beginPath(); cx.moveTo(-8, -3); cx.lineTo(8, -3); cx.lineTo(8.6, 11.5); cx.lineTo(-8.6, 11.5); cx.closePath(); cx.fill(); cx.stroke();
        cx.strokeStyle = "#e8e4da"; cx.lineWidth = 1.1;
        cx.beginPath(); cx.moveTo(-3.2, -2.6); cx.lineTo(-8, 11); cx.moveTo(3.2, -2.6); cx.lineTo(8, 11); cx.stroke();
        /* black shirt + tie, red gem brooch */
        cx.fillStyle = "#141014";
        cx.beginPath(); cx.moveTo(-3.1, -3); cx.lineTo(3.1, -3); cx.lineTo(0, 5.5); cx.closePath(); cx.fill();
        cx.beginPath(); cx.moveTo(-1, -2.5); cx.lineTo(1, -2.5); cx.lineTo(0.7, 4.4); cx.lineTo(0, 5.4); cx.lineTo(-0.7, 4.4); cx.closePath(); cx.fill();
        cx.fillStyle = "#d92323";
        cx.beginPath(); cx.arc(0, -0.8, 2, 0, TAU); cx.fill();
        cx.fillStyle = "#ff9d7a";
        cx.beginPath(); cx.arc(-0.6, -1.5, 0.7, 0, TAU); cx.fill();
        /* neck & head */
        cx.fillStyle = "#e2d5c4"; cx.fillRect(-2.1, -4.6, 4.2, 2.2);
        cx.fillStyle = "#ead9c8"; cx.beginPath(); cx.arc(0, -9, 5.2, 0, TAU); cx.fill();
        /* heterochromia: right grey-blue, left amber */
        cx.fillStyle = "#9fb4b8";
        cx.beginPath(); cx.arc(-2.1, -8.2, 1, 0, TAU); cx.fill();
        cx.fillStyle = "#e09a1f";
        cx.beginPath(); cx.arc(2.1, -8.2, 1, 0, TAU); cx.fill();
        cx.fillStyle = "#14060a";
        cx.beginPath(); cx.arc(-2.1, -8.2, 0.4, 0, TAU); cx.arc(2.1, -8.2, 0.4, 0, TAU); cx.fill();
        /* red hair cap + face-framing fringes */
        cx.fillStyle = "#8f2a22";
        cx.beginPath();
        cx.moveTo(-5.8, -10.2);
        cx.quadraticCurveTo(-5.4, -15.6, 0, -15.8);
        cx.quadraticCurveTo(5.4, -15.6, 5.8, -10.2);
        cx.lineTo(4.4, -12); cx.lineTo(2.2, -10.6); cx.lineTo(0.2, -12.4);
        cx.lineTo(-1.8, -10.6); cx.lineTo(-4.4, -12);
        cx.closePath(); cx.fill();
        cx.beginPath(); cx.moveTo(-6.2, -10); cx.lineTo(-3.9, -10.6); cx.lineTo(-4.4, -2.4); cx.lineTo(-6.1, -3.4); cx.closePath(); cx.fill();
        cx.beginPath(); cx.moveTo(6.2, -10); cx.lineTo(3.9, -10.6); cx.lineTo(4.4, -2.4); cx.lineTo(6.1, -3.4); cx.closePath(); cx.fill();
        /* cigarette at her mouth, ember lit */
        cx.strokeStyle = "#e8e4da"; cx.lineWidth = 1.5; cx.lineCap = "round";
        cx.beginPath(); cx.moveTo(0.4, -4.6); cx.lineTo(4.6, -3.4); cx.stroke();
        cx.lineCap = "butt";
        cx.fillStyle = "#ff8c2e"; cx.shadowColor = "#ff6a00"; cx.shadowBlur = 7;
        cx.beginPath(); cx.arc(5.1, -3.3, 1.2, 0, TAU); cx.fill();
        cx.shadowBlur = 0;
        /* gloved hand + blunt saw-edged baton */
        cx.save(); cx.rotate(-0.35);
        cx.fillStyle = "#571a20"; cx.fillRect(5, -2.4, 2.4, 4.8);
        cx.fillStyle = "#201013"; cx.beginPath(); cx.arc(8.4, 0, 2.5, 0, TAU); cx.fill();
        cx.fillStyle = "#1c1c22";
        cx.beginPath(); cx.moveTo(9.5, -2); cx.lineTo(25, -1.7); cx.lineTo(25, 1.7); cx.lineTo(9.5, 2); cx.closePath(); cx.fill();
        cx.fillStyle = "#2c2c34";
        for (let i = 0; i < 3; i++) {
          const sx2 = 13 + i * 4;
          cx.beginPath(); cx.moveTo(sx2, -1.9); cx.lineTo(sx2 + 1.4, -3.6); cx.lineTo(sx2 + 2.8, -1.9); cx.closePath(); cx.fill();
        }
        cx.fillStyle = "#4a4a52"; cx.fillRect(24, -2.6, 3.4, 5.2);
        cx.restore();
        cx.restore(); cx.globalAlpha = 1;
      };
    }

    /* ---------- HUD cue: Charge and Cover cooldown + Focused Strike pip ---------- */
    function injectGeburaStyles() {
      if (document.getElementById("gebura-style")) return;
      const st = document.createElement("style");
      st.id = "gebura-style";
      st.textContent =
        "#geburaCue{display:none;margin-top:6px;font-size:calc(10px * var(--text-scale, 1));letter-spacing:.14em;" +
        "color:#ffb59d;font-variant-numeric:tabular-nums;text-shadow:0 0 8px rgba(255,94,77,.45)}" +
        "#geburaCue.on{display:block}";
      (document.head || document.documentElement).appendChild(st);
    }
    function injectGeburaDom() {
      if (document.getElementById("geburaCue")) return;
      const cue = document.createElement("div");
      cue.id = "geburaCue";
      const hpWrap = document.querySelector("#hud .hp-wrap");
      if (hpWrap) hpWrap.appendChild(cue); else document.body.appendChild(cue);
    }
    let lastGeburaCue = null;
    function updateGeburaCue(p) {
      const el = document.getElementById("geburaCue");
      if (!el) return;
      const isG = !!(p && p.char === "gebura");
      if (!isG) {
        if (lastGeburaCue !== "") { lastGeburaCue = ""; el.textContent = ""; el.className = ""; }
        return;
      }
      const c = (p.gbCoverCd || 0) > 0 ? Math.ceil(p.gbCoverCd) + "s" : "READY";
      const n = (p.gbCount || 0) % 3;
      const kb = !Input.touchMode && typeof bindLabel === "function";
      const ck = kb && bindLabel("cover");
      const txt = "PATRON \u00b7 LANGUAGE \u00b7 " + (ck ? "C[" + ck + "]" : "C") + " " + c + " \u00b7 FOCUS " + n + "/3" +
        ((p.mods && p.mods.rmPage) ? " \u00b7 RED MIST" : "");
      if (lastGeburaCue !== txt) {
        lastGeburaCue = txt;
        el.textContent = txt;
        el.className = "on";
      }
    }
    injectGeburaStyles();
    injectGeburaDom();

    /* ---------- Library UI ---------- */
    /* A Library-of-Ruina-shaped shell: gilt rules, dust-dark parchment, rarity-
       stamped page cards, a hand of pages at the bottom of the screen. The
       screens are the Library's own — reception, books, key pages, deck,
       attribution, E.G.O. — because that is what this slice of the game is. */
    const LOR_STYLE_ID = "lorStyle";
    const LOR_NAV = [
      ["reception", "RECEPTION"],
      ["books", "BOOKS"],
      ["keys", "KEY PAGES"],
      ["deck", "BATTLE DECK"],
      ["attr", "ATTRIBUTION"],
      ["ego", "E.G.O."],
    ];
    const LOR_RARITY_COLOR = {
      paperback: "#7f9c86", hardcover: "#6f9cc8", limited: "#b48ad8", objet: "#e0b95c",
    };

    function installLorStyle() {
      if (document.getElementById(LOR_STYLE_ID)) return;
      const s = document.createElement("style");
      s.id = LOR_STYLE_ID;
      s.textContent = `
#vault.lor-mode{background:
  radial-gradient(1100px 700px at 50% 0%, rgba(122,94,48,.18), transparent 62%),
  radial-gradient(900px 700px at 50% 110%, rgba(76,34,24,.22), transparent 60%),
  rgba(4,3,2,.9)}
#vault.lor-mode .keeper-side{display:none}
#vault.lor-mode .panel{
  width:min(1180px,97vw);
  height:calc(100vh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 22px);
  max-height:none;padding:0;overflow:hidden;display:flex;flex-direction:column;
  background:
    linear-gradient(180deg, rgba(26,21,15,.98) 0%, rgba(15,12,9,.99) 55%, rgba(10,8,6,.995) 100%),
    repeating-linear-gradient(90deg, rgba(255,255,255,.016) 0 1px, transparent 1px 4px);
  border:1px solid #4a3a20;
  box-shadow:inset 0 0 120px rgba(0,0,0,.92), 0 0 40px rgba(0,0,0,.75)}
#vault.lor-mode .panel>h2,#vault.lor-mode .panel>.hint,
#vault.lor-mode .vault-tabs,#vault.lor-mode #vaultClose{display:none}
#vault.lor-mode #vaultGrid{display:block;flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:0}
#vault.lor-mode #vaultGrid::-webkit-scrollbar{width:10px}
#vault.lor-mode #vaultGrid::-webkit-scrollbar-track{background:#0a0806}
#vault.lor-mode #vaultGrid::-webkit-scrollbar-thumb{background:#3d3120;border:2px solid #0a0806}
.lor-ui{min-height:100%;display:flex;flex-direction:column;font-family:"Courier New",ui-monospace,Menlo,Consolas,monospace}

.lor-head{position:sticky;top:0;z-index:8;display:flex;align-items:center;gap:14px;
  padding:16px 24px 14px;background:linear-gradient(180deg, rgba(28,23,16,.98), rgba(18,14,10,.96));
  border-bottom:1px solid #3f321d;box-shadow:0 8px 24px rgba(0,0,0,.45)}
.lor-crest{width:44px;height:44px;flex:0 0 auto;border-radius:50%;border:1px solid #8a6d34;
  color:#e5c47c;background:radial-gradient(circle at 40% 30%, #3a2d18, #120e09 70%);
  font:20px Georgia,serif;display:grid;place-items:center;cursor:pointer;
  box-shadow:inset 0 0 18px rgba(201,167,95,.18);appearance:none;padding:0}
.lor-crest:hover{border-color:#d8b269;color:#fff3cf}
.lor-title{flex:1 1 auto;min-width:0}
.lor-title h1{font:400 20px/1 Georgia,"Times New Roman",serif;letter-spacing:.32em;color:#efe3c4;
  text-shadow:0 0 22px rgba(228,192,118,.25)}
.lor-title span{display:block;margin-top:5px;font-size:8px;letter-spacing:.34em;color:#8f8061}
.lor-head-meta{font-size:9px;letter-spacing:.2em;color:#9a8a68;text-align:right;line-height:1.9;white-space:nowrap}
.lor-head-meta b{color:#e0c07a;font-weight:400}
.lor-head-meta i{color:#5b4a2d;font-style:normal;margin:0 4px}
.lor-exit{appearance:none;cursor:pointer;flex:0 0 auto;border:1px solid #4a3b23;background:transparent;
  color:#a99b7d;padding:8px 12px;font:inherit;font-size:8px;letter-spacing:.2em;transition:.12s}
.lor-exit:hover{border-color:#d8b269;color:#f6ecd0}

.lor-nav{display:flex;gap:2px;padding:0 22px;overflow-x:auto;scrollbar-width:none;
  background:rgba(10,8,6,.95);border-bottom:1px solid #2f2517}
.lor-nav::-webkit-scrollbar{display:none}
.lor-tab{flex:0 0 auto;appearance:none;cursor:pointer;
  background:linear-gradient(180deg, rgba(52,42,26,.5), rgba(16,13,9,.65));
  border:1px solid #33291a;border-bottom:none;color:#9d8f70;
  padding:10px 16px 9px;font:inherit;font-size:9px;letter-spacing:.24em;transition:.12s}
.lor-tab:hover{color:#efe3c4;border-color:#6b562d}
.lor-tab.on{color:#f6ecd0;border-color:#8a6d34;
  background:linear-gradient(180deg, rgba(126,98,48,.55), rgba(26,21,14,.8));
  box-shadow:inset 0 -2px 0 #d8b269}

.lor-screen{padding:22px 24px 48px;min-height:calc(100% - 130px)}
.lor-sect{display:flex;align-items:center;gap:12px;margin:26px 0 12px;
  font-size:9px;letter-spacing:.3em;color:#c9a75f}
.lor-sect:first-child{margin-top:0}
.lor-sect::after{content:"";flex:1 1 auto;height:1px;
  background:linear-gradient(90deg, rgba(122,94,48,.7), transparent)}
.lor-note{font-size:9px;line-height:1.8;letter-spacing:.1em;color:#8d8068;margin:0 0 14px}
.lor-note b{color:#d9c295;font-weight:400}

.lor-hub{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}
.lor-entry{position:relative;overflow:hidden;text-align:left;appearance:none;cursor:pointer;
  min-height:124px;padding:18px 18px 14px 20px;border:1px solid #3b2f1d;
  background:linear-gradient(140deg, rgba(66,53,32,.42), rgba(14,11,8,.86) 62%);
  color:#d8c9a8;transition:.16s;font:inherit}
.lor-entry::before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;
  background:linear-gradient(180deg,#d8b269,#5d4926)}
.lor-entry::after{content:attr(data-k);position:absolute;right:8px;bottom:-14px;
  font:64px/1 Georgia,serif;color:rgba(201,167,95,.07);pointer-events:none}
.lor-entry:hover{transform:translateY(-2px);border-color:#8a6d34;box-shadow:0 12px 26px rgba(0,0,0,.5)}
.lor-entry .n{display:block;font:400 13px/1.3 Georgia,"Times New Roman",serif;
  letter-spacing:.18em;color:#f0e5c7}
.lor-entry .d{display:block;margin-top:7px;font-size:8.5px;line-height:1.7;
  letter-spacing:.08em;color:#9b8f76;max-width:92%}
.lor-entry .m{display:block;margin-top:12px;font-size:8px;letter-spacing:.22em;color:#c9a75f}

.lor-brief{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:1px;
  margin-top:18px;background:#2e2517;border:1px solid #3a2f1d}
.lor-brief>div{padding:12px 14px;background:#12100c;min-width:0}
.lor-brief span{display:block;font-size:7px;letter-spacing:.22em;color:#8a7c60;margin-bottom:5px}
.lor-brief b{display:block;font:400 12px/1.4 Georgia,serif;letter-spacing:.06em;color:#e6d8b6;
  text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lor-quote{margin-top:16px;padding:14px 18px;border-left:2px solid #6b562d;
  background:rgba(0,0,0,.22);font-style:italic;font-size:10px;line-height:1.9;
  letter-spacing:.14em;color:#a99b7d}

.lor-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 14px;
  padding:10px 12px;border:1px solid #33291a;background:rgba(0,0,0,.24)}
.lor-chip{appearance:none;background:transparent;border:1px solid #3d3220;color:#9d8f70;
  padding:6px 10px;font:inherit;font-size:8px;letter-spacing:.18em;cursor:pointer;transition:.12s}
.lor-chip:hover{color:#e6d8b6;border-color:#6b562d}
.lor-chip.on{color:#f4e8c8;border-color:#8a6d34;background:rgba(126,98,48,.28);
  box-shadow:inset 0 -1px 0 #d8b269}
.lor-spacer{flex:1 1 auto}
.lor-count{font-size:8px;letter-spacing:.2em;color:#8a7c60}
.lor-cta{appearance:none;cursor:pointer;border:1px solid #8a6d34;
  background:linear-gradient(180deg, rgba(126,98,48,.45), rgba(40,31,18,.6));
  color:#f6ecd0;padding:9px 16px;font:inherit;font-size:9px;letter-spacing:.2em;transition:.12s}
.lor-cta:hover{border-color:#d8b269;box-shadow:0 0 18px rgba(216,178,105,.2)}
.lor-cta:disabled{opacity:.35;cursor:default;box-shadow:none}
.lor-cta.ghost{background:transparent;border-color:#4a3b23;color:#a99b7d}

.lor-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:9px}
.lor-grid.wide{grid-template-columns:repeat(auto-fill,minmax(220px,1fr))}

.rarity-paperback{--rr:#7f9c86}
.rarity-hardcover{--rr:#6f9cc8}
.rarity-limited{--rr:#b48ad8}
.rarity-objet{--rr:#e0b95c}

.lor-book{position:relative;appearance:none;cursor:pointer;text-align:left;
  padding:14px 13px 12px 18px;min-height:150px;border:1px solid #3a2f1f;
  background:linear-gradient(100deg, rgba(52,42,27,.6), rgba(13,11,8,.92) 42%);
  color:#d8c9a8;display:flex;flex-direction:column;transition:.14s;font:inherit;overflow:hidden}
.lor-book::before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;
  background:var(--rr,#7f9c86);box-shadow:0 0 12px var(--rr,#7f9c86)}
.lor-book:hover{border-color:var(--rr,#8a6d34);transform:translateY(-2px)}
.lor-book.sel{border-color:#e5c47c;
  background:linear-gradient(100deg, rgba(126,98,48,.4), rgba(18,14,9,.94) 48%);
  box-shadow:inset 0 0 0 1px rgba(229,196,124,.4), 0 0 22px rgba(229,196,124,.18)}
.lor-book.locked{opacity:.5;cursor:default;filter:grayscale(.5)}
.lor-book .r{font-size:7px;letter-spacing:.2em;color:var(--rr,#9b8f78)}
.lor-book .g{font:30px/1 Georgia,serif;margin:12px 0 8px;color:var(--rr,#cbbf9f);
  text-shadow:0 0 18px var(--rr,#cbbf9f)}
.lor-book .nm{font:400 12px/1.35 Georgia,serif;letter-spacing:.1em;color:#f0e5c7}
.lor-book .mt{margin-top:auto;padding-top:8px;font-size:8px;line-height:1.6;
  letter-spacing:.1em;color:#91856d}
.lor-book .ck{position:absolute;top:10px;right:10px;font-size:10px;color:#e5c47c;opacity:0}
.lor-book.sel .ck{opacity:1}

.lor-card{position:relative;appearance:none;font:inherit;text-align:left;cursor:pointer;
  display:flex;flex-direction:column;min-height:152px;padding:9px 9px 8px;
  border:1px solid #3a2f1f;background:linear-gradient(180deg,#1c1812,#0d0b08);
  color:#cbbf9f;transition:.13s;overflow:hidden}
.lor-card::before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;
  background:var(--rr,#7f9c86);opacity:.8}
.lor-card:hover{border-color:#8a6d34;transform:translateY(-1px)}
.lor-card.in-deck{border-color:#8a6d34;background:linear-gradient(180deg,#251e14,#12100b);
  box-shadow:inset 0 0 0 1px rgba(216,178,105,.14)}
.lor-card.barred{opacity:.42;filter:grayscale(.6);cursor:not-allowed}
.lor-card .cost{position:absolute;top:7px;left:7px;width:20px;height:20px;border-radius:50%;
  display:grid;place-items:center;border:1px solid #a4863f;background:#19140e;
  color:#f0dfae;font:11px/1 Georgia,serif}
.lor-card .rng{position:absolute;top:9px;right:8px;font-size:6.5px;letter-spacing:.14em;color:#a8956f}
.lor-card .cn{margin:22px 0 4px;font:400 10px/1.35 Georgia,serif;letter-spacing:.08em;
  color:#f0e5c8;text-transform:uppercase;min-height:27px}
.lor-card .dice{display:flex;flex-direction:column;gap:2px}
.lor-card .die{font-size:7px;letter-spacing:.06em;padding:1px 4px;border-left:2px solid currentColor;
  background:rgba(255,255,255,.035);line-height:1.5}
.die.slash{color:#d0746a}.die.pierce{color:#d8b25e}.die.blunt{color:#a99bc4}
.die.block{color:#67a9c7}.die.evade{color:#76c98a}
.lor-card .tx{margin-top:5px;font-size:7.5px;line-height:1.55;color:#93876f;flex:1 1 auto}
.lor-card .ft{margin-top:6px;padding-top:5px;border-top:1px solid #2b2317;
  font-size:6.5px;letter-spacing:.12em;color:#7d725c}
.lor-card .ft b{color:#c9a75f;font-weight:400}

.lor-keys{display:grid;grid-template-columns:repeat(auto-fill,minmax(255px,1fr));gap:12px}
.lor-key{position:relative;border:1px solid #3d3120;
  background:linear-gradient(160deg, rgba(58,47,30,.42), rgba(11,9,7,.94) 55%);
  transition:.14s;font:inherit;text-align:left;color:#d8c9a8}
.lor-key::before{content:"";position:absolute;inset:4px;border:1px solid rgba(201,167,95,.08);
  pointer-events:none;z-index:1}
.lor-key:hover{border-color:#8a6d34;transform:translateY(-2px)}
.lor-key.eq{border-color:#d8b269;
  box-shadow:inset 0 0 0 1px rgba(216,178,105,.25), 0 0 26px rgba(216,178,105,.12)}
.lor-key.open{border-color:#e5c47c;box-shadow:0 0 22px rgba(201,167,95,.22)}
.kp-face{display:block;width:100%;appearance:none;background:transparent;border:0;cursor:pointer;
  font:inherit;color:inherit;text-align:left;padding:15px 15px 13px;position:relative;z-index:2}
.kp-centerhint{position:absolute;left:50%;top:52%;transform:translate(-50%,-50%);z-index:3;
  pointer-events:none;background:rgba(10,8,6,.88);border:1px solid #8a6d34;color:#f0dfae;
  font-size:9px;letter-spacing:.24em;padding:7px 14px;white-space:nowrap}
.kp-centerhint small{display:block;text-align:center;font-size:6.5px;color:#9a8a68;letter-spacing:.18em;margin-top:2px}
.kpcorner{position:absolute;z-index:4;width:34px;height:34px;display:grid;place-items:center;
  appearance:none;cursor:pointer;font-size:15px;color:#e6d8b6;background:rgba(16,12,8,.94);
  border:1px solid #8a6d34;box-shadow:0 2px 10px rgba(0,0,0,.7);transition:.13s;
  animation:lorCornerPop .2s cubic-bezier(.2,1.4,.4,1) both}
.kpcorner:hover{color:#fff3cf;border-color:#e5c47c;background:rgba(48,38,20,.97)}
.kpcorner.on{color:#ffd23d;border-color:#ffd23d;font-size:17px}
.kpcorner.off{opacity:.45}
.kpcorner.tl{left:-8px;top:-8px}
.kpcorner.tr{right:-8px;top:-8px;animation-delay:.04s}
.kpcorner.bl{left:-8px;bottom:-8px;animation-delay:.08s}
.kpcorner.br{right:-8px;bottom:-8px;animation-delay:.12s}
@keyframes lorCornerPop{from{transform:scale(.2);opacity:0}to{transform:scale(1);opacity:1}}
.lor-key .top{display:flex;justify-content:space-between;gap:8px;
  font-size:7px;letter-spacing:.2em;color:var(--rr,#a4936f)}
.lor-key .top .tag{color:#c9a75f}
.lor-key h3{margin:8px 0 2px;font:400 14px/1.25 Georgia,serif;letter-spacing:.08em;
  color:#f2e7ca;text-transform:uppercase}
.lor-key .by{font-size:7.5px;letter-spacing:.2em;color:#8f8061}
.lor-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:1px;
  margin:12px 0 10px;background:#2f2517;border:1px solid #352b1b}
.lor-stat{background:#100d09;padding:6px 3px;text-align:center;min-width:0}
.lor-stat b{display:block;font:400 13px/1.2 Georgia,serif;color:#ecdfbd}
.lor-stat span{display:block;margin-top:2px;font-size:6px;letter-spacing:.14em;color:#857759}
.lor-key .pas{font-size:8px;line-height:1.7;color:#aea183;border-top:1px solid #2b2317;
  padding-top:8px;min-height:38px}
.lor-key .pas b{color:#d9c295;font-weight:400;letter-spacing:.1em}
.lor-key .eqline{margin-top:8px;font-size:7px;letter-spacing:.22em;color:#d8b269}

.lor-deck{display:grid;grid-template-columns:minmax(240px,300px) minmax(0,1fr);
  gap:16px;align-items:start}
.lor-pane{border:1px solid #3a2f1d;background:rgba(0,0,0,.26);padding:13px}
.lor-pane h3{margin:0 0 10px;font:400 11px/1.4 Georgia,serif;letter-spacing:.2em;color:#e6d8b6}
.lor-slots{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}
.lor-slot{position:relative;aspect-ratio:3/4;border:1px dashed #3b2f1f;
  background:rgba(255,255,255,.012);display:flex;flex-direction:column;align-items:center;
  justify-content:center;gap:3px;padding:4px;min-width:0;font:inherit;color:#4c3f28}
.lor-slot.filled{cursor:pointer;border-style:solid;border-color:#5a4826;
  background:linear-gradient(180deg,#1e1912,#0e0c09);color:#cbbf9f}
.lor-slot.filled:hover{border-color:#b08d55}
.lor-slot .sc{font:9px Georgia,serif;color:#e0c07a}
.lor-slot .sn{font-size:6px;line-height:1.35;letter-spacing:.04em;
  color:#cbbf9f;text-align:center;overflow:hidden;max-height:44px}
.lor-slot .sx{position:absolute;top:2px;right:4px;font-size:7px;color:#6d5c3a}
.lor-slot.empty{font-size:14px}
.lor-deck-note{margin-top:10px;font-size:8px;line-height:1.7;letter-spacing:.08em;color:#8d8068}

.lor-attr-head{display:flex;flex-wrap:wrap;align-items:center;gap:14px;
  border:1px solid #3a2f1d;background:rgba(0,0,0,.24);padding:14px}
.lor-meter{flex:1 1 220px;min-width:160px;height:9px;border:1px solid #4a3b23;
  background:#0b0907;overflow:hidden}
.lor-meter i{display:block;height:100%;background:linear-gradient(90deg,#8a6d34,#d8b269)}
.lor-attr-head .num{font:11px Georgia,serif;letter-spacing:.12em;color:#e6d8b6}
.lor-attr-head .slots{display:flex;gap:4px}
.lor-attr-head .aslot{width:26px;height:30px;border:1px solid #3b2f1f;background:#0e0c09;
  display:grid;place-items:center;font:10px Georgia,serif;color:#6d5c3a}
.lor-attr-head .aslot.on{border-color:#8a6d34;color:#e5c47c;background:rgba(126,98,48,.22)}
.lor-passes{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:9px}
.lor-pass{appearance:none;font:inherit;text-align:left;cursor:pointer;position:relative;
  border:1px solid #3a2f1f;background:linear-gradient(180deg,#191510,#0d0b08);
  color:#cbbf9f;padding:12px 12px 10px;display:flex;flex-direction:column;gap:5px;
  min-height:96px;transition:.13s}
.lor-pass:hover{border-color:#8a6d34}
.lor-pass.on{border-color:#b08d55;background:linear-gradient(180deg,#251d12,#12100b);
  box-shadow:inset 0 0 0 1px rgba(216,178,105,.16)}
.lor-pass.no{opacity:.45;cursor:not-allowed}
.lor-pass .pt{display:flex;justify-content:space-between;gap:8px;
  font:400 11px/1.3 Georgia,serif;letter-spacing:.1em;color:#efe3c4}
.lor-pass .pc{flex:0 0 auto;font-size:7px;letter-spacing:.16em;color:#c9a75f}
.lor-pass .pm{font-size:7.5px;line-height:1.6;color:#93876f}
.lor-pass .pf{margin-top:auto;font-size:6.5px;letter-spacing:.16em;color:#7d725c}

.lor-egos{display:grid;grid-template-columns:repeat(auto-fill,minmax(235px,1fr));gap:12px}
.lor-ego{position:relative;overflow:hidden;cursor:pointer;text-align:left;font:inherit;
  border:1px solid #3d3120;padding:15px;color:#d8c9a8;
  background:linear-gradient(160deg, rgba(48,40,26,.5), rgba(10,8,6,.95) 60%);transition:.15s}
.lor-ego::after{content:"";position:absolute;right:-40px;top:-40px;width:130px;height:130px;
  border-radius:50%;border:1px solid var(--rr,#c9a75f);opacity:.14}
.lor-ego:hover{border-color:var(--rr,#8a6d34);transform:translateY(-2px)}
.lor-ego .eg{font:34px/1 Georgia,serif;color:var(--rr,#c9a75f);
  text-shadow:0 0 24px var(--rr,#c9a75f)}
.lor-ego h3{margin:10px 0 2px;font:400 14px/1.25 Georgia,serif;letter-spacing:.12em;color:#f2e7ca}
.lor-ego .ab{font-size:8px;letter-spacing:.16em;color:#a4936f}
.lor-ego .fl{margin-top:8px;font-size:7px;letter-spacing:.22em;color:#8f8061}
.lor-ego .tx{margin-top:10px;font-size:8px;line-height:1.7;color:#93876f;
  border-top:1px solid #2b2317;padding-top:8px}
.lor-ego.eq{border-color:#d8b269;box-shadow:0 0 26px rgba(216,178,105,.14)}
.lor-ego.eq .fl{color:#d8b269}

.lor-rec{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);
  gap:14px;align-items:start}
.lor-rec .lor-pane{background:linear-gradient(160deg, rgba(48,40,26,.28), rgba(10,8,6,.7))}
.lor-rec .kpname{font:400 18px/1.3 Georgia,serif;letter-spacing:.12em;color:#f2e7ca;
  text-transform:uppercase}
.lor-rec .kpby{font-size:8px;letter-spacing:.24em;color:#a4936f;margin-bottom:12px}
.lor-fan{display:flex;justify-content:center;align-items:flex-end;min-height:140px;
  padding:8px 0 0;overflow:hidden}
.lor-mini{width:64px;min-height:96px;border:1px solid #5a4826;
  background:linear-gradient(180deg,#1e1912,#0d0b08);padding:6px;position:relative;
  margin-left:-16px;transform:rotate(var(--rot,0deg));transform-origin:50% 120%;flex:0 0 auto}
.lor-mini:first-child{margin-left:0}
.lor-mini .cn{font:400 6.5px/1.3 Georgia,serif;color:#efe3c4;margin-top:14px;
  max-height:34px;overflow:hidden}
.lor-mini .cost{position:absolute;top:4px;left:4px;width:14px;height:14px;
  border:1px solid #a4863f;border-radius:50%;display:grid;place-items:center;
  font:8px/1 Georgia,serif;color:#f0dfae}
.lor-rec .go{width:100%;margin-top:14px;padding:12px;font-size:11px;letter-spacing:.3em}
.lor-rec-list{margin:10px 0 0;font-size:8px;line-height:1.9;letter-spacing:.08em;color:#93876f}
.lor-rec-list b{color:#c9a75f;font-weight:400}

.lor-reveal{position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;
  align-items:center;justify-content:center;gap:18px;padding:22px;
  background:radial-gradient(circle at 50% 42%, rgba(48,37,20,.96), rgba(4,3,2,.97) 70%)}
.lor-reveal h2{font:400 18px Georgia,serif;letter-spacing:.34em;color:#f2e6c6;text-align:center}
.lor-reveal .sub{font-size:9px;letter-spacing:.22em;color:#a4936f;text-align:center;line-height:1.9}
.lor-reveal .cards{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;
  max-width:900px;max-height:54vh;overflow-y:auto;padding:4px}
.lor-rcard{width:112px;min-height:150px;border:1px solid #5a4826;
  background:linear-gradient(180deg,#1e1912,#0d0b08);padding:9px;position:relative;
  animation:lorFlip .45s both;overflow:hidden}
.lor-rcard::before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;
  background:var(--rr,#7f9c86)}
.lor-rcard .cost{position:absolute;top:7px;left:7px;width:18px;height:18px;border-radius:50%;
  display:grid;place-items:center;border:1px solid #a4863f;background:#19140e;
  color:#f0dfae;font:10px/1 Georgia,serif}
.lor-rcard .cn{display:block;margin-top:20px;font:400 10px/1.35 Georgia,serif;
  letter-spacing:.06em;color:#f0e5c8;text-transform:uppercase}
.lor-rcard .rr{display:block;margin-top:6px;font-size:6px;letter-spacing:.16em;color:var(--rr,#9b8f78)}
.lor-rcard .tx{display:block;margin-top:8px;font-size:7px;line-height:1.5;color:#93876f;
  border-top:1px solid #2b2317;padding-top:6px}
.lor-reveal .cards .lor-rcard:nth-child(2){animation-delay:.05s}
.lor-reveal .cards .lor-rcard:nth-child(3){animation-delay:.1s}
.lor-reveal .cards .lor-rcard:nth-child(4){animation-delay:.15s}
.lor-reveal .cards .lor-rcard:nth-child(5){animation-delay:.2s}
.lor-reveal .cards .lor-rcard:nth-child(6){animation-delay:.25s}
.lor-reveal .cards .lor-rcard:nth-child(7){animation-delay:.3s}
.lor-reveal .cards .lor-rcard:nth-child(8){animation-delay:.35s}
@keyframes lorFlip{from{transform:rotateY(90deg) translateY(14px);opacity:0}
  to{transform:none;opacity:1}}

/* the hand of pages, bottom centre, only while a descent is live */
#lorHand{position:fixed;left:50%;bottom:14px;z-index:9;display:flex;align-items:flex-end;
  gap:5px;pointer-events:none;opacity:0;transform:translateX(-50%) translateY(16px);
  transition:opacity .2s,transform .2s}
#lorHand.on{opacity:1;transform:translateX(-50%) translateY(0)}
#lorHand .lor-hand-key{display:flex;flex-direction:column;gap:4px;margin-right:6px;
  padding:5px 8px;border-left:1px solid #6b562d;background:rgba(10,8,6,.55)}
#lorHand .lor-hand-key span{font:400 8px/1.3 Georgia,serif;letter-spacing:.12em;
  color:#e6d8b6;text-transform:uppercase;max-width:96px;overflow:hidden;
  text-overflow:ellipsis;white-space:nowrap}
#lorHand .lor-hand-key b{font-size:6px;letter-spacing:.16em;color:#a4936f;font-weight:400}
#lorHand .lor-hand-card{width:58px;min-height:84px;border:1px solid #5a4826;
  background:linear-gradient(180deg,rgba(30,25,18,.94),rgba(12,10,8,.96));
  padding:5px;position:relative;box-shadow:0 8px 18px rgba(0,0,0,.5);
  transform:rotate(var(--rot,0deg));transform-origin:50% 120%}
#lorHand .lor-hand-card .cost{position:absolute;top:3px;left:3px;width:13px;height:13px;
  border:1px solid #a4863f;border-radius:50%;display:grid;place-items:center;
  font:7px/1 Georgia,serif;color:#f0dfae}
#lorHand .lor-hand-card .cn{display:block;margin-top:13px;font:400 6px/1.3 Georgia,serif;
  letter-spacing:.04em;color:#efe3c4;text-transform:uppercase;max-height:32px;overflow:hidden}
#lorHand .lor-hand-card .rng{display:block;margin-top:auto;padding-top:3px;
  font-size:5px;letter-spacing:.1em;color:#8f8061}
#lorHand .lor-hand-more{font:9px Georgia,serif;color:#a4936f;padding:0 2px 6px}
#lorHand .lor-hand-ego{display:flex;flex-direction:column;gap:3px;margin-left:4px;
  padding:5px 8px;border-right:1px solid var(--rr,#c9a75f);background:rgba(10,8,6,.55)}
#lorHand .lor-hand-ego span{font:400 7px/1.3 Georgia,serif;letter-spacing:.1em;
  color:var(--rr,#c9a75f);text-transform:uppercase;max-width:84px;overflow:hidden;
  text-overflow:ellipsis;white-space:nowrap}
#lorHand .lor-hand-ego .pips{display:flex;gap:2px}
#lorHand .lor-hand-ego .pips i{width:4px;height:8px;background:#2a2418;border:1px solid #3d3120}
#lorHand .lor-hand-ego .pips i.on{background:var(--rr,#c9a75f);
  border-color:var(--rr,#c9a75f);box-shadow:0 0 6px var(--rr,#c9a75f)}

@media (max-width:760px){
  #vault.lor-mode .panel{width:100vw;height:100vh;
    height:calc(100vh - env(safe-area-inset-top) - env(safe-area-inset-bottom))}
  .lor-head{padding:12px 14px 10px;gap:10px}
  .lor-crest{width:36px;height:36px;font-size:16px}
  .lor-title h1{font-size:15px;letter-spacing:.22em}
  .lor-title span{font-size:6px;letter-spacing:.24em}
  .lor-head-meta{display:none}
  .lor-exit{padding:7px 9px;font-size:7px}
  .lor-screen{padding:16px 14px 40px}
  .lor-nav{padding:0 12px}
  .lor-tab{padding:9px 11px;font-size:8px;letter-spacing:.16em}
  .lor-deck{grid-template-columns:1fr}
  .lor-rec{grid-template-columns:1fr}
  .lor-entry{min-height:112px}
  .lor-breif{grid-template-columns:1fr 1fr}
  #lorHand{bottom:88px;gap:3px}
  #lorHand .lor-hand-card{width:46px;min-height:66px}
  #lorHand .lor-hand-key{display:none}
  #lorHand .lor-hand-ego{display:none}
}
      `;
      document.head.appendChild(s);
    }

    function lorEl(tag, cls, text) {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    }
    function lorBtn(cls, text, fn) {
      const b = lorEl("button", cls, text);
      b.type = "button";
      if (fn) b.addEventListener("click", function () { fn(); });
      return b;
    }
    function lorNote(text) { return lorEl("div", "lor-note", text); }
    function lorSection(label) {
      const h = lorEl("div", "lor-sect");
      h.appendChild(lorEl("span", null, label));
      return h;
    }
    function lorEmpty(text) { return lorEl("div", "lor-note", text); }
    function lorGrid(wide) { return lorEl("div", "lor-grid" + (wide ? " wide" : "")); }
    function lorDiceHtml(list) {
      return (list || []).map(function (d) {
        return "<span class='die " + d.type + "'>" + d.type.toUpperCase() +
          " " + d.min + "~" + d.max + "</span>";
      }).join("");
    }
    function lorRarityClass(r) { return "rarity-" + (r || "paperback"); }

    function lorHeader(books, pages) {
      const head = lorEl("div", "lor-head");
      head.appendChild(lorBtn("lor-crest", "✦", function () {
        lorTab = "hub"; renderLibrary();
      }));
      const title = lorEl("div", "lor-title");
      title.appendChild(lorEl("h1", null, "THE LIBRARY"));
      title.appendChild(lorEl("span", null, "BOOKS · PAGES · ATTRIBUTION"));
      head.appendChild(title);
      const meta = lorEl("div", "lor-head-meta");
      meta.innerHTML = "<b>" + books + "</b> BOOKS <i>·</i> <b>" + pages + "</b> PAGES";
      head.appendChild(meta);
      head.appendChild(lorBtn("lor-exit", "LIBRARY ▸", function () {
        lorTab = "title"; renderLibrary();
      }));
      return head;
    }

    function lorNav() {
      const wrap = lorEl("div", "lor-nav");
      for (const t of LOR_NAV) {
        const b = lorBtn("lor-tab" + (lorTab === t[0] ? " on" : ""), t[1], function () {
          lorTab = t[0]; renderLibrary();
        });
        wrap.appendChild(b);
      }
      return wrap;
    }

    function lorHubEntry(k, title, desc, meta, tab) {
      const b = lorBtn("lor-entry", "", function () {
        lorTab = tab; renderLibrary();
      });
      b.setAttribute("data-k", k);
      b.innerHTML = "<span class='n'>" + title + "</span>" +
        "<span class='d'>" + desc + "</span>" +
        "<span class='m'>" + meta + "</span>";
      return b;
    }

    function renderHub(screen, L, guests) {
      let books = 0, pages = 0, keys = 0, egos = 0, used = 0;
      for (const b of guests) if (Meta.slain[b.key]) books++;
      /* kill-earned books (misc-fixes): slaughter banks toward burnable books */
      books += (L.booksFromKills || 0);
      for (const id in L.owned) {
        pages += L.owned[id];
        if (id.indexOf("key:") === 0) keys++;
        if (id.indexOf("e:") === 0) egos++;
      }
      for (const id of L.attr) {
        const p = passiveById(id);
        if (p) used += p.cost || 0;
      }
      const budget = attrBudget();
      const kp = L.keyPage ? pageById(L.keyPage) : null;
      const ego = L.ego ? pageById(L.ego) : null;

      const hub = lorEl("div", "lor-hub");
      hub.appendChild(lorHubEntry("Ⅰ", "RECEPTION",
        "Take the stage. Review the Key Page, the deck and the E.G.O. before you descend.",
        L.deck.length + " / " + DECK_MAX + " PAGES READY", "reception"));
      hub.appendChild(lorHubEntry("Ⅱ", "BURNING BOOKS",
        "Read a guest's Book. Its Pages are the only thing that remains of it.",
        books + " BOOKS", "books"));
      hub.appendChild(lorHubEntry("Ⅲ", "KEY PAGES",
        "Wear a guest's page. Borrow its vitality, speed and passive.",
        keys + " REALIZED", "keys"));
      hub.appendChild(lorHubEntry("Ⅳ", "BATTLE DECK",
        "Nine Combat Pages fold into your rune mods beside the gun.",
        L.deck.length + " / " + DECK_MAX + " IN DECK", "deck"));
      hub.appendChild(lorHubEntry("Ⅴ", "ATTRIBUTION",
        "Borrow the passives of realized Key Pages, under a transfer budget.",
        used + " / " + budget + " COST", "attr"));
      hub.appendChild(lorHubEntry("Ⅵ", "E.G.O. PAGES",
        "Remember an Abnormality. Manifest its page at the ninth kill.",
        egos + " REALIZED", "ego"));
      screen.appendChild(hub);

      const brief = lorEl("div", "lor-brief");
      const cell = function (label, value) {
        const d = lorEl("div");
        d.innerHTML = "<span>" + label + "</span><b>" + value + "</b>";
        return d;
      };
      brief.appendChild(cell("KEY PAGE", kp ? kp.name : "— none —"));
      brief.appendChild(cell("BATTLE DECK", L.deck.length + " / " + DECK_MAX + " pages"));
      brief.appendChild(cell("E.G.O.", ego ? ego.name : "— none —"));
      brief.appendChild(cell("ATTRIBUTION", used + " / " + budget + " · " +
        L.attr.length + " / " + ATTR_MAX + " passives"));
      screen.appendChild(brief);
      screen.appendChild(lorEl("div", "lor-quote",
        "“Every guest leaves a book. Every book leaves a page. " +
        "What you wear of them is what you owe them.”"));
    }

    function renderReception(screen, L, guests) {
      const kp = L.keyPage ? pageById(L.keyPage) : null;
      const ego = L.ego ? pageById(L.ego) : null;
      if (!kp) {
        screen.appendChild(lorSection("RECEPTION · NO KEY PAGE"));
        screen.appendChild(lorNote("A reception needs a face. Burn a Book, then equip the Key Page it realizes."));
        const go = lorBtn("lor-cta", "GO TO THE BOOKS", function () { lorTab = "books"; renderLibrary(); });
        screen.appendChild(go);
        return;
      }
      const rec = lorEl("div", "lor-rec");

      const left = lorEl("div", "lor-pane");
      const s = kp.stats;
      left.innerHTML = "<div class='kpname'>" + kp.name + "</div>" +
        "<div class='kpby'>KEY PAGE · " + RARITY[kp.rarity].name + " · " + kp.range.toUpperCase() + "</div>" +
        "<div class='lor-stats'>" +
          "<div class='lor-stat'><b>" + s.hp + "</b><span>VITALITY</span></div>" +
          "<div class='lor-stat'><b>" + s.stagger + "</b><span>STAGGER</span></div>" +
          "<div class='lor-stat'><b>" + s.speed[0] + "~" + s.speed[1] + "</b><span>SPEED</span></div>" +
          "<div class='lor-stat'><b>×" + s.resist.slash + "</b><span>SLASH RES.</span></div>" +
        "</div>" +
        "<div class='pas'><b>" + kp.passive.name + "</b> — " + describeMods(kp.passive.mods) + "</div>";
      rec.appendChild(left);

      const right = lorEl("div", "lor-pane");
      right.appendChild(lorEl("h3", null, "BATTLE DECK · " + L.deck.length + " / " + DECK_MAX));
      const fan = lorEl("div", "lor-fan");
      if (!L.deck.length) {
        fan.appendChild(lorEl("div", "lor-note", "The deck is empty. Nine pages may be equipped."));
      } else {
        for (let i = 0; i < L.deck.length; i++) {
          const cp = pageById(L.deck[i]);
          if (!cp) continue;
          const mini = lorEl("div", "lor-mini");
          mini.style.setProperty("--rot", ((i - (L.deck.length - 1) / 2) * 4) + "deg");
          mini.innerHTML = "<span class='cost'>" + cp.cost + "</span>" +
            "<span class='cn'>" + cp.name + "</span>";
          fan.appendChild(mini);
        }
      }
      right.appendChild(fan);
      right.appendChild(lorEl("div", "lor-rec-list",
        "<b>E.G.O.</b> " + (ego ? ego.name + " · " + ego.floor : "none equipped") +
        "<br><b>ATTRIBUTION</b> " + (L.attr.length ? L.attr.map(function (id) {
          const p = passiveById(id); return p ? p.name : id;
        }).join(" · ") : "no passives borrowed")));
      rec.appendChild(right);
      screen.appendChild(rec);

      const go = lorBtn("lor-cta go", "DESCEND ▸", function () {
        try {
          if (typeof closeVault === "function") closeVault();
          if (typeof openModeChoice === "function") openModeChoice();
          else if (typeof startGame === "function") startGame();
        } catch (e) {}
      });
      screen.appendChild(go);
    }

    function renderBooks(screen, L, guests) {
      let selected = 0;
      for (const k in lorBurnSel) if (lorBurnSel[k]) selected++;

      const tb = lorEl("div", "lor-toolbar");
      const filters = [["all", "ALL"], ["paperback", "PAPERBACK"], ["hardcover", "HARDCOVER"],
        ["limited", "LIMITED"], ["objet", "OBJET D'ART"]];
      for (const f of filters) {
        tb.appendChild(lorBtn("lor-chip" + (lorBookFilter === f[0] ? " on" : ""), f[1], function () {
          lorBookFilter = f[0]; renderLibrary();
        }));
      }
      tb.appendChild(lorEl("span", "lor-spacer"));
      tb.appendChild(lorEl("span", "lor-count", selected + " SELECTED"));
      const burn = lorBtn("lor-cta", "BURN " + (selected ? "×" + selected : "SELECTED"), function () {
        if (!selected) { toast("select a book to burn"); return; }
        let draws = [], names = [];
        for (const k in lorBurnSel) {
          if (!lorBurnSel[k]) continue;
          const d = burnBook(k);
          if (!d) continue;
          draws = draws.concat(d);
          const g = guestByKey(k);
          names.push(g ? g.name : k);
        }
        lorBurnSel = {};
        lorReveal = { names: names, draws: draws };
        renderLibrary();
      });
      burn.disabled = selected === 0;
      tb.appendChild(burn);
      screen.appendChild(tb);

      const grid = lorGrid();
      let shown = 0;
      for (const b of guests) {
        const slain = !!Meta.slain[b.key];
        const r = rarityOf(b);
        if (lorBookFilter !== "all" && r !== lorBookFilter) continue;
        shown++;
        const pool = slain ? ensurePool(L, b.key) : null;
        const left = pool ? poolLeft(pool) : 0;
        const burns = typeof L.burned[b.key] === "number" ? L.burned[b.key] : (L.burned[b.key] ? 1 : 0);
        const sel = !!lorBurnSel[b.key];
        const card = lorBtn("lor-book " + lorRarityClass(r) + (sel ? " sel" : "") +
          (slain ? "" : " locked"), "", function () {
          if (!slain) return;
          lorBurnSel[b.key] = !lorBurnSel[b.key];
          renderLibrary();
        });
        card.innerHTML = "<span class='ck'>✦</span>" +
          "<span class='r'>" + (slain ? RARITY[r].name : "UNDISCOVERED") + "</span>" +
          "<span class='g'>" + (b.glyph || "▤") + "</span>" +
          "<span class='nm'>" + b.name + "</span>" +
          "<span class='mt'>" + (slain
            ? left + " PAGES IN POOL" + (burns ? " · BURNED ×" + burns : "")
            : "SLAY THIS GUEST TO CLAIM ITS BOOK") + "</span>";
        grid.appendChild(card);
      }
      if (!shown) grid.appendChild(lorEmpty("No books of this grade have been realized."));
      screen.appendChild(grid);

      /* ---------- slaughter books ----------
         Pages bought with kill weight, not with a guest's life. */
      const slaughterBooks = (L.booksFromKills || 0);
      if (slaughterBooks > 0) {
        const ssec = lorEl("div", "lor-section");
        ssec.appendChild(lorEl("h3", null, "BOOKS FROM SLAUGHTER"));
        const sp = lorEl("div", "lor-note");
        sp.textContent = "Spend a slaughtered book to draw " + BURN_DRAWS + " pages from the pooled drops of every realized guest — " + slaughterBooks + " book" + (slaughterBooks === 1 ? "" : "s") + " banked.";
        ssec.appendChild(sp);
        const sb = lorBtn("lor-btn", "BURN A SLAUGHTER BOOK", function () {
          const draws = burnSlaughterBook();
          if (!draws) { toast("no pages left to draw"); return; }
          lorLastDraw = { key: "slaughter", draws: draws };
          renderLibrary();
        });
        ssec.appendChild(sb);
        screen.appendChild(ssec);
      }

      if (lorLastDraw && lorLastDraw.draws && lorLastDraw.draws.length) {
        const e = lorLastDraw.key === "slaughter" ? null : guestByKey(lorLastDraw.key);
        const counts = {};
        for (const id of lorLastDraw.draws) counts[id] = (counts[id] || 0) + 1;
        const parts = [];
        for (const id in counts) {
          const pg = pageById(id);
          parts.push((pg ? pg.name : id) + (counts[id] > 1 ? " ×" + counts[id] : ""));
        }
        screen.appendChild(lorSection("PREVIOUS BURN · " + (lorLastDraw.key === "slaughter" ? "SLAUGHTER BOOK" : e ? e.name : "?")));
        screen.appendChild(lorNote(parts.join(" · ")));
      }
    }

    function lorCombatCard(cp, o) {
      o = o || {};
      const b = lorBtn("lor-card " + lorRarityClass(cp.rarity) +
        (o.inDeck ? " in-deck" : "") + (o.barred ? " barred" : ""), "", o.onClick);
      b.innerHTML = "<span class='cost'>" + cp.cost + "</span>" +
        "<span class='rng'>" + cp.range.toUpperCase() + "</span>" +
        "<span class='cn'>" + cp.name + "</span>" +
        "<span class='dice'>" + lorDiceHtml(cp.dice) + "</span>" +
        "<span class='tx'>" + describeMods(cp.mods) + "</span>" +
        "<span class='ft'>" + (o.foot || "") + "</span>";
      return b;
    }

    function renderDeck(screen, L, guests) {
      const kp = L.keyPage ? pageById(L.keyPage) : null;
      const deckWrap = lorEl("div", "lor-deck");

      const pane = lorEl("div", "lor-pane");
      pane.appendChild(lorEl("h3", null, "BATTLE DECK · " + L.deck.length + " / " + DECK_MAX));
      const slots = lorEl("div", "lor-slots");
      for (let i = 0; i < DECK_MAX; i++) {
        const id = L.deck[i];
        if (id) {
          const cp = pageById(id);
          const slot = lorBtn("lor-slot filled", "", function () {
            removeDeck(id); renderLibrary();
          });
          slot.innerHTML = "<span class='sx'>✕</span><span class='sc'>" +
            (cp ? cp.cost : "?") + "</span><span class='sn'>" +
            (cp ? cp.name : id) + "</span>";
          slots.appendChild(slot);
        } else {
          const slot = lorEl("div", "lor-slot empty", "+");
          slots.appendChild(slot);
        }
      }
      pane.appendChild(slots);
      pane.appendChild(lorEl("div", "lor-deck-note",
        kp ? "KEY PAGE RANGE · " + kp.range.toUpperCase() +
          (kp.range === "melee" ? " · RANGED PAGES BARRED"
            : kp.range === "rangedonly" ? " · MELEE PAGES BARRED" : "")
          : "NO KEY PAGE · ANY RANGE · STATS DO NOT FOLD UNTIL ONE IS WORN"));
      const clear = lorBtn("lor-cta ghost", "CLEAR DECK", function () {
        L.deck = []; metaSave(); recalcLocal(); renderLibrary();
      });
      clear.style.marginTop = "10px";
      pane.appendChild(clear);
      deckWrap.appendChild(pane);

      const right = lorEl("div", "lor-pane");
      const tb = lorEl("div", "lor-toolbar");
      tb.style.marginBottom = "12px";
      for (const f of [["all", "ALL"], ["melee", "MELEE"], ["ranged", "RANGED"]]) {
        tb.appendChild(lorBtn("lor-chip" + (lorPageFilter === f[0] ? " on" : ""), f[1], function () {
          lorPageFilter = f[0]; renderLibrary();
        }));
      }
      tb.appendChild(lorEl("span", "lor-spacer"));
      tb.appendChild(lorEl("span", "lor-count", "CLICK A PAGE TO ADD · CLICK A SLOT TO REMOVE"));
      right.appendChild(tb);

      let found = 0;
      for (const b of guests) {
        const list = combatForGuest(b).filter(function (cp) {
          if ((L.owned[cp.id] || 0) <= 0) return false;
          if (lorPageFilter !== "all" && cp.range !== lorPageFilter) return false;
          return true;
        });
        if (!list.length) continue;
        found += list.length;
        right.appendChild(lorSection(b.name + " · " + list.length + " PAGE" + (list.length === 1 ? "" : "S")));
        const grid = lorGrid();
        for (const cp of list) {
          const n = deckCopies(L, cp.id);
          const legal = legalInDeck(L, cp.id);
          const max = copyMaxFor(cp.id);
          grid.appendChild(lorCombatCard(cp, {
            inDeck: n > 0, barred: !legal,
            foot: n > 0 ? "<b>IN DECK " + n + " / " + max + "</b>"
              : RARITY[cp.rarity || "paperback"].name + " · OWNED ×" + L.owned[cp.id],
            onClick: function () {
              const err = addDeck(cp.id);
              if (err) toast(err);
              renderLibrary();
            },
          }));
        }
        right.appendChild(grid);
      }
      if (!found) {
        right.appendChild(lorEmpty("BURN A BOOK TO REALIZE ITS COMBAT PAGES."));
      }
      deckWrap.appendChild(right);
      screen.appendChild(deckWrap);
    }

    /* a Key Page card, Library-style: click the card and its four corner
       buttons pop out in place (★ favorite · ✦ attribution · ◎ appearance
       projection · ✕ clear deck); click the centre again to equip/unequip.
       No separate options screen — the card IS the menu. */
    function keyCardEl(L, kp, topLabel, byline) {
      const eq = L.keyPage === kp.id;
      const open = lorKeyOpt === kp.id;
      const s = kp.stats;
      const card = lorEl("div", "lor-key " + lorRarityClass(kp.rarity) + (eq ? " eq" : "") + (open ? " open" : ""));
      const face = lorBtn("kp-face", "", function () {
        if (!open) { lorKeyOpt = kp.id; renderLibrary(); return; }
        /* the Red Mist's Page stays sealed until her Reception is won */
        if (!eq && kp.id === "libkey:gebura" && !((L.owned[kp.id] || 0) > 0)) {
          toast("SEALED \u00b7 WIN THE RECEPTION OF THE RED MIST");
          return;
        }
        L.keyPage = eq ? null : kp.id;
        /* equipping the Red Mist's Page puts RED MIST on stage */
        if (!eq && kp.id === "libkey:gebura" && CHARS.redmist && ltOwned("redmist")) ltSelect("redmist");
        L.deck = L.deck.filter(function (pid) { return legalInDeck(L, pid); });
        metaSave(); recalcLocal(); renderLibrary();
      });
      face.title = open ? (eq ? "click to unequip" : "click to equip") : "click for options";
      face.innerHTML =
        "<div class='top'><span>" + topLabel +
          "</span><span class='tag'>" + (eq ? "EQUIPPED" : RARITY[kp.rarity].name) + "</span></div>" +
        "<h3>" + kp.name + "</h3>" +
        "<div class='by'>" + byline + "</div>" +
        "<div class='lor-stats'>" +
          "<div class='lor-stat'><b>" + s.hp + "</b><span>VITALITY</span></div>" +
          "<div class='lor-stat'><b>" + s.stagger + "</b><span>STAGGER</span></div>" +
          "<div class='lor-stat'><b>" + s.speed[0] + "~" + s.speed[1] + "</b><span>SPEED</span></div>" +
          "<div class='lor-stat'><b>" + s.range.toUpperCase() + "</b><span>RANGE</span></div>" +
        "</div>" +
        "<div class='pas'><b>" + kp.passive.name + "</b> — " + describeMods(kp.passive.mods) + "</div>" +
        (eq ? "<div class='eqline'>◆ EQUIPPED · DECK RANGE " + s.range.toUpperCase() + "</div>" : "") +
        (open ? "<span class='kp-centerhint'>" + (eq ? "◆ EQUIPPED<small>click to unequip</small>"
          : (kp.id === "libkey:gebura" && !((L.owned[kp.id] || 0) > 0))
            ? "SEALED<small>win the reception of the red mist</small>"
            : "EQUIP IT<small>click the centre</small>") + "</span>" : "");
      card.appendChild(face);
      if (open) {
        const corner = function (pos, icon, label, cls, fn) {
          const b = lorBtn("kpcorner " + pos + (cls ? " " + cls : ""), icon, fn);
          b.title = label;
          card.appendChild(b);
        };
        corner("tl", L.favs[kp.id] ? "★" : "☆", "favorite", L.favs[kp.id] ? "on" : "", function () {
          if (L.favs[kp.id]) delete L.favs[kp.id]; else L.favs[kp.id] = true;
          metaSave(); renderLibrary();
        });
        corner("tr", "✦", "passive attribution", "", function () {
          lorKeyOpt = null; lorTab = "attr"; renderLibrary();
        });
        corner("bl", "◎", "appearance projection", L.projOff ? "off" : "", function () {
          L.projOff = !L.projOff;
          metaSave(); renderLibrary();
          toast(L.projOff ? "projection hidden" : "projection shown");
        });
        corner("br", "✕", "clear deck", "", function () {
          L.deck = []; metaSave(); recalcLocal(); renderLibrary();
          toast("deck cleared");
        });
      }
      return card;
    }

    function renderKeys(screen, L, guests) {
      const owned = guests.filter(function (b) { return (L.owned["key:" + b.key] || 0) > 0; });
      const tb = lorEl("div", "lor-toolbar");
      for (const f of [["all", "ALL"], ["guest", "GUESTS"], ["warden", "WARDENS"]]) {
        tb.appendChild(lorBtn("lor-chip" + (lorKeyFilter === f[0] ? " on" : ""), f[1], function () {
          lorKeyFilter = f[0]; renderLibrary();
        }));
      }
      tb.appendChild(lorEl("span", "lor-spacer"));
      tb.appendChild(lorEl("span", "lor-count", (owned.length + Object.keys(LIBKEY_OF).filter(function (cid) { return (L.owned["libkey:" + cid] || 0) > 0; }).length) + " KEY PAGES REALIZED"));
      screen.appendChild(tb);

      /* Patron Key Pages — realized from the first descent, never burned */
      if (lorKeyFilter !== "guest") {
        const patrons = Object.keys(LIBKEY_OF).map(libKeyPageFor).filter(Boolean);
        if (patrons.length) {
          screen.appendChild(lorSection("PATRON KEY PAGES"));
          const pgrid = lorEl("div", "lor-keys");
          for (const pkp of patrons) {
            const ps = pkp.stats;
            const fl = LT_FLOORS.find(function (f) { return f.patron === pkp.key; });
            const who = ((CHARS[pkp.key] && CHARS[pkp.key].name) || pkp.key).toUpperCase();
            pgrid.appendChild(keyCardEl(L, pkp, "PATRON KEY PAGE",
              who + (fl ? " · FLOOR OF " + fl.name.toUpperCase() : "") +
              " · OWNED ×" + (L.owned[pkp.id] || 0) +
              ((pkp.key === "gebura" && !((L.owned[pkp.id] || 0) > 0)) ? " · SEALED \u2014 WON FROM HER RECEPTION" : "") +
              " · RESIST ×" + ps.resist.slash + "/" + ps.resist.pierce + "/" + ps.resist.blunt));
          }
          screen.appendChild(pgrid);
        }
      }

      if (!owned.length) {
        screen.appendChild(lorEmpty("BURN A BOOK TO REALIZE ITS KEY PAGE."));
        return;
      }
      const grid = lorEl("div", "lor-keys");
      let shown = 0;
      for (const b of owned) {
        if (lorKeyFilter === "guest" && b.tier === "boss") continue;
        if (lorKeyFilter === "warden" && b.tier !== "boss") continue;
        shown++;
        const kp = keyPageForGuest(b);
        const s = kp.stats;
        grid.appendChild(keyCardEl(L, kp,
          b.tier === "boss" ? "WARDEN KEY PAGE" : "GUEST KEY PAGE",
          "OWNED ×" + L.owned[kp.id] + " · RESIST ×" + s.resist.slash +
          "/" + s.resist.pierce + "/" + s.resist.blunt));
      }
      if (!shown) grid.appendChild(lorEmpty("No Key Pages of this kind have been realized."));
      screen.appendChild(grid);
    }

    function renderPassives(screen, L) {
      const felled = bossesFelled();
      const budget = attrBudget();
      let used = 0;
      for (const id of L.attr) {
        const p = passiveById(id);
        if (p) used += p.cost || 0;
      }
      const kp = L.keyPage ? pageById(L.keyPage) : null;

      const head = lorEl("div", "lor-attr-head");
      const meter = lorEl("div", "lor-meter");
      const fill = lorEl("i");
      fill.style.width = Math.max(0, Math.min(100, budget ? used / budget * 100 : 0)) + "%";
      meter.appendChild(fill);
      head.appendChild(meter);
      head.appendChild(lorEl("div", "num", "TRANSFER COST " + used + " / " + budget));
      const slots = lorEl("div", "slots");
      for (let i = 0; i < ATTR_MAX; i++) {
        const sl = lorEl("div", "aslot" + (i < L.attr.length ? " on" : ""), i < L.attr.length ? "✦" : "");
        slots.appendChild(sl);
      }
      head.appendChild(slots);
      screen.appendChild(head);

      if (kp && kp.passive) {
        screen.appendChild(lorSection("KEY PAGE PASSIVE · FREE · " + kp.passive.name));
        screen.appendChild(lorNote(describeMods(kp.passive.mods)));
      }

      if (!felled) {
        screen.appendChild(lorNote("ATTRIBUTION UNLOCKS WHEN A WARDEN FALLS (URBAN PLAGUE)."));
        return;
      }
      const pool = allPassives().list.filter(function (pas) {
        if ((L.owned["key:" + pas.key] || 0) <= 0) return false;
        return !(kp && kp.passive && pas.id === kp.passive.id);
      });
      if (!pool.length) {
        screen.appendChild(lorNote("REALIZE MORE KEY PAGES TO BORROW THEIR PASSIVES."));
        return;
      }
      screen.appendChild(lorSection("BORROWED PASSIVES · " + L.attr.length + " / " + ATTR_MAX));
      const grid = lorEl("div", "lor-passes");
      for (const pas of pool) {
        const on = L.attr.indexOf(pas.id) >= 0;
        const over = !on && used + (pas.cost || 0) > budget;
        const room = on || L.attr.length < ATTR_MAX;
        const card = lorBtn("lor-pass" + (on ? " on" : "") + (over || !room ? " no" : ""), "", function () {
          if (on) L.attr.splice(L.attr.indexOf(pas.id), 1);
          else if (!room) toast("all four passive slots are full");
          else if (over) toast("not enough transfer cost");
          else L.attr.push(pas.id);
          metaSave(); recalcLocal(); renderLibrary();
        });
        card.innerHTML = "<span class='pt'>" + pas.name + "<span class='pc'>COST " +
          (pas.cost || 0) + "</span></span>" +
          "<span class='pm'>" + describeMods(pas.mods) + "</span>" +
          "<span class='pf'>" + (on ? "✦ ATTRIBUTED" : over ? "OVER BUDGET" :
            !room ? "NO FREE SLOT" : "CLICK TO BORROW") + "</span>";
        grid.appendChild(card);
      }
      screen.appendChild(grid);
    }

    function renderEgo(screen, L, guests) {
      const owned = guests.filter(function (b) { return (L.owned["e:" + b.key] || 0) > 0; });
      screen.appendChild(lorSection("E.G.O. PAGES · ONE EQUIPPED · MANIFESTS AT 9 KILLS"));
      if (!owned.length) {
        screen.appendChild(lorEmpty("BURN A WARDEN'S BOOK TO REALIZE ITS E.G.O. PAGE."));
        return;
      }
      const grid = lorEl("div", "lor-egos");
      for (const b of owned) {
        const ego = egoForGuest(b);
        if (!ego) continue;
        const eq = L.ego === ego.id;
        const card = lorBtn("lor-ego " + lorRarityClass("objet") + (eq ? " eq" : ""), "", function () {
          L.ego = eq ? null : ego.id;
          metaSave(); recalcLocal(); renderLibrary();
        });
        card.style.setProperty("--rr", ego.color || "#c9a75f");
        card.innerHTML = "<span class='eg'>" + ego.glyph + "</span>" +
          "<h3>" + ego.name + "</h3>" +
          "<div class='ab'>" + ego.ab + "</div>" +
          "<div class='fl'>" + ego.floor + " · " + (eq ? "◆ EQUIPPED" : "OBJET D'ART") + "</div>" +
          "<div class='tx'>" + describeMods(ego.mods) +
            " · manifests a damaging ring at 9 kills</div>";
        grid.appendChild(card);
      }
      screen.appendChild(grid);
    }

    function lorRevealCard(id) {
      const pg = pageById(id);
      if (!pg) return null;
      const r = rarityOfPage(id);
      const card = lorEl("div", "lor-rcard " + lorRarityClass(r));
      card.innerHTML = "<span class='cost'>" + (pg.cost != null ? pg.cost : "✦") + "</span>" +
        "<span class='cn'>" + pg.name + "</span>" +
        "<span class='rr'>" + RARITY[r].name + "</span>" +
        "<span class='tx'>" + (pg.kind === "ego" ? pg.ab + " · " + pg.floor
          : pg.kind === "key" ? pg.desc : diceText(pg.dice)) + "</span>";
      return card;
    }

    function renderReveal() {
      const old = document.getElementById("lorReveal");
      if (old) old.remove();
      if (!lorReveal) return;
      const o = lorEl("div", "lor-reveal");
      o.id = "lorReveal";
      o.appendChild(lorEl("h2", null, "THE BOOK IS READ"));
      o.appendChild(lorEl("div", "sub", lorReveal.names.join(" · ") + " · " +
        lorReveal.draws.length + " PAGES REALIZED"));
      const cards = lorEl("div", "cards");
      for (const id of lorReveal.draws) {
        const c = lorRevealCard(id);
        if (c) cards.appendChild(c);
      }
      o.appendChild(cards);
      o.appendChild(lorBtn("lor-cta", "TAKE THE PAGES", function () {
        lorReveal = null; renderLibrary();
      }));
      document.body.appendChild(o);
    }

    /* the hand of pages at the bottom of a live descent */
    function renderHand() {
      let d = document.getElementById("lorHand");
      if (!d) {
        d = lorEl("div");
        d.id = "lorHand";
        document.body.appendChild(d);
      }
      let live = false;
      try { live = (typeof Game !== "undefined") && Game.state === "play"; } catch (e) {}
      if (!live) { d.classList.remove("on"); return; }
      let L = null;
      try { L = (Meta.lor && typeof Meta.lor === "object") ? Meta.lor : null; } catch (e) {}
      const deck = (L && Array.isArray(L.deck)) ? L.deck : [];
      if (!deck.length) { d.classList.remove("on"); return; }
      const kp = L.keyPage ? pageById(L.keyPage) : null;
      const ego = L.ego ? pageById(L.ego) : null;
      let charge = 0;
      try { const lp = localPlayer(); charge = (lp && lp.lorCharge) || 0; } catch (e) {}
      let html = "<div class='lor-hand-key'><span>" + (kp ? kp.name : "NO KEY PAGE") +
        "</span><b>DECK " + deck.length + " / " + DECK_MAX + "</b></div>";
      const shown = deck.slice(0, 5);
      for (let i = 0; i < shown.length; i++) {
        const cp = pageById(shown[i]);
        if (!cp) continue;
        const rot = (i - (shown.length - 1) / 2) * 3;
        html += "<div class='lor-hand-card' style='--rot:" + rot + "deg'>" +
          "<span class='cost'>" + cp.cost + "</span>" +
          "<span class='cn'>" + cp.name + "</span>" +
          "<span class='rng'>" + cp.range.toUpperCase() + "</span></div>";
      }
      if (deck.length > shown.length) {
        html += "<div class='lor-hand-more'>+" + (deck.length - shown.length) + "</div>";
      }
      if (ego) {
        const need = ego.charge || 9;
        let pips = "";
        for (let i = 0; i < need; i++) pips += "<i class='" + (i < charge ? "on" : "") + "'></i>";
        html += "<div class='lor-hand-ego' style='--rr:" + (ego.color || "#c9a75f") + "'>" +
          "<span>" + ego.name + "</span><div class='pips'>" + pips + "</div></div>";
      }
      d.innerHTML = html;
      d.classList.add("on");
    }

    function renderLibrary() {
      installLorStyle();
      const grid = document.getElementById("libraryGrid");
      if (!grid) return;
      const L = lorState();
      const guests = BESTIARY.filter(function (b) { return b.tier === "enemy" || b.tier === "boss"; });
      let pages = 0, books = 0;
      for (const id in L.owned) pages += L.owned[id];
      for (const b of guests) if (Meta.slain[b.key]) books++;
      grid.innerHTML = "";
      if (lorTab === "title") {
        renderLibraryTitle(grid, L, guests);
        renderHand();
        return;
      }
      if (lorTab === "invitation") {
        renderInvitationChoice(grid, L, guests);
        renderHand();
        return;
      }
      const root = lorEl("div", "lor-ui");
      root.appendChild(lorHeader(books, pages));
      root.appendChild(lorNav());
      const screen = lorEl("div", "lor-screen");
      if (lorTab === "reception") renderReception(screen, L, guests);
      else if (lorTab === "books") renderBooks(screen, L, guests);
      else if (lorTab === "keys") renderKeys(screen, L, guests);
      else if (lorTab === "deck") renderDeck(screen, L, guests);
      else if (lorTab === "attr") renderPassives(screen, L);
      else if (lorTab === "ego") renderEgo(screen, L, guests);
      else renderHub(screen, L, guests);
      root.appendChild(screen);
      grid.appendChild(root);
      renderReveal();
    }

    /* ---------- LoR-style title screen (mockup layout: main view ⇄ pages menu) ---------- */

    let ltOpen = false;          // false = main screen · true = the pages menu (opened by clicking the character)
    let ltFloorSel = null;       // selected floor (key of LT_FLOORS); null = the floor of the equipped Librarian
    let ltRunesChar = null;      // last Floor-of-Runes warden, restored when you click that floor again
    let ltCostFilter = -1;       // combat pages cost chip (-1 = all, 4 = "4+")
    let ltSearch = "";
    let ltPgScroll = 0;

    const LT_STYLE_ID = "ltStyle";
    function installTitleStyle() {
      if (document.getElementById(LT_STYLE_ID)) return;
      const s = document.createElement("style");
      s.id = LT_STYLE_ID;
      s.textContent = `
    .lt-shell{position:fixed;inset:0;z-index:5;display:flex;flex-direction:column;overflow:hidden;
      background:radial-gradient(900px 600px at 50% 0%,rgba(122,94,48,.16),transparent 62%),#0b0907;
      color:#d8c9a8;font-family:"Courier New",ui-monospace,Menlo,Consolas,monospace}
    .lt-view{position:relative;flex:1 1 0;min-height:0;display:grid;
      grid-template-columns:minmax(120px,22%) minmax(0,1fr) minmax(210px,30%)}

    /* banner: diagonal floor strip, seal segments along its lower edge (kept in both views) */
    .lt-banner{position:absolute;left:0;top:0;width:min(48vw,440px);height:215px;
      overflow:hidden;pointer-events:none;z-index:3}
    .lt-bar{position:absolute;left:-80px;top:92px;width:520px;height:64px;
      transform:rotate(-24deg);transform-origin:0 100%;background:#12b366}
    .lt-bar-txt{position:absolute;left:96px;top:6px;display:flex;flex-direction:column;line-height:1.25}
    .lt-bar-txt b{font:700 16px Georgia,serif;letter-spacing:.06em}
    .lt-bar-txt span{font-size:12px;letter-spacing:.1em}
    .lt-seals{position:absolute;left:80px;width:340px;bottom:0;height:12px;display:flex;gap:2px;background:rgba(0,0,0,.45)}
    .lt-seals i{flex:1;display:block}

    /* left strip */
    .lt-left{min-width:0;min-height:0;overflow-y:auto;border-right:1px solid #3f321d;padding:215px 10px 12px;
      display:flex;flex-direction:column;gap:10px}
    .lt-left.b{padding-top:150px}
    .lt-menu{display:flex;flex-direction:column;gap:6px}
    .lt-inv{appearance:none;background:none;border:0;text-align:left;cursor:pointer;
      font:400 20px Georgia,serif;letter-spacing:.04em;color:#efe3c4;padding:4px 0}
    .lt-inv:hover{color:#fff;text-decoration:underline;text-decoration-color:#d8b269}
    .lt-close{appearance:none;margin-top:auto;background:none;border:1px solid #4a3b23;flex:0 0 auto;
      color:#a99b7d;font:inherit;font-size:9px;letter-spacing:.2em;padding:8px;cursor:pointer}
    .lt-close:hover{border-color:#d8b269;color:#f6ecd0}

    /* centre */
    .lt-mid{min-width:0;min-height:0;padding:14px 18px;display:flex;flex-direction:column;justify-content:flex-end}
    .lt-note{font-size:9px;letter-spacing:.12em;color:#6f6450}
    .lt-botmid{min-width:0;min-height:0;display:flex;flex-direction:column;padding:8px 18px 12px}

    /* right column */
    .lt-right{min-width:0;min-height:0;overflow-y:auto;border-left:1px solid #3f321d;padding:10px;
      display:flex;flex-direction:column;gap:10px}
    .lt-floors{display:flex;flex-wrap:wrap;justify-content:center;gap:4px;flex:0 0 auto}
    .lt-fl{appearance:none;width:30px;height:30px;display:grid;place-items:center;cursor:pointer;padding:0;
      font:400 10px Georgia,serif;color:var(--fc);border:1px solid var(--fc);background:rgba(0,0,0,.5);transition:.12s}
    .lt-fl:hover{box-shadow:0 0 8px var(--fc)}
    .lt-fl.done{background:var(--fc);color:#0b0907}
    .lt-fl.sel{box-shadow:0 0 0 2px #0b0907,0 0 0 3px var(--fc),0 0 12px var(--fc)}
    .lt-fl.lock{opacity:.28;cursor:default}
    .lt-fl svg{display:block}
    .lt-floor-patron{text-align:center;margin-top:4px;font-size:8px;letter-spacing:.14em;color:#a89a78}
    .lt-cc.ph{cursor:default;border-style:dashed}
    .lt-cc.ph:hover{border-color:#6b562d}
    .lt-cc .qm{align-self:center;font:44px Georgia,serif;color:var(--fc,#8a7c60);opacity:.6}
    .lt-floor-sub{text-align:center;margin-top:3px;font-size:8px;letter-spacing:.26em;color:#8a7c60}
    .lt-floor-h i{color:var(--fc,#c9a75f)}
    .lt-runegrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(26px,1fr));gap:4px}
    .lt-rune{aspect-ratio:1;display:grid;place-items:center;border:1px solid #3d3120;font:13px Georgia,serif;background:#100d09}
    .lt-rune.unseen{opacity:.28;color:#6d5c3a}
    .lt-charbox{appearance:none;font:inherit;color:#cbbf9f;cursor:pointer;border:1px solid #4a3b23;flex:0 0 auto;
      background:rgba(0,0,0,.28);padding:8px 6px 6px;display:flex;flex-direction:column;
      align-items:center;gap:4px;transition:.15s}
    .lt-charbox:hover{border-color:#d8b269}
    .lt-charbox canvas{display:block}
    .lt-charbox .nm{font-size:11px;letter-spacing:.12em}
    .lt-stats{font-size:11px;line-height:1.7;letter-spacing:.06em;color:#cbbf9f}

    /* floor panel (Library-of-Ruina style: title · realization level · goals · E.G.O. page grid) */
    .lt-floor{flex:1 1 auto;min-height:0;overflow-y:auto;border:1px solid #4a3b23;padding:10px 12px;
      background:linear-gradient(180deg,rgba(40,32,20,.45),rgba(8,6,4,.72))}
    .lt-floor-h{display:flex;align-items:center;justify-content:center;gap:10px;padding-bottom:7px;
      border-bottom:1px solid #33291a;font:400 17px Georgia,serif;letter-spacing:.08em;color:#d6cdb6}
    .lt-floor-h i{font-style:normal;font-size:20px;color:#c9a75f}
    .lt-floor-lv{text-align:center;margin:8px 0 6px;font:400 22px Georgia,serif;letter-spacing:.12em;color:#e0c07a}
    .lt-goal{display:flex;gap:8px;padding:3px 0;font-size:10px;line-height:1.5;color:#c4b794}
    .lt-goal b{flex:0 0 12px;font-weight:400;color:#e0c07a}
    .lt-goal span{flex:1 1 auto;min-width:0}
    .lt-goal em{flex:0 0 auto;font-style:normal;color:#8a7c60}
    .lt-goal.done{color:#8f8466}
    .lt-aband{margin:10px 0 6px;padding-top:7px;border-top:1px solid #33291a;text-align:center;
      font:400 12px Georgia,serif;letter-spacing:.04em;color:#e6d8b6}
    .lt-egos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
    .lt-ego{appearance:none;font:inherit;cursor:pointer;min-width:0;padding:6px 4px 5px;text-align:center;
      display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-height:64px;
      color:var(--ec,#c9a75f);border:1px solid #3a2f1f;border-left:2px solid var(--ec,#c9a75f);
      background:linear-gradient(180deg,#1b1711,#0d0b08);transition:.13s}
    .lt-ego:hover{border-color:var(--ec,#c9a75f)}
    .lt-ego .g{font:20px/1 Georgia,serif;text-shadow:0 0 10px var(--ec,#c9a75f)}
    .lt-ego .n{max-width:100%;font-size:7.5px;line-height:1.25;letter-spacing:.05em;color:#d8c9a8;
      text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .lt-ego.eq{background:linear-gradient(180deg,#2a2114,#120f0a);box-shadow:0 0 12px var(--ec,#c9a75f)}
    .lt-ego.lock{cursor:default;opacity:.38;filter:grayscale(.7)}

    /* pages menu: tabs */
    .lt-tabs{display:flex;justify-content:space-around;gap:8px;padding:4px 2px 8px;
      border-bottom:1px solid #2f2517;flex:0 0 auto}
    .lt-tab{appearance:none;background:none;border:0;color:#9d8f70;font:400 15px Georgia,serif;
      letter-spacing:.04em;padding:5px 14px;cursor:pointer;transition:.12s}
    .lt-tab:hover{color:#efe3c4}
    .lt-tab.on{color:#fff3cf;text-shadow:0 0 14px rgba(229,196,124,.6);
      background:linear-gradient(90deg,transparent,rgba(126,98,48,.38),transparent)}
    .lt-tab.on::before{content:"◂";margin-right:8px;color:#d8b269}
    .lt-tab.on::after{content:"▸";margin-left:8px;color:#d8b269}
    .lt-botbody{flex:1 1 auto;min-height:0;overflow-y:auto;padding-top:14px}
    .lt-botbody.lt-fill{display:flex;flex-direction:column;overflow:hidden;padding-top:6px}

    /* characters */
    .lt-chars{display:flex;flex-wrap:wrap;gap:18px}
    .lt-cc{position:relative;appearance:none;font:inherit;cursor:pointer;width:150px;height:150px;
      background:transparent;border:1px solid #6b562d;color:#d8c9a8;display:flex;flex-direction:column;
      align-items:flex-start;justify-content:space-between;padding:10px;text-align:left;transition:.14s}
    .lt-cc::after{content:"";position:absolute;left:18%;right:18%;bottom:-1px;height:3px;background:#0b0907}
    .lt-cc:hover{border-color:#d8b269}
    .lt-cc.on{border-color:#e5c47c;box-shadow:0 0 18px rgba(229,196,124,.2),inset 0 0 0 1px rgba(229,196,124,.25)}
    .lt-cc canvas{align-self:center}
    .lt-cc .nm{font:400 12px Georgia,serif;letter-spacing:.03em}
    .lt-cc.locked{opacity:.5}
    .lt-cc .cost{font-size:9px;letter-spacing:.14em;color:#c9a75f}

    /* combat pages: the bookshelf (deck, left strip) */
    .lt-shelf{border:1px solid #4a3b23;background:linear-gradient(180deg,rgba(40,32,20,.5),rgba(8,6,4,.75));
      padding:10px;display:flex;flex-direction:column;gap:8px;flex:0 0 auto}
    .lt-shelf h3{margin:0;font:400 15px Georgia,serif;letter-spacing:.06em;color:#efe3c4;text-align:center}
    .lt-shelf .sub{text-align:center;font-size:8px;letter-spacing:.14em;color:#8d8068}
    .lt-shelfgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
    .lt-slot{position:relative;appearance:none;font:inherit;aspect-ratio:1/1;min-width:0;padding:0;overflow:hidden;
      border:1px dashed #3b2f1f;background:rgba(255,255,255,.012);color:#4c3f28;font-size:14px;
      display:flex;align-items:center;justify-content:center}
    .lt-slot.f{cursor:pointer;border-style:solid;border-color:var(--rr,#5a4826);color:#cbbf9f;
      flex-direction:column;align-items:stretch;justify-content:flex-start;
      background:linear-gradient(180deg,#1e1912,#0e0c09)}
    .lt-slot.f:hover{box-shadow:0 0 10px var(--rr,#b08d55)}
    .lt-slot .c{position:absolute;left:3px;top:3px;z-index:1;width:14px;height:14px;border-radius:50%;display:grid;
      place-items:center;border:1px solid #fff3cf;background:rgba(0,0,0,.65);color:#fff3cf;font:8px/1 Georgia,serif}
    .lt-slot .a{flex:1 1 auto;display:grid;place-items:center;font:22px Georgia,serif;color:var(--gc,#cbbf9f);
      text-shadow:0 0 10px var(--gc,#cbbf9f)}
    .lt-slot .n{padding:2px;font:400 6.5px/1.25 Georgia,serif;text-transform:uppercase;text-align:center;
      background:rgba(0,0,0,.55);color:#efe3c4;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

    /* combat pages: filters + the page pool */
    .lt-pgbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:2px 0 8px;flex:0 0 auto}
    .lt-search{flex:1 1 140px;min-width:100px;background:rgba(0,0,0,.35);border:1px solid #4a3b23;color:#e6d8b6;
      font:inherit;font-size:10px;letter-spacing:.1em;padding:6px 8px}
    .lt-search:focus{outline:none;border-color:#d8b269}
    .lt-costs{display:flex;align-items:center;gap:4px;font-size:8px;letter-spacing:.14em;color:#8d8068}
    .lt-cb{appearance:none;width:22px;height:22px;border-radius:50%;border:1px solid #6b562d;background:#12100c;
      color:#cbbf9f;font:10px Georgia,serif;cursor:pointer;padding:0}
    .lt-cb:hover{border-color:#d8b269}
    .lt-cb.on{border-color:#e5c47c;color:#fff3cf;background:rgba(126,98,48,.45);box-shadow:0 0 8px rgba(229,196,124,.35)}
    .lt-pgbar .lor-chip{padding:4px 8px;font-size:7.5px}
    .lt-pglist{flex:1 1 auto;min-height:0;overflow-y:auto;display:grid;gap:10px;align-content:start;
      grid-template-columns:repeat(auto-fill,minmax(118px,1fr));padding:4px 4px 10px 2px}
    .lt-pg{position:relative;appearance:none;font:inherit;text-align:left;cursor:pointer;min-width:0;aspect-ratio:5/7;
      padding:0;border:1px solid var(--rr,#7f9c86);background:#0d0b08;color:#cbbf9f;display:flex;
      flex-direction:column;overflow:hidden;transition:.13s}
    .lt-pg:hover{transform:translateY(-2px);box-shadow:0 6px 16px rgba(0,0,0,.55)}
    .lt-pg.in{box-shadow:0 0 0 1px var(--rr,#7f9c86),0 0 14px var(--rr,#7f9c86)}
    .lt-pg.barred{opacity:.4;filter:grayscale(.6)}
    .lt-pg .h{display:flex;align-items:center;gap:5px;padding:4px 5px;
      background:linear-gradient(90deg,var(--rr,#7f9c86),rgba(0,0,0,.6) 88%)}
    .lt-pg .c{flex:0 0 auto;width:18px;height:18px;border-radius:50%;display:grid;place-items:center;
      border:1px solid #fff3cf;background:rgba(0,0,0,.65);color:#fff3cf;font:10px/1 Georgia,serif}
    .lt-pg .n{min-width:0;font:400 9px/1.2 Georgia,serif;letter-spacing:.04em;text-transform:uppercase;
      color:#fff;text-shadow:0 1px 2px #000;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .lt-pg .a{position:relative;flex:1 1 auto;display:grid;place-items:center;font:34px Georgia,serif;
      color:var(--gc,#cbbf9f);text-shadow:0 0 18px var(--gc,#cbbf9f);
      background:radial-gradient(circle at 50% 45%,rgba(255,255,255,.07),transparent 65%),linear-gradient(160deg,#1d1914,#0a0907)}
    .lt-pg .x{position:absolute;left:5px;bottom:3px;font:11px Georgia,serif;color:#e5c47c;text-shadow:0 1px 2px #000}
    .lt-pg .t{position:absolute;right:4px;top:4px;font-size:6.5px;letter-spacing:.1em;color:#e5c47c;
      background:rgba(0,0,0,.65);padding:1px 3px}
    .lt-pg .d{display:flex;flex-wrap:wrap;gap:3px;padding:4px 5px;background:rgba(0,0,0,.6)}
    .lt-d{font-size:7px;letter-spacing:.04em;padding:1px 4px;border-left:2px solid currentColor;background:rgba(255,255,255,.05)}
    .lt-d.slash{color:#d0746a}.lt-d.pierce{color:#d8b25e}.lt-d.blunt{color:#a99bc4}
    .lt-d.block{color:#67a9c7}.lt-d.evade{color:#76c98a}
    .lt-pgnote{font-size:8px;letter-spacing:.1em;color:#8d8068}

        /* Librarian Info — Total Stat / Passive Attribution / Combat Pages,
       laid out like the game's own customization screen */
    .lt-info2{display:grid;grid-template-columns:180px minmax(0,1fr) minmax(0,1.15fr);gap:12px;
      align-items:start}
    .lt-ipanel{border:1px solid #4a3b23;background:linear-gradient(180deg,rgba(40,32,20,.45),rgba(8,6,4,.72));
      padding:10px 12px;min-width:0}
    .lt-ipanel h4{margin:0 0 8px;font:400 13px Georgia,serif;letter-spacing:.08em;color:#e0c07a;text-align:center}
    .lt-ipanel .sub{font-size:8px;letter-spacing:.14em;color:#8a7c60;text-align:center;margin:-4px 0 8px}
    .lt-irow{display:flex;justify-content:space-between;gap:10px;padding:3px 0;font-size:10px;color:#cbbf9f}
    .lt-irow b{font-weight:400;color:#f0e5c8}
    .lt-ires{display:grid;grid-template-columns:1fr 1fr;gap:2px 12px;margin-top:6px}
    .lt-ires div{display:flex;justify-content:space-between;font-size:10px;color:#cbbf9f}
    .lt-ires b{font-weight:400;color:#f0e5c8}
    .lt-ipass{display:flex;gap:10px;padding:6px 0;border-top:1px solid #33291a}
    .lt-ipass .cost{flex:0 0 18px;font:400 13px Georgia,serif;color:#e0c07a;text-align:center}
    .lt-ipass .nm{font:400 11px Georgia,serif;color:#f0e5c8}
    .lt-ipass .ds{font-size:9px;line-height:1.5;color:#a89a78}
    .lt-ipass .free{font-size:7px;letter-spacing:.18em;color:#7f9c86}
    .lt-ideck{display:flex;flex-direction:column;gap:4px}
    .lt-ideck .row{display:flex;gap:8px;align-items:baseline;font-size:10px;color:#cbbf9f;
      border:1px solid #33291a;background:rgba(0,0,0,.25);padding:5px 8px}
    .lt-ideck .c{flex:0 0 18px;height:18px;border-radius:50%;display:grid;place-items:center;
      border:1px solid #a4863f;color:#f0dfae;font:10px Georgia,serif}
    .lt-ideck .nm{flex:1 1 auto;min-width:0;color:#f0e5c8;font-family:Georgia,serif;font-size:11px;
      overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .lt-ideck .mt{font-size:8px;color:#8a7c60;white-space:nowrap}
    .lt-iempty{font-size:9px;letter-spacing:.1em;color:#8d8068;text-align:center;padding:10px 4px}
    @media (max-width:760px){.lt-info2{grid-template-columns:1fr}}

/* librarian info (old cells, unused) */
    .lt-info{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:1px;
      background:#2e2517;border:1px solid #3a2f1d;margin-bottom:14px}
    .lt-info div{background:#12100c;padding:10px 12px;min-width:0}
    .lt-info span{display:block;font-size:8px;letter-spacing:.2em;color:#8a7c60;margin-bottom:4px}
    .lt-info b{display:block;font:400 12px Georgia,serif;color:#e6d8b6;text-transform:uppercase;
      overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .lt-infobtns{display:flex;flex-wrap:wrap;gap:8px}

    @media (max-width:760px){
      .lt-view{grid-template-columns:88px minmax(0,1fr) 132px}
      .lt-inv{font-size:14px}
      .lt-bar-txt b{font-size:13px}
      .lt-fl{width:24px;height:24px;font-size:8px}
      .lt-shelfgrid{grid-template-columns:repeat(2,minmax(0,1fr))}
      .lt-slot .n{display:none}
      .lt-pglist{grid-template-columns:repeat(auto-fill,minmax(100px,1fr))}
      .lt-cc{width:112px;height:120px}
      .lt-tab{font-size:12px;padding:5px 6px}
    }
      `;
      document.head.appendChild(s);
    }


    /* ----- real character data (src/data/characters.js + mods) -----
       CHARS[id] = { name, glyph, color, cost, hp, runeSlots?, type? ... }
       selected   = Meta.char          owned = Meta.unlocked["char:<id>"]
       rune slots = runeSlotCount()    (CHARS.runeSlots || 4, from data/runes.js)   */
    function ltCharIds() { return Object.keys(CHARS); }
    function ltOwned(id) { return !!(Meta.unlocked && Meta.unlocked["char:" + id]); }
    function ltSelected() { return CHARS[Meta.char] ? Meta.char : "gunsmith"; }
    function ltSelect(id) {
      if (!ltOwned(id)) {
        toast("LOCKED \u00b7 " + CHARS[id].cost + " SOULS IN THE VAULT");
        return;
      }
      Meta.char = id;
      try { AudioFX.equip(); } catch (e) {}
      metaSave();
    }
    function ltCharInfo(id) {
      const c = CHARS[id] || {};
      const slots = (typeof runeSlotCount === "function")
        ? runeSlotCount({ char: id }) : (c.runeSlots || 4);
      const t = String((typeof charType === "function" ? charType(id) : c.type) || "ranged");
      return {
        id: id, name: c.name || id, glyph: c.glyph || "\u25c9", color: c.color || "#e8e2d0",
        hp: c.hp, slots: slots, cost: c.cost || 0, owned: ltOwned(id),
        kind: t.charAt(0).toUpperCase() + t.slice(1) + " Character",
      };
    }

    /* ----- portraits: the game's OWN silhouette for each warden -----
       Every character (Shredder's saw ring included) is drawn by cutDrawChar() on the
       main canvas. We borrow a corner of that canvas for one synchronous draw, copy it
       into the portrait <canvas>, then put the corner back — no paint can happen in
       between, so nothing flashes. Only done while on the menu / vault. */
    const ltPortraits = [];
    let ltAnimOn = false;
    let ltScratch = null;

    function ltSafeState() {
      return typeof Game !== "undefined" && (Game.state === "menu" || Game.state === "vault");
    }
    function ltPortrait(id, color, size) {
      const d = Math.max(1, window.devicePixelRatio || 1);
      const c = document.createElement("canvas");
      c.width = c.height = Math.round(size * d);
      c.style.width = c.style.height = size + "px";
      c.style.display = "block";
      c._id = id; c._size = size;
      c._color = LT_WHITE_BODY[id] ? LT_BODY_WHITE : color;
      ltPortraits.push(c);
      ltPaint(c);
      return c;
    }
    /* Reanimator is drawn in the default bone-white body, as in play (add ids here) */
    const LT_WHITE_BODY = { necromancer: 1 };
    const LT_BODY_WHITE = "#e8e2d0";
    /* per warden: [half-width of its silhouette in cutDrawChar units, x-bias of its visual centre]
       — used to scale every portrait to fill its box instead of drawing it at game size */
    const LT_BOX = { gunsmith: [17, 5], wraith: [28, 0], juggernaut: [19, 6], demolitionist: [17, 5],
      alchemist: [18, 7], shredder: [34, 0], necromancer: [18, 8], roland: [21, 5] };
    function ltPaint(c) {
      const out = c.getContext("2d");
      const S = c._size;
      out.clearRect(0, 0, c.width, c.height);
      const ok = ltSafeState() && typeof cx !== "undefined" && typeof cv !== "undefined" &&
        typeof window.cutDrawChar === "function";
      if (ok) {
        const d = (typeof DPR === "number" && DPR > 0) ? DPR : 1;
        const px = Math.ceil(S * d);
        if (!ltScratch) { ltScratch = document.createElement("canvas"); }
        if (ltScratch.width < px) { ltScratch.width = px; ltScratch.height = px; }
        const sc = ltScratch.getContext("2d");
        let drew = false;
        cx.save();
        try {
          cx.setTransform(1, 0, 0, 1, 0, 0);
          sc.clearRect(0, 0, ltScratch.width, ltScratch.height);
          sc.drawImage(cv, 0, 0, px, px, 0, 0, px, px);          // back up the corner
          cx.beginPath(); cx.rect(0, 0, px, px); cx.clip();
          cx.clearRect(0, 0, px, px);
          cx.setTransform(d, 0, 0, d, 0, 0);
          const box = LT_BOX[c._id] || [20, 4];
          const k = (S * 0.44) / box[0], rot = -0.35;
          window.cutDrawChar(S / 2 - box[1] * k * Math.cos(rot), S / 2 - box[1] * k * Math.sin(rot),
            rot, k, k, c._color, 1, 0, c._id);
          cx.setTransform(1, 0, 0, 1, 0, 0);
          out.drawImage(cv, 0, 0, px, px, 0, 0, c.width, c.height);
          drew = true;
          cx.clearRect(0, 0, px, px);
          cx.drawImage(ltScratch, 0, 0, px, px, 0, 0, px, px);   // put the corner back
        } catch (e) {}
        cx.restore();
        if (drew) return;
      }
      /* fallback: the rune glyph */
      out.fillStyle = c._color; out.textAlign = "center"; out.textBaseline = "middle";
      out.font = Math.round(c.width * 0.5) + "px Georgia,serif";
      out.fillText((CHARS[c._id] && CHARS[c._id].glyph) || "\u25c9", c.width / 2, c.height / 2);
    }
    /* keeps the saw turning (Shredder spins off the clock); stops when the screen is gone */
    function ltAnimate() {
      if (ltAnimOn) return;
      ltAnimOn = true;
      let last = 0;
      (function loop(t) {
        const live = ltPortraits.filter(function (c) { return c.isConnected; });
        if (!live.length) { ltAnimOn = false; return; }
        if (t - last > 33) { last = t; for (const c of live) ltPaint(c); }
        requestAnimationFrame(loop);
      })(0);
    }

    function ltCharBox(info, cls, onClick) {
      const b = lorBtn("lt-charbox " + cls, "", onClick);
      b.appendChild(ltPortrait(info.id, info.color, 100));
      b.appendChild(lorEl("span", "nm", info.name));
      return b;
    }

    /* ----- Librarians = the non-Ruina wardens (base game + mods) -----
       Ruina's own characters don't belong on this list: Red Mist is Gebura's
       Floor-of-Language E.G.O. ("Only Gebura can equip this"), Blue Reverberation is
       Argalia's. Add / remove ids here. */
    const LT_NOT_LIBRARIANS = { redmist: 1, argalia: 1, gebura: 1 };
    function ltLibrarianIds() {
      return ltCharIds().filter(function (id) { return !LT_NOT_LIBRARIANS[id]; });
    }

    /* ----- floor colours: each floor's own glow (Catacomb purple, Ossuary pale green,
       Hellforge orange …) tints its seal segment and, for the highest floor, the banner */
    function ltFloorColor(i) {
      const f = (typeof FLOORS !== "undefined" && FLOORS[i]) || null;
      return (f && f.wallGlow) || "#9d6bff";
    }
    function ltRgb(h) {
      h = String(h).replace("#", "");
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
    }
    function ltShade(h, k) {
      const c = ltRgb(h).map(function (v) { return Math.max(0, Math.min(255, Math.round(v * k))); });
      return "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")";
    }
    function ltLum(h) {
      const c = ltRgb(h);
      return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
    }

    /* ----- THE LIBRARY'S FLOORS (Library of Ruina) -----
       Ten floors, one per Sephirah, ordered Malkuth → Keter like the game's own floor row,
       plus RUNEGUN's own "Floor of Runes" first. Floor names / Sephirot come from the
       project's floor table (SYSTEMS.md); colours are each Sephirah's glow on the tree. */
    const LT_FLOORS = [
      { key: "runes",   name: "Runes",                  seph: "RUNEGUN",   color: "#c9a75f", ruina: false },
      { key: "history", name: "History",                seph: "Malkuth",   color: "#d8b061", ruina: true },
      { key: "tech",    name: "Technological Sciences", seph: "Yesod",     color: "#6a72ff", ruina: true },
      { key: "lit",     name: "Literature",             seph: "Hod",       color: "#ff9a2a", ruina: true },
      { key: "art",     name: "Art",                    seph: "Netzach",   color: "#34c45a", ruina: true },
      { key: "nat",     name: "Natural Sciences",       seph: "Tiphereth", color: "#f0b13c", ruina: true },
      { key: "lang",    name: "Language",               seph: "Gebura",    color: "#e8453a", ruina: true },
      { key: "soc",     name: "Social Sciences",        seph: "Chesed",    color: "#3d84ff", ruina: true },
      { key: "phil",    name: "Philosophy",             seph: "Binah",     color: "#c98f33", ruina: true },
      { key: "rel",     name: "Religion",               seph: "Hokma",     color: "#b9bcc6", ruina: true },
      { key: "gen",     name: "General Works",          seph: "Keter",     color: "#eceef2", ruina: true },
    ];
    /* every Ruina floor has its own Patron Librarian (its Sephirah — Roland on General Works).
       Picking the floor equips that Patron if they exist as a warden; the Floor of Runes
       holds RUNEGUN's own wardens. A Patron without a registered character (id = lower-case
       name, e.g. "gebura") shows as "not yet in the Library" and equips nothing. */
    LT_FLOORS.forEach(function (f) {
      if (!f.ruina) return;
      f.patron = f.key === "gen" ? "roland" : f.seph.toLowerCase();
      f.pname = f.key === "gen" ? "Roland" : f.seph;
    });
    function ltCharFloorKey(id) {
      for (const f of LT_FLOORS) if (f.patron === id) return f.key;
      return "runes";
    }
    const LT_ICON = {
      history: "<path d='M4 20h16M6 20V10l6-5 6 5v10M10 20v-5h4v5'/>",
      tech: "<circle cx='12' cy='12' r='3.5'/><path d='M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1'/>",
      lit: "<path d='M3 6c3-1.3 6-1.1 9 1 3-2.1 6-2.3 9-1v13c-3-1.3-6-1.1-9 1-3-2.1-6-2.3-9-1zM12 7v13'/>",
      art: "<path d='M6 4h12c0 5-2 8-6 8S6 9 6 4zM12 12v6M8 20h8'/>",
      nat: "<path d='M12 3v18M7 8h10M9 21h6'/>",
      lang: "<path d='M12 3l2.2 3.2V15h-4.4V6.2zM7.5 15h9M12 15v6'/>",
      soc: "<circle cx='12' cy='12' r='8'/><path d='M4 12h16M12 4c3.2 3.2 3.2 12.8 0 16M12 4c-3.2 3.2-3.2 12.8 0 16'/>",
      phil: "<path d='M12 4l9 16H3z'/><circle cx='12' cy='14' r='2'/>",
      rel: "<path d='M12 20V9M12 10C9.5 6 5.5 5.5 3 8c2.3.8 4.2 2.6 5.2 5.4M12 10c2.5-4 6.5-4.5 9-2-2.3.8-4.2 2.6-5.2 5.4'/>",
      gen: "<path d='M4 18h16M4 18L3 7l5 4 4-6 4 6 5-4-1 11'/>",
    };
    function ltFloorIcon(f, size) {
      if (!LT_ICON[f.key]) return "<span style='font:" + Math.round(size * 1.1) + "px Georgia,serif'>\u16b1</span>";
      return "<svg viewBox='0 0 24 24' width='" + size + "' height='" + size + "' fill='none' stroke='currentColor' " +
        "stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'>" + LT_ICON[f.key] + "</svg>";
    }
    function ltFloorCur() {
      const want = ltFloorSel || ltCharFloorKey(ltSelected());
      for (const f of LT_FLOORS) if (f.key === want) return f;
      return LT_FLOORS[0];
    }
    /* click a floor: a Ruina floor equips its Patron; the Floor of Runes brings your warden back */
    function ltPickFloor(f) {
      ltFloorSel = f.key; ltPgScroll = 0;
      const cur = ltSelected();
      if (f.ruina) {
        if (ltCharFloorKey(cur) === "runes") ltRunesChar = cur;
        if (CHARS[f.patron] && ltOwned(f.patron)) ltSelect(f.patron);
      } else if (ltCharFloorKey(cur) !== "runes") {
        const back = (ltRunesChar && CHARS[ltRunesChar] && ltOwned(ltRunesChar)) ? ltRunesChar : "gunsmith";
        if (CHARS[back]) ltSelect(back);
      }
      renderLibrary();
    }
    /* E.G.O. pages that belong to a Ruina floor (EGO_OF carries "FLOOR OF …") */
    function ltFloorEgoKeys(f) {
      if (!f.ruina) return [];
      const want = "FLOOR OF " + f.name.toUpperCase();
      return Object.keys(EGO_OF).filter(function (k) { return EGO_OF[k].floor === want; });
    }
    function ltFloorLibrarians(f) {
      if (f.ruina) return CHARS[f.patron] ? [f.patron] : [];
      return ltLibrarianIds().filter(function (id) { return ltCharFloorKey(id) === "runes"; });
    }

    function ltEgoTile(L, ego) {
      const owned = (L.owned[ego.id] || 0) > 0;
      const eq = L.ego === ego.id;
      const t = lorBtn("lt-ego" + (eq ? " eq" : "") + (owned ? "" : " lock"), "", function () {
        if (!owned) return;
        L.ego = eq ? null : ego.id;
        metaSave(); recalcLocal(); renderLibrary();
      });
      t.style.setProperty("--ec", ego.color || "#c9a75f");
      t.title = owned ? ego.name + " \u00b7 " + ego.ab + " \u00b7 " + ego.floor : "burn this Warden's Book to realize it";
      t.innerHTML = "<span class='g'>" + (owned ? ego.glyph : "?") + "</span>" +
        "<span class='n'>" + (owned ? ego.name : "\u2014") + "</span>";
      return t;
    }

    /* the floor selection row — Floor of Runes, then Malkuth → Keter */
    function ltFloorRow(L) {
      const row = lorEl("div", "lt-floors");
      for (const f of LT_FLOORS) {
        const keys = ltFloorEgoKeys(f);
        let have = 0;
        for (const k of keys) if ((L.owned["e:" + k] || 0) > 0) have++;
        const done = keys.length > 0 && have === keys.length;
        const b = lorBtn("lt-fl" + (done ? " done" : "") + (f.key === ltFloorCur().key ? " sel" : ""), "", function () {
          ltPickFloor(f);
        });
        b.style.setProperty("--fc", f.color);
        b.title = "Floor of " + f.name + " \u00b7 " + f.seph;
        b.innerHTML = ltFloorIcon(f, 17);
        row.appendChild(b);
      }
      return row;
    }

    /* FLOOR PANEL — for the selected floor: title, realization level, goals, page grid.
       Floor of Runes: goals about runes + the rune grid. A Ruina floor: its E.G.O. pages. */
    function ltFloorPanel(L, f) {
      const box = lorEl("div", "lt-floor");
      const head = lorEl("div", "lt-floor-h");
      head.style.setProperty("--fc", f.color);
      head.innerHTML = "<i>" + ltFloorIcon(f, 20) + "</i><span>Floor of " + f.name + "</span>";
      box.appendChild(head);
      box.appendChild(lorEl("div", "lt-floor-sub", f.seph.toUpperCase()));
      box.appendChild(lorEl("div", "lt-floor-patron", f.ruina
        ? "PATRON LIBRARIAN \u00b7 " + f.pname.toUpperCase() +
          (CHARS[f.patron] ? (Meta.char === f.patron ? " \u00b7 EQUIPPED" : "") : " \u00b7 NOT YET IN THE LIBRARY")
        : "THE WARDENS OF RUNEGUN"));

      const goals = [];
      const grid = lorEl("div", "lt-egos");
      let gridTitle = "E.G.O. Page";
      if (!f.ruina) {
        const ids = (typeof RUNE_IDS !== "undefined") ? RUNE_IDS : Object.keys(RUNES);
        const seen = ids.filter(function (id) { return Meta.runesSeen && Meta.runesSeen[id]; }).length;
        goals.push(["Carve every rune", seen, ids.length]);
        goals.push(["Put down a Warden", Math.min(1, bossesFelled()), 1]);
        gridTitle = "Runes \u00b7 " + seen + " / " + ids.length;
        grid.className = "lt-runegrid";
        for (const id of ids) {
          const r = RUNES[id], on = !!(Meta.runesSeen && Meta.runesSeen[id]);
          const t = lorEl("div", "lt-rune" + (on ? "" : " unseen"), on ? (r.glyph || "\u25c6") : "?");
          if (on) { t.style.color = r.color || "#e6d8b6"; t.title = r.name || id; }
          grid.appendChild(t);
        }
      } else {
        const keys = ltFloorEgoKeys(f);
        let have = 0;
        for (const k of keys) if ((L.owned["e:" + k] || 0) > 0) have++;
        if (keys.length) goals.push(["Realize this floor's E.G.O. pages", have, keys.length]);
        goals.push(["Put down a Warden", Math.min(1, bossesFelled()), 1]);
        for (const k of keys) {
          const entry = guestByKey(k);
          const ego = entry ? egoForGuest(entry) : null;
          if (ego) grid.appendChild(ltEgoTile(L, ego));
        }
      }

      let doneN = 0;
      for (const g of goals) if (g[1] >= g[2]) doneN++;
      box.appendChild(lorEl("div", "lt-floor-lv", ["I", "II", "III", "IV"][Math.min(3, doneN)]));
      for (const g of goals) {
        const done = g[1] >= g[2];
        const row = lorEl("div", "lt-goal" + (done ? " done" : ""));
        row.innerHTML = "<b>" + (done ? "\u2713" : "!") + "</b><span>" + g[0] + "</span><em>" +
          (done ? "Complete" : g[1] + "/" + g[2]) + "</em>";
        box.appendChild(row);
      }
      box.appendChild(lorEl("div", "lt-aband", gridTitle));
      if (f.ruina && !grid.childNodes.length) {
        box.appendChild(lorEl("div", "lt-pgnote", "NO E.G.O. PAGES OF THIS FLOOR ARE IN THE LIBRARY YET."));
      } else {
        box.appendChild(grid);
      }
      return box;
    }

    /* the guest a page belongs to (for its glyph / colour) */
    function ltPageGuest(id) {
      const p = parseId(id);
      return p ? guestByKey(p.key) : null;
    }

    /* COMBAT BOOKSHELF — the nine deck slots as a 3×3 shelf (left strip) */
    function ltShelf(L) {
      const kp = L.keyPage ? pageById(L.keyPage) : null;
      const box = lorEl("div", "lt-shelf");
      box.appendChild(lorEl("h3", null, kp ? kp.name : "No Key Page"));
      box.appendChild(lorEl("div", "sub", "DECK " + L.deck.length + " / " + DECK_MAX +
        (kp ? " \u00b7 " + kp.range.toUpperCase() : "")));
      const grid = lorEl("div", "lt-shelfgrid");
      for (let i = 0; i < DECK_MAX; i++) {
        const id = L.deck[i];
        const cp = id ? pageById(id) : null;
        if (!cp) { grid.appendChild(lorEl("div", "lt-slot", "+")); continue; }
        const g = ltPageGuest(id);
        const slot = lorBtn("lt-slot f " + lorRarityClass(cp.rarity), "", function () {
          removeDeck(id); renderLibrary();
        });
        slot.title = cp.name + " \u2014 click to remove";
        if (g && g.color) slot.style.setProperty("--gc", g.color);
        slot.innerHTML = "<span class='c'>" + cp.cost + "</span><span class='a'>" + ((g && g.glyph) || "\u25a4") +
          "</span><span class='n'>" + cp.name + "</span>";
        grid.appendChild(slot);
      }
      box.appendChild(grid);
      box.appendChild(lorBtn("lor-cta ghost", "EMPTY BOOKSHELF", function () {
        L.deck = []; metaSave(); recalcLocal(); renderLibrary();
      }));
      return box;
    }

    /* COMBAT PAGES — search + cost/range filters over the pages you own; click to shelve */
    function ltCombat(body, L, guests) {
      body.classList.add("lt-fill");
      const bar = lorEl("div", "lt-pgbar");
      const search = document.createElement("input");
      search.type = "text"; search.className = "lt-search"; search.placeholder = "Search...";
      search.value = ltSearch;
      bar.appendChild(search);

      const costs = lorEl("div", "lt-costs");
      costs.appendChild(lorEl("span", null, "COST"));
      const cbs = [];
      [0, 1, 2, 3, 4].forEach(function (n) {
        const b = lorBtn("lt-cb" + (ltCostFilter === n ? " on" : ""), n === 4 ? "4+" : String(n), function () {
          ltCostFilter = ltCostFilter === n ? -1 : n;
          cbs.forEach(function (x) { x[1].classList.toggle("on", ltCostFilter === x[0]); });
          fill();
        });
        cbs.push([n, b]); costs.appendChild(b);
      });
      bar.appendChild(costs);

      const chips = [];
      for (const f of [["all", "ALL"], ["melee", "MELEE"], ["ranged", "RANGED"]]) {
        const b = lorBtn("lor-chip" + (lorPageFilter === f[0] ? " on" : ""), f[1], function () {
          lorPageFilter = f[0];
          chips.forEach(function (x) { x[1].classList.toggle("on", lorPageFilter === x[0]); });
          fill();
        });
        chips.push([f[0], b]); bar.appendChild(b);
      }
      body.appendChild(bar);

      const list = lorEl("div", "lt-pglist");
      body.appendChild(list);

      function fill() {
        list.innerHTML = "";
        const q = ltSearch.trim().toLowerCase();
        let found = 0;
        for (const b of guests) {
          for (const cp of combatForGuest(b)) {
            if ((L.owned[cp.id] || 0) <= 0) continue;
            if (lorPageFilter !== "all" && cp.range !== lorPageFilter) continue;
            if (ltCostFilter >= 0 && (ltCostFilter === 4 ? cp.cost < 4 : cp.cost !== ltCostFilter)) continue;
            if (q && cp.name.toLowerCase().indexOf(q) < 0 && b.name.toLowerCase().indexOf(q) < 0) continue;
            found++;
            const n = deckCopies(L, cp.id);
            const legal = legalInDeck(L, cp.id);
            const card = lorBtn("lt-pg " + lorRarityClass(cp.rarity) + (n ? " in" : "") + (legal ? "" : " barred"), "",
              function () {
                ltPgScroll = list.scrollTop;
                const err = addDeck(cp.id);
                if (err) toast(err);
                renderLibrary();
              });
            card.title = cp.name + " \u2014 " + cp.range.toUpperCase() + " \u2014 " + diceText(cp.dice) +
              " \u2014 " + describeMods(cp.mods);
            if (b.color) card.style.setProperty("--gc", b.color);
            let dice = "";
            for (const dd of cp.dice.slice(0, 3)) {
              dice += "<span class='lt-d " + dd.type + "'>" + dd.min + "~" + dd.max + "</span>";
            }
            if (cp.dice.length > 3) dice += "<span class='lt-d'>+" + (cp.dice.length - 3) + "</span>";
            card.innerHTML = "<span class='h'><span class='c'>" + cp.cost + "</span><span class='n'>" + cp.name + "</span></span>" +
              "<span class='a'>" + (b.glyph || "\u25a4") + "<span class='x'>\u00d7" + L.owned[cp.id] + "</span>" +
              (n ? "<span class='t'>IN DECK " + n + "/" + copyMaxFor(cp.id) + "</span>" : "") + "</span>" +
              "<span class='d'>" + dice + "</span>";
            list.appendChild(card);
          }
        }
        if (!found) list.appendChild(lorEl("div", "lt-pgnote",
          q || ltCostFilter >= 0 || lorPageFilter !== "all" ? "NO PAGES MATCH." : "BURN A BOOK TO REALIZE ITS COMBAT PAGES."));
      }
      search.addEventListener("input", function () { ltSearch = search.value; fill(); });
      fill();
      requestAnimationFrame(function () { list.scrollTop = ltPgScroll; });
    }

    function renderLibraryTitle(screen, L, guests) {
      installTitleStyle();
      ltPortraits.length = 0;
      const kp = L.keyPage ? pageById(L.keyPage) : null;
      const ego = L.ego ? pageById(L.ego) : null;

      const floors = (typeof FLOORS !== "undefined" && Array.isArray(FLOORS)) ? FLOORS : [];
      const bestDepth = (Meta.bests && Meta.bests.depth) | 0;
      const nF = floors.length || 5;
      const fIdx = floors.length ? bestDepth % floors.length : 0;
      const loopNo = floors.length ? Math.floor(bestDepth / floors.length) : 0;
      const selIdx = fIdx;
      const floorName = floors[selIdx] ? floors[selIdx].name : "The Catacomb";
      let cleared = 0;
      for (let i = 0; i < floors.length; i++) if (Meta.slain["boss:" + i]) cleared++;

      const selId = ltSelected();
      const sel = ltCharInfo(selId);

      const shell = lorEl("div", "lt-shell");

      /* ---- banner (both views): floor name + one seal segment per floor, in that floor's colour ---- */
      const banner = lorEl("div", "lt-banner");
      const bar = lorEl("div", "lt-bar");
      /* Roland's floor is grey books and pale light: as the selected Librarian the banner takes the Floor of General Works palette */
  const curCol = selId === "roland" ? "#7a7f8a" : ltFloorColor(selIdx);
      bar.style.background = "linear-gradient(180deg," + ltShade(curCol, 1.1) + "," + ltShade(curCol, 0.7) + ")";
      bar.style.boxShadow = "0 0 24px " + curCol + "55";
      const ink = ltLum(curCol) > 0.55 ? "#101408" : "#fff";
      bar.innerHTML = "<div class='lt-bar-txt' style='color:" + ink + "'><b>" + floorName + "+" + (loopNo + 1) + "</b>" +
        "<span>" + cleared + "/" + nF + " Seals</span></div>";
      const strip = lorEl("div", "lt-seals");
      for (let i = 0; i < nF; i++) {
        const done = !!Meta.slain["boss:" + i];
        const seg = document.createElement("i");
        seg.style.background = ltFloorColor(i);
        seg.style.opacity = done ? "1" : (i === selIdx ? "0.7" : "0.22");
        seg.title = floors[i] ? floors[i].name : "";
        strip.appendChild(seg);
      }
      bar.appendChild(strip);
      banner.appendChild(bar);
      shell.appendChild(banner);

      const view = lorEl("div", "lt-view");
      const left = lorEl("div", "lt-left" + (ltOpen ? " b" : ""));
      const right = lorEl("div", "lt-right");
      right.appendChild(ltFloorRow(L));
      right.appendChild(ltCharBox(sel, "", function () { ltOpen = !ltOpen; renderLibrary(); }));

      let mid;
      if (!ltOpen) {
        /* ===== view A: the main Library screen ===== */
        const menu = lorEl("div", "lt-menu");
        menu.appendChild(lorBtn("lt-inv", "Invitations", function () { lorTab = "invitation"; renderLibrary(); }));
        menu.appendChild(lorBtn("lt-inv", "Burn Books", function () { lorTab = "books"; renderLibrary(); }));
        left.appendChild(menu);
        left.appendChild(lorBtn("lt-close", "\u25c2 CLOSE", function () { try { closeLibrary(); } catch (e) {} }));
        mid = lorEl("div", "lt-mid");
        mid.appendChild(lorEl("div", "lt-note",
          (selId === "roland" ? "Floor of General Works \u00b7 " : "") +
          (kp ? "Key page: " + kp.name : "No key page") + " \u00b7 E.G.O.: " + (ego ? ego.name : "none") +
          " \u00b7 Deck: " + L.deck.length + " / " + DECK_MAX));
        right.appendChild(ltFloorPanel(L, ltFloorCur()));
      } else {
        /* ===== view B: the pages menu — replaces the main screen ===== */
        if (lorLibTab === "combat") left.appendChild(ltShelf(L));
        left.appendChild(lorBtn("lt-close", "\u25c2 BACK", function () { ltOpen = false; renderLibrary(); }));

        mid = lorEl("div", "lt-botmid");
        const tabs = lorEl("div", "lt-tabs");
        for (const t of [["chars", "Characters"], ["combat", "Combat Pages"],
                         ["keys", "Key Pages"], ["info", "Librarian Info"]]) {
          tabs.appendChild(lorBtn("lt-tab" + (lorLibTab === t[0] ? " on" : ""), t[1], function () {
            lorLibTab = t[0]; ltPgScroll = 0; renderLibrary();
          }));
        }
        mid.appendChild(tabs);

        const body = lorEl("div", "lt-botbody");
        if (lorLibTab === "chars") {
          const wrap = lorEl("div", "lt-chars");
          const fl = ltFloorCur(), roster = ltFloorLibrarians(fl);
          if (!roster.length && fl.ruina) {
            const ph = lorEl("div", "lt-cc locked ph");
            ph.style.setProperty("--fc", fl.color);
            ph.innerHTML = "<span class='qm'>?</span><span class='nm'>" + fl.pname + "</span>" +
              "<span class='cost'>NOT YET IN THE LIBRARY</span>";
            wrap.appendChild(ph);
          }
          for (const id of roster) {
            const ci = ltCharInfo(id);
            const card = lorBtn("lt-cc" + (id === selId ? " on" : "") + (ci.owned ? "" : " locked"), "", function () {
              ltSelect(id); renderLibrary();
            });
            card.appendChild(ltPortrait(id, ci.color, 88));
            card.appendChild(lorEl("span", "nm", ci.name));
            if (!ci.owned) card.appendChild(lorEl("span", "cost", ci.cost + " \u25c6"));
            wrap.appendChild(card);
          }
          body.appendChild(wrap);
        } else if (lorLibTab === "combat") {
          ltCombat(body, L, guests);
        } else if (lorLibTab === "keys") {
          renderKeys(body, L, guests);
        } else {
          let books = 0, pages = 0;
          for (const b of guests) if (Meta.slain[b.key]) books++;
          for (const id in L.owned) pages += L.owned[id];
          /* Librarian Info, like the game's own screen: who this is, their
             Total Stat under the equipped Key Page, every passive riding
             along (own + attributed, with transfer costs), and the exact
             Combat Pages in the deck. */
          const info2 = lorEl("div", "lt-info2");
          const resWord = v => (v <= 0.5 ? "Endured" : v <= 1 ? "Normal" : v <= 1.5 ? "Weak" : "Fatal");
          const irow = function (box, a, b) {
            const r = lorEl("div", "lt-irow");
            r.innerHTML = "<span>" + a + "</span><b>" + b + "</b>";
            box.appendChild(r);
          };

          /* --- Total Stat --- */
          const statBox = lorEl("div", "lt-ipanel");
          statBox.appendChild(lorEl("h4", "", "Total Stat"));
          if (sel) statBox.appendChild(lorEl("div", "sub", sel.name + (selId === "roland" ? " · FLOOR OF GENERAL WORKS" : "")));
          if (kp && kp.stats) {
            const s = kp.stats;
            irow(statBox, "Vitality", s.hp);
            irow(statBox, "Stagger", s.stagger);
            irow(statBox, "Speed", s.speed[0] + "~" + s.speed[1]);
            irow(statBox, "Range", s.range.toUpperCase());
            const res = lorEl("div", "lt-ires");
            for (const t of ["slash", "pierce", "blunt"]) {
              const cell = lorEl("div");
              cell.innerHTML = "<span>" + t + "</span><b>×" + s.resist[t] + " " + resWord(s.resist[t]) + "</b>";
              res.appendChild(cell);
            }
            statBox.appendChild(res);
            irow(statBox, "Folds into", describeMods(kp.statsMods));
            statBox.appendChild(lorEl("div", "sub", kp.name));
          } else {
            irow(statBox, "Vitality", sel ? sel.hp : "—");
            irow(statBox, "Rune slots", sel ? sel.slots : "—");
            irow(statBox, "Kind", sel ? sel.kind : "—");
            statBox.appendChild(lorEl("div", "lt-iempty", "NO KEY PAGE EQUIPPED"));
          }
          irow(statBox, "E.G.O.", ego ? ego.name : "none");
          info2.appendChild(statBox);

          /* --- Passive Attribution --- */
          const passBox = lorEl("div", "lt-ipanel");
          passBox.appendChild(lorEl("h4", "", "Passive Attribution"));
          let used = 0;
          const passRow = function (name, cost, mods, free) {
            const r = lorEl("div", "lt-ipass");
            r.innerHTML = "<span class='cost'>" + cost + "</span><span>" +
              "<span class='nm'>" + name + "</span><br><span class='ds'>" + describeMods(mods) + "</span>" +
              (free ? "<br><span class='free'>KEY PAGE PASSIVE · FREE</span>" : "") + "</span>";
            passBox.appendChild(r);
          };
          if (kp && kp.passive) passRow(kp.passive.name, kp.passive.cost || 0, kp.passive.mods, true);
          for (const pid of L.attr) {
            const pas = passiveById(pid);
            if (!pas) continue;
            used += pas.cost || 0;
            passRow(pas.name, pas.cost || 0, pas.mods, false);
          }
          if (!kp && !L.attr.length) passBox.appendChild(lorEl("div", "lt-iempty", "NO PASSIVES RIDING ALONG"));
          irow(passBox, "Transfer cost", used + " / " + attrBudget());
          irow(passBox, "Books · Pages owned", books + " · " + pages);
          info2.appendChild(passBox);

          /* --- Combat Pages (the deck, exactly as dealt) --- */
          const deckBox = lorEl("div", "lt-ipanel");
          deckBox.appendChild(lorEl("h4", "", "Combat Pages"));
          deckBox.appendChild(lorEl("div", "sub", "DECK " + L.deck.length + " / " + DECK_MAX));
          const deckList = lorEl("div", "lt-ideck");
          const counts = {}, order = [];
          for (const id of L.deck) {
            if (!counts[id]) { counts[id] = 0; order.push(id); }
            counts[id]++;
          }
          for (const id of order) {
            const cp = pageById(id);
            if (!cp) continue;
            const row = lorEl("div", "row");
            row.title = diceText(cp.dice) + " · " + describeMods(cp.mods);
            row.innerHTML = "<span class='c'>" + cp.cost + "</span>" +
              "<span class='nm'>" + cp.name + (counts[id] > 1 ? " ×" + counts[id] : "") + "</span>" +
              "<span class='mt'>" + cp.range.toUpperCase() + " · " + diceText(cp.dice) + "</span>";
            deckList.appendChild(row);
          }
          if (!order.length) deckList.appendChild(lorEl("div", "lt-iempty", "THE DECK IS EMPTY — BUILD IT IN COMBAT PAGES."));
          deckBox.appendChild(deckList);
          info2.appendChild(deckBox);
          body.appendChild(info2);
          const btns = lorEl("div", "lt-infobtns");
          for (const t of [["books", "BURN BOOKS"], ["attr", "ATTRIBUTION"],
                           ["ego", "E.G.O. PAGES"], ["reception", "RECEPTION"]]) {
            btns.appendChild(lorBtn("lor-cta ghost", t[1], function () { lorTab = t[0]; renderLibrary(); }));
          }
          body.appendChild(btns);
        }
        mid.appendChild(body);

        const st = lorEl("div", "lt-stats");
        st.innerHTML = "Runeslots " + sel.slots + "<br>Hp " + sel.hp + "<br>" + sel.kind +
          "<br><br>KEY PAGE \u00b7 " + (kp ? kp.name : "none") + "<br>E.G.O. \u00b7 " + (ego ? ego.name : "none");
        right.appendChild(st);
      }

      view.appendChild(left);
      view.appendChild(mid);
      view.appendChild(right);
      shell.appendChild(view);
      screen.appendChild(shell);
      ltAnimate();
    }

    /* ---------- THE RECEPTION OF THE RED MIST ----------
       The invitation marked RED MIST is no longer a costume change: Kali
       herself takes the floor as a 1v1 boss duelist — no waves, no pack —
       fighting with her own kit answered back at the player: cleaves, a
       dash slash, Great Split: Vertical columns, a Retaliate counter die,
       and below a third of her vitality E.G.O. MANIFESTED (full-circle
       cleaves + the Horizontal mass sweep). Putting her down REALIZES
       THE RED MIST'S PAGE: until the reception is won, the patron page
       stays sealed in the Library (lorState skips its auto-own, the card
       refuses to equip, and an equipped copy is cleared on load). */
    const RM_RECEPTION_PAGE = "libkey:gebura";
    function rmNormAng(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
    function rmBossPhaseOf(e) {
      const f = (e && e.maxHp > 0) ? clamp(e.hp / e.maxHp, 0, 1) : 1;
      return f > 0.66 ? 1 : f > 0.5 ? 2 : 3;
    }

    function rmBossInit(e) {
      e.phase = "stalk"; e.pt = 0.9; e.cd = 0; e.aim = 0;
      e.dashCd = 1.8; e.splitT = 3.6; e.horizT = 4.5;
      e.counterT = 2.5; e.counterReady = false;
      e.swingT = 0; e.swingDir = 0; e.lockAim = 0;
      e.dashHit = false; e.touchCd = 0; e.egoShown = false;
    }

    function rmBossCleave(e, phase) {
      const ego = phase >= 3;
      const arc = ego ? TAU : 2.4;
      const range = 168;
      const dmg = phase === 1 ? 20 : phase === 2 ? 22 : 24;
      const aim = e.lockAim;
      let hitAny = false;
      for (const p of alivePlayers()) {
        if (dist2(e.x, e.y, p.x, p.y) > (range + p.r) ** 2) continue;
        if (arc < TAU - 0.01 && Math.abs(rmNormAng(angTo(e.x, e.y, p.x, p.y) - aim)) > arc / 2) continue;
        hurtPlayer(p, dmg, e);
        hitAny = true;
      }
      e.swingT = 0.24; e.swingDir = aim;
      Game.shake = Math.max(Game.shake, hitAny ? 7 : 3);
      try { AudioFX.shoot(); } catch (err) {}
      if (particles.length < 460) {
        const n = ego ? 18 : 10;
        for (let k = 0; k < n; k++) {
          const a = aim + (arc >= TAU - 0.01 ? (k / n) * TAU : -arc / 2 + (k / n) * arc);
          particles.push({ x: e.x + Math.cos(a) * range * 0.7, y: e.y + Math.sin(a) * range * 0.7,
            vx: Math.cos(a) * rnd(140, 320), vy: Math.sin(a) * rnd(140, 320),
            t: 0, life: rnd(0.18, 0.4), r: rnd(1.5, 3.5), color: pick(["#ff2b3d", "#ff8a8f", "#fff3c8"]) });
        }
      }
      return hitAny;
    }

    /* E.G.O. MANIFESTED — one door in: the HP floor, a normal phase change,
       or a would-be killing blow all arrive here once per reception */
    function rmManifestBoss(e) {
      if (!e || e.egoShown) return;
      e.egoShown = true;
      e.phase = "stalk"; e.pt = 0.35; e.vx = 0; e.vy = 0;
      toast("E.G.O. MANIFESTED \u2014 THE RED MIST RISES");
      if (typeof floatText === "function") floatText(e.x, e.y - 56, "E.G.O. MANIFESTED", "#ff2b3d", 18);
      Game.shake = Math.max(Game.shake, 10);
      try { AudioFX.bossRoar(); } catch (err) {}
    }

    function rmBossAI(e, dt) {
      const P = nearestPlayer(e.x, e.y);
      if (!P) { e.vx = e.vy = 0; return; }
      e.phase = e.phase || "stalk";
      e.pt -= dt; e.cd -= dt;
      if (e.dashCd > 0) e.dashCd -= dt;
      if (e.splitT > 0) e.splitT -= dt;
      if (e.horizT > 0) e.horizT -= dt;
      if (e.touchCd > 0) e.touchCd -= dt;
      if (e.swingT > 0) e.swingT = Math.max(0, e.swingT - dt);
      e.counterT -= dt;
      if (e.counterT <= 0) { e.counterT = 7; e.counterReady = true; }

      const ph = rmBossPhaseOf(e);
      e.bossPhase = ph;
      const ego = ph >= 3;
      if (ego && !e.egoShown) {
        e.egoShown = true;
        toast("E.G.O. MANIFESTED \u2014 THE RED MIST RISES");
        if (typeof floatText === "function") floatText(e.x, e.y - 56, "E.G.O. MANIFESTED", "#ff2b3d", 18);
        Game.shake = Math.max(Game.shake, 10);
        try { AudioFX.bossRoar(); } catch (err) {}
      }
      const d = Math.sqrt(dist2(e.x, e.y, P.x, P.y));
      const angP = angTo(e.x, e.y, P.x, P.y);
      const spdMul = (ego ? 1.28 : 1) * (e.slowMul || 1);

      /* face the quarry outside of committed wind-ups */
      if (e.phase === "stalk" || e.phase === "recover" || e.phase === "dash")
        e.aim += rmNormAng(angP - e.aim) * Math.min(1, dt * 7);
      else e.aim = e.lockAim;

      /* incidental touch — turns away clean hits, never a shredder */
      if (d < e.r + P.r + 2 && e.touchCd <= 0) {
        e.touchCd = 0.7;
        hurtPlayer(P, 12, e);
      }

      if (e.phase === "stalk") {
        e.pt -= 0; /* pt already ticked above */
        if (d > 175) { e.vx = Math.cos(angP) * e.speed * spdMul; e.vy = Math.sin(angP) * e.speed * spdMul; }
        else if (d < 105) { e.vx = -Math.cos(angP) * e.speed * 0.45 * spdMul; e.vy = -Math.sin(angP) * e.speed * 0.45 * spdMul; }
        else {
          const strafe = Math.sin(Game.time * 1.1 + e.id) * 0.55;
          e.vx = (-Math.sin(angP) * strafe + Math.cos(angP) * 0.25) * e.speed * spdMul;
          e.vy = (Math.cos(angP) * strafe + Math.sin(angP) * 0.25) * e.speed * spdMul;
        }
        if (e.pt <= 0) {
          if (ego && e.horizT <= 0 && d < 300) {
            e.phase = "horizWind"; e.pt = 0.5; e.horizT = 5.5;
          } else if (ph >= 2 && e.splitT <= 0 && d < 460) {
            e.phase = "splitWind"; e.pt = 0.6;
            e.splitX = P.x; e.splitY = P.y; e.splitT = 6.2 - ph;
          } else if (d > 340 && e.dashCd <= 0) {
            e.phase = "dash"; e.pt = 0.34; e.dashAng = angP; e.dashHit = false;
            e.dashCd = ego ? 2.2 : 3.2;
            try { AudioFX.dash(); } catch (err) {}
          } else if (d < 235) {
            e.phase = "wind"; e.pt = ph === 1 ? 0.46 : 0.36;
            e.lockAim = e.aim; e.second = ph >= 2;
          } else e.pt = 0.16;
        }
      } else if (e.phase === "wind") {
        e.vx = Math.cos(e.lockAim) * 26; e.vy = Math.sin(e.lockAim) * 26;
        if (e.pt <= 0) {
          rmBossCleave(e, ph);
          if (e.second) { e.phase = "recover2"; e.pt = 0.46; e.second = false; }
          else { e.phase = "recover"; e.pt = ego ? 0.55 : 0.85; }
        }
      } else if (e.phase === "recover2") {
        e.vx *= 0.8; e.vy *= 0.8;
        if (e.pt <= 0) {
          e.lockAim = e.aim;
          rmBossCleave(e, ph);
          e.phase = "recover"; e.pt = ego ? 0.6 : 0.95;
        }
      } else if (e.phase === "recover") {
        e.vx = Math.cos(angP) * e.speed * 0.35 * spdMul;
        e.vy = Math.sin(angP) * e.speed * 0.35 * spdMul;
        if (e.pt <= 0) { e.phase = "stalk"; e.pt = ego ? 0.18 : 0.34; }
      } else if (e.phase === "dash") {
        e.vx = Math.cos(e.dashAng) * 640 * (e.slowMul || 1);
        e.vy = Math.sin(e.dashAng) * 640 * (e.slowMul || 1);
        if (!e.dashHit && d < e.r + P.r + 8) {
          e.dashHit = true;
          hurtPlayer(P, 18, e);
        }
        if (e.pt <= 0) {
          if (d < 240) { e.phase = "wind"; e.pt = 0.36; e.lockAim = e.aim; e.second = ph >= 2; }
          else { e.phase = "stalk"; e.pt = 0.26; }
        }
      } else if (e.phase === "splitWind") {
        e.vx = e.vy = 0;
        if (e.pt > 0.34) { e.splitX = P.x; e.splitY = P.y; }
        if (e.pt <= 0) {
          const hx = e.splitX, hy = e.splitY;
          for (const p of alivePlayers()) {
            if (Math.abs(p.x - hx) < 46 + p.r && Math.abs(p.y - hy) < 235 + p.r) hurtPlayer(p, 30, e);
          }
          Game.shake = Math.max(Game.shake, 12);
          try { AudioFX.slam(); } catch (err) {}
          if (typeof floatText === "function") floatText(hx, hy - 20, "GREATER SPLIT", "#ff2b3d", 15);
          if (particles.length < 460) for (let k = 0; k < 22; k++) {
            particles.push({ x: hx + rnd(-42, 42), y: hy + rnd(-230, 230),
              vx: rnd(-60, 60), vy: rnd(-160, -40), t: 0, life: rnd(0.25, 0.55),
              r: rnd(2, 4.5), color: pick(["#ff2b3d", "#a3122a", "#7d0d1a", "#fff3c8"]) });
          }
          e.phase = "recover"; e.pt = 1.0;
        }
      } else if (e.phase === "horizWind") {
        e.vx = e.vy = 0;
        if (e.pt <= 0) {
          for (const p of alivePlayers()) {
            if (dist2(e.x, e.y, p.x, p.y) < (242 + p.r) ** 2) hurtPlayer(p, 24, e);
          }
          if (typeof shockwaves !== "undefined") shockwaves.push({ x: e.x, y: e.y, r: 10, max: 242, speed: 620, dmg: 0, hostile: false, hitSet: new Set(), color: "#ff2b3d", owner: e });
          Game.shake = Math.max(Game.shake, 11);
          try { AudioFX.nova(); } catch (err) {}
          if (typeof floatText === "function") floatText(e.x, e.y - 44, "GREATER SPLIT", "#ff2b3d", 14);
          e.phase = "recover"; e.pt = 0.9;
        }
      }
    }

    /* Kali, drawn as an enemy: long red hair, dark Fixer coat, heterochromatic
       eyes (pale grey-blue right, amber left), Mimicry raised / sweeping, and
       the E.G.O. plume once she manifests. Telegraphs paint under the body. */
    function drawRmBossBody(g, e, aimA) {
      const aim = (typeof e.aim === "number") ? e.aim : aimA;
      const ph = e.bossPhase || rmBossPhaseOf(e);
      const ego = ph >= 3;
      const now = (typeof Game !== "undefined" && typeof Game.time === "number") ? Game.time : 0;
      const s = Math.max(1.4, (e.r || 26) / 13);
      const flash = e.hitFlash > 0;

      g.save();
      /* telegraphs */
      if (e.phase === "wind" || e.phase === "recover2") {
        const arc = ego ? TAU : 2.4;
        const pulse = 0.16 + 0.10 * Math.sin(now * 22);
        g.fillStyle = "rgba(255,45,60," + pulse.toFixed(3) + ")";
        g.beginPath(); g.moveTo(0, 0);
        if (arc >= TAU - 0.01) g.arc(0, 0, 168, 0, TAU);
        else g.arc(0, 0, 168, e.lockAim - arc / 2, e.lockAim + arc / 2);
        g.closePath(); g.fill();
        g.strokeStyle = "rgba(255,120,120,0.75)"; g.lineWidth = 2;
        g.beginPath();
        if (arc >= TAU - 0.01) g.arc(0, 0, 168, 0, TAU);
        else g.arc(0, 0, 168, e.lockAim - arc / 2, e.lockAim + arc / 2);
        g.stroke();
      } else if (e.phase === "splitWind") {
        const dx = (e.splitX || e.x) - e.x, dy = (e.splitY || e.y) - e.y;
        const pulse = 0.16 + 0.12 * Math.sin(now * 26);
        g.fillStyle = "rgba(255,45,60," + pulse.toFixed(3) + ")";
        g.fillRect(dx - 46, dy - 235, 92, 470);
        g.strokeStyle = "rgba(255,150,130,0.85)"; g.lineWidth = 2;
        g.strokeRect(dx - 46, dy - 235, 92, 470);
      } else if (e.phase === "horizWind") {
        const pulse = 0.14 + 0.10 * Math.sin(now * 24);
        g.fillStyle = "rgba(255,45,60," + pulse.toFixed(3) + ")";
        g.beginPath(); g.arc(0, 0, 242, 0, TAU); g.fill();
        g.strokeStyle = "rgba(255,120,120,0.8)"; g.lineWidth = 2;
        g.beginPath(); g.arc(0, 0, 242, 0, TAU); g.stroke();
      }

      g.scale(s, s);
      const bobY = Math.sin(now * 7) * 0.8;
      g.translate(0, bobY);
      const swinging = (e.swingT || 0) > 0;
      const swingProg = swinging ? clamp(1 - e.swingT / 0.24, 0, 1) : 0;
      let bladeAng = aim + 1.13;
      if (e.phase === "wind" || e.phase === "recover2") bladeAng = (e.lockAim || aim) - 1.5;
      else if (swinging) bladeAng = (e.swingDir || aim) - 1.2 + swingProg * 2.4;

      /* E.G.O. smoke plume trailing behind her */
      if (ego) {
        g.save();
        g.globalAlpha = 0.5;
        g.fillStyle = "#9e0c1e";
        g.shadowColor = "#ff2b3d"; g.shadowBlur = 10;
        g.beginPath();
        g.moveTo(-Math.sin(aim) * 7, Math.cos(aim) * 7);
        g.quadraticCurveTo(-Math.cos(aim) * 22, -Math.sin(aim) * 22, -Math.cos(aim) * 34, -Math.sin(aim) * 34);
        g.lineTo(-Math.cos(aim) * 20, -Math.sin(aim) * 20);
        g.quadraticCurveTo(-Math.cos(aim) * 10, -Math.sin(aim) * 10, Math.sin(aim) * 7, -Math.cos(aim) * 7);
        g.closePath(); g.fill();
        g.globalAlpha = 0.6; g.fillStyle = "#ff2b3d";
        g.beginPath(); g.arc(-Math.cos(aim) * 16, -Math.sin(aim) * 16, 7, 0, TAU); g.fill();
        g.restore();
      }

      /* hair back */
      g.fillStyle = flash ? "#ffffff" : (ego ? "#d11633" : "#a5112a");
      g.beginPath();
      g.moveTo(-6, -11); g.quadraticCurveTo(0, -15, 6, -11);
      g.lineTo(10, 12); g.lineTo(5, 11); g.lineTo(0, 4); g.lineTo(-5, 11); g.lineTo(-10, 12);
      g.closePath(); g.fill();

      /* blade arm first (behind the coat shoulder) */
      g.save();
      g.translate(Math.cos(aim) * 9 - Math.sin(aim) * 7, Math.sin(aim) * 9 + Math.cos(aim) * 7);
      g.rotate(bladeAng);
      g.scale(1, -1);
      g.fillStyle = flash ? "#ffffff" : "#2b2a33";
      g.fillRect(-9, -1.8, 12, 3.6);
      g.fillStyle = flash ? "#ffffff" : "#4a4957";
      g.beginPath(); g.moveTo(2, -3.5); g.lineTo(7, -6.5); g.lineTo(7, 6.5); g.lineTo(2, 3.5); g.closePath(); g.fill();
      g.shadowColor = "#ff2b3d"; g.shadowBlur = swinging ? 12 : 6;
      g.fillStyle = flash ? "#ffffff" : (ego ? "#4f0d18" : "#9e1426");
      g.beginPath();
      g.moveTo(7, -5.5); g.lineTo(18, -12); g.lineTo(38, -8); g.lineTo(72, 1);
      g.lineTo(26, 8); g.lineTo(7, 4.5); g.closePath(); g.fill();
      g.shadowBlur = 0;
      g.fillStyle = flash ? "#ffffff" : (ego ? "#c3c8d1" : "#9da3ae");
      g.beginPath(); g.moveTo(26, 8); g.lineTo(72, 1); g.lineTo(68, 3.4); g.lineTo(26, 11); g.closePath(); g.fill();
      g.fillStyle = flash ? "#ffffff" : "#dfd3c3";
      const spikes = [[20, -11, 23, -17], [30, -9.5, 33, -15], [40, -7.5, 43, -12.5]];
      for (const sp of spikes) {
        g.beginPath(); g.moveTo(sp[0], sp[1]); g.lineTo(sp[2], sp[3]); g.lineTo(sp[0] + 5, sp[1] + 1); g.closePath(); g.fill();
      }
      /* Mimicry's eye */
      g.fillStyle = "#f4efe6";
      g.beginPath(); g.ellipse(30, -1.5, 5, 2.8, 0, 0, TAU); g.fill();
      g.fillStyle = "#2bb3d6";
      g.beginPath(); g.arc(30, -1.5, 1.6, 0, TAU); g.fill();
      g.restore();

      /* coat & torso */
      g.fillStyle = flash ? "#ffffff" : (ego ? "#240c14" : "#171016");
      g.beginPath();
      g.moveTo(-8.5, -2); g.lineTo(8.5, -2); g.lineTo(9.5, 13); g.lineTo(-9.5, 13); g.closePath(); g.fill();
      g.fillStyle = flash ? "#ffffff" : "#2b1b26";
      g.fillRect(-8.5, -2, 17, 3.2);
      if (!ego) {
        g.fillStyle = "#ffd23d";
        for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(0, 3.8 + i * 3.4, 1.2, 0, TAU); g.fill(); }
      } else {
        g.fillStyle = "#ff3b4c";
        g.beginPath(); g.arc(0, 5.5, 2.4, 0, TAU); g.fill();
        g.fillStyle = "#ffd6da";
        g.beginPath(); g.arc(0, 5.5, 0.95, 0, TAU); g.fill();
      }

      /* head: pale face, crooked bangs, heterochromatic eyes */
      g.fillStyle = flash ? "#ffffff" : "#e8d9c8";
      g.beginPath(); g.arc(0, -7.5, 5.5, 0, TAU); g.fill();
      g.fillStyle = flash ? "#ffffff" : (ego ? "#d11633" : "#a5112a");
      g.beginPath();
      g.moveTo(-6.2, -8.5);
      g.quadraticCurveTo(-4.5, -14.2, 0, -14.2);
      g.quadraticCurveTo(4.5, -14.2, 6.2, -8.5);
      g.lineTo(4.2, -10.5); g.lineTo(1.5, -9.2); g.lineTo(0, -10.8); g.lineTo(-1.8, -9.2);
      g.closePath(); g.fill();
      if (!flash) {
        g.fillStyle = "#9fb4b8";   /* her right — pale grey-blue */
        g.beginPath(); g.arc(-2, -7, 1.15, 0, TAU); g.fill();
        g.fillStyle = "#e09a1f";   /* her left — amber */
        g.beginPath(); g.arc(2, -7, 1.15, 0, TAU); g.fill();
        g.fillStyle = "#141014";
        g.beginPath(); g.arc(-2, -7, 0.55, 0, TAU); g.fill();
        g.beginPath(); g.arc(2, -7, 0.55, 0, TAU); g.fill();
      }
      g.restore();
      if (flash) {
        g.save();
        g.globalAlpha = 0.45; g.fillStyle = "#ffffff";
        g.beginPath(); g.arc(0, 0, (e.r || 26) * 0.95, 0, TAU); g.fill();
        g.restore();
      }
    }

    if (typeof window.drawCreatureBody === "function" && !window.drawCreatureBody.__rmBossWrapped) {
      const origCreature = window.drawCreatureBody;
      window.drawCreatureBody = function (g, e, aimA) {
        if (e && e.type === "redmistboss") { drawRmBossBody(g, e, aimA); return; }
        if (e && e.type === "blacksilenceboss") { drawBsBossBody(g, e, aimA); return; }
        if (e && (e.type === "bsbyproduct" || e.type === "bsangelica" || e.type === "bsweapon" || e.type === "bsimage" || e.type === "bsdefeated")) { drawBsAddBody(g, e); return; }
        return origCreature.apply(this, arguments);
      };
      window.drawCreatureBody.__rmBossWrapped = true;
    }

    /* RETALIATE + THE E.G.O. FLOOR — her counter die answers whoever struck
       her; and, faithfully to the reception, her vitality cannot be taken
       past half until E.G.O. manifests ("HP cannot drop below 350"). */
    if (typeof window.damageEnemy === "function" && !window.damageEnemy.__rmBossWrapped) {
      const origRmDmg = window.damageEnemy;
      window.damageEnemy = function (e, dmg, src) {
        try {
          if (e && e.type === "redmistboss" && !e.dead && !e.egoShown &&
              e.hp > 0 && typeof dmg === "number" && dmg > 0) {
            const floor = e.maxHp * 0.5;
            if (e.hp > floor && e.hp - dmg <= floor) {
              /* the killing blow stops at the threshold — the next AI tick
                 manifests E.G.O. and the real half of the fight begins */
              dmg = e.hp - floor;
              if (typeof floatText === "function")
                floatText(e.x, e.y - e.r - 18, "E.G.O. STIRS", "#ff8a8f", 13);
            }
          }
        } catch (err) {}
        const r = origRmDmg.call(this, e, dmg, src);
        try {
          if (e && e.type === "redmistboss" && !e.dead && e.counterReady && src && src.owner &&
              typeof src.owner.char === "string" && typeof src.owner.x === "number" &&
              typeof src.owner.y === "number" && typeof ebullets !== "undefined") {
            e.counterReady = false; e.counterT = 7;
            const a = angTo(e.x, e.y, src.owner.x, src.owner.y);
            ebullets.push({ x: e.x + Math.cos(a) * (e.r + 8), y: e.y + Math.sin(a) * (e.r + 8),
              vx: Math.cos(a) * 430, vy: Math.sin(a) * 430, r: 7, dmg: 16, t: 0,
              color: "#ff2b3d", owner: e });
            if (typeof floatText === "function") floatText(e.x, e.y - e.r - 22, "RETALIATE", "#ff5e6e", 13);
          }
        } catch (err) {}
        return r;
      };
      window.damageEnemy.__rmBossWrapped = true;
    }

    function rmEnsureBossType() {
      if (typeof ETYPES === "undefined" || ETYPES.redmistboss) return;
      ModAPI.registerPackage({ enemies: { redmistboss: {
        hp: 3600, r: 26, speed: 200, color: "#ff2b3d", score: 400, bound: true,
        init: rmBossInit, ai: rmBossAI } } });
    }

    function spawnRmBoss() {
      rmEnsureBossType();
      if (typeof ETYPES === "undefined" || !ETYPES.redmistboss) return null;
      const P = localPlayer();
      if (!P) return null;
      const x = clamp(P.x + (P.x < MAP.w / 2 ? 520 : -520), 120, MAP.w - 120);
      const y = clamp(P.y, 150, MAP.h - 150);
      const e = spawnEnemy("redmistboss", x, y);
      e.rmBoss = true; e.boss = false; e.spawnT = 1.4;
      e.aim = angTo(x, y, P.x, P.y);
      enemies.push(e);
      Game.boss = e;
      const bn = document.getElementById("bossName"); if (bn) bn.textContent = "THE RED MIST";
      const bb = document.getElementById("bossBar"); if (bb) bb.classList.add("on");
      document.body.classList.add("bossOn");
      try { AudioFX.bossRoar(); } catch (err) {}
      try { AudioFX.duck(); } catch (err) {}
      Game.shake = Math.max(Game.shake, 10);
      toast("THE RECEPTION OF THE RED MIST \u2014 KALI TAKES THE FLOOR");
      if (typeof floatText === "function") floatText(e.x, e.y - 64, "THE RED MIST", "#ff2b3d", 22);
      return e;
    }

    /* fired from the update wrapper on the first play frame of the descent */
    function rmReceptionTick() {
      if (!Game || !Game.rmReceptionPending) return;
      if (Game.state !== "play" || Game.inSaloon || Game.inUnknown || Game.inRift) return;
      if (!players || !players.length) return;
      Game.rmReceptionPending = false;
      if (enemies.some(function (e) { return e && e.type === "redmistboss" && !e.dead; })) return;
      spawnRmBoss();
    }

    /* the fall: her Key Page is realized, the boss bar stands down, and the
       reception closes on a curtain call — the descent does not run on */
    function rmReceptionWon(e) {
      const L = lorState();
      const first = !L.rmReceptionWon;
      L.rmReceptionWon = true;
      if (!((L.owned[RM_RECEPTION_PAGE] || 0) > 0)) L.owned[RM_RECEPTION_PAGE] = 1;
      metaSave();
      Game.boss = null;
      const bb = document.getElementById("bossBar"); if (bb) bb.classList.remove("on");
      document.body.classList.remove("bossOn");
      try { lorSnap(); } catch (err) {}
      toast(first ? "THE RED MIST FALLS \u2014 HER KEY PAGE IS REALIZED" : "THE RED MIST FALLS AGAIN");
      if (typeof ebullets !== "undefined") {
        for (let i = ebullets.length - 1; i >= 0; i--) if (ebullets[i].owner === e) ebullets.splice(i, 1);
      }
      /* the death ceremony — chained crimson blasts, the soul fountain */
      if (e && typeof shockwaves !== "undefined") {
        for (let k = 0; k < 4; k++)
          shockwaves.push({ x: e.x, y: e.y, r: 10, max: 180 + k * 90, speed: 700, dmg: 0,
            hostile: false, color: "#ff2b3d", hitSet: new Set(), delay: k * 0.12 });
        if (typeof particles !== "undefined" && particles.length < 460) {
          for (let k = 0; k < 34; k++)
            particles.push({ x: e.x, y: e.y, vx: rnd(-170, 170), vy: rnd(-340, -90),
              t: 0, life: rnd(0.6, 1.3), r: rnd(2, 5), color: pick(["#ff2b3d", "#ffd23d", "#fff3c8"]) });
        }
        if (typeof floatText === "function") floatText(e.x, e.y - 74, "THE RED MIST'S PAGE", "#ff5e6e", 20);
      }
      Game.slowmo = Math.max(Game.slowmo || 0, 1.0);
      Game.shake = Math.max(Game.shake, 15);
      try { AudioFX.waveUp(); } catch (err) {}
      try { stopMusic(); } catch (err) {}
      Game.rmVictoryT = 1.7;              // the curtain call opens once the blasts settle
      Game.rmVictoryFirst = first;
    }

    function rmVictoryTick(dt) {
      if (!(Game && Game.rmVictoryT > 0)) return;
      Game.rmVictoryT -= dt;
      if (Game.rmVictoryT <= 0) {
        Game.rmVictoryT = 0;
        showRmVictory(!!Game.rmVictoryFirst);
        Game.rmVictoryFirst = false;
      }
    }

    /* ---------- the curtain call ----------
       Kali's fall does not bleed into an ordinary descent: the reception is
       OVER, shown as Ruina's victory price — rune-letter rain, the gold
       VICTORY, her name in red script — and the Library takes the floor back
       so the warden can equip the page that was just won. */
    function installRmVictoryStyle() {
      if (document.getElementById("rmVictoryStyle")) return;
      const s = document.createElement("style");
      s.id = "rmVictoryStyle";
      s.textContent = `
    #rmVictory{position:fixed;inset:0;z-index:70;overflow:hidden;display:flex;align-items:center;justify-content:center;
      background:radial-gradient(1100px 700px at 50% 42%,rgba(74,32,20,.38),transparent 62%),
        radial-gradient(900px 700px at 50% 100%,rgba(50,20,30,.30),transparent 60%),#070504;
      font-family:"Courier New",ui-monospace,Menlo,Consolas,monospace;color:#d8c9a8;
      animation:rmvIn .5s ease both}
    @keyframes rmvIn{from{opacity:0}to{opacity:1}}
    #rmVictory::after{content:"";position:absolute;inset:0;pointer-events:none;
      box-shadow:inset 0 0 180px 40px rgba(0,0,0,.85)}
    .rmv-runes{position:absolute;inset:-40px 0;display:flex;justify-content:space-between;
      padding:0 4vw;opacity:.5;pointer-events:none;filter:blur(.2px)}
    .rmv-runes span{white-space:pre;line-height:1.32;font-size:clamp(12px,1.6vw,18px);
      color:rgba(210,170,96,.13);text-shadow:0 0 6px rgba(210,170,96,.10)}
    .rmv-runes span:nth-child(odd){color:rgba(120,200,190,.10)}
    .rmv-inner{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;
      text-align:center;padding:24px;max-width:min(920px,94vw)}
    .rmv-rule{width:min(520px,70vw);height:1px;margin:6px 0;
      background:linear-gradient(90deg,transparent,rgba(228,190,110,.75),transparent)}
    .rmv-rule.short{width:min(340px,50vw)}
    .rmv-orn{color:#caa257;font-size:15px;letter-spacing:.6em;margin:2px 0 8px;opacity:.9}
    .rmv-title{margin:2px 0 6px;font:400 clamp(46px,9vw,88px)/1 Georgia,"Times New Roman",serif;
      letter-spacing:.14em;background:linear-gradient(180deg,#fbf0c4 0%,#e7c073 48%,#9a6a25 100%);
      -webkit-background-clip:text;background-clip:text;color:transparent;
      filter:drop-shadow(0 0 18px rgba(226,176,80,.35))}
    .rmv-script{margin:2px 0 14px;font-family:"Segoe Script","Brush Script MT","Lucida Handwriting",cursive;
      font-style:italic;font-weight:700;font-size:clamp(40px,7.2vw,76px);line-height:.92;
      color:#ec3b3b;transform:rotate(-6deg);
      text-shadow:0 0 10px rgba(255,60,60,.55),0 0 34px rgba(200,20,30,.45)}
    .rmv-sub{color:#57e8e2;font-size:clamp(13px,1.9vw,19px);letter-spacing:.10em;
      text-shadow:0 0 10px rgba(70,230,220,.35)}
    .rmv-reward{margin:20px 0 4px;color:#e6c987;font-size:clamp(10px,1.4vw,13px);
      letter-spacing:.30em;text-transform:uppercase}
    .rmv-page{margin:2px 0 22px;color:#a99a7c;font-size:clamp(10px,1.3vw,12px);letter-spacing:.22em}
    .rmv-btn{appearance:none;cursor:pointer;padding:12px 30px;background:rgba(24,15,9,.6);
      border:1px solid rgba(214,172,92,.65);color:#ecd9a8;font:inherit;font-size:clamp(11px,1.4vw,13px);
      letter-spacing:.28em;transition:background .18s,color .18s,box-shadow .18s}
    .rmv-btn:hover{background:rgba(214,172,92,.16);color:#fff3d6;
      box-shadow:0 0 22px rgba(214,172,92,.28)}`;
      document.head.appendChild(s);
    }
    const RMV_RUNES = "\u16a0\u16a2\u16a6\u16b1\u16b7\u16c1\u16c7\u16cf\u16d2\u16d6\u16da\u16df";
    function showRmVictory(first) {
      if (document.getElementById("rmVictory")) return;
      installRmVictoryStyle();
      const ov = document.createElement("div");
      ov.id = "rmVictory";
      let cols = "";
      for (let c = 0; c < 16; c++) {
        let txt = "";
        for (let r = 0; r < 22; r++)
          txt += RMV_RUNES[(Math.random() * RMV_RUNES.length) | 0] + (r < 21 ? "\n" : "");
        cols += "<span>" + txt + "</span>";
      }
      ov.innerHTML =
        "<div class='rmv-runes'>" + cols + "</div>" +
        "<div class='rmv-inner'>" +
          "<div class='rmv-rule'></div><div class='rmv-orn'>\u25c6 \u2726 \u25c6</div>" +
          "<div class='rmv-title'>VICTORY</div>" +
          "<div class='rmv-rule short'></div>" +
          "<div class='rmv-script'>Red<br>Mist</div>" +
          "<div class='rmv-sub'>Curtain call for the reception of The Red Mist</div>" +
          "<div class='rmv-reward'>" + (first ? "THE RED MIST'S PAGE IS REALIZED" : "THE RED MIST FALLS AGAIN") + "</div>" +
          "<div class='rmv-page'>FLOOR OF LANGUAGE \u00b7 A KEY PAGE HAS BEEN ADDED TO THE LIBRARY</div>" +
          "<button class='rmv-btn'>RETURN TO THE LIBRARY</button>" +
        "</div>";
      document.body.appendChild(ov);
      try { Game.state = "victory"; } catch (e) {}   // the arena freezes behind the curtain
      try { lorSnap(); } catch (e) {}
      const leave = function () {
        if (!ov.parentNode) return;
        ov.parentNode.removeChild(ov);
        try { bankSouls(); } catch (e) {}
        try { refreshMenu(); } catch (e) {}
        try { setState("menu"); } catch (e) {}
        setTimeout(function () { try { openLibrary(); } catch (e) {} }, 80);
        toast(first ? "THE RED MIST'S PAGE AWAITS IN THE LIBRARY" : "RECEPTION CLEARED");
      };
      const btn = ov.querySelector(".rmv-btn");
      if (btn) btn.addEventListener("click", leave);
      ov.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === "Escape") leave();
      });
      ov.tabIndex = 0;
      try { ov.focus(); } catch (e) {}
    }

    /* ---------- THE RECEPTION OF THE BLACK SILENCE ----------
       Roland, last Fixer known as the Black Silence, takes the floor in five
       scripted phases (wiki.gg, The Black Silence (reception)), translated to
       RUNEGUN real-time the way Kali's reception was: dice pages become named
       moves in fixed scene cycles, resistances become damage wrappers, and
       phase pools are Ruina HP x1.5 (400 / 1000 / 400 / 999 / 399). Phase 4
       cannot drop him past 40% — at the floor the phase ends and the fifth
       begins (Memories of the Library). No books drop; his page was always
       his, so winning realizes nothing new — the curtain just falls. */
    const BS_PHASE_HP = [600, 1500, 600, 1500, 600];
    const BS_PHASE_NAMES = ["ROLAND", "ROLAND \u2014 SUFFOCATING HAZE", "ROLAND & ANGELICA \u2014 SOUL LINK",
      "THE BLACK SILENCE \u2014 WEAPONS ARRAY", "THE BLACK SILENCE \u2014 IMAGES OF THE BYGONES"];
    const BS_WEAPONS_BY_SCENE = {
      2: ["Hammer", "Mace and Axe", "Dagger"],
      3: ["Gauntlets and Revolver", "Lance", "Longsword"],
      4: ["Dual Blades", "Greatsword", "Shotgun"]
    };
    const BS_SCAR_TYPES = ["slash", "pierce", "blunt"];
    const BS_SCAR_LABEL = { slash: "SCARS \u2014 CUTS", pierce: "SCARS \u2014 PUNCTURES", blunt: "SCARS \u2014 BRUISES" };

    function bsNormAng(a) { return rmNormAng(a); }
    function bsAliveAdds(type) {
      return (typeof enemies !== "undefined" && enemies) ? enemies.filter(function (e) { return e && e.type === type && !e.dead; }) : [];
    }
    function bsFindBoss() {
      const list = bsAliveAdds("blacksilenceboss");
      return list.length ? list[0] : null;
    }
    function bsBurst(x, y, colors, n, spd) {
      if (typeof particles === "undefined" || particles.length >= 460) return;
      for (let k = 0; k < (n || 12); k++) {
        const a = Math.random() * TAU;
        particles.push({ x: x, y: y, vx: Math.cos(a) * rnd(40, spd || 220), vy: Math.sin(a) * rnd(40, spd || 220),
          t: 0, life: rnd(0.25, 0.6), r: rnd(1.5, 3.5), color: pick(colors) });
      }
    }
    function bsFloat(e, txt, color, size) {
      if (typeof floatText === "function") floatText(e.x, e.y - (e.r || 24) - 20, txt, color || "#cfd3da", size || 13);
    }

    /* ----- player ailments (RUNEGUN has no status ledger for wardens) -----
       Bleed ticks, Bind slows (the Outis \u2744 translation), Fragile adds to
       hurtPlayer, Paralysis cuts damage dealt, Suffocating Haze stacks and
       converts to a random ailment per stack at scene's end. */
    function bsApplyBleed(p, n) { if (!p || !(n > 0)) return; p.bsBleed = Math.min(12, (p.bsBleed || 0) + n); p.bsBleedTick = p.bsBleedTick || 0; }
    function bsApplyBind(p, n) { if (!p || !(n > 0)) return; p.bsSlowT = Math.max(p.bsSlowT || 0, 2.5 + n); }
    function bsApplyFragile(p, n) { if (!p || !(n > 0)) return; p.bsFragile = Math.min(6, (p.bsFragile || 0) + n); p.bsFragileT = 8; }
    function bsApplyParalysis(p, secs) { if (!p) return; p.bsParaT = Math.max(p.bsParaT || 0, secs || 5); }
    function bsApplyHaze(p, n) { if (!p || !(n > 0)) return; p.bsHaze = Math.min(3, (p.bsHaze || 0) + n); }
    function bsApplyOpts(p, opts, srcE) {
      if (!p || !opts) return;
      if (p.bsBleedSrc === undefined && srcE) p.bsBleedSrc = srcE;
      if (opts.bleed) bsApplyBleed(p, opts.bleed);
      if (opts.bind) bsApplyBind(p, opts.bind);
      if (opts.fragile) bsApplyFragile(p, opts.fragile);
      if (opts.para) bsApplyParalysis(p, opts.para);
      if (opts.haze) bsApplyHaze(p, opts.haze);
    }
    function bsHurtPlayer(p, dmg, srcE, opts) {
      if (!p || p.hp <= 0) return;
      let d = dmg;
      if (srcE && srcE.bsBoss) {
        if (srcE.bsGrief) d *= 1.15;
        if (p.bsMarkedT > 0) d *= 1.25;                 /* Dark Mark: +Power against the marked */
        if (srcE.bsPhase === 2 && p.bsHaze > 0) d *= 1.15; /* Wielder of Suffocating Haze */
        d += (srcE.bsStr || 0) * 2;
      }
      hurtPlayer(p, Math.max(1, Math.round(d)), srcE);
      bsApplyOpts(p, opts, srcE);
    }
    function bsDebuffTick(dt) {
      if (typeof players === "undefined" || !players) return;
      for (const p of players) {
        if (!p || p.hp <= 0) continue;
        if (p.bsBleed > 0) {
          p.bsBleedTick = (p.bsBleedTick || 0) - dt;
          if (p.bsBleedTick <= 0) {
            p.bsBleedTick = 0.9;
            const dmg = Math.max(1, Math.ceil(p.bsBleed / 3));
            hurtPlayer(p, dmg, p.bsBleedSrc || null);
            p.bsBleed = Math.max(0, p.bsBleed - Math.ceil(p.bsBleed / 3));
          }
        }
        if (p.bsSlowT > 0) {
          p.bsSlowT -= dt;
          if (typeof p.bsBaseSpeed !== "number") p.bsBaseSpeed = p.speed;
          p.speed = p.bsBaseSpeed * 0.62;
          if (p.bsSlowT <= 0 && typeof p.bsBaseSpeed === "number") { p.speed = p.bsBaseSpeed; }
        } else if (typeof p.bsBaseSpeed === "number") { p.bsBaseSpeed = p.speed; }
        if (p.bsParaT > 0) {
          p.bsParaT -= dt;
          if (p.mods && typeof p.mods.dmg === "number") {
            if (typeof p.bsBaseDmg !== "number") p.bsBaseDmg = p.mods.dmg;
            p.mods.dmg = p.bsBaseDmg * 0.7;
            if (p.bsParaT <= 0) p.mods.dmg = p.bsBaseDmg;
          }
        } else if (p.mods && typeof p.mods.dmg === "number") { p.bsBaseDmg = p.mods.dmg; }
        if (p.bsFragileT > 0) { p.bsFragileT -= dt; if (p.bsFragileT <= 0) p.bsFragile = 0; }
        if (p.bsMarkedT > 0) p.bsMarkedT -= dt;
        if (p.bsWeaponBreakT > 0) p.bsWeaponBreakT -= dt;
        if (p.bsLiesT > 0) p.bsLiesT -= dt;
      }
    }
    /* Fragile: take +X extra from attacks while it stands. Outermost
       hurtPlayer wrapper (installed after the patron retaliates). */
    if (typeof window.hurtPlayer === "function" && !window.hurtPlayer.__bsWrapped) {
      const origBsHurt = window.hurtPlayer;
      window.hurtPlayer = function (p, dmg, src) {
        let d = dmg;
        if (p && p.bsFragile > 0 && typeof dmg === "number" && dmg > 0) d = dmg + p.bsFragile;
        const r = origBsHurt.call(this, p, d, src);
        try {
          /* enemy bullets carry named-page ailments with them */
          if (p && src && src.owner && (src.owner.bsBoss || src.owner.bsAdd) &&
              (src.bsBleed || src.bsBind || src.bsFragile || src.bsPara || src.bsHaze)) {
            bsApplyOpts(p, { bleed: src.bsBleed, bind: src.bsBind, fragile: src.bsFragile, para: src.bsPara, haze: src.bsHaze }, src.owner);
          }
        } catch (err) {}
        return r;
      };
      window.hurtPlayer.__bsWrapped = true;
    }

    function bsTargetFor(e) {
      const boss = e.bsBoss ? e : bsFindBoss();
      if (boss && boss.bsPhase === 3 && boss.bsSoulOn && typeof alivePlayers === "function") {
        const list = alivePlayers();
        if (list.length) {
          let best = list[0];
          for (const p of list) if ((p.hp || 0) < (best.hp || 0)) best = p;
          return best;
        }
      }
      /* Kiss (Phase 4, 4th scene): prioritize the bound */
      if (boss && boss.bsPhase === 4 && boss.bsScene === 4 && typeof alivePlayers === "function") {
        const list = alivePlayers();
        for (const p of list) if (p.bsSlowT > 0) return p;
      }
      return (typeof nearestPlayer === "function") ? nearestPlayer(e.x, e.y) : null;
    }

    /* ----- boss setup & moves ----- */
    function bsBossInit(e) {
      e.bsBoss = true; e.bsPhase = 1; e.bsCycle = 0; e.bsScene = 1;
      e.phase = "stalk"; e.pt = 1.0; e.cd = 0; e.aim = 0; e.lockAim = 0;
      e.bsSwingT = 0; e.bsSwingDir = 0; e.touchCd = 0;
      e.bsStr = 0; e.bsGrief = false; e.bsGuardT = 0; e.bsExposedT = 0;
      e.bsCounterT = 5; e.bsCounterReady = false;
      e.bsHazeT = 10; e.bsRespawnN = 0; e.bsRespawnT = 0;
      e.bsSoulOn = false; e.bsSoulT = 0; e.bsSoulStacks = 4; e.bsSoulOffT = 0;
      e.bsLastAttacker = null; e.bsReadyT = 0; e.bsFuliLeft = 0;
      e.bsMove = null; e.bsSceneStarted = false;
    }
    function bsMoveFor(e) {
      const s = ((e.bsCycle || 0) % 5) + 1;
      if (e.bsPhase === 1) {
        return [
          { name: "ATELIER LOGIC", kind: "bolt", n: 3, dmg: 13, wind: 0.5 },
          { name: "WHEELS INDUSTRY", kind: "smash", dmg: 30, wind: 0.62 },
          { name: "CRYSTAL ATELIER", kind: "dashslash", dmg: 18, wind: 0.45 },
          { name: "FURIOSO", kind: "furioso", dmg: 26, wind: 0.7 }
        ][(e.bsCycle || 0) % 4];
      }
      if (e.bsPhase === 2) {
        /* unlike Phase 1, the order of Combat Pages is NOT fixed */
        const pool = [
          { name: "SWING \u00b7 TAIL SWIPE", kind: "slash", dmg: 17, wind: 0.42, opts: { bleed: 2 } },
          { name: "BITE OF FLESH", kind: "dashslash", dmg: 16, wind: 0.45, opts: { bleed: 2 } },
          { name: "AMALGAMATED SINEWS", kind: "bolt", n: 2, dmg: 13, wind: 0.5, opts: { haze: 1 } },
          { name: "SPIKY TENDRILS", kind: "smoke", dmg: 6, wind: 0.6, opts: { haze: 2, bleed: 3 } },
          { name: "SPEW SMOKE", kind: "smoke", dmg: 4, wind: 0.65, opts: { haze: 3 } }
        ];
        let mv = pool[(Math.random() * pool.length) | 0];
        if (mv.name === e.bsLastMoveName) mv = pool[(pool.indexOf(mv) + 1) % pool.length];
        e.bsLastMoveName = mv.name;
        return mv;
      }
      if (e.bsPhase === 3) {
        if (e.bsGrief) {
          return [
            { name: "ZELKOVA WORKSHOP", kind: "slash", dmg: 17, wind: 0.42, opts: { bleed: 3 } },
            { name: "ALLAS WORKSHOP", kind: "bolt", n: 2, dmg: 13, wind: 0.5, opts: { bind: 1 } },
            { name: "ATELIER LOGIC", kind: "bolt", n: 2, dmg: 14, wind: 0.5, opts: { bind: 1, para: 4 } },
            { name: "VIGILANT STAND", kind: "slash", dmg: 18, wind: 0.45, opts: { bleed: 3 } },
            { name: "WHEELS INDUSTRY", kind: "smash", dmg: 30, wind: 0.62 }
          ][(e.bsCycle || 0) % 5];
        }
        return [
          { name: "COMBO: ZELKOVA WORKSHOP", kind: "slash", dmg: 15, wind: 0.42 },
          { name: "COMBO: ATELIER LOGIC", kind: "bolt", n: 2, dmg: 13, wind: 0.5, opts: { bind: 1, para: 4 } },
          { name: "WALTZ IN BLACK", kind: "combo", dmg: 20, wind: 0.55, opts: { bleed: 3 } },
          { name: "FRENZY", kind: "dashslash", dmg: 17, wind: 0.4, opts: { bleed: 2, fragile: 1 } },
          { name: "DARK BOND", kind: "bond", dmg: 12, wind: 0.55 }
        ][(e.bsCycle || 0) % 5];
      }
      if (e.bsPhase === 4) {
        return [
          { name: "MEMORY \u2014 YUN'S OFFICE", kind: "bolt", n: 3, dmg: 12, wind: 0.5, guard: true },
          { name: "MEMORY \u2014 LOVE TOWN", kind: "dashslash", dmg: 18, wind: 0.45, opts: { bleed: 3 } },
          { name: "MEMORY \u2014 THE PURPLE TEAR", kind: "smash", dmg: 27, wind: 0.6 },
          { name: "RAGE \u00b7 SORROW", kind: "combo", dmg: 20, wind: 0.5, opts: { bind: 1 } },
          { name: "FURIOSO", kind: "furioso", dmg: 28, wind: 0.7, mass: true }
        ][(e.bsCycle || 0) % 5];
      }
      return [
        { name: "SCREAM", kind: "scream", dmg: 24, wind: 0.7, opts: { fragile: 2, para: 5 } },
        { name: "RAGE \u00b7 SORROW", kind: "combo", dmg: 21, wind: 0.5, opts: { bind: 1 } },
        { name: "VOID", kind: "slash", dmg: 23, wind: 0.5 }
      ][(e.bsCycle || 0) % 3];
    }
    function bsCleave(e, dmg, arc, range, opts) {
      let hitAny = false;
      const aim = e.lockAim;
      for (const p of alivePlayers()) {
        if (dist2(e.x, e.y, p.x, p.y) > (range + p.r) ** 2) continue;
        if (arc < TAU - 0.01 && Math.abs(bsNormAng(angTo(e.x, e.y, p.x, p.y) - aim)) > arc / 2) continue;
        bsHurtPlayer(p, dmg, e, opts);
        hitAny = true;
      }
      e.bsSwingT = 0.24; e.bsSwingDir = aim;
      Game.shake = Math.max(Game.shake, hitAny ? 7 : 3);
      try { AudioFX.shoot(); } catch (err) {}
      bsBurst(e.x + Math.cos(aim) * range * 0.6, e.y + Math.sin(aim) * range * 0.6, ["#cfd3da", "#8a919e", "#ffffff"], 8, 200);
      return hitAny;
    }
    function bsBoltFan(e, target, mv) {
      if (!target) return;
      const base = angTo(e.x, e.y, target.x, target.y);
      const n = mv.n || 3, spread = n > 1 ? 0.34 : 0;
      for (let i = 0; i < n; i++) {
        const a = base + (n > 1 ? (-spread / 2 + spread * (i / (n - 1))) : 0);
        ebullets.push({ x: e.x + Math.cos(a) * (e.r + 8), y: e.y + Math.sin(a) * (e.r + 8),
          vx: Math.cos(a) * 420, vy: Math.sin(a) * 420, r: 7, dmg: mv.dmg, t: 0,
          color: mv.kind === "bolt" ? "#dfe6ee" : "#ffb13d", owner: e,
          bsBleed: mv.opts && mv.opts.bleed, bsBind: mv.opts && mv.opts.bind,
          bsFragile: mv.opts && mv.opts.fragile, bsPara: mv.opts && mv.opts.para, bsHaze: mv.opts && mv.opts.haze });
      }
      e.bsSwingT = 0.2; e.bsSwingDir = base;
      try { AudioFX.enemyShoot(); } catch (err) {}
    }
    function bsStrike(e, mv) {
      const P = bsTargetFor(e);
      if (mv.kind === "bolt") bsBoltFan(e, P, mv);
      else if (mv.kind === "slash") bsCleave(e, mv.dmg, 2.4, 172, mv.opts);
      else if (mv.kind === "smash") {
        bsCleave(e, mv.dmg, 2.0, 205, mv.opts);
        if (typeof shockwaves !== "undefined")
          shockwaves.push({ x: e.x, y: e.y, r: 10, max: 205, speed: 620, dmg: 0, hostile: false, hitSet: new Set(), color: "#cfd3da", owner: e });
        try { AudioFX.slam(); } catch (err) {}
      } else if (mv.kind === "scream") {
        bsCleave(e, mv.dmg, TAU, 285, mv.opts);
        if (typeof shockwaves !== "undefined")
          shockwaves.push({ x: e.x, y: e.y, r: 10, max: 285, speed: 560, dmg: 0, hostile: false, hitSet: new Set(), color: "#e8e8e8", owner: e });
      } else if (mv.kind === "smoke") {
        for (const p of alivePlayers()) {
          if (dist2(e.x, e.y, p.x, p.y) <= (270 + p.r) ** 2) bsHurtPlayer(p, mv.dmg, e, mv.opts);
        }
        bsBurst(e.x, e.y, ["#6e6a63", "#9a958c", "#4a463f"], 22, 260);
        try { AudioFX.smoke(); } catch (err) {}
      } else if (mv.kind === "bond") {
        e.bsStr = Math.min(5, (e.bsStr || 0) + 1);
        const ang = bsAliveAdds("bsangelica")[0];
        if (ang) ang.bsStr = Math.min(5, (ang.bsStr || 0) + 1);
        bsFloat(e, "DARK BOND", "#b48ad8", 14);
        bsBurst(e.x, e.y, ["#b48ad8", "#7d5aa8"], 12, 180);
      }
      if (mv.guard) e.bsGuardT = 4;               /* Memory \u2014 Yun's Office: Protection */
      if (mv.kind === "furioso" || mv.kind === "combo") {
        let extra = mv.kind === "furioso" ? 2 : 2;
        if (mv.mass) extra += Math.min(3, bsAliveAdds("bsweapon").length); /* third die recycled per weapon remaining */
        e.bsFuliLeft = extra;
        e.phase = "recover2"; e.pt = 0.42;
      }
    }

    function bsAdvanceCycle(e) {
      e.bsCycle = (e.bsCycle || 0) + 1;
      e.bsScene = (e.bsCycle % 5) + 1;
      e.bsSceneStarted = false;
      if (e.bsPhase === 4) {
        if (e.bsScene === 5) {
          for (const w of bsAliveAdds("bsweapon")) w.bsNailed = true;   /* Engraved Spite: nailed to the ground */
        } else if (e.bsScene === 1) {
          for (const w of bsAliveAdds("bsweapon")) w.dead = true;       /* last cycle's array is spent */
        }
      }
      if (e.bsPhase === 4 && e.bsScene === 2) e.bsStr = Math.min(6, (e.bsStr || 0) + 1); /* Leer */
    }
    function bsSceneStart(e) {
      e.bsSceneStarted = true;
      const s = e.bsScene || 1;
      if (e.bsPhase === 4 && BS_WEAPONS_BY_SCENE[s]) {
        const names = BS_WEAPONS_BY_SCENE[s];
        names.forEach(function (nm, i) {
          const a = (i / names.length) * TAU + Game.time * 0.2;
          bsSpawnAdd("bsweapon", e.x + Math.cos(a) * 115, e.y + Math.sin(a) * 115, function (w) {
            w.bsWeaponName = nm; w.bsNailed = false; w.bsAdd = true;
          });
        });
        bsFloat(e, "WEAPONS ARRAY", "#cfd3da", 13);
      }
      if (e.bsPhase === 4 && s === 1) bsFloat(e, "BLOOD", "#ff5e6e", 12);
      if (e.bsPhase === 4 && s === 4) bsFloat(e, "KISS", "#8ad8ff", 12);
    }

    function bsBossAI(e, dt) {
      const P = bsTargetFor(e);
      e.phase = e.phase || "stalk";
      e.pt -= dt; e.cd -= dt;
      if (e.touchCd > 0) e.touchCd -= dt;
      if (e.bsSwingT > 0) e.bsSwingT = Math.max(0, e.bsSwingT - dt);
      if (e.bsGuardT > 0) e.bsGuardT -= dt;
      if (e.bsExposedT > 0) e.bsExposedT -= dt;
      /* Ready to Act (start of Phase 5): untargetable, waiting */
      if (e.bsReadyT > 0) {
        e.bsReadyT -= dt; e.vx = 0; e.vy = 0;
        if (e.bsReadyT <= 0) { bsFloat(e, "SCREAM", "#ffffff", 18); Game.shake = Math.max(Game.shake, 8); try { AudioFX.bossRoar(); } catch (err) {} }
        return;
      }
      if (!P) { e.vx = e.vy = 0; return; }
      /* Phase 1 Retaliate: 2 counter dice (Slash 4~8) at combat start cadence */
      if (e.bsPhase === 1) {
        e.bsCounterT -= dt;
        if (e.bsCounterT <= 0) { e.bsCounterT = 7; e.bsCounterReady = true; }
      }
      /* Phase 2: Suffocating Haze converts at scene's end (~10s) */
      if (e.bsPhase === 2) {
        if (e.bsRespawnN > 0) {
          e.bsRespawnT -= dt;
          if (e.bsRespawnT <= 0 && bsAliveAdds("bsbyproduct").length < 4) {
            e.bsRespawnN--; e.bsRespawnT = 1.2;
            const a = Math.random() * TAU;
            bsSpawnAdd("bsbyproduct", e.x + Math.cos(a) * 130, e.y + Math.sin(a) * 130, function (b) {
              b.bsAdd = true; b.bsFirstKill = false;   /* the hatch happens once per unit */
            });
            bsFloat(e, "THE HATCHING DEAD", "#ffb13d", 12);
          }
        }
        e.bsHazeT -= dt;
        if (e.bsHazeT <= 0) {
          e.bsHazeT = 10;
          for (const p of alivePlayers()) {
            if ((p.bsHaze || 0) <= 0) continue;
            const stacks = p.bsHaze; p.bsHaze = 0;
            for (let i = 0; i < stacks; i++) {
              const roll = Math.random();
              if (roll < 0.2) bsApplyBleed(p, 2);
              else if (roll < 0.4) bsApplyBind(p, 1);
              else if (roll < 0.6) bsApplyFragile(p, 1);
              else if (roll < 0.8) bsApplyParalysis(p, 4);
              else bsApplyBleed(p, 1);
            }
            if (typeof floatText === "function") floatText(p.x, p.y - p.r - 16, "SUFFOCATING HAZE", "#9a958c", 12);
          }
        }
      }
      /* Phase 3: Soul Link cycle \u2014 3 scenes on, 2 off (translated to seconds) */
      if (e.bsPhase === 3) bsSoulTick(e, dt);
      const d = Math.sqrt(dist2(e.x, e.y, P.x, P.y));
      const angP = angTo(e.x, e.y, P.x, P.y);
      const spdMul = (e.slowMul || 1) * (e.bsGrief ? 1.15 : 1) * (e.bsPhase >= 4 ? 1.12 : 1);
      if (e.phase === "stalk" || e.phase === "recover" || e.phase === "dash")
        e.aim += bsNormAng(angP - e.aim) * Math.min(1, dt * 7);
      else e.aim = e.lockAim;
      if (d < e.r + P.r + 2 && e.touchCd <= 0 && e.phase === "stalk") {
        e.touchCd = 0.7;
        bsHurtPlayer(P, 12, e, e.bsPhase === 2 ? { haze: 1 } : null);
      }
      if (e.phase === "stalk") {
        if (!e.bsSceneStarted) bsSceneStart(e);
        if (d > 185) { e.vx = Math.cos(angP) * e.speed * spdMul; e.vy = Math.sin(angP) * e.speed * spdMul; }
        else if (d < 105) { e.vx = -Math.cos(angP) * e.speed * 0.45 * spdMul; e.vy = -Math.sin(angP) * e.speed * 0.45 * spdMul; }
        else {
          const strafe = Math.sin(Game.time * 1.1 + e.id) * 0.55;
          e.vx = (-Math.sin(angP) * strafe + Math.cos(angP) * 0.25) * e.speed * spdMul;
          e.vy = (Math.cos(angP) * strafe + Math.sin(angP) * 0.25) * e.speed * spdMul;
        }
        if (e.pt <= 0) {
          const mv = bsMoveFor(e);
          e.bsMove = mv;
          bsFloat(e, mv.name, "#e8ecf2", 12);
          if (mv.kind === "dashslash" && d < 170) { e.phase = "wind"; e.pt = 0.3; e.lockAim = e.aim; }
          else if ((mv.kind === "slash" || mv.kind === "smash" || mv.kind === "combo" || mv.kind === "furioso") && d > 360) {
            e.phase = "dash"; e.pt = 0.4; e.bsDashAng = angP; e.bsDashHit = false;
            try { AudioFX.dash(); } catch (err) {}
          } else {
            e.phase = "wind"; e.pt = mv.wind || 0.5; e.lockAim = e.aim;
          }
        }
      } else if (e.phase === "wind") {
        e.vx = Math.cos(e.lockAim) * 24; e.vy = Math.sin(e.lockAim) * 24;
        if (e.pt <= 0) {
          const mv = e.bsMove || bsMoveFor(e);
          if (mv.kind === "dashslash") {
            e.phase = "dash"; e.pt = 0.36; e.bsDashAng = e.lockAim; e.bsDashHit = false;
            try { AudioFX.dash(); } catch (err) {}
          } else {
            bsStrike(e, mv);
            if (e.phase !== "recover2") { e.phase = "recover"; e.pt = 0.8; }
          }
        }
      } else if (e.phase === "recover2") {
        e.vx *= 0.8; e.vy *= 0.8;
        if (e.pt <= 0) {
          const mv = e.bsMove || bsMoveFor(e);
          e.lockAim = e.aim;
          bsCleave(e, mv.dmg, mv.mass ? TAU : 2.4, mv.mass ? 255 : 178, mv.opts);
          if (e.bsFuliLeft > 0) { e.bsFuliLeft--; e.pt = 0.42; }
          else { e.phase = "recover"; e.pt = 0.9; }
        }
      } else if (e.phase === "recover") {
        e.vx = Math.cos(angP) * e.speed * 0.3 * spdMul; e.vy = Math.sin(angP) * e.speed * 0.3 * spdMul;
        if (e.pt <= 0) { bsAdvanceCycle(e); e.phase = "stalk"; e.pt = 0.22; }
      } else if (e.phase === "dash") {
        e.vx = Math.cos(e.bsDashAng || angP) * 640 * (e.slowMul || 1);
        e.vy = Math.sin(e.bsDashAng || angP) * 640 * (e.slowMul || 1);
        if (!e.bsDashHit && d < e.r + P.r + 8) {
          e.bsDashHit = true;
          bsHurtPlayer(P, (e.bsMove && e.bsMove.dmg) || 18, e, e.bsMove && e.bsMove.opts);
        }
        if (e.pt <= 0) {
          const mv = e.bsMove;
          if (mv && mv.kind === "dashslash") { e.phase = "recover"; e.pt = 0.7; }
          else if (d < 260 && mv) { e.phase = "wind"; e.pt = mv.wind || 0.5; e.lockAim = e.aim; }
          else { e.phase = "recover"; e.pt = 0.5; }
        }
      }
    }

    /* Phase 3 \u2014 Soulmates: Soul Link 3 scenes on / 2 off; broken early it
       exposes them (resists to Normal/Fatal, translated to +50% damage taken
       and Paralysis); surviving it heals both toward the healthier one's state. */
    function bsSoulTick(e, dt) {
      const ang = bsAliveAdds("bsangelica")[0] || enemies.find(function (x) { return x && x.type === "bsangelica"; });
      if (e.bsSoulOn) {
        e.bsSoulT -= dt;
        if (e.bsSoulT <= 0) {
          e.bsSoulOn = false; e.bsSoulOffT = 9;
          if (ang && ang.bsDown) {
            ang.bsDown = false;
            const frac = clamp(e.hp / e.maxHp, 0.15, 1);
            ang.hp = Math.max(ang.hp, Math.round(ang.maxHp * frac * 0.5));
            ang.dead = false; ang.spawnT = 0.4;
            bsFloat(ang, "SOUL LINK \u2014 ANGELICA RETURNS", "#d8c9e8", 13);
          } else {
            const bf = clamp(e.hp / e.maxHp, 0, 1), af = ang ? clamp(ang.hp / ang.maxHp, 0, 1) : 0;
            const top = Math.max(bf, af);
            e.hp = Math.min(e.maxHp, e.hp + Math.round(e.maxHp * top * 0.12));
            if (ang && !ang.dead) ang.hp = Math.min(ang.maxHp, ang.hp + Math.round(ang.maxHp * top * 0.12));
          }
        }
      } else {
        e.bsSoulOffT -= dt;
        if (e.bsSoulOffT <= 0) { e.bsSoulOn = true; e.bsSoulT = 14; e.bsSoulStacks = 4; }
      }
    }
    function bsSoulHit(boss, bigDmg) {
      if (!boss || boss.bsPhase !== 3 || !boss.bsSoulOn || !bigDmg) return;
      boss.bsSoulStacks = (boss.bsSoulStacks || 4) - 1;
      if (boss.bsSoulStacks <= 0) {
        boss.bsSoulOn = false; boss.bsSoulOffT = 9; boss.bsExposedT = 8;
        /* their Paralysis + Fatal resists, translated: exposed above (+50% taken) */
        bsFloat(boss, "SOUL LINK BROKEN", "#b48ad8", 15);
      }
    }

    /* ----- adds ----- */
    function bsAddInit(e) { e.bsAdd = true; e.bsAtkT = rnd(1.2, 2.2); e.touchCd = 0; e.bsStr = 0; e.aim = 0; e.lockAim = 0; }
    function bsAddCleave(e, dmg, arc, range, opts) {
      let hit = false;
      for (const p of alivePlayers()) {
        if (dist2(e.x, e.y, p.x, p.y) > (range + p.r) ** 2) continue;
        if (arc < TAU - 0.01 && Math.abs(bsNormAng(angTo(e.x, e.y, p.x, p.y) - e.lockAim)) > arc / 2) continue;
        bsHurtPlayer(p, dmg, e, opts);
        hit = true;
      }
      e.bsSwingT = 0.24;
      return hit;
    }
    function bsAddAI(e, dt) {
      if (e.bsDown) { e.vx = 0; e.vy = 0; return; }
      const P = bsTargetFor(e);
      if (!P) { e.vx = 0; e.vy = 0; return; }
      if (e.bsSwingT > 0) e.bsSwingT -= dt;
      if (e.touchCd > 0) e.touchCd -= dt;
      const d = Math.sqrt(dist2(e.x, e.y, P.x, P.y));
      const angP = angTo(e.x, e.y, P.x, P.y);
      e.aim = angP;
      const sm = e.slowMul || 1;
      e.bsAtkT -= dt;
      if (e.type === "bsbyproduct") {
        if (e.bsLungeT > 0) {
          e.bsLungeT -= dt;
          e.vx = Math.cos(e.bsLungeA) * 400 * sm; e.vy = Math.sin(e.bsLungeA) * 400 * sm;
          if (!e.bsLungeHit && d < e.r + P.r + 6) {
            e.bsLungeHit = true;
            bsHurtPlayer(P, 11, e, { haze: 1 });
          }
        } else {
          e.vx = Math.cos(angP) * e.speed * sm; e.vy = Math.sin(angP) * e.speed * sm;
          if (e.bsAtkT <= 0 && d < 340) { e.bsLungeT = 0.32; e.bsLungeA = angP; e.bsLungeHit = false; e.bsAtkT = rnd(2.0, 2.8); }
          else if (e.bsAtkT <= 0) e.bsAtkT = 0.4;
        }
        return;
      }
      if (e.type === "bsangelica") {
        if (d > 300) { e.vx = Math.cos(angP) * e.speed * sm; e.vy = Math.sin(angP) * e.speed * sm; }
        else if (d < 170) { e.vx = -Math.cos(angP) * e.speed * 0.5 * sm; e.vy = -Math.sin(angP) * e.speed * 0.5 * sm; }
        else { e.vx = -Math.sin(angP) * Math.sin(Game.time * 1.3) * e.speed * 0.6 * sm; e.vy = Math.cos(angP) * Math.sin(Game.time * 1.3) * e.speed * 0.6 * sm; }
        if (e.bsAtkT <= 0) {
          e.bsAtkT = rnd(2.2, 3.0); e.lockAim = angP;
          if (d > 210) {
            ebullets.push({ x: e.x + Math.cos(angP) * (e.r + 6), y: e.y + Math.sin(angP) * (e.r + 6),
              vx: Math.cos(angP) * 400, vy: Math.sin(angP) * 400, r: 7, dmg: 12, t: 0, color: "#e8d8ff", owner: e,
              bsBleed: 1, bsBind: 1, bsPara: 3 });
          } else {
            bsAddCleave(e, 14, 2.4, 165, { bleed: 2, fragile: 1 });
          }
        }
        return;
      }
      /* Images of the Bygones */
      const boss = bsFindBoss();
      if (e.bsSub === "fervent") {
        e.bsLifeT = (e.bsLifeT || 18) - dt;
        if (e.bsLifeT <= 0 && !e.dead) { killEnemy(e, null); return; }  /* dies at the end of its third scene */
      }
      if (e.bsSub === "pulsation") {
        e.bsCycT = (e.bsCycT || 6) - dt;
        if (e.bsCycT <= 0) {
          e.bsCycT = 6;
          if (!e.bsCycHit) {
            e.hp -= 35;
            if (e.hp <= 0 && !e.dead) { killEnemy(e, null); return; }
            bsFloat(e, "PULSATION \u2014 NO BLOOD DRAWN", "#ff8a7a", 11);
          }
          e.bsCycHit = false;
        }
      }
      e.vx = Math.cos(angP) * e.speed * sm; e.vy = Math.sin(angP) * e.speed * sm;
      if (e.bsAtkT <= 0) {
        e.bsAtkT = e.bsSub === "learn" ? rnd(2.4, 3.2) : rnd(2.0, 2.8);
        e.lockAim = angP;
        if (e.bsSub === "pulsation") {
          if (bsAddCleave(e, 15, 2.4, 170, null)) {
            e.bsCycHit = true;
            if (boss) boss.bsStr = Math.min(6, (boss.bsStr || 0) + 1);
            for (const im of bsAliveAdds("bsimage")) im.bsStr = Math.min(6, (im.bsStr || 0) + 1);
          }
        } else if (e.bsSub === "aspiration") {
          e.bsShift = !e.bsShift;
          if (e.bsShift && d > 190) {
            ebullets.push({ x: e.x + Math.cos(angP) * (e.r + 6), y: e.y + Math.sin(angP) * (e.r + 6),
              vx: Math.cos(angP) * 410, vy: Math.sin(angP) * 410, r: 7, dmg: 14, t: 0, color: "#8ad8ff", owner: e, bsBleed: 2, bsBind: 1 });
          } else bsAddCleave(e, 17, 2.4, 175, { bleed: 2 });
        } else if (e.bsSub === "fervent") {
          bsAddCleave(e, 17, 2.6, 180, { bind: 1 });
        } else if (e.bsSub === "learn") {
          if (bsAddCleave(e, 19, 2.2, 180, { para: 5 })) {
            if (typeof floatText === "function") floatText(P.x, P.y - P.r - 18, "LIES", "#cfd3da", 12);
            P.bsLiesT = 6;
          }
        }
      }
    }
    function bsWeaponAI(e, dt) { e.vx = 0; e.vy = 0; }
    function bsDefeatedAI(e, dt) {
      e.vx = 0; e.vy = 0;
      e.bsFadeT = (typeof e.bsFadeT === "number" ? e.bsFadeT : 5) - dt;
      if (e.bsFadeT <= 0) e.dead = true;
    }

    /* Phase 2, the Distorted Roland: a sprawling mass of limbs, mouths and
       tendrils (1000 HP in Ruina, and it shows). Drawn huge \u2014 e.r is 48 in
       this phase \u2014 facing the aim, front limbs rearing when he winds up and
       sweeping while the swing plays. */
    function drawBsDistortedBody(g, e, aim, now, flash) {
      const s = Math.max(1.6, (e.r || 48) / 13);
      const C = function (c) { return flash ? "#ffffff" : c; };
      const swinging = (e.bsSwingT || 0) > 0;
      const swingProg = swinging ? clamp(1 - e.bsSwingT / 0.24, 0, 1) : 0;
      const winding = e.phase === "wind";
      function limb(x0, y0, ang, len, bend, w0, col) {
        const mx = x0 + Math.cos(ang) * len * 0.52, my = y0 + Math.sin(ang) * len * 0.52 + bend;
        const ex = mx + Math.cos(ang + bend * 0.05) * len * 0.52, ey = my + Math.sin(ang + bend * 0.05) * len * 0.52;
        g.lineCap = "round"; g.lineJoin = "round";
        g.strokeStyle = C(col); g.lineWidth = w0;
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(mx, my); g.stroke();
        g.lineWidth = w0 * 0.62;
        g.beginPath(); g.moveTo(mx, my); g.lineTo(ex, ey); g.stroke();
        /* claw */
        g.strokeStyle = C("#bfb096"); g.lineWidth = w0 * 0.2;
        for (let cI = -1; cI <= 1; cI++) {
          const ca = ang + bend * 0.05 + cI * 0.45;
          g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex + Math.cos(ca) * 4.2, ey + Math.sin(ca) * 4.2); g.stroke();
        }
        g.lineCap = "butt";
      }
      function mouth(x, y, rad, open, rot) {
        g.save(); g.translate(x, y); g.rotate(rot);
        g.fillStyle = C("#160404");
        g.beginPath(); g.ellipse(0, 0, rad, rad * 0.72 * open, 0, 0, TAU); g.fill();
        g.strokeStyle = C("#8f2a1c"); g.lineWidth = 1.6; g.stroke();
        g.fillStyle = C("#e8dcc0");
        const teeth = 7;
        for (let i = 0; i < teeth; i++) {
          const a = (i / (teeth - 1) - 0.5) * 2.4;
          const tx = Math.cos(a) * rad * 0.82, ty = -Math.abs(Math.sin(a)) * rad * 0.5 - rad * 0.18 * open;
          g.beginPath(); g.moveTo(tx - 1.1, ty); g.lineTo(tx, ty + 2.6); g.lineTo(tx + 1.1, ty); g.closePath(); g.fill();
          const bx = Math.cos(a) * rad * 0.82, by2 = Math.abs(Math.sin(a)) * rad * 0.5 + rad * 0.18 * open;
          g.beginPath(); g.moveTo(bx - 1.1, by2); g.lineTo(bx, by2 - 2.6); g.lineTo(bx + 1.1, by2); g.closePath(); g.fill();
        }
        g.restore();
      }
      g.save();
      g.scale(s, s);
      g.rotate(aim);
      g.translate(0, Math.sin(now * 5.2) * 0.7);
      /* ground shadow so the mass reads against the grate */
      g.fillStyle = "rgba(0,0,0,0.5)";
      g.beginPath(); g.ellipse(0, 4, 21, 16, 0, 0, TAU); g.fill();
      /* rear limbs */
      const backA = [-2.75, -2.15, -1.55, 1.55, 2.15, 2.75];
      for (let i = 0; i < backA.length; i++) {
        const sway = Math.sin(now * 2.1 + i * 1.7) * 2.4;
        limb(Math.cos(backA[i]) * 7, Math.sin(backA[i]) * 7, backA[i], 15 + (i % 3) * 2.5, sway, 7.6, i % 2 ? "#82291a" : "#6e1f12");
      }
      /* tail tendrils curling behind */
      g.lineCap = "round";
      for (let i = -1; i <= 1; i++) {
        g.strokeStyle = C(i === 0 ? "#8a2a1c" : "#742214"); g.lineWidth = 4.6 - Math.abs(i) * 0.8;
        g.beginPath();
        g.moveTo(-9, i * 5);
        g.bezierCurveTo(-18, i * 9 + Math.sin(now * 2.6 + i * 2) * 3, -24, i * 4 - Math.cos(now * 2.2 + i) * 4, -28 + Math.sin(now * 3 + i * 2.4) * 2, i * 11);
        g.stroke();
      }
      /* the mass itself: overlapping flesh humps */
      g.fillStyle = C("#6e1d12");
      g.beginPath(); g.ellipse(0, 0, 16.5, 12.5, 0, 0, TAU); g.fill();
      const humps = [[-8, -6, 7.6], [-6, 7, 6.6], [6, -8, 7], [7, 8, 6], [-1, 0, 9.6]];
      for (const h of humps) {
        g.fillStyle = C("#8a2a1a");
        g.beginPath(); g.arc(h[0], h[1], h[2], 0, TAU); g.fill();
      }
      g.fillStyle = C("#57150d");
      g.beginPath(); g.ellipse(-3, 3, 11, 7, 0.4, 0, TAU); g.fill();
      g.fillStyle = C("#a04028");
      g.beginPath(); g.ellipse(3, -3, 7, 4.6, -0.5, 0, TAU); g.fill();
      /* veins */
      g.strokeStyle = C("#d06a3a"); g.lineWidth = 1.7;
      for (let i = 0; i < 5; i++) {
        const a = i * 1.25 + 0.4;
        g.beginPath();
        g.moveTo(Math.cos(a) * 3, Math.sin(a) * 3);
        g.quadraticCurveTo(Math.cos(a + 0.5) * 9, Math.sin(a + 0.5) * 8, Math.cos(a + 0.2) * 13, Math.sin(a + 0.2) * 10);
        g.stroke();
      }
      /* the body is pocked with circular mouth-holes, ringed in raw flesh */
      const holes = [[-9, -3, 2.6], [-4, -7, 2.1], [1, -5, 2.9], [6, -3, 2.2], [-6, 2.4, 2.3], [0, 1.6, 3.2], [5, 4.4, 2.5], [-2, 6.4, 2.0], [9, 1, 1.8], [-11, 4, 1.9]];
      for (let i = 0; i < holes.length; i++) {
        const hx = holes[i][0], hy = holes[i][1], hr = holes[i][2] * (1 + Math.sin(now * 3.4 + i * 1.9) * 0.1);
        g.fillStyle = C("#160404");
        g.beginPath(); g.arc(hx, hy, hr, 0, TAU); g.fill();
        g.strokeStyle = C("#b04a30"); g.lineWidth = 1.3;
        g.beginPath(); g.arc(hx, hy, hr, 0, TAU); g.stroke();
        g.fillStyle = C("#e8dcc0");
        g.beginPath(); g.arc(hx - hr * 0.3, hy - hr * 0.55, 0.55, 0, TAU); g.fill();
        g.beginPath(); g.arc(hx + hr * 0.25, hy - hr * 0.6, 0.5, 0, TAU); g.fill();
      }
      /* curling tentacle spirals rising off the back */
      g.lineCap = "round";
      const curls = [[-13, -11, 1], [-4, -14, -1], [7, -13, 1]];
      for (const cu of curls) {
        g.strokeStyle = C("#8a2a1c"); g.lineWidth = 3.2;
        g.beginPath();
        g.arc(cu[0], cu[1], 4.6, cu[2] > 0 ? 2.6 : 0.6, cu[2] > 0 ? 7.4 : 5.4, cu[2] < 0);
        g.stroke();
        g.lineWidth = 1.8;
        g.beginPath();
        g.arc(cu[0], cu[1], 2.2, cu[2] > 0 ? 3 : 1, cu[2] > 0 ? 8 : 6.4, cu[2] < 0);
        g.stroke();
      }
      g.lineCap = "butt";
      /* bone spikes along the spine */
      g.fillStyle = C("#d8c9b0");
      for (let i = 0; i < 5; i++) {
        const bx = -11 + i * 4.6, by = (i % 2 ? -1 : 1) * (6.5 - Math.abs(i - 2) * 0.7);
        g.beginPath(); g.moveTo(bx - 1.6, by); g.lineTo(bx, by + (by < 0 ? -4.4 : 4.4)); g.lineTo(bx + 1.6, by); g.closePath(); g.fill();
      }
      /* side limbs */
      limb(6, -9, -1.15 + Math.sin(now * 1.9) * 0.08, 17, Math.sin(now * 2.4) * 2, 8, "#8a2a1a");
      limb(6, 9, 1.15 + Math.cos(now * 1.7) * 0.08, 17, Math.cos(now * 2.1) * 2, 8, "#742214");
      /* front limbs \u2014 rear up on the wind-up, sweep on the strike */
      let fa = 0.62;
      if (winding) fa = 1.15;
      else if (swinging) fa = 0.62 - swingProg * 1.7;
      limb(10, -7, -fa + Math.sin(now * 3.1) * 0.05, 19, -3, 9.4, "#9a3520");
      limb(10, 7, fa + Math.cos(now * 2.7) * 0.05, 19, 3, 9.4, "#842a18");
      /* the long-necked head rearing at the front-left, crest of bone blades */
      g.strokeStyle = C("#7a2418"); g.lineWidth = 6.4; g.lineCap = "round";
      g.beginPath();
      g.moveTo(8, -6);
      g.quadraticCurveTo(15, -11, 20, -13 + Math.sin(now * 2.2) * 1.2);
      g.stroke();
      g.lineCap = "butt";
      g.save();
      g.translate(21, -13.4 + Math.sin(now * 2.2) * 1.2);
      g.rotate(-0.5);
      g.fillStyle = C("#6e1d12");
      g.beginPath(); g.ellipse(0, 0, 6.4, 4.2, 0, 0, TAU); g.fill();
      g.fillStyle = C("#160404");
      g.beginPath(); g.ellipse(2.6, 0.8, 3.4, 1.9 + Math.sin(now * 4.8) * 0.4, 0, 0, TAU); g.fill();
      g.fillStyle = C("#d8c9b0");
      for (let i = 0; i < 4; i++) {
        const bx2 = -4.6 + i * 2.9;
        g.beginPath(); g.moveTo(bx2, -3); g.lineTo(bx2 + 0.9, -7.4 - (i % 2) * 1.6); g.lineTo(bx2 + 2.2, -2.8); g.closePath(); g.fill();
      }
      if (!flash) {
        g.fillStyle = "#ffb13d";
        g.beginPath(); g.arc(-2.4, -1.4, 1, 0, TAU); g.fill();
      }
      g.restore();
      /* mouths: the great one at the front (Bite of Flesh), two smaller jaws */
      const openMain = winding ? 1.5 : 0.85 + Math.sin(now * 4.4) * 0.18;
      mouth(12.5, 0, 5.2, openMain, 0);
      mouth(4, -9.5, 3.1, 0.8 + Math.sin(now * 5.1 + 2) * 0.2, -0.5);
      mouth(4.5, 9.5, 3.1, 0.8 + Math.cos(now * 4.6) * 0.2, 0.5);
      /* clustered eyes */
      if (!flash) {
        const eyes = [[7, -3.4], [9, -1.2], [6, 3.8], [8.4, 1.8], [-3, -8.6]];
        for (let i = 0; i < eyes.length; i++) {
          g.fillStyle = i % 2 ? "#ffb13d" : "#f4efe6";
          g.beginPath(); g.arc(eyes[i][0], eyes[i][1], i % 2 ? 0.9 : 1.15, 0, TAU); g.fill();
        }
      }
      g.restore();
    }

    /* Phase 2's custom floor: the red-lit grate of the reception stage \u2014
       glowing slatted plates, cross beams, pillars of red light along the
       far wall, drifting smoke. World-space like the Language foundry, so it
       rides the camera shake; it belongs to the phase, not the warden. */
    function drawBsPhase2Floor() {
      const boss = bsFindBoss();
      if (!boss || boss.bsPhase !== 2) return;
      if (!Game || Game.inSaloon || Game.inUnknown || Game.inRift) return;
      if (typeof cx === "undefined" || typeof W !== "number" || typeof H !== "number") return;
      if (typeof MAP === "undefined" || !Game.cam) return;
      const t = typeof Game.time === "number" ? Game.time : 0;
      const zoom = (typeof ZOOM === "number" && ZOOM > 0) ? ZOOM : 1;
      const vw = (typeof VW === "number" && VW > 0) ? VW : W / zoom;
      const vh = (typeof VH === "number" && VH > 0) ? VH : H / zoom;
      const vx0 = Math.max(30, Game.cam.x - 60), vy0 = Math.max(30, Game.cam.y - 60);
      const vx1 = Math.min(MAP.w - 30, Game.cam.x + vw + 60), vy1 = Math.min(MAP.h - 30, Game.cam.y + vh + 60);
      cx.save();
      if (rmWorldXf) cx.setTransform(rmWorldXf.a, rmWorldXf.b, rmWorldXf.c, rmWorldXf.d, rmWorldXf.e, rmWorldXf.f);
      else { cx.scale(zoom, zoom); cx.translate(-Game.cam.x, -Game.cam.y); }
      cx.globalAlpha = 1;
      cx.fillStyle = "rgba(30,4,5,0.34)";
      cx.fillRect(30, 30, MAP.w - 60, MAP.h - 60);
      const TILE = 90;
      const tx0 = Math.floor(vx0 / TILE), tx1 = Math.floor(vx1 / TILE);
      const ty0 = Math.floor(vy0 / TILE), ty1 = Math.floor(vy1 / TILE);
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const px = tx * TILE, py = ty * TILE;
          cx.fillStyle = "rgba(10,2,3,0.55)";
          cx.fillRect(px, py, TILE, TILE);
          /* grate slats: 2 cols x 3 rows of glowing vents per plate */
          for (let gy = 0; gy < 3; gy++) {
            for (let gx = 0; gx < 2; gx++) {
              const cellX = px + gx * 45, cellY = py + gy * 30;
              const hsh = hash01(tx * 37.7 + ty * 91.3 + gx * 13.1 + gy * 7.7);
              const flick = 0.72 + 0.28 * Math.sin(t * 3.4 + tx * 5.1 + ty * 3.3 + gx * 2 + gy);
              const glow = (0.18 + hsh * 0.62) * flick;
              cx.fillStyle = hsh > 0.9 ? "rgba(255,110,40," + (glow * 0.7).toFixed(3) + ")" : "rgba(255,44,24," + (glow * 0.42).toFixed(3) + ")";
              cx.fillRect(cellX + 6, cellY + 11, 33, 7);
              cx.fillStyle = "rgba(255,160,90," + (glow * 0.35).toFixed(3) + ")";
              cx.fillRect(cellX + 6, cellY + 11, 33, 2);
              cx.strokeStyle = "rgba(5,1,2,0.7)";
              cx.lineWidth = 1.4;
              cx.strokeRect(cellX + 3, cellY + 3, 39, 24);
            }
          }
        }
      }
      /* cross beams over the grate, riveted */
      cx.fillStyle = "rgba(12,3,4,0.8)";
      for (let gx = Math.floor(vx0 / 270) * 270; gx <= vx1; gx += 270) cx.fillRect(gx, vy0, 15, vy1 - vy0);
      for (let gy = Math.floor(vy0 / 270) * 270; gy <= vy1; gy += 270) cx.fillRect(vx0, gy, vx1 - vx0, 15);
      cx.fillStyle = "rgba(120,90,80,0.5)";
      for (let rx = Math.floor(vx0 / 270) * 270; rx <= vx1; rx += 270) {
        for (let ry = vy0 + 14; ry < vy1; ry += 46) { cx.beginPath(); cx.arc(rx + 7, ry, 1.6, 0, Math.PI * 2); cx.fill(); }
      }
      /* far wall: machinery band and pillars of red light along the top edge */
      const wallH = 96;
      let wgrad = cx.createLinearGradient(0, 30, 0, 30 + wallH + 46);
      wgrad.addColorStop(0, "rgba(22,5,6,0.92)");
      wgrad.addColorStop(0.75, "rgba(46,10,8,0.55)");
      wgrad.addColorStop(1, "rgba(46,10,8,0)");
      cx.fillStyle = wgrad;
      cx.fillRect(30, 30, MAP.w - 60, wallH + 46);
      for (let i = 0; i < 26; i++) {
        const wx = 60 + hash01(i * 41.3) * (MAP.w - 120);
        if (wx < vx0 - 90 || wx > vx1 + 90) continue;
        const ww = 26 + hash01(i * 17.9) * 54, wh = 30 + hash01(i * 23.7) * 44;
        cx.fillStyle = "rgba(8,2,3,0.85)";
        cx.fillRect(wx, 34, ww, wh);
        cx.fillStyle = "rgba(255,120,50," + (0.25 + hash01(i * 7.1) * 0.3).toFixed(3) + ")";
        cx.fillRect(wx + 4, 40 + hash01(i * 3.3) * (wh - 14), ww - 8, 2.4);
      }
      for (let i = 0; i < 9; i++) {
        const pxx = 90 + hash01(i * 61.7) * (MAP.w - 180);
        if (pxx < vx0 - 60 || pxx > vx1 + 60) continue;
        const pw = 8 + hash01(i * 29.3) * 9;
        const pg = cx.createLinearGradient(0, 30, 0, 210);
        pg.addColorStop(0, "rgba(255,42,26,0.5)");
        pg.addColorStop(1, "rgba(255,42,26,0)");
        cx.fillStyle = pg;
        cx.fillRect(pxx, 30, pw, 180);
      }
      /* drifting smoke banks */
      for (let i = 0; i < 22; i++) {
        const sx = 40 + ((hash01(i * 19.7) * MAP.w + t * (6 + hash01(i * 5.3) * 10)) % (MAP.w - 80));
        const sy = 50 + hash01(i * 31.1) * (MAP.h - 100);
        if (sx < vx0 - 160 || sx > vx1 + 160 || sy < vy0 - 80 || sy > vy1 + 80) continue;
        cx.fillStyle = "rgba(140,128,118,0.07)";
        cx.beginPath(); cx.ellipse(sx, sy, 60 + hash01(i * 3.9) * 70, 16 + hash01(i * 8.3) * 12, 0, 0, Math.PI * 2); cx.fill();
      }
      /* embers off the hot grate */
      for (let i = 0; i < 50; i++) {
        const ax = hash01(i * 17.31) * MAP.w;
        const ay = 60 + hash01(i * 29.77) * (MAP.h - 120);
        if (ax < vx0 - 20 || ax > vx1 + 20 || ay < vy0 - 20 || ay > vy1 + 200) continue;
        const rise = ((t * (14 + hash01(i * 7.7) * 24) + hash01(i * 13.3) * 260) % 220);
        cx.globalAlpha = Math.max(0, 1 - rise / 220) * (0.3 + 0.5 * hash01(i * 3.9));
        cx.fillStyle = hash01(i * 5.1) > 0.75 ? "#ffd23d" : "#ff4a26";
        cx.beginPath(); cx.arc(ax + Math.sin(t * 2 + i * 1.7) * 4, ay - rise, 1.1 + hash01(i * 9.4) * 1.6, 0, Math.PI * 2); cx.fill();
      }
      cx.globalAlpha = 1;
      cx.restore();
      /* screen space: furnace gloom */
      cx.save();
      cx.setTransform(1, 0, 0, 1, 0, 0);
      let grad = cx.createLinearGradient(0, 0, 0, 130);
      grad.addColorStop(0, "rgba(20,2,3,0.4)");
      grad.addColorStop(1, "rgba(20,2,3,0)");
      cx.fillStyle = grad; cx.fillRect(0, 0, W, 130);
      grad = cx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, Math.max(W, H) * 0.76);
      grad.addColorStop(0, "rgba(30,3,3,0)");
      grad.addColorStop(1, "rgba(30,3,3,0.22)");
      cx.fillStyle = grad; cx.fillRect(0, 0, W, H);
      cx.restore();
      cx.globalAlpha = 1;
    }

    /* Phase 3's floor: the melted red stage \u2014 organic pools of blood-light,
       dripping dark from the far wall, skulls heaped along its base. */
    function drawBsPhase3Floor() {
      const boss = bsFindBoss();
      if (!boss || boss.bsPhase !== 3) return;
      if (!Game || Game.inSaloon || Game.inUnknown || Game.inRift) return;
      if (typeof cx === "undefined" || typeof W !== "number" || typeof H !== "number") return;
      if (typeof MAP === "undefined" || !Game.cam) return;
      const t = typeof Game.time === "number" ? Game.time : 0;
      const zoom = (typeof ZOOM === "number" && ZOOM > 0) ? ZOOM : 1;
      const vw = (typeof VW === "number" && VW > 0) ? VW : W / zoom;
      const vh = (typeof VH === "number" && VH > 0) ? VH : H / zoom;
      const vx0 = Math.max(30, Game.cam.x - 60), vy0 = Math.max(30, Game.cam.y - 60);
      const vx1 = Math.min(MAP.w - 30, Game.cam.x + vw + 60), vy1 = Math.min(MAP.h - 30, Game.cam.y + vh + 60);
      cx.save();
      if (rmWorldXf) cx.setTransform(rmWorldXf.a, rmWorldXf.b, rmWorldXf.c, rmWorldXf.d, rmWorldXf.e, rmWorldXf.f);
      else { cx.scale(zoom, zoom); cx.translate(-Game.cam.x, -Game.cam.y); }
      cx.globalAlpha = 1;
      cx.fillStyle = "rgba(34,3,3,0.42)";
      cx.fillRect(30, 30, MAP.w - 60, MAP.h - 60);
      /* far wall: dark red, a black void arch, drips running down */
      let wgrad = cx.createLinearGradient(0, 30, 0, 230);
      wgrad.addColorStop(0, "rgba(24,2,2,0.95)");
      wgrad.addColorStop(0.7, "rgba(70,8,6,0.55)");
      wgrad.addColorStop(1, "rgba(70,8,6,0)");
      cx.fillStyle = wgrad;
      cx.fillRect(30, 30, MAP.w - 60, 200);
      const archX = MAP.w / 2;
      if (archX > vx0 - 320 && archX < vx1 + 320) {
        cx.fillStyle = "rgba(0,0,0,0.88)";
        cx.beginPath(); cx.ellipse(archX, 36, MAP.w * 0.13, 118, 0, 0, Math.PI * 2); cx.fill();
      }
      for (let i = 0; i < 44; i++) {
        const dx = 40 + hash01(i * 41.7) * (MAP.w - 80);
        if (dx < vx0 - 20 || dx > vx1 + 20) continue;
        const len = 24 + hash01(i * 13.9) * 110;
        const drip = 0.3 + hash01(i * 7.3) * 0.45;
        cx.strokeStyle = "rgba(200,26,16," + drip.toFixed(3) + ")";
        cx.lineWidth = 2 + hash01(i * 3.1) * 2.4;
        cx.beginPath(); cx.moveTo(dx, 32); cx.lineTo(dx + Math.sin(t * 0.7 + i) * 1.5, 32 + len); cx.stroke();
        cx.fillStyle = "rgba(230,40,24," + drip.toFixed(3) + ")";
        cx.beginPath(); cx.arc(dx, 34 + len, 2.4, 0, Math.PI * 2); cx.fill();
      }
      /* heaped skulls along the wall's base */
      for (let i = 0; i < 70; i++) {
        const sx = 44 + hash01(i * 53.3) * (MAP.w - 88);
        if (sx < vx0 - 16 || sx > vx1 + 16) continue;
        const sy = 150 + hash01(i * 27.7) * 26;
        if (sy < vy0 - 10 || sy > vy1 + 10) continue;
        const sr = 3 + hash01(i * 9.1) * 2.6;
        cx.fillStyle = "rgba(196,178,158," + (0.32 + hash01(i * 5.7) * 0.3).toFixed(3) + ")";
        cx.beginPath(); cx.arc(sx, sy, sr, 0, Math.PI * 2); cx.fill();
        cx.fillStyle = "rgba(10,2,2,0.8)";
        cx.beginPath(); cx.arc(sx - sr * 0.35, sy - sr * 0.1, sr * 0.22, 0, Math.PI * 2); cx.fill();
        cx.beginPath(); cx.arc(sx + sr * 0.35, sy - sr * 0.1, sr * 0.22, 0, Math.PI * 2); cx.fill();
      }
      /* melted organic pools across the floor, bright-rimmed and breathing */
      const TILE = 90;
      const tx0 = Math.floor(vx0 / TILE), tx1 = Math.floor(vx1 / TILE);
      const ty0 = Math.floor(vy0 / TILE), ty1 = Math.floor(vy1 / TILE);
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const px = tx * TILE, py = ty * TILE;
          const h1 = hash01(tx * 127.1 + ty * 311.7), h2 = hash01(tx * 269.5 + ty * 183.1);
          if (h1 < 0.42) {
            cx.fillStyle = "rgba(12,2,2," + (0.2 + h1 * 0.4).toFixed(3) + ")";
            cx.fillRect(px, py, TILE, TILE);
          }
          const ex = px + TILE * (0.3 + h1 * 0.4), ey = py + TILE * (0.3 + h2 * 0.4);
          const erx = 13 + h1 * 17, ery = 7 + h2 * 8;
          const flick = 0.7 + 0.3 * Math.sin(t * 2.6 + tx * 6.1 + ty * 9.4);
          if (h1 > 0.86) {
            cx.fillStyle = "rgba(96,8,5,0.4)";
            cx.beginPath(); cx.ellipse(ex, ey, erx * 0.8, ery * 0.8, h1 * 3, 0, Math.PI * 2); cx.fill();
            cx.fillStyle = "rgba(206,24,15," + (0.16 * flick).toFixed(3) + ")";
            cx.beginPath(); cx.ellipse(ex, ey, erx * 0.55, ery * 0.55, h1 * 3, 0, Math.PI * 2); cx.fill();
          }
          /* wavy marble veins of melted light wandering the tile */
          if (h2 > 0.3) {
            cx.strokeStyle = "rgba(255,64,34," + (0.3 * flick).toFixed(3) + ")";
            cx.lineWidth = 2.1; cx.lineCap = "round";
            cx.beginPath();
            let cxx = ex, cyy = ey;
            cx.moveTo(cxx, cyy);
            const ang = h1 * 6.28;
            for (let sLine = 1; sLine <= 4; sLine++) {
              const ja = ang + (hash01(tx * 31 + ty * 57 + sLine * 13) - 0.5) * 1.4;
              cxx += Math.cos(ja) * 17; cyy += Math.sin(ja) * 17;
              cx.lineTo(cxx, cyy);
            }
            cx.stroke(); cx.lineCap = "butt";
          }
        }
      }
      cx.restore();
      cx.save();
      cx.setTransform(1, 0, 0, 1, 0, 0);
      let grad = cx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.36, W / 2, H / 2, Math.max(W, H) * 0.74);
      grad.addColorStop(0, "rgba(40,2,2,0)");
      grad.addColorStop(1, "rgba(40,2,2,0.28)");
      cx.fillStyle = grad; cx.fillRect(0, 0, W, H);
      cx.restore();
      cx.globalAlpha = 1;
    }

    /* Phases 4 & 5's floor: cracked grey stone under storm-smoke \u2014 pale
       light pooling between the fractures, ash drifting on the wind. */
    function drawBsPhase45Floor() {
      const boss = bsFindBoss();
      if (!boss || (boss.bsPhase !== 4 && boss.bsPhase !== 5)) return;
      if (!Game || Game.inSaloon || Game.inUnknown || Game.inRift) return;
      if (typeof cx === "undefined" || typeof W !== "number" || typeof H !== "number") return;
      if (typeof MAP === "undefined" || !Game.cam) return;
      const t = typeof Game.time === "number" ? Game.time : 0;
      const zoom = (typeof ZOOM === "number" && ZOOM > 0) ? ZOOM : 1;
      const vw = (typeof VW === "number" && VW > 0) ? VW : W / zoom;
      const vh = (typeof VH === "number" && VH > 0) ? VH : H / zoom;
      const vx0 = Math.max(30, Game.cam.x - 60), vy0 = Math.max(30, Game.cam.y - 60);
      const vx1 = Math.min(MAP.w - 30, Game.cam.x + vw + 60), vy1 = Math.min(MAP.h - 30, Game.cam.y + vh + 60);
      cx.save();
      if (rmWorldXf) cx.setTransform(rmWorldXf.a, rmWorldXf.b, rmWorldXf.c, rmWorldXf.d, rmWorldXf.e, rmWorldXf.f);
      else { cx.scale(zoom, zoom); cx.translate(-Game.cam.x, -Game.cam.y); }
      cx.globalAlpha = 1;
      cx.fillStyle = "rgba(16,16,19,0.34)";
      cx.fillRect(30, 30, MAP.w - 60, MAP.h - 60);
      const TILE = 90;
      const tx0 = Math.floor(vx0 / TILE), tx1 = Math.floor(vx1 / TILE);
      const ty0 = Math.floor(vy0 / TILE), ty1 = Math.floor(vy1 / TILE);
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const px = tx * TILE, py = ty * TILE;
          const h1 = hash01(tx * 127.1 + ty * 311.7 + 9.2), h2 = hash01(tx * 269.5 + ty * 183.1 + 4.4);
          cx.fillStyle = "rgba(" + Math.round(66 + h1 * 30) + "," + Math.round(68 + h1 * 30) + "," + Math.round(74 + h1 * 32) + "," + (0.16 + h2 * 0.2).toFixed(3) + ")";
          cx.fillRect(px, py, TILE, TILE);
          /* light catching one facet of the stone */
          if (h1 > 0.55) {
            cx.fillStyle = "rgba(224,230,240," + ((h1 - 0.55) * 0.16).toFixed(3) + ")";
            cx.beginPath();
            cx.moveTo(px + 8, py + TILE - 10);
            cx.lineTo(px + TILE * (0.3 + h2 * 0.3), py + 10);
            cx.lineTo(px + TILE - 8, py + TILE * (0.3 + h1 * 0.3));
            cx.closePath(); cx.fill();
          }
          /* fracture network */
          cx.strokeStyle = "rgba(6,6,8,0.85)";
          cx.lineWidth = 1.7; cx.lineCap = "round";
          for (let cI = 0; cI < 3; cI++) {
            const seed = tx * 71.3 + ty * 43.7 + cI * 19.1;
            let cxx = px + hash01(seed) * TILE, cyy = py + (cI === 0 ? 0 : hash01(seed + 3) * TILE);
            cx.beginPath(); cx.moveTo(cxx, cyy);
            for (let sLine = 1; sLine <= 3; sLine++) {
              cxx += (hash01(seed + sLine * 7.7) - 0.35) * 52;
              cyy += (hash01(seed + sLine * 3.3) - 0.3) * 40;
              cx.lineTo(clamp(cxx, px - 6, px + TILE + 6), clamp(cyy, py - 6, py + TILE + 6));
            }
            cx.stroke();
          }
          cx.lineCap = "butt";
        }
      }
      /* storm-smoke banked along the far edge, pale light under it */
      let mg = cx.createLinearGradient(0, 30, 0, 190);
      mg.addColorStop(0, "rgba(10,10,12,0.9)");
      mg.addColorStop(0.7, "rgba(150,156,168,0.18)");
      mg.addColorStop(1, "rgba(150,156,168,0)");
      cx.fillStyle = mg;
      cx.fillRect(30, 30, MAP.w - 60, 160);
      for (let i = 0; i < 18; i++) {
        const cxp = 50 + hash01(i * 47.9) * (MAP.w - 100);
        if (cxp < vx0 - 180 || cxp > vx1 + 180) continue;
        const cyy = 56 + hash01(i * 23.3) * 66;
        const crx = 60 + hash01(i * 11.7) * 110;
        cx.fillStyle = "rgba(14,14,17," + (0.5 + hash01(i * 5.9) * 0.3).toFixed(3) + ")";
        cx.beginPath(); cx.ellipse(cxp, cyy, crx, 26 + hash01(i * 7.7) * 20, 0, 0, Math.PI * 2); cx.fill();
        cx.strokeStyle = "rgba(214,220,232,0.22)";
        cx.lineWidth = 1.4;
        cx.beginPath(); cx.ellipse(cxp, cyy + 14, crx * 0.8, 18, 0, 0.15 * Math.PI, 0.85 * Math.PI); cx.stroke();
      }
      /* drifting ash */
      for (let i = 0; i < 36; i++) {
        const ax = 40 + ((hash01(i * 17.31) * MAP.w + t * (9 + hash01(i * 7.7) * 14)) % (MAP.w - 80));
        const ay = 50 + hash01(i * 29.77) * (MAP.h - 100);
        if (ax < vx0 - 20 || ax > vx1 + 20 || ay < vy0 - 20 || ay > vy1 + 20) continue;
        cx.globalAlpha = 0.25 + hash01(i * 3.9) * 0.4;
        cx.fillStyle = "#cfd6e2";
        cx.beginPath(); cx.arc(ax, ay + Math.sin(t * 1.4 + i * 1.9) * 5, 1.1 + hash01(i * 9.4) * 1.4, 0, Math.PI * 2); cx.fill();
      }
      cx.globalAlpha = 1;
      cx.restore();
      cx.save();
      cx.setTransform(1, 0, 0, 1, 0, 0);
      let grad = cx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.38, W / 2, H / 2, Math.max(W, H) * 0.76);
      grad.addColorStop(0, "rgba(10,10,14,0)");
      grad.addColorStop(1, "rgba(10,10,14,0.30)");
      cx.fillStyle = grad; cx.fillRect(0, 0, W, H);
      cx.restore();
      cx.globalAlpha = 1;
    }

    /* The Floor of General Works \u2014 Roland's floor: grey book-paved stone,
       heaped rubble of dead volumes, and the twisted spires of stacked books
       rising against the hazy towers. Worn by Roland himself, and under
       Phase 1 of his reception. */
    function drawLorGeneralWorksFloor() {
      const P = (typeof localPlayer === "function") ? localPlayer() : null;
      const boss = bsFindBoss();
      const bossP1 = boss && (boss.bsPhase || 1) === 1;
      if (!bossP1 && (!P || P.char !== "roland")) return;
      if (!Game || Game.inSaloon || Game.inUnknown || Game.inRift) return;
      if (typeof cx === "undefined" || typeof W !== "number" || typeof H !== "number") return;
      if (typeof MAP === "undefined" || !Game.cam) return;
      const t = typeof Game.time === "number" ? Game.time : 0;
      const zoom = (typeof ZOOM === "number" && ZOOM > 0) ? ZOOM : 1;
      const vw = (typeof VW === "number" && VW > 0) ? VW : W / zoom;
      const vh = (typeof VH === "number" && VH > 0) ? VH : H / zoom;
      const vx0 = Math.max(30, Game.cam.x - 60), vy0 = Math.max(30, Game.cam.y - 60);
      const vx1 = Math.min(MAP.w - 30, Game.cam.x + vw + 60), vy1 = Math.min(MAP.h - 30, Game.cam.y + vh + 60);
      cx.save();
      if (rmWorldXf) cx.setTransform(rmWorldXf.a, rmWorldXf.b, rmWorldXf.c, rmWorldXf.d, rmWorldXf.e, rmWorldXf.f);
      else { cx.scale(zoom, zoom); cx.translate(-Game.cam.x, -Game.cam.y); }
      cx.globalAlpha = 1;
      cx.fillStyle = "rgba(30,30,28,0.30)";
      cx.fillRect(30, 30, MAP.w - 60, MAP.h - 60);
      /* the bridge: void beyond both parapets, pages falling through it */
      let vgrad = cx.createLinearGradient(0, 30, 0, 190);
      vgrad.addColorStop(0, "rgba(4,5,8,0.92)");
      vgrad.addColorStop(1, "rgba(4,5,8,0)");
      cx.fillStyle = vgrad;
      cx.fillRect(30, 30, MAP.w - 60, 160);
      vgrad = cx.createLinearGradient(0, MAP.h - 30, 0, MAP.h - 190);
      vgrad.addColorStop(0, "rgba(4,5,8,0.92)");
      vgrad.addColorStop(1, "rgba(4,5,8,0)");
      cx.fillStyle = vgrad;
      cx.fillRect(30, MAP.h - 190, MAP.w - 60, 160);
      /* parapets of stacked books along both edges of the bridge-deck */
      const bookShades = ["#776b58", "#8a7d68", "#655c4e", "#978a72", "#7d7260", "#6b6252"];
      function parapetRow(baseY, flip) {
        for (let pxp = vx0 - 30; pxp < vx1 + 30; pxp += 24) {
          const hh = hash01(pxp * 0.37 + baseY);
          const rows = 2 + (hh > 0.6 ? 1 : 0);
          for (let ri = 0; ri < rows; ri++) {
            const bw3 = 17 + hash01(pxp * 1.3 + ri * 7.7 + baseY) * 9;
            const by3 = flip ? baseY + ri * 13 : baseY - ri * 13;
            cx.save();
            cx.translate(pxp + (ri % 2) * 7, by3);
            cx.rotate((hash01(pxp * 0.91 + ri * 3.3 + baseY) - 0.5) * 0.22);
            cx.fillStyle = bookShades[((pxp / 24 | 0) + ri + (flip ? 3 : 0)) % bookShades.length];
            cx.fillRect(-bw3 / 2, flip ? 0 : -13, bw3, 13);
            cx.fillStyle = "rgba(240,232,208,0.75)";
            cx.fillRect(-bw3 / 2 + 1.5, flip ? 0 : -13, bw3 - 3, 3);
            cx.fillStyle = "rgba(8,8,10,0.55)";
            cx.fillRect(-bw3 / 2, flip ? 10 : -3.4, bw3, 3);
            cx.restore();
          }
        }
      }
      parapetRow(150, false);
      parapetRow(MAP.h - 150, true);
      /* far band: hazy towers in warm haze */
      let hgrad = cx.createLinearGradient(0, 30, 0, 210);
      hgrad.addColorStop(0, "rgba(196,188,166,0.34)");
      hgrad.addColorStop(0.65, "rgba(150,144,128,0.16)");
      hgrad.addColorStop(1, "rgba(150,144,128,0)");
      cx.fillStyle = hgrad;
      cx.fillRect(30, 30, MAP.w - 60, 180);
      for (let i = 0; i < 16; i++) {
        const bx = 44 + hash01(i * 37.3) * (MAP.w - 88);
        if (bx < vx0 - 140 || bx > vx1 + 140) continue;
        const bw = 46 + hash01(i * 19.7) * 80, bh = 90 + hash01(i * 23.9) * 90;
        cx.fillStyle = "rgba(118,116,108," + (0.13 + hash01(i * 5.3) * 0.12).toFixed(3) + ")";
        cx.fillRect(bx, 32, bw, bh);
        cx.fillStyle = "rgba(240,236,220,0.13)";
        for (let wy = 40; wy < 30 + bh - 8; wy += 11) {
          for (let wx = bx + 5; wx < bx + bw - 6; wx += 9) {
            if (hash01(wx * 0.13 + wy * 0.71 + i) > 0.45) cx.fillRect(wx, wy, 3.4, 4.6);
          }
        }
      }
      /* the book spires: twisted towers of stacked volumes along the far edge */
      for (let i = 0; i < 8; i++) {
        const sxp = 70 + hash01(i * 61.7) * (MAP.w - 140);
        if (sxp < vx0 - 120 || sxp > vx1 + 120) continue;
        const baseY = 168, height = 120 + hash01(i * 29.3) * 120;
        const lean = (hash01(i * 43.1) - 0.5) * 36;
        const segs = Math.max(6, Math.floor(height / 15));
        for (let sgi = 0; sgi < segs; sgi++) {
          const fr = sgi / segs;
          const segY = baseY - fr * height;
          const segX = sxp + Math.sin(fr * 5.2 + i * 2.1) * 9 * fr + lean * fr * fr;
          const segW = (30 - fr * 15) * (0.8 + hash01(i * 7.7 + sgi * 3.1) * 0.45);
          const shades = ["#776b58", "#8a7d68", "#655c4e", "#978a72", "#7d7260"];
          cx.save();
          cx.translate(segX, segY);
          cx.rotate(Math.sin(sgi * 1.7 + i) * 0.16);
          cx.fillStyle = shades[(sgi + i) % shades.length];
          cx.globalAlpha = 0.92;
          cx.fillRect(-segW / 2, -7.5, segW, 14);
          cx.fillStyle = "rgba(226,218,196,0.5)";
          cx.fillRect(-segW / 2 + 2, -7.5, segW - 4, 3);
          cx.restore();
        }
        cx.globalAlpha = 1;
        /* curled top of the spire */
        cx.strokeStyle = "#554e42"; cx.lineWidth = 6; cx.lineCap = "round";
        cx.beginPath();
        const topX = sxp + lean, topY = baseY - height;
        cx.arc(topX + 8, topY, 10, Math.PI * 1.1, Math.PI * 2.1, hash01(i * 3.3) > 0.5);
        cx.stroke();
        cx.lineCap = "butt";
      }
      /* book-paved slabs */
      const TILE = 180;
      const tx0 = Math.floor(vx0 / TILE), tx1 = Math.floor(vx1 / TILE);
      const ty0 = Math.floor(vy0 / TILE), ty1 = Math.floor(vy1 / TILE);
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const px = tx * TILE, py = ty * TILE;
          const h1 = hash01(tx * 127.1 + ty * 311.7 + 2.9), h2 = hash01(tx * 269.5 + ty * 183.1 + 8.1);
          cx.fillStyle = "rgba(" + Math.round(92 + h1 * 34) + "," + Math.round(94 + h1 * 32) + "," + Math.round(96 + h1 * 30) + "," + (0.15 + h2 * 0.15).toFixed(3) + ")";
          cx.fillRect(px + 3, py + 3, TILE - 6, TILE - 6);
          cx.strokeStyle = "rgba(10,10,12,0.55)";
          cx.lineWidth = 2;
          cx.strokeRect(px + 3, py + 3, TILE - 6, TILE - 6);
          /* the deck is bound books: faint text lines on the pages */
          if (h2 > 0.35) {
            cx.strokeStyle = "rgba(216,208,184,0.13)";
            cx.lineWidth = 1.4;
            for (let li = 0; li < 5; li++) {
              const ly2 = py + 34 + li * 26 + (hash01(tx * 3.1 + ty * 7.7 + li) - 0.5) * 6;
              if (ly2 > py + TILE - 14) continue;
              cx.beginPath();
              cx.moveTo(px + 16, ly2);
              cx.lineTo(px + TILE - 16 - hash01(tx * 5.3 + li * 11.1) * 50, ly2);
              cx.stroke();
            }
          }
          /* a cracked slab */
          if (h1 > 0.62) {
            cx.strokeStyle = "rgba(14,14,16,0.7)";
            cx.lineWidth = 1.6; cx.lineCap = "round";
            cx.beginPath();
            let cxx = px + 14, cyy = py + 16;
            cx.moveTo(cxx, cyy);
            for (let sLine = 1; sLine <= 4; sLine++) {
              cxx += (hash01(tx * 31 + ty * 57 + sLine * 13) - 0.3) * 46;
              cyy += (hash01(tx * 71 + ty * 37 + sLine * 7) - 0.35) * 40;
              cx.lineTo(clamp(cxx, px + 6, px + TILE - 6), clamp(cyy, py + 6, py + TILE - 6));
            }
            cx.stroke(); cx.lineCap = "butt";
          }
          /* rubble heaps: dead volumes in a pile */
          if (h2 > 0.58) {
            const rx0 = px + TILE * (0.25 + h1 * 0.45), ry0 = py + TILE * (0.3 + h2 * 0.4);
            for (let bI = 0; bI < 7; bI++) {
              const bw2 = 9 + hash01(tx * 13 + ty * 29 + bI * 7.1) * 13;
              const bx2 = rx0 + (hash01(tx * 17 + ty * 23 + bI * 3.3) - 0.5) * 34;
              const by2 = ry0 + (hash01(tx * 19 + ty * 41 + bI * 5.9) - 0.5) * 16 - bI * 0.8;
              cx.save();
              cx.translate(bx2, by2);
              cx.rotate((hash01(tx + ty + bI * 9.4) - 0.5) * 0.9);
              cx.fillStyle = bI % 3 ? "rgba(38,38,42,0.9)" : "rgba(124,116,98,0.9)";
              cx.fillRect(-bw2 / 2, -3.4, bw2, 6.8);
              cx.fillStyle = "rgba(232,224,202,0.55)";
              cx.fillRect(-bw2 / 2 + 1.5, -3.4, bw2 - 3, 2);
              cx.restore();
            }
          }
        }
      }
      /* warm light pooling through the haze */
      for (let i = 0; i < 7; i++) {
        const lx = 80 + hash01(i * 47.3) * (MAP.w - 160);
        if (lx < vx0 - 240 || lx > vx1 + 240) continue;
        const ly = 120 + hash01(i * 31.7) * (MAP.h - 240);
        if (ly < vy0 - 160 || ly > vy1 + 160) continue;
        const lg = cx.createRadialGradient(lx, ly, 8, lx, ly, 150 + hash01(i * 9.1) * 120);
        lg.addColorStop(0, "rgba(236,216,170,0.12)");
        lg.addColorStop(1, "rgba(236,216,170,0)");
        cx.fillStyle = lg;
        cx.beginPath(); cx.ellipse(lx, ly, 240, 120, 0, 0, Math.PI * 2); cx.fill();
      }
      /* loose pages falling through the void beyond the parapets */
      for (let i = 0; i < 34; i++) {
        const fallH = MAP.h - 60;
        const py2 = 30 + ((hash01(i * 23.7) * fallH + t * (14 + hash01(i * 7.7) * 22)) % fallH);
        const inVoid = py2 < 170 || py2 > MAP.h - 170;
        if (!inVoid && hash01(i * 3.9) > 0.22) continue;
        const px2 = 40 + hash01(i * 17.31) * (MAP.w - 80) + Math.sin(t * 1.2 + i * 2.3) * 14;
        if (px2 < vx0 - 20 || px2 > vx1 + 20 || py2 < vy0 - 20 || py2 > vy1 + 20) continue;
        cx.save();
        cx.translate(px2, py2);
        cx.rotate(hash01(i * 5.1) * 3 + t * (0.4 + hash01(i * 9.4) * 0.5) * (i % 2 ? 1 : -1));
        cx.globalAlpha = 0.35 + hash01(i * 3.3) * 0.4;
        cx.fillStyle = "#ddd6c2";
        cx.fillRect(-5, -7, 10, 14);
        cx.fillStyle = "rgba(90,82,66,0.6)";
        cx.fillRect(-3.4, -4.5, 6.8, 1.4);
        cx.fillRect(-3.4, -1.5, 6.8, 1.4);
        cx.fillRect(-3.4, 1.5, 5.2, 1.4);
        cx.restore();
      }
      cx.globalAlpha = 1;
      /* dust on the air */
      for (let i = 0; i < 44; i++) {
        const ax = 40 + ((hash01(i * 17.31) * MAP.w + t * (5 + hash01(i * 7.7) * 9)) % (MAP.w - 80));
        const ay = 46 + hash01(i * 29.77) * (MAP.h - 92);
        if (ax < vx0 - 16 || ax > vx1 + 16 || ay < vy0 - 16 || ay > vy1 + 16) continue;
        cx.globalAlpha = (0.16 + hash01(i * 3.9) * 0.3) * (0.8 + 0.2 * Math.sin(t * 1.3 + i * 2.1));
        cx.fillStyle = "#e8dcbc";
        cx.beginPath(); cx.arc(ax, ay + Math.sin(t * 0.9 + i * 1.7) * 4, 1 + hash01(i * 9.4) * 1.5, 0, Math.PI * 2); cx.fill();
      }
      cx.globalAlpha = 1;
      cx.restore();
      cx.save();
      cx.setTransform(1, 0, 0, 1, 0, 0);
      let grad = cx.createLinearGradient(0, 0, 0, 150);
      grad.addColorStop(0, "rgba(52,44,30,0.30)");
      grad.addColorStop(1, "rgba(52,44,30,0)");
      cx.fillStyle = grad; cx.fillRect(0, 0, W, 150);
      grad = cx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, Math.max(W, H) * 0.76);
      grad.addColorStop(0, "rgba(16,14,10,0)");
      grad.addColorStop(1, "rgba(16,14,10,0.24)");
      cx.fillStyle = grad; cx.fillRect(0, 0, W, H);
      cx.restore();
      cx.globalAlpha = 1;
    }

    function bsEnsureTypes() {
      if (typeof ETYPES === "undefined" || ETYPES.blacksilenceboss) return;
      ModAPI.registerPackage({ enemies: {
        blacksilenceboss: { hp: BS_PHASE_HP[0], r: 26, speed: 215, color: "#cfd3da", score: 500, bound: true, init: bsBossInit, ai: bsBossAI },
        bsbyproduct: { hp: 180, r: 23, speed: 195, color: "#b87333", score: 40, bound: true, init: function (e) { bsAddInit(e); e.bsFirstKill = true; }, ai: bsAddAI },
        bsangelica: { hp: 525, r: 24, speed: 205, color: "#e8d8ff", score: 300, bound: true, init: bsAddInit, ai: bsAddAI },
        bsweapon: { hp: 120, r: 16, speed: 0, color: "#9aa3ae", score: 10, bound: true, init: bsAddInit, ai: bsWeaponAI },
        bsimage: { hp: 240, r: 22, speed: 208, color: "#aebfd6", score: 120, bound: true, init: bsAddInit, ai: bsAddAI },
        bsdefeated: { hp: 9999, r: 26, speed: 0, color: "#cfd3da", score: 0, bound: true,
          init: function (e) { bsAddInit(e); e.bsFadeT = 5; }, ai: bsDefeatedAI }
      } });
    }
    function bsSpawnAdd(type, x, y, setup) {
      bsEnsureTypes();
      if (typeof ETYPES === "undefined" || !ETYPES[type]) return null;
      const e = spawnEnemy(type, x, y);
      e.bsAdd = true; e.boss = false; e.spawnT = 0.7;
      if (setup) setup(e);
      enemies.push(e);
      return e;
    }
    function bsDespawnAdds(types) {
      if (typeof enemies === "undefined") return;
      for (const e of enemies) if (e && types.indexOf(e.type) >= 0 && !e.dead) e.dead = true;
    }

    /* phase doors: a killing blow in phases 1\u20134 never lands \u2014 he is already
       the next thing before the blow finishes (the mutual-kill resurrection,
       folded in: Roland simply never dies mid-reception) */
    function bsAdvancePhase(e) {
      const next = (e.bsPhase || 1) + 1;
      if (next > 5) return;
      e.bsPhase = next;
      e.maxHp = BS_PHASE_HP[next - 1];
      e.hp = e.maxHp;
      /* Phase 2 is not a man: the distorted mass is far bigger than Roland */
      e.r = next === 2 ? 48 : 26;
      e.speed = [215, 185, 220, 230, 240][next - 1];
      e.bsCycle = 0; e.bsScene = 1; e.bsSceneStarted = false;
      e.bsStr = 0; e.bsMove = null; e.bsRespawnN = 0;
      e.phase = "stalk"; e.pt = 1.1; e.vx = 0; e.vy = 0;
      if (typeof ebullets !== "undefined") {
        for (let i = ebullets.length - 1; i >= 0; i--) if (ebullets[i].owner === e) ebullets.splice(i, 1);
      }
      const bn = document.getElementById("bossName"); if (bn) bn.textContent = BS_PHASE_NAMES[next - 1];
      toast("THE BLACK SILENCE \u2014 PHASE " + next + " \u00b7 " + BS_PHASE_NAMES[next - 1]);
      bsFloat(e, "PHASE " + next, "#ffffff", 20);
      Game.shake = Math.max(Game.shake, 11);
      try { AudioFX.bossRoar(); } catch (err) {}
      bsBurst(e.x, e.y, ["#cfd3da", "#8a919e", "#ffffff", "#4a463f"], 26, 320);
      if (next === 2) {
        bsDespawnAdds(["bsweapon", "bsimage"]);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * TAU + 0.4;
          bsSpawnAdd("bsbyproduct", e.x + Math.cos(a) * 150, e.y + Math.sin(a) * 150, function (b) { b.bsFirstKill = true; });
        }
      } else if (next === 3) {
        bsDespawnAdds(["bsbyproduct"]);
        bsSpawnAdd("bsangelica", e.x + 90, e.y - 60, function (a) { a.bsDown = false; });
        e.bsSoulOn = true; e.bsSoulT = 14; e.bsSoulStacks = 4; e.bsSoulOffT = 0;
      } else if (next === 4) {
        bsDespawnAdds(["bsangelica", "bsbyproduct"]);
        e.bsGrief = false;
      } else if (next === 5) {
        bsDespawnAdds(["bsweapon"]);
        e.bsReadyT = 3;
        const subs = ["pulsation", "aspiration", "fervent", "learn"];
        const hps = [200, 240, 360, 240];
        subs.forEach(function (sub, i) {
          const a = (i / 4) * TAU + 0.7;
          bsSpawnAdd("bsimage", e.x + Math.cos(a) * 170, e.y + Math.sin(a) * 170, function (im) {
            im.bsSub = sub; im.hp = hps[i]; im.maxHp = hps[i];
            if (sub === "fervent") im.bsLifeT = 18;
            if (sub === "pulsation") { im.bsCycT = 6; im.bsCycHit = false; }
          });
        });
      }
    }

    /* scars / soul link / haze mitigation ride the damage seam */
    if (typeof window.damageEnemy === "function" && !window.damageEnemy.__bsBossWrapped) {
      const origBsDmg = window.damageEnemy;
      window.damageEnemy = function (e, dmg, src) {
        try {
          if (e && !e.dead && typeof dmg === "number" && dmg > 0) {
            const owner = src && src.owner;
            if (e.type === "bsweapon" && e.bsNailed) return 0;
            if (e.type === "bsangelica" && e.bsDown) return 0;
            if (e.type === "blacksilenceboss") {
              if (e.bsReadyT > 0) return 0;
              const ph = e.bsPhase || 1;
              if (ph === 3 && e.bsSoulOn && bsAliveAdds("bsangelica").length) dmg *= 0.6;
              if (e.bsExposedT > 0) dmg *= 1.5;
              if (ph === 2 && owner && owner.bsHaze > 0) dmg *= 0.85;
              if (ph === 4) {
                const hasBreak = owner && (owner.bsWeaponBreakT || 0) > 0;
                if (hasBreak) dmg *= 1.12;
                else {
                  let dtype = "pierce";
                  if (src && src.melee) dtype = "slash";
                  else if (src && ((src.r || 0) >= 7 || (src.dmg || 0) >= 17)) dtype = "blunt";
                  const scar = BS_SCAR_TYPES[((e.bsCycle || 0) % 5) % 3];
                  if (dtype === scar) {
                    dmg = Math.max(0, dmg - rnd(2, 5));
                    if (Math.random() < 0.2) { dmg = 0; bsFloat(e, BS_SCAR_LABEL[scar], "#8a919e", 11); }
                  }
                }
                if (e.bsGuardT > 0) dmg *= 0.7;
              }
              if (ph < 4 && e.hp - dmg <= 0) { bsAdvancePhase(e); return 0; }
              if (ph === 4) {
                const floor = e.maxHp * 0.4;
                if (e.hp > floor && e.hp - dmg <= floor) dmg = Math.max(0, e.hp - floor);
              }
              const r = origBsDmg.call(this, e, dmg, src);
              if (ph === 3) bsSoulHit(e, dmg >= 38);
              if (ph === 4 && (e.bsPhase || 1) === 4 && e.hp <= e.maxHp * 0.4 + 0.5) bsAdvancePhase(e);
              if (ph === 1 && e.bsCounterReady && owner && typeof owner.char === "string" && typeof owner.x === "number") {
                e.bsCounterReady = false; e.bsCounterT = 7;
                const a = angTo(e.x, e.y, owner.x, owner.y);
                ebullets.push({ x: e.x + Math.cos(a) * (e.r + 8), y: e.y + Math.sin(a) * (e.r + 8),
                  vx: Math.cos(a) * 430, vy: Math.sin(a) * 430, r: 6, dmg: 12, t: 0, color: "#dfe6ee", owner: e });
                bsFloat(e, "RETALIATE", "#cfd3da", 12);
              }
              return r;
            }
            if (e.type === "bsangelica") {
              const boss = bsFindBoss();
              if (boss) {
                if (boss.bsSoulOn) dmg *= 0.6;
                if (owner) boss.bsLastAttacker = owner;
              }
              const r = origBsDmg.call(this, e, dmg, src);
              if (boss) bsSoulHit(boss, dmg >= 38);
              return r;
            }
            if (e.type === "bsbyproduct" && owner && owner.bsHaze > 0) dmg *= 0.85;
          }
        } catch (err) {}
        return origBsDmg.call(this, e, dmg, src);
      };
      window.damageEnemy.__bsBossWrapped = true;
    }

    /* Roland, drawn as an enemy: grey hair and black suit early; the mask and
       the orbiting array of weapons from Phase 4; haze hanging in Phase 2. */
    function drawBsBossBody(g, e, aimA) {
      const aim = (typeof e.aim === "number") ? e.aim : aimA;
      const ph = e.bsPhase || 1;
      const masked = ph >= 4;
      const now = (typeof Game !== "undefined" && typeof Game.time === "number") ? Game.time : 0;
      const s = Math.max(1.4, (e.r || 26) / 13);
      const flash = e.hitFlash > 0;
      g.save();
      if (e.phase === "wind" && e.bsMove) {
        const mv = e.bsMove;
        const ring = mv.kind === "scream" ? 285 : mv.kind === "smoke" ? 270 : mv.kind === "smash" ? 205 : 0;
        const pulse = 0.15 + 0.09 * Math.sin(now * 22);
        if (ring) {
          g.fillStyle = mv.kind === "smoke" ? "rgba(140,135,125," + pulse.toFixed(3) + ")" : "rgba(210,220,235," + pulse.toFixed(3) + ")";
          g.beginPath(); g.arc(0, 0, ring, 0, TAU); g.fill();
          g.strokeStyle = "rgba(220,230,245,0.75)"; g.lineWidth = 2;
          g.beginPath(); g.arc(0, 0, ring, 0, TAU); g.stroke();
        } else {
          const arc = 2.4, range = 178;
          g.fillStyle = "rgba(210,220,235," + pulse.toFixed(3) + ")";
          g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, range, e.lockAim - arc / 2, e.lockAim + arc / 2); g.closePath(); g.fill();
          g.strokeStyle = "rgba(220,230,245,0.75)"; g.lineWidth = 2;
          g.beginPath(); g.arc(0, 0, range, e.lockAim - arc / 2, e.lockAim + arc / 2); g.stroke();
        }
      }
      if (ph === 2) {
        g.fillStyle = "rgba(150,145,135,0.20)";
        for (let i = 0; i < 4; i++) {
          const a = now * 0.9 + i * (TAU / 4);
          g.beginPath(); g.arc(Math.cos(a) * 26, Math.sin(a) * 22, 13, 0, TAU); g.fill();
        }
        /* Phase 2: not Roland any more \u2014 the sprawling distorted mass */
        drawBsDistortedBody(g, e, aim, now, flash);
        g.restore();
        if (flash) {
          g.save(); g.globalAlpha = 0.45; g.fillStyle = "#ffffff";
          g.beginPath(); g.arc(0, 0, (e.r || 48) * 0.95, 0, TAU); g.fill(); g.restore();
        }
        return;
      }
      g.scale(s, s);
      g.translate(0, Math.sin(now * 7) * 0.8);
      /* spectral array */
      if (ph >= 4) {
        g.save(); g.globalAlpha = 0.85;
        for (let i = 0; i < 5; i++) {
          const a = now * 1.4 + i * (TAU / 5);
          const wx = Math.cos(a) * 17, wy = Math.sin(a) * 15;
          g.save(); g.translate(wx, wy); g.rotate(a + 0.7);
          g.fillStyle = flash ? "#ffffff" : "#aebfd6";
          g.shadowColor = "#8fb8e8"; g.shadowBlur = 5;
          g.fillRect(-1, -7, 2, 11);
          g.beginPath(); g.moveTo(-1, -11); g.lineTo(2.6, -6); g.lineTo(-1, -3); g.closePath(); g.fill();
          g.restore();
        }
        g.restore();
      }
      const swinging = (e.bsSwingT || 0) > 0;
      const swingProg = swinging ? clamp(1 - e.bsSwingT / 0.24, 0, 1) : 0;
      let armAng = aim + 0.9;
      if (e.phase === "wind") armAng = (e.lockAim || aim) - 1.4;
      else if (swinging) armAng = (e.bsSwingDir || aim) - 1.1 + swingProg * 2.2;
      g.save();
      g.translate(Math.cos(aim) * 9 - Math.sin(aim) * 7, Math.sin(aim) * 9 + Math.cos(aim) * 7);
      g.rotate(armAng); g.scale(1, -1);
      g.fillStyle = flash ? "#ffffff" : "#17181c";
      g.fillRect(-9, -1.8, 12, 3.6);
      g.fillStyle = flash ? "#ffffff" : "#3a3d44";
      g.fillRect(2, -2.6, 5, 5.2);
      g.fillStyle = flash ? "#ffffff" : "#c9cfd8";
      g.fillRect(7, -1.2, 26, 2.4);
      g.fillStyle = flash ? "#ffffff" : "#e8ecf2";
      g.fillRect(30, -1.8, 4, 3.6);
      g.restore();
      /* coat & torso \u2014 black suit, white trim, rim-lit so he reads on dark floors */
      g.fillStyle = flash ? "#ffffff" : "#1e2027";
      g.beginPath();
      g.moveTo(-8.5, -2); g.lineTo(8.5, -2); g.lineTo(9.5, 13); g.lineTo(-9.5, 13); g.closePath(); g.fill();
      g.strokeStyle = flash ? "#ffffff" : "rgba(205,214,228,0.4)"; g.lineWidth = 1.2; g.stroke();
      g.strokeStyle = flash ? "#ffffff" : "rgba(205,214,228,0.22)";
      g.beginPath(); g.moveTo(-3.4, -2); g.lineTo(-4.4, 12); g.stroke();
      g.beginPath(); g.moveTo(3.4, -2); g.lineTo(4.4, 12); g.stroke();
      g.fillStyle = flash ? "#ffffff" : "#e8e4da";
      g.beginPath(); g.moveTo(-2.4, -2); g.lineTo(2.4, -2); g.lineTo(1.4, 6); g.lineTo(-1.4, 6); g.closePath(); g.fill();
      g.fillStyle = flash ? "#ffffff" : "#8a1a26";
      g.beginPath(); g.moveTo(-1.2, -1); g.lineTo(1.2, -1); g.lineTo(0.7, 3.4); g.lineTo(-0.7, 3.4); g.closePath(); g.fill();
      /* head \u2014 tired grey hair, or the featureless mask */
      drawBsHead(g, e, ph, flash, now);
      g.restore();
      if (flash) {
        g.save(); g.globalAlpha = 0.45; g.fillStyle = "#ffffff";
        g.beginPath(); g.arc(0, 0, (e.r || 26) * 0.95, 0, TAU); g.fill(); g.restore();
      }
    }
    /* Roland's head per phase, from the reception sprites:
       P1 big featureless black oval mask under jagged hair, chin sliver;
       P3 the ringed barrel-mask; P4 the same tilted; P5 cracked, hunched. */
    function drawBsHead(g, e, ph, flash, now) {
      const C = function (c) { return flash ? "#ffffff" : c; };
      if (ph <= 1) {
        /* hair mass with jagged spikes behind the mask */
        g.fillStyle = C("#31333d");
        g.beginPath();
        const spikes = [[-6.4, -10], [-4.4, -14.5], [-1.8, -11.5], [0.6, -15], [3, -11.8], [5.2, -14.2], [6.6, -9.6]];
        g.moveTo(-7, -4);
        for (const sp of spikes) g.lineTo(sp[0], sp[1]);
        g.lineTo(7, -4); g.lineTo(5.4, -8.5); g.lineTo(2.4, -6.8); g.lineTo(0, -9.5); g.lineTo(-2.6, -7); g.lineTo(-5.2, -8.8);
        g.closePath(); g.fill();
        /* the mask itself: a featureless black oval */
        g.fillStyle = C("#08080a");
        g.beginPath(); g.ellipse(0, -6.8, 6.1, 7.4, 0, 0, TAU); g.fill();
        g.strokeStyle = C("rgba(255,255,255,0.16)"); g.lineWidth = 1;
        g.beginPath(); g.ellipse(0, -6.8, 6.1, 7.4, 0, 0, TAU); g.stroke();
        /* a sliver of chin escapes at the lower right */
        g.fillStyle = C("#e8d9c8");
        g.beginPath(); g.ellipse(4.4, -1.2, 2, 1.5, 0.5, 0, TAU); g.fill();
        return;
      }
      /* barrel-mask phases */
      g.save();
      const tilt = ph === 4 ? -0.55 : ph === 5 ? -0.38 : -0.12;
      const hy = ph === 5 ? -4.6 : -7.4;
      g.translate(ph === 5 ? -1 : 0, hy);
      g.rotate(tilt);
      g.fillStyle = C("#3a332a");
      g.beginPath(); g.ellipse(0, 0, 5.8, 7.3, 0, 0, TAU); g.fill();
      g.fillStyle = C("#000000");
      g.beginPath(); g.ellipse(0, 0.4, 4.3, 5.7, 0, 0, TAU); g.fill();
      /* plank bands */
      g.strokeStyle = C("#211c15"); g.lineWidth = 1.5;
      for (const by of [-4.6, -2.2, 0.4, 3, 5.2]) {
        g.beginPath(); g.arc(0, by * 0.4, 5.2, Math.PI * 0.18, Math.PI * 0.82); g.stroke();
      }
      g.strokeStyle = C("rgba(220,210,190,0.35)"); g.lineWidth = 1;
      g.beginPath(); g.ellipse(-1, 0, 4.7, 6.2, 0, Math.PI * 1.15, Math.PI * 1.75); g.stroke();
      g.strokeStyle = C("#6e6252"); g.lineWidth = 1.6;
      g.beginPath(); g.ellipse(0, 0, 5.8, 7.3, 0, 0, TAU); g.stroke();
      if (ph === 5) {
        /* cracked: jagged splits, a shard hanging loose at the jaw */
        g.strokeStyle = C("#d8d2c4"); g.lineWidth = 1.1;
        g.beginPath();
        g.moveTo(-2, -6.8); g.lineTo(-0.6, -3.4); g.lineTo(-2.4, -0.6); g.lineTo(-0.8, 2.2); g.lineTo(-2, 5);
        g.stroke();
        g.beginPath();
        g.moveTo(-0.6, -3.4); g.lineTo(2.4, -2); g.lineTo(3.4, -0.4);
        g.stroke();
        g.fillStyle = C("#3a332a");
        g.beginPath();
        g.moveTo(1.6, 4.6); g.lineTo(5.4, 6.4); g.lineTo(3.6, 9.4); g.lineTo(0.6, 7);
        g.closePath(); g.fill();
        g.strokeStyle = C("#6e6252"); g.lineWidth = 1.2; g.stroke();
      }
      g.restore();
    }
    /* the defeat sprite: mask gone, Roland kneeling with his head bowed and
       the long sword trailing on the ground \u2014 he lingers a moment in the
       slow-motion of the fall before the curtain */
    function drawBsDefeatedBody(g, e) {
      const now = (typeof Game !== "undefined" && typeof Game.time === "number") ? Game.time : 0;
      const s = Math.max(1.5, (e.r || 26) / 13);
      const fade = clamp((e.bsFadeT || 0) / 1.4, 0, 1);
      g.save();
      g.globalAlpha = fade * 0.96;
      /* already scaled by drawBsAddBody */
      g.translate(0, 2);
      const C = function (c) { return c; };
      /* trailing long sword on the ground, tip toward the foe */
      g.strokeStyle = C("#9aa3ae"); g.lineWidth = 2.2; g.lineCap = "round";
      g.beginPath(); g.moveTo(4, 7); g.lineTo(-17, 12.5); g.stroke();
      g.strokeStyle = C("#d7dde6"); g.lineWidth = 1;
      g.beginPath(); g.moveTo(4, 6.4); g.lineTo(-16.4, 11.9); g.stroke();
      g.lineCap = "butt";
      g.fillStyle = C("#3a332a");
      g.fillRect(4.4, 4.4, 4.6, 2);
      /* kneeling legs: one knee down, one foot planted */
      g.fillStyle = C("#141519");
      g.beginPath(); g.moveTo(-4, 4); g.lineTo(3, 4); g.lineTo(2, 12); g.lineTo(-6, 12.6); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(3, 3); g.lineTo(8, 5); g.lineTo(7, 12); g.lineTo(3.4, 12); g.closePath(); g.fill();
      /* hunched torso in the black suit */
      g.fillStyle = C("#101116");
      g.beginPath();
      g.moveTo(-7, -6); g.lineTo(4, -7.5); g.lineTo(6.5, 5); g.lineTo(-5, 5.5);
      g.closePath(); g.fill();
      g.fillStyle = C("#e8e4da");
      g.beginPath(); g.moveTo(-2, -6.6); g.lineTo(1.6, -7); g.lineTo(0.8, -1); g.lineTo(-1.2, -1.4); g.closePath(); g.fill();
      /* bowed head: dark hair mass over a pale downturned face */
      g.fillStyle = C("#e9dcc9");
      g.beginPath(); g.ellipse(1.5, -9.5, 5.2, 5.8, 0.35, 0, TAU); g.fill();
      g.fillStyle = C("#2b2b30");
      g.beginPath();
      g.moveTo(-5.5, -12.5);
      g.quadraticCurveTo(-3, -17.5, 2.5, -17);
      g.quadraticCurveTo(7.5, -16.5, 7, -11);
      g.lineTo(4.6, -13); g.lineTo(2.2, -11.2); g.lineTo(-0.4, -13.4); g.lineTo(-3, -11.6);
      g.closePath(); g.fill();
      g.strokeStyle = C("#241f1c"); g.lineWidth = 1;
      g.beginPath(); g.arc(3.4, -9.4, 1.5, 0.3, 2.2); g.stroke();   /* closed eye */
      g.beginPath(); g.moveTo(5.2, -6.4); g.lineTo(6.4, -6.2); g.stroke();  /* mouth */
      /* arm hanging limp to the sword grip */
      g.strokeStyle = C("#101116"); g.lineWidth = 3.4; g.lineCap = "round";
      g.beginPath(); g.moveTo(4, -4); g.quadraticCurveTo(7, 2, 5.4, 6.4); g.stroke();
      g.lineCap = "butt";
      g.restore();
    }
    function drawBsAddBody(g, e) {
      const now = (typeof Game !== "undefined" && typeof Game.time === "number") ? Game.time : 0;
      const flash = e.hitFlash > 0;
      const s = Math.max(1.2, (e.r || 20) / 13);
      g.save(); g.scale(s, s);
      if (e.type === "bsweapon") {
        g.rotate(e.bsNailed ? 0.8 : Math.sin(now * 2 + e.id) * 0.12);
        g.fillStyle = flash ? "#ffffff" : "#9aa3ae";
        g.fillRect(-1.2, -10, 2.4, 17);
        g.beginPath(); g.moveTo(-1.2, -14); g.lineTo(3, -9); g.lineTo(-1.2, -6); g.closePath(); g.fill();
        g.fillStyle = flash ? "#ffffff" : "#5c5348";
        g.fillRect(-3, 5, 6, 3);
        g.fillStyle = "rgba(220,230,245,0.8)";
        g.font = "7px Georgia"; g.textAlign = "center";
        g.fillText((e.bsWeaponName || "?").charAt(0), 0, 15);
      } else if (e.type === "bsbyproduct") {
        /* a spawned scrap of the Distortion: tentacle limbs, hunched flesh,
           and the great arched spine ending in a claw over its back */
        const C = function (c) { return flash ? "#ffffff" : c; };
        g.rotate((typeof e.aim === "number" ? e.aim : 0) + Math.PI / 2);
        g.translate(0, Math.sin(now * 9 + e.id) * 1.1);
        g.lineCap = "round"; g.lineJoin = "round";
        /* tentacles splayed behind and to the sides */
        const tents = [[-2.5, 6], [-1.7, 10], [-0.8, 12], [0.8, 12], [1.7, 10], [2.5, 6]];
        for (let i = 0; i < tents.length; i++) {
          const ta = tents[i][0], tl = tents[i][1] + Math.sin(now * 3.2 + e.id * 2 + i * 1.3) * 1.6;
          g.strokeStyle = C(i % 2 ? "#742214" : "#8a2f1c"); g.lineWidth = 3.4;
          g.beginPath();
          g.moveTo(Math.sin(ta) * 5, Math.cos(ta) * 5);
          g.quadraticCurveTo(Math.sin(ta) * (5 + tl * 0.5), Math.cos(ta) * (5 + tl * 0.55) + 3,
            Math.sin(ta + Math.sin(now * 2.4 + i) * 0.25) * (5 + tl), Math.cos(ta) * (5 + tl) + 5);
          g.stroke();
        }
        /* legs */
        g.strokeStyle = C("#66200f"); g.lineWidth = 3.6;
        const legs = [[-6, -2, 0.4], [6, -2, -0.4], [-5, 5, 0.9], [5, 5, -0.9]];
        for (const lg of legs) {
          g.beginPath();
          g.moveTo(lg[0], lg[1]);
          g.lineTo(lg[0] * 1.5, lg[1] + 5);
          g.lineTo(lg[0] * 1.5 + Math.sin(lg[2] + now * 6 + lg[0]) * 2.2, lg[1] + 9);
          g.stroke();
        }
        /* hunched body */
        g.fillStyle = C("#7a2a1a");
        g.beginPath(); g.ellipse(0, 0, 8.4, 10.5, 0, 0, TAU); g.fill();
        g.fillStyle = C("#57150d");
        g.beginPath(); g.ellipse(0, 2.5, 6.4, 7.5, 0, 0, TAU); g.fill();
        g.fillStyle = C("#9a3a24");
        g.beginPath(); g.arc(-3.4, -4.5, 4.2, 0, TAU); g.fill();
        g.beginPath(); g.arc(3.4, -4.5, 4.2, 0, TAU); g.fill();
        /* ribs */
        g.strokeStyle = C("#8f2a1c"); g.lineWidth = 1.2;
        for (let i = 0; i < 3; i++) {
          g.beginPath(); g.arc(0, -2 + i * 3.4, 6.4 - i * 1.1, 0.5, Math.PI - 0.5); g.stroke();
        }
        /* the arched spine-claw over the back */
        g.strokeStyle = C("#9a4230"); g.lineWidth = 4.4;
        g.beginPath(); g.arc(0, 3, 11.5, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
        g.strokeStyle = C("#c87454"); g.lineWidth = 2.4;
        g.beginPath(); g.arc(0, 3, 11.5, Math.PI * 1.16, Math.PI * 1.84); g.stroke();
        g.fillStyle = C("#d8c9b0");
        for (let i = 0; i < 5; i++) {
          const sa = Math.PI * (1.14 + i * 0.18);
          const sxp = Math.cos(sa) * 11.5, syp = 3 + Math.sin(sa) * 11.5;
          g.beginPath();
          g.moveTo(sxp - 1.3, syp); g.lineTo(sxp + Math.cos(sa) * 3.4, syp + Math.sin(sa) * 3.4); g.lineTo(sxp + 1.3, syp);
          g.closePath(); g.fill();
        }
        /* the great serrated blade rising off its back */
        g.fillStyle = C("#8a3a2a");
        g.beginPath();
        g.arc(0, 4, 13.6, Math.PI * 1.12, Math.PI * 1.9);
        g.arc(0, 4, 10.2, Math.PI * 1.9, Math.PI * 1.12, true);
        g.closePath(); g.fill();
        g.fillStyle = C("#d8c9b0");
        for (let i = 0; i < 7; i++) {
          const sa = Math.PI * (1.16 + i * 0.115);
          const sxp = Math.cos(sa) * 13.6, syp = 4 + Math.sin(sa) * 13.6;
          g.beginPath();
          g.moveTo(sxp - 1.2, syp); g.lineTo(sxp + Math.cos(sa - 1.57) * 2.6, syp + Math.sin(sa - 1.57) * 2.6); g.lineTo(sxp + 1.2, syp);
          g.closePath(); g.fill();
        }
        /* long thin arms reaching down-forward, clawed hands */
        g.strokeStyle = C("#7a2418"); g.lineWidth = 2.4; g.lineCap = "round";
        const armSwing = Math.sin(now * 4.2 + e.id * 3) * 1.6;
        g.beginPath(); g.moveTo(-5, -4); g.quadraticCurveTo(-10, 2, -12 + armSwing, 10); g.stroke();
        g.beginPath(); g.moveTo(5, -4); g.quadraticCurveTo(10, 2, 12 - armSwing, 10); g.stroke();
        g.strokeStyle = C("#d8c9b0"); g.lineWidth = 1.2;
        for (const hx2 of [-12 + armSwing, 12 - armSwing]) {
          for (let cI = -1; cI <= 1; cI++) {
            g.beginPath(); g.moveTo(hx2, 10); g.lineTo(hx2 + cI * 2, 13.4); g.stroke();
          }
        }
        /* tentacles pooling and curling behind it */
        g.strokeStyle = C("#8a2f1c"); g.lineWidth = 2.6;
        const pools = [[-8, 13, 1], [0, 15, -1], [8, 13, 1]];
        for (const po of pools) {
          g.beginPath();
          g.arc(po[0], po[1], 3.4, po[2] > 0 ? 0.7 : 2.4, po[2] > 0 ? 5.6 : 7.4, po[2] < 0);
          g.stroke();
        }
        g.lineCap = "butt";
        /* head low at the front, jaws open */
        g.fillStyle = C("#4a1210");
        g.beginPath(); g.ellipse(0, -8.6, 5.4, 4.4, 0, 0, TAU); g.fill();
        g.fillStyle = C("#160404");
        g.beginPath(); g.ellipse(0, -10.4, 3.6, 2.2 + Math.sin(now * 5 + e.id) * 0.5, 0, 0, TAU); g.fill();
        g.fillStyle = C("#e8dcc0");
        for (let i = -2; i <= 2; i++) {
          g.beginPath();
          g.moveTo(i * 1.5 - 0.7, -11.6); g.lineTo(i * 1.5, -9.6); g.lineTo(i * 1.5 + 0.7, -11.6);
          g.closePath(); g.fill();
        }
        if (!flash) {
          g.fillStyle = "#ffb13d";
          g.beginPath(); g.arc(-3, -6.4, 0.95, 0, TAU); g.fill();
          g.beginPath(); g.arc(3, -6.4, 0.95, 0, TAU); g.fill();
          g.fillStyle = "#f4efe6";
          g.beginPath(); g.arc(-4.6, -7.4, 0.7, 0, TAU); g.fill();
          g.beginPath(); g.arc(4.6, -7.4, 0.7, 0, TAU); g.fill();
        }
        g.lineCap = "butt";
      } else if (e.type === "bsangelica") {
        /* Angelica as she is: a pale, glowing revenant \u2014 long white hair
           unbound down her back, eyes closed, white suit, axe in one hand
           and mace in the other (the pair Roland mirrors in this phase) */
        const C = function (c) { return flash ? "#ffffff" : c; };
        if (e.bsDown) {
          g.globalAlpha = 0.38; g.rotate(1.15);
        }
        g.shadowColor = "rgba(240,242,248,0.8)"; g.shadowBlur = e.bsDown ? 2 : 7;
        /* hair mass flowing behind her */
        g.fillStyle = C("rgba(210,210,226,0.95)");
        g.beginPath();
        g.moveTo(-6.5, -12);
        g.quadraticCurveTo(-11, -2, -9.5, 8 + Math.sin(now * 2.1 + e.id) * 0.8);
        g.quadraticCurveTo(-8, 15, -4, 13.5 + Math.sin(now * 1.7 + e.id) * 0.7);
        g.lineTo(4.5, 13.5);
        g.quadraticCurveTo(8.5, 14, 9.5, 7 + Math.cos(now * 1.9 + e.id) * 0.8);
        g.quadraticCurveTo(11, -3, 6.5, -12);
        g.closePath(); g.fill();
        g.strokeStyle = C("rgba(110,104,132,0.75)"); g.lineWidth = 1.2; g.stroke();
        g.strokeStyle = C("rgba(150,145,168,0.9)"); g.lineWidth = 1.1;
        for (let i = -1; i <= 1; i++) {
          g.beginPath();
          g.moveTo(i * 3.4, -10);
          g.quadraticCurveTo(i * 5, 2, i * 3.6 + Math.sin(now * 2 + i + e.id) * 0.9, 12.4);
          g.stroke();
        }
        /* white suit torso */
        g.fillStyle = C("#d8d3e4");
        g.beginPath();
        g.moveTo(-4.2, -4); g.lineTo(4.2, -4); g.lineTo(5, 8); g.lineTo(-5, 8);
        g.closePath(); g.fill();
        g.strokeStyle = C("rgba(110,104,132,0.7)"); g.lineWidth = 1.1; g.stroke();
        g.strokeStyle = C("#b9b3c6"); g.lineWidth = 1;
        g.beginPath(); g.moveTo(0, -4); g.lineTo(0, 8); g.stroke();
        g.beginPath(); g.moveTo(-4.2, -4); g.lineTo(0, -1); g.lineTo(4.2, -4); g.stroke();
        /* face: serene, eyes closed */
        g.fillStyle = C("#f7f4ee");
        g.beginPath(); g.arc(0, -8, 5.1, 0, TAU); g.fill();
        g.fillStyle = C("rgba(238,238,244,0.95)");
        g.beginPath();
        g.moveTo(-5.4, -9.5);
        g.quadraticCurveTo(0, -15.5, 5.4, -9.5);
        g.lineTo(3.8, -11.4); g.lineTo(1.4, -10.4); g.lineTo(-1.4, -11.6); g.lineTo(-3.8, -10.6);
        g.closePath(); g.fill();
        if (!flash) {
          g.strokeStyle = "#8a8578"; g.lineWidth = 1.1;
          g.beginPath(); g.arc(-2, -8.2, 1.3, 0.25, Math.PI - 0.25); g.stroke();
          g.beginPath(); g.arc(2, -8.2, 1.3, 0.25, Math.PI - 0.25); g.stroke();
          g.beginPath(); g.moveTo(-0.7, -5.4); g.lineTo(0.7, -5.4); g.stroke();
        }
        /* axe in the left hand, mace in the right */
        const sw = Math.sin(now * 6.5 + e.id) * 0.07;
        g.save(); g.translate(-6.5, 3); g.rotate(0.95 + sw);
        g.fillStyle = C("#d9dce4"); g.fillRect(-1, -4, 2, 15);
        g.fillStyle = C("#f2f3f7");
        g.beginPath(); g.moveTo(-1, 8); g.lineTo(-7, 12.5); g.lineTo(-4.5, 16.5); g.lineTo(-1, 14); g.closePath(); g.fill();
        g.restore();
        g.save(); g.translate(6.5, 3); g.rotate(-0.95 - sw);
        g.fillStyle = C("#d9dce4"); g.fillRect(-1, -4, 2, 13);
        g.fillStyle = C("#f2f3f7");
        g.beginPath(); g.arc(0, 11.5, 3.4, 0, TAU); g.fill();
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU + sw;
          g.beginPath();
          g.moveTo(Math.cos(a) * 3, 11.5 + Math.sin(a) * 3);
          g.lineTo(Math.cos(a) * 5.4, 11.5 + Math.sin(a) * 5.4);
          g.lineTo(Math.cos(a + 0.4) * 3, 11.5 + Math.sin(a + 0.4) * 3);
          g.closePath(); g.fill();
        }
        g.restore();
        g.shadowBlur = 0;
      } else if (e.type === "bsdefeated") {
        drawBsDefeatedBody(g, e);
      } else { /* bsimage \u2014 a memory, translucent */
        const tints = { pulsation: "#e88a8a", aspiration: "#8ad8ff", fervent: "#ffb13d", learn: "#cfd3da" };
        const tint = tints[e.bsSub] || "#aebfd6";
        g.globalAlpha = 0.55;
        g.fillStyle = flash ? "#ffffff" : tint;
        g.beginPath();
        g.moveTo(-7, -2); g.lineTo(7, -2); g.lineTo(8, 12); g.lineTo(-8, 12); g.closePath(); g.fill();
        g.beginPath(); g.arc(0, -7.5, 5, 0, TAU); g.fill();
        g.fillStyle = flash ? "#ffffff" : "#565d69";
        g.beginPath(); g.arc(0, -10.5, 4.6, Math.PI, TAU); g.fill();
        /* the barrel-mask, remembered */
        g.strokeStyle = flash ? "#ffffff" : "#3a332a"; g.lineWidth = 1.4;
        g.beginPath(); g.ellipse(0, -7, 4.2, 5.4, -0.2, 0, TAU); g.stroke();
        g.fillStyle = flash ? "#ffffff" : "#0a0806";
        g.beginPath(); g.ellipse(0, -6.8, 3.1, 4.2, -0.2, 0, TAU); g.fill();
        g.strokeStyle = flash ? "#ffffff" : "rgba(58,51,42,0.8)"; g.lineWidth = 1;
        for (const by2 of [-9.4, -7.4, -5.4]) {
          g.beginPath(); g.moveTo(-4, by2); g.lineTo(4, by2 - 0.6); g.stroke();
        }
      }
      g.restore();
      if (flash) {
        g.save(); g.globalAlpha = 0.4; g.fillStyle = "#ffffff";
        g.beginPath(); g.arc(0, 0, (e.r || 20) * 0.95, 0, TAU); g.fill(); g.restore();
      }
    }

    function bsEnsureBossSpawn() {
      bsEnsureTypes();
      if (typeof ETYPES === "undefined" || !ETYPES.blacksilenceboss) return null;
      const P = localPlayer();
      if (!P) return null;
      const x = clamp(P.x + (P.x < MAP.w / 2 ? 520 : -520), 120, MAP.w - 120);
      const y = clamp(P.y, 150, MAP.h - 150);
      const e = spawnEnemy("blacksilenceboss", x, y);
      e.boss = false; e.spawnT = 1.4;
      e.aim = angTo(x, y, P.x, P.y);
      enemies.push(e);
      Game.boss = e;
      const bn = document.getElementById("bossName"); if (bn) bn.textContent = BS_PHASE_NAMES[0];
      const bb = document.getElementById("bossBar"); if (bb) bb.classList.add("on");
      document.body.classList.add("bossOn");
      try { AudioFX.bossRoar(); } catch (err) {}
      try { AudioFX.duck(); } catch (err) {}
      Game.shake = Math.max(Game.shake, 10);
      toast("THE RECEPTION OF THE BLACK SILENCE \u2014 ROLAND TAKES THE FLOOR");
      bsFloat(e, "THE BLACK SILENCE", "#cfd3da", 20);
      return e;
    }
    function bsReceptionTick() {
      if (!Game || !Game.bsReceptionPending) return;
      if (Game.state !== "play" || Game.inSaloon || Game.inUnknown || Game.inRift) return;
      if (!players || !players.length) return;
      Game.bsReceptionPending = false;
      if (bsFindBoss()) return;
      bsEnsureBossSpawn();
    }
    function bsReceptionWon(e) {
      if (!e || e.bsWonDone) return;
      e.bsWonDone = true;
      const L = lorState();
      const first = !L.bsReceptionWon;
      L.bsReceptionWon = true;
      metaSave();
      Game.boss = null;
      const bb = document.getElementById("bossBar"); if (bb) bb.classList.remove("on");
      document.body.classList.remove("bossOn");
      try { lorSnap(); } catch (err) {}
      toast(first ? "THE BLACK SILENCE FALLS \u2014 PHASE FIVE ENDS" : "THE BLACK SILENCE FALLS AGAIN");
      if (typeof ebullets !== "undefined") {
        for (let i = ebullets.length - 1; i >= 0; i--) {
          const o = ebullets[i].owner;
          if (o === e || (o && o.bsAdd)) ebullets.splice(i, 1);
        }
      }
      bsDespawnAdds(["bsbyproduct", "bsangelica", "bsweapon", "bsimage"]);
      /* the defeat sprite: unmasked, kneeling, head bowed over his sword */
      bsSpawnAdd("bsdefeated", e.x, e.y, function (d) { d.bsFadeT = 5; d.spawnT = 0; });
      if (typeof shockwaves !== "undefined") {
        for (let k = 0; k < 4; k++)
          shockwaves.push({ x: e.x, y: e.y, r: 10, max: 180 + k * 90, speed: 700, dmg: 0,
            hostile: false, color: "#cfd3da", hitSet: new Set(), delay: k * 0.12 });
        bsBurst(e.x, e.y, ["#cfd3da", "#8a919e", "#e8d9c8"], 34, 380);
        if (typeof floatText === "function") floatText(e.x, e.y - 74, "THE BLACK SILENCE", "#e8ecf2", 20);
      }
      Game.slowmo = Math.max(Game.slowmo || 0, 1.0);
      Game.shake = Math.max(Game.shake, 15);
      try { AudioFX.waveUp(); } catch (err) {}
      try { stopMusic(); } catch (err) {}
      Game.bsVictoryT = 1.7;
      Game.bsVictoryFirst = first;
    }
    function bsVictoryTick(dt) {
      if (!(Game && Game.bsVictoryT > 0)) return;
      Game.bsVictoryT -= dt;
      if (Game.bsVictoryT <= 0) {
        Game.bsVictoryT = 0;
        showBsVictory(!!Game.bsVictoryFirst);
        Game.bsVictoryFirst = false;
      }
    }
    /* the curtain call \u2014 monochrome, in the Black Silence's own colours:
       the shattered heart and the open hand under a heartbeat line */
    function installBsVictoryStyle() {
      if (document.getElementById("bsVictoryStyle")) return;
      const s = document.createElement("style");
      s.id = "bsVictoryStyle";
      s.textContent = `
    #rmVictory.bsv{background:radial-gradient(1100px 700px at 50% 42%,rgba(90,70,35,.20),transparent 62%),#050505;
      box-shadow:inset 0 0 0 2px rgba(202,162,87,.22),inset 0 0 140px 30px rgba(0,0,0,.85),inset 0 0 90px rgba(232,190,110,.12)}
    #rmVictory.bsv .rmv-runes span{color:rgba(214,178,106,.20);text-shadow:0 0 6px rgba(214,178,106,.14)}
    #rmVictory.bsv .rmv-runes span:nth-child(odd){color:rgba(190,152,84,.14)}
    #rmVictory.bsv .rmv-title{background:none;-webkit-background-clip:initial;background-clip:initial;
      color:transparent;-webkit-text-stroke:2px #e9b45c;
      text-shadow:0 0 24px rgba(232,169,78,.35);filter:none}
    #rmVictory.bsv .rmv-sub{color:#4fe3e0;font-size:clamp(15px,2.4vw,26px);margin-top:26px;
      text-shadow:0 0 12px rgba(79,227,224,.65),0 0 30px rgba(79,227,224,.35)}
    #rmVictory.bsv .rmv-orn{color:#caa257;font-size:14px;letter-spacing:.7em}
    #rmVictory.bsv .rmv-btn{margin-top:26px}
    #rmVictory.bsv .bsv-logo{width:min(175px,27vw);height:auto;display:block;margin:14px auto 0;
      filter:drop-shadow(0 0 14px rgba(240,245,255,.40))}`;
      document.head.appendChild(s);
    }
    /* the emblem: two black gloves \u2014 the left closed in a fist, the right
       open \u2014 and between them the silenced soundscape: a flat line that
       spikes only where weapons strike (the mask, silencing everything else) */
    const BS_LOGO_SVG =
      "<svg class='bsv-logo' viewBox='0 0 220 140' xmlns='http://www.w3.org/2000/svg'>" +
      "<g fill='#050505' stroke='rgba(255,255,255,0.5)' stroke-width='1.2'>" +
      /* left glove \u2014 closed fist, knuckles up, thumb hooked, cuff below */
      "<g transform='rotate(-8 54 72)'>" +
        "<rect x='28' y='48' width='52' height='46' rx='15'/>" +
        "<circle cx='38' cy='50' r='8.5'/><circle cx='51' cy='45' r='9'/><circle cx='64' cy='45' r='9'/><circle cx='76' cy='50' r='8.5'/>" +
        "<ellipse cx='29' cy='80' rx='8' ry='13' transform='rotate(24 29 80)'/>" +
        "<rect x='37' y='90' width='40' height='17' rx='4'/>" +
      "</g>" +
      "<g stroke='rgba(255,255,255,0.28)' stroke-width='1.6'>" +
        "<path d='M44 54 L42 76'/><path d='M57 50 L56 76'/><path d='M70 50 L70 76'/>" +
      "</g>" +
      /* right glove \u2014 open palm, fingers spread, cuff below */
      "<g transform='rotate(6 162 84)'>" +
        "<rect x='138' y='78' width='48' height='38' rx='12'/>" +
        "<rect x='138' y='34' width='9' height='34' rx='4.5'/>" +
        "<rect x='150' y='26' width='9' height='42' rx='4.5'/>" +
        "<rect x='162' y='28' width='9' height='40' rx='4.5'/>" +
        "<rect x='174' y='38' width='9' height='32' rx='4.5'/>" +
        "<ellipse cx='134' cy='84' rx='8' ry='14' transform='rotate(-28 134 84)'/>" +
        "<rect x='142' y='110' width='42' height='17' rx='4'/>" +
      "</g>" +
      "</g>" +
      /* the silenced line: flat, spiking only on weapon impacts */
      "<polyline points='6,72 46,72 54,72 60,42 68,100 74,72 92,72 98,56 104,86 110,72 214,72' fill='none' stroke='#ffffff' stroke-width='3' stroke-linejoin='round' stroke-linecap='round' style='filter:drop-shadow(0 0 6px #fff)'/>" +
      "</svg>";
    function showBsVictory(first) {
      if (document.getElementById("rmVictory")) return;
      installRmVictoryStyle();
      installBsVictoryStyle();
      const ov = document.createElement("div");
      ov.id = "rmVictory";
      ov.className = "bsv";
      /* glyph rain in letters, as on the Library's victory price */
      const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
      let cols = "";
      for (let c = 0; c < 16; c++) {
        let txt = "";
        for (let r = 0; r < 22; r++)
          txt += GLYPHS[(Math.random() * GLYPHS.length) | 0] + (r < 21 ? "\n" : "");
        cols += "<span>" + txt + "</span>";
      }
      ov.innerHTML =
        "<div class='rmv-runes'>" + cols + "</div>" +
        "<div class='rmv-inner'>" +
          "<div class='rmv-orn'>\u2726 \u25c6 \u2726</div>" +
          "<div class='rmv-title'>VICTORY</div>" +
          "<div class='rmv-rule short'></div>" +
          "<div>" + BS_LOGO_SVG + "</div>" +
          "<div class='rmv-sub'>Curtain call for the reception of The Black Silence</div>" +
          "<div class='rmv-reward'>" + (first ? "NO PAGE CHANGES HANDS \u2014 THE GLOVES WERE ALWAYS HIS" : "") + "</div>" +
          "<button class='rmv-btn'>RETURN TO THE LIBRARY</button>" +
        "</div>";
      document.body.appendChild(ov);
      try { Game.state = "victory"; } catch (e) {}
      try { lorSnap(); } catch (e) {}
      const leave = function () {
        if (!ov.parentNode) return;
        ov.parentNode.removeChild(ov);
        try { bankSouls(); } catch (e) {}
        try { refreshMenu(); } catch (e) {}
        try { setState("menu"); } catch (e) {}
        setTimeout(function () { try { openLibrary(); } catch (e) {} }, 80);
        toast(first ? "THE RECEPTION OF THE BLACK SILENCE IS CLEARED" : "RECEPTION CLEARED");
      };
      const btn = ov.querySelector(".rmv-btn");
      if (btn) btn.addEventListener("click", leave);
      ov.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === "Escape") leave();
      });
      ov.tabIndex = 0;
      try { ov.focus(); } catch (e) {}
    }

    /* ---------- THE INVITATION — Ruina's invitation screen ----------
       Left: the map of invitations (descents + ordeals). Right: the letter, the books
       you're bringing, the addressee, and SEND INVITATION. */
    let ivSel = null;                 // selected invitation id
    /* Red Mist's invitation is her RECEPTION (see the boss system above):
       you descend as your own warden and fight Kali for her Key Page. */

    function ivStart(hard, chaos) {
      Game.hardMode = !!hard; Game.chaosMode = !!chaos;
      try { closeLibrary(); } catch (e) {}
      startGame();
    }
    const IV_NODES = [
      { id: "normal", grp: "cat", name: "NORMAL", glyph: "\u25c8", color: "#d8b269",
        desc: "A solo descent through the looping floors. Nine wardens wait below.",
        go: function () { ivStart(false, false); } },
      { id: "hard", grp: "cat", name: "HARD", glyph: "\u2620", color: "#ff8a3d",
        desc: "Every horror and warden carries half again the vitality. A reckoning of its own.",
        lock: function () { return !(typeof hardUnlocked === "function" && hardUnlocked()) ? "SEALED \u2014 collapse THE EVENT HORIZON once to earn this descent." : ""; },
        go: function () { ivStart(true, false); } },
      { id: "chaos", grp: "cat", name: "CHAOS", glyph: "\u2735", color: "#b48ad8",
        desc: "No seal on the gun. Every rune answers, all at once \u2014 and every fallen wave leaves another.",
        lock: function () { return !(typeof chaosUnlocked === "function" && chaosUnlocked()) ? "SEALED \u2014 put down THE UNKNOWN to unleash this descent." : ""; },
        go: function () { ivStart(false, true); } },
      { id: "coop", grp: "cat", name: "CO-OP", glyph: "\u2756", color: "#7de8e0",
        desc: "Host or join a lobby and descend together.",
        go: function () {
          try { closeLibrary(); } catch (e) {}
          if (typeof Lobby !== "undefined" && Lobby && typeof Lobby.open === "function") Lobby.open();
          else toast("co-op is not configured on this build");
        } },
      { id: "bs", grp: "ord", name: "BLACK SILENCE", glyph: "\u16a8", color: "#cfd3da",
        desc: "THE RECEPTION OF THE BLACK SILENCE \u2014 Roland himself takes the floor through five scripted phases: the workshop pages, Suffocating Haze and its hatchlings, Angelica and the Soul Link, the weapons array under his Scars, and the Images of the Bygones. No books are required or dropped. You descend as the warden you carry \u2014 he does not.",
        lock: function () { return !CHARS.roland ? "ROLAND has not joined the Library." : ""; },
        go: function () {
          Game.bsReceptionPending = true;
          ivStart(false, false);
        } },
      { id: "rm", grp: "ord", name: "RED MIST", glyph: (CHARS.redmist && CHARS.redmist.glyph) || "\u25c9", color: "#e8453a",
        desc: "THE RECEPTION OF THE RED MIST \u2014 Kali herself takes the floor, blade and all: cleaves, dash slashes, Great Splits, a Retaliate counter die, and E.G.O. at the brink. Put her down to realize THE RED MIST'S PAGE. You descend as the warden you carry \u2014 she does not.",
        lock: function () {
          if (!CHARS.redmist) return "RED MIST has not joined the Library.";
          return "";
        },
        go: function () {
          Game.rmReceptionPending = true;
          ivStart(false, false);
        } },
      { id: "q", grp: "ord", name: "???", glyph: "?", color: "#8a7c60",
        desc: "", lock: function () { return "An ordeal not yet written."; }, go: function () {} },
    ];

    let ivStyleOn = false;
    function installInviteStyle() {
      if (ivStyleOn && document.getElementById("ivStyle")) return;
      ivStyleOn = true;
      const s = document.createElement("style");
      s.id = "ivStyle";
      s.textContent = `
    .iv-shell{position:fixed;inset:0;z-index:5;display:grid;overflow:hidden;
      grid-template-columns:minmax(110px,14%) minmax(0,1fr) minmax(300px,30%);
      background:radial-gradient(900px 600px at 40% 20%,rgba(130,70,50,.22),transparent 60%),
        radial-gradient(700px 500px at 20% 90%,rgba(60,40,90,.25),transparent 60%),#0b0907;
      color:#d8c9a8;font-family:"Courier New",ui-monospace,Menlo,Consolas,monospace;--ic:#d8b269}
    .iv-left{min-width:0;border-right:1px solid #3f321d;padding:150px 10px 12px;display:flex;flex-direction:column}
    .iv-map{min-width:0;min-height:0;overflow-y:auto;padding:26px 28px 40px}
    .iv-head{display:flex;align-items:center;gap:14px;margin:6px 0 16px;
      font:400 17px Georgia,serif;letter-spacing:.14em;color:#e6d8b6}
    .iv-head::before,.iv-head::after{content:"";flex:1 1 auto;height:1px;
      background:linear-gradient(90deg,transparent,rgba(201,167,95,.6),transparent)}
    .iv-row{display:flex;flex-wrap:wrap;justify-content:center;gap:10px 22px;margin-bottom:30px}
    .iv-node{position:relative;appearance:none;background:none;border:0;display:flex;flex-direction:column;
      align-items:center;gap:7px;width:116px;padding:4px 0;cursor:pointer;color:var(--nc);font:inherit}
    .iv-node::before{content:"";position:absolute;left:50%;top:-14px;bottom:-14px;width:1px;z-index:0;
      background:linear-gradient(180deg,transparent,rgba(201,167,95,.28),transparent)}
    .iv-node .ring{position:relative;z-index:1;width:70px;height:70px;border-radius:50%;border:1px solid var(--nc);
      display:grid;place-items:center;font:32px Georgia,serif;transition:.14s;
      background:radial-gradient(circle at 50% 38%,rgba(255,255,255,.1),rgba(0,0,0,.7) 70%);
      text-shadow:0 0 14px var(--nc)}
    .iv-node:hover .ring{box-shadow:0 0 16px var(--nc)}
    .iv-node.sel .ring{box-shadow:0 0 0 3px #0b0907,0 0 0 4px var(--nc),0 0 26px var(--nc)}
    .iv-node .nm{position:relative;z-index:1;font:400 12px Georgia,serif;letter-spacing:.1em;color:#e6d8b6;text-align:center}
    .iv-node .st{position:relative;z-index:1;font-size:7px;letter-spacing:.2em;color:#8a7c60}
    .iv-node.lock .ring{opacity:.5;filter:grayscale(.5)}
    .iv-node.lock .nm{opacity:.6}

    .iv-panel{min-width:0;min-height:0;overflow-y:auto;margin:14px 14px 14px 0;padding:18px 18px 16px;
      display:flex;flex-direction:column;gap:12px;position:relative;
      background:linear-gradient(180deg,rgba(18,12,10,.96),rgba(8,6,5,.98));
      border:1px solid var(--ic);box-shadow:inset 0 0 0 4px #0b0907,inset 0 0 0 5px var(--ic),0 0 30px rgba(0,0,0,.6)}
    .iv-title{text-align:center;font:400 22px Georgia,serif;letter-spacing:.14em;color:var(--ic);
      text-shadow:0 0 18px var(--ic)}
    .iv-title::after{content:"";display:block;width:60%;height:1px;margin:8px auto 0;
      background:linear-gradient(90deg,transparent,var(--ic),transparent)}
    .iv-letter{text-align:center;font-size:8.5px;line-height:1.9;letter-spacing:.1em;color:var(--ic);opacity:.92;text-transform:uppercase}
    .iv-sect{text-align:center;font:400 11px Georgia,serif;letter-spacing:.14em;color:var(--ic);margin-top:2px}
    .iv-books{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:10px;
      border:1px solid rgba(201,167,95,.35)}
    .iv-book{appearance:none;font:inherit;cursor:pointer;min-width:0;aspect-ratio:3/4;padding:6px 4px;
      display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;
      background:rgba(0,0,0,.35);border:1px solid var(--ic);color:var(--ic);
      box-shadow:inset 0 0 0 3px #0b0907,inset 0 0 0 4px rgba(201,167,95,.35)}
    .iv-book:hover{box-shadow:inset 0 0 0 3px #0b0907,inset 0 0 0 4px var(--ic),0 0 12px var(--ic)}
    .iv-book .k{font-size:6.5px;letter-spacing:.16em;opacity:.8}
    .iv-book .v{font:400 10px/1.25 Georgia,serif;overflow:hidden;max-height:38px}
    .iv-book .g{font:20px Georgia,serif;text-shadow:0 0 10px var(--ic)}
    .iv-addr{flex:1 1 auto;min-height:130px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;
      text-align:center;border-top:1px solid rgba(201,167,95,.25)}
    .iv-addr .big{font:64px/1 Georgia,serif;color:var(--ic);text-shadow:0 0 28px var(--ic)}
    .iv-addr .an{font:400 13px Georgia,serif;letter-spacing:.14em;color:#efe3c4}
    .iv-addr .ad{font-size:8.5px;line-height:1.7;letter-spacing:.06em;color:#a89a78;max-width:92%}
    .iv-addr .lk{font-size:8.5px;line-height:1.7;letter-spacing:.08em;color:#e8453a;max-width:92%}
    .iv-send{appearance:none;font:400 18px Georgia,serif;letter-spacing:.08em;color:#fff3dd;cursor:pointer;padding:12px;
      border:1px solid var(--ic);background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(0,0,0,.4));
      box-shadow:inset 0 0 0 3px #0b0907,inset 0 0 0 4px var(--ic);transition:.14s;flex:0 0 auto}
    .iv-send::before { content:"\\25c2  "; color:var(--ic) } 
    .iv-send::after  { content:"  \\25b8"; color:var(--ic) }   .iv-send:hover:not(:disabled){box-shadow:inset 0 0 0 3px #0b0907,inset 0 0 0 4px var(--ic),0 0 22px var(--ic)}
    .iv-send:disabled{opacity:.35;cursor:default}
    @media (max-width:760px){
      .iv-shell{grid-template-columns:88px minmax(0,1fr);overflow-y:auto}
      .iv-panel{grid-column:1 / -1;margin:0 8px 14px}
      .iv-node{width:96px}
    }
      `;
      document.head.appendChild(s);
    }

    function renderInvitationChoice(screen, L, guests) {
      installTitleStyle(); installInviteStyle();
      while (screen.firstChild) screen.removeChild(screen.firstChild);
      const sel = IV_NODES.filter(function (n) { return n.id === ivSel; })[0] || null;
      const selLock = sel && sel.lock ? sel.lock() : "";
      const col = sel ? sel.color : "#d8b269";

      const shell = lorEl("div", "iv-shell");
      shell.style.setProperty("--ic", col);

      /* banner */
      const banner = lorEl("div", "lt-banner");
      const bar = lorEl("div", "lt-bar");
      bar.style.background = "linear-gradient(180deg,#e2c277,#8a6a2c)";
      bar.style.boxShadow = "0 0 24px rgba(216,178,105,.35)";
      bar.innerHTML = "<div class='lt-bar-txt' style='color:#1a1206'><b>The Invitation</b></div>";
      banner.appendChild(bar);
      shell.appendChild(banner);

      const left = lorEl("div", "iv-left");
      left.appendChild(lorBtn("lt-close", "\u25c2 BACK", function () { lorTab = "title"; renderLibrary(); }));
      shell.appendChild(left);

      /* map of invitations */
      const map = lorEl("div", "iv-map");
      const groups = [["cat", "THE CATACOMBS"], ["ord", "ORDEALS"]];
      for (const g of groups) {
        map.appendChild(lorEl("div", "iv-head", g[1]));
        const row = lorEl("div", "iv-row");
        for (const n of IV_NODES) {
          if (n.grp !== g[0]) continue;
          const locked = n.lock ? !!n.lock() : false;
          const b = lorBtn("iv-node" + (n.id === ivSel ? " sel" : "") + (locked ? " lock" : ""), "", function () {
            ivSel = n.id; renderLibrary();
          });
          b.style.setProperty("--nc", n.color);
          b.innerHTML = "<span class='ring'>" + n.glyph + "</span><span class='nm'>" + n.name + "</span>" +
            (locked ? "<span class='st'>SEALED</span>" : "");
          row.appendChild(b);
        }
        map.appendChild(row);
      }
      shell.appendChild(map);

      /* the letter */
      const panel = lorEl("div", "iv-panel");
      panel.appendChild(lorEl("div", "iv-title", "THE INVITATION"));
      const letter = lorEl("div", "iv-letter");
      letter.innerHTML = "Dear Guest: the Library has opened its doors to you.<br>" +
        "Its shelves hold the wisdom, wealth and power you seek.<br>" +
        "But an ordeal waits below \u2014 fall to it,<br>and you will be shelved as a book yourself.<br>\u2014 Angela";
      panel.appendChild(letter);

      /* books of the day = what you carry down */
      panel.appendChild(lorEl("div", "iv-sect", "BOOKS OF THE DAY"));
      const kp = L.keyPage ? pageById(L.keyPage) : null;
      const ego = L.ego ? pageById(L.ego) : null;
      const books = lorEl("div", "iv-books");
      const bookBtn = function (k, v, g, fn) {
        const b = lorBtn("iv-book", "", fn);
        b.innerHTML = "<span class='k'>" + k + "</span><span class='v'>" + v + "</span><span class='g'>" + g + "</span>";
        books.appendChild(b);
      };
      bookBtn("KEY PAGE", kp ? kp.name : "Register Book", kp ? (kp.glyph || "\u25a4") : "\u25a4",
        function () { lorTab = "title"; ltOpen = true; lorLibTab = "keys"; renderLibrary(); });
      bookBtn("BATTLE DECK", L.deck.length + " / " + DECK_MAX + " pages", "\u25a4",
        function () { lorTab = "title"; ltOpen = true; lorLibTab = "combat"; renderLibrary(); });
      bookBtn("E.G.O.", ego ? ego.name : "Register Book", ego ? "\u25c9" : "\u25a4",
        function () { lorTab = "title"; ltOpen = false; renderLibrary(); });
      panel.appendChild(books);

      /* addressee */
      panel.appendChild(lorEl("div", "iv-sect", "ADDRESSEE"));
      const addr = lorEl("div", "iv-addr");
      if (sel) {
        addr.innerHTML = "<span class='big'>" + sel.glyph + "</span><span class='an'>" + sel.name + "</span>" +
          (selLock ? "<span class='lk'>" + selLock + "</span>" : "<span class='ad'>" + sel.desc + "</span>");
      } else {
        addr.innerHTML = "<span class='big'>?</span><span class='an'>???</span>";
      }
      panel.appendChild(addr);

      const send = lorBtn("iv-send", "Send Invitation", function () {
        if (sel && !selLock) sel.go();
      });
      send.disabled = !sel || !!selLock;
      panel.appendChild(send);
      shell.appendChild(panel);

      screen.appendChild(shell);
    }

    function currentVaultTab() {
      try { return vaultTab; } catch (e) { return null; }
    }

    function installLibraryTab() {
      const tabs = document.querySelector("#vault .vault-tabs");
      if (!tabs || document.getElementById("vtabLibrary")) return;
      const b = document.createElement("button");
      b.className = "menu-btn small vtab";
      b.id = "vtabLibrary";
      b.textContent = "LIBRARY";
      b.addEventListener("click", function () {
        try { openLibrary(); } catch (e) {}
      });
      tabs.appendChild(b);
    }

    /* ---------- Library title overlay (replaces the vault shelf view) ---------- */
    function openLibrary() {
      const ov = document.getElementById("library"); if (ov) ov.classList.add("on");
      lorTab = "title"; ltOpen = false; ltFloorSel = null; renderLibrary();
    }
    function closeLibrary() {
      const ov = document.getElementById("library"); if (ov) ov.classList.remove("on");
      lorTab = "title";
    }
    /* expose so the vault/menu button (in overlays.js, global scope) can open it */
    window.openLibrary = openLibrary;
    window.closeLibrary = closeLibrary;

    /* ---------- E.G.O. charge & manifestation ---------- */
    function egoBurst(p, ego) {
      const b = ego.burst || {};
      const dmg = Math.round((p.mods.dmg || 10) * (b.mul || 4));
      shockwaves.push({ x: p.x, y: p.y, r: 10, max: b.r || 240, speed: 650, dmg: dmg,
        hostile: false, hitSet: new Set(), owner: p, color: ego.color || "#ffd23d" });
      if (b.heal) p.hp = Math.min(p.maxHp, p.hp + Math.round(p.maxHp * b.heal));
      floatText(p.x, p.y - p.r - 30, "E.G.O. · " + ego.name, ego.color || "#ffd23d", 14);
      toast("E.G.O. MANIFEST — " + ego.name);
      try { AudioFX.nova(); } catch (e) {}
      updateHp();
    }

    if (typeof window.killEnemy === "function") {
      const origKill = window.killEnemy;
      window.killEnemy = function (e, killer) {
        /* THE RECEPTION'S E.G.O. FLOOR — no execute, reaper or one-shot may
           take her past half before she manifests: she rises instead */
        if (e && e.rmBoss && !e.egoShown && !e.dead) {
          try {
            e.hp = e.maxHp * 0.5; e.dead = false;
            rmManifestBoss(e);
          } catch (err) {}
          return;
        }
        /* THE BLACK SILENCE'S PHASE DOORS \u2014 no execute may take him in
           phases 1\u20134; the killing blow becomes the next phase. Angelica
           under Soul Link falls only to lie waiting for the link to lapse. */
        if (e && e.type === "blacksilenceboss" && !e.dead && (e.bsPhase || 1) < 5) {
          try { bsAdvancePhase(e); } catch (err) {}
          return;
        }
        if (e && e.type === "bsangelica" && !e.dead && !e.bsDown) {
          try {
            const bb = bsFindBoss();
            if (bb && bb.bsSoulOn) {
              e.bsDown = true; e.hp = 1; e.dead = false;
              bsFloat(e, "SOUL LINK HOLDS \u2014 ANGELICA WAITS", "#d8c9e8", 13);
              return;
            }
          } catch (err) {}
        }
        const counted = !!(e && !e.dead);
        const r = origKill.apply(this, arguments);
        try {
          const L = lorState();
          const ego = L.ego ? pageById(L.ego) : null;
          if (counted && ego && killer && killer.mods) {
            killer.lorCharge = (killer.lorCharge || 0) + 1;
            if (killer.lorCharge >= (ego.charge || 9)) {
              killer.lorCharge = 0;
              egoBurst(killer, ego);
            }
            renderHand();
          }
          /* the Reception's fall realizes the Red Mist's Page */
          if (counted && e && e.rmBoss) rmReceptionWon(e);
          /* the Black Silence's fall ends Phase 5 \u2014 curtain call */
          if (counted && e && e.bsBoss && e.type === "blacksilenceboss") bsReceptionWon(e);
          if (counted && e && e.type === "bsbyproduct" && e.bsFirstKill) {
            const bb = bsFindBoss();
            if (bb && bb.bsPhase === 2 && bb.hp > bb.maxHp * 0.3) {
              bb.hp = Math.max(bb.maxHp * 0.05, bb.hp - 75);
              bb.bsRespawnN = (bb.bsRespawnN || 0) + 1; bb.bsRespawnT = 2;
              bsFloat(bb, "THE HATCHING DEAD \u2014 75 HP", "#ffb13d", 12);
            }
          }
          if (counted && e && e.type === "bsangelica") {
            const bb = bsFindBoss();
            if (bb && !bb.bsGrief) {
              bb.bsGrief = true; bb.bsStr = Math.min(6, (bb.bsStr || 0) + 2);
              toast("GRIEF-STRICKEN \u2014 ROLAND RAMPAGES ON ANGELICA'S PAGES");
              bsFloat(bb, "GRIEF-STRICKEN", "#e8d8ff", 16);
            }
          }
          if (counted && e && e.type === "bsweapon" && killer) {
            killer.bsWeaponBreakT = 20;
            if (typeof floatText === "function") floatText(killer.x, killer.y - killer.r - 18, "WEAPON BREAK", "#cfd3da", 12);
          }
        } catch (err) {}
        return r;
      };
    }

    /* ---------- the borrowed look (Key Page projection) ---------- */
    let lorGear = { keyPage: undefined, egoId: undefined, kp: null, ego: null };
    function equippedGear() {
      /* read the raw field, not lorState(): this runs every frame */
      const L = (Meta.lor && typeof Meta.lor === "object") ? Meta.lor : {};
      const keyPage = typeof L.keyPage === "string" ? L.keyPage : null;
      const egoId = typeof L.ego === "string" ? L.ego : null;
      if (lorGear.keyPage !== keyPage || lorGear.egoId !== egoId) {
        lorGear = { keyPage: keyPage, egoId: egoId,
          kp: keyPage ? pageById(keyPage) : null,
          ego: egoId ? pageById(egoId) : null };
      }
      return lorGear;
    }
    function drawPageOverlay(P) {
      if (!P || P.gone || P.downed) return;
      const lp = (typeof localPlayer === "function") ? localPlayer() : null;
      if (!lp || P !== lp) return;
      const gear = equippedGear();
      const aim = P.aim || 0;
      const projOff = !!(Meta.lor && Meta.lor.projOff);   /* ◎ corner toggles the mantle */
      if (gear.kp && !projOff) {
        /* the borrowed coat: a mantle arc and a gilt page-corner behind the warden */
        const back = aim + Math.PI;
        const bx = P.x + Math.cos(back) * (P.r + 5);
        const by = P.y + Math.sin(back) * (P.r + 5);
        const px = Math.cos(back + Math.PI / 2), py = Math.sin(back + Math.PI / 2);
        cx.save();
        cx.globalAlpha = 0.5; cx.strokeStyle = gear.kp.color; cx.lineWidth = 2.5;
        cx.beginPath(); cx.arc(P.x, P.y, P.r + 7, back - 0.95, back + 0.95); cx.stroke();
        cx.globalAlpha = 0.9; cx.fillStyle = gear.kp.color;
        cx.beginPath();
        cx.moveTo(bx, by);
        cx.lineTo(bx + px * 4, by + py * 4);
        cx.lineTo(bx - Math.cos(back) * 5, by - Math.sin(back) * 5);
        cx.closePath(); cx.fill();
        cx.restore();
      }
      if (gear.ego) {
        const need = gear.ego.charge || 9;
        const frac = clamp((P.lorCharge || 0) / need, 0, 1);
        cx.save();
        cx.lineWidth = 2;
        cx.strokeStyle = "rgba(255,255,255,0.14)";
        cx.beginPath(); cx.arc(P.x, P.y, P.r + 14, Math.PI * 0.15, Math.PI * 0.85); cx.stroke();
        if (frac > 0) {
          cx.strokeStyle = gear.ego.color || "#ffd23d";
          cx.shadowColor = gear.ego.color || "#ffd23d"; cx.shadowBlur = 8;
          cx.beginPath();
          cx.arc(P.x, P.y, P.r + 14, Math.PI * 0.15, Math.PI * 0.15 + Math.PI * 0.7 * frac);
          cx.stroke();
        }
        cx.restore();
      }
    }

    /* restore Meta.lor (metaLoad only copies known fields, so read the save
       ourselves the first time the mod comes up) */
    try {
      const saveKey = (typeof SAVE_KEY !== "undefined") ? SAVE_KEY : "runegun.meta.v2";
      const raw = JSON.parse(localStorage.getItem(saveKey) || "{}");
      if (raw && raw.lor && typeof raw.lor === "object") Meta.lor = raw.lor;
    } catch (e) {}
    lorState();

    /* wrap recalc: after the warden's rune mods are rebuilt, fold pages on */
    if (typeof window.recalc === "function") {
      const origRecalc = window.recalc;
      window.recalc = function (p) {
        try {
          /* THE RED MIST'S PAGE, equipped, puts Kali on stage: Gebura
             becomes the RED MIST warden before any stat or mod is built —
             her baton patron form stays for when the page is off */
          const lp0 = (typeof localPlayer === "function") ? localPlayer() : null;
          if (p && lp0 && p === lp0 && p.char === "gebura" && CHARS.redmist &&
              Meta.lor && Meta.lor.keyPage === "libkey:gebura" &&
              Meta.lor.owned && (Meta.lor.owned["libkey:gebura"] || 0) > 0)
            p.char = "redmist";
        } catch (e) {}
        const r = origRecalc.apply(this, arguments);
        try {
          const lp = (typeof localPlayer === "function") ? localPlayer() : null;
          if (p && lp && p === lp && CHARS[p.char]) {
            applyPages(p);
            const c = CHARS[p.char], before = p.maxHp;
            p.maxHp = Math.round((c.hp + (p.mods.hpBonus || 0)) * (p.maxHpMul || 1));
            if (p.maxHp > before) p.hp += p.maxHp - before;
            p.speed = c.speed * p.mods.moveMul;
            p.dashCdBase = c.dashCd * p.mods.dashCdMul;
          }
        } catch (e) {}
        return r;
      };
    }

    /* wrap drawWarden: project the equipped Key Page's mantle and the E.G.O. charge */
    if (typeof window.drawWarden === "function") {
      const origWarden = window.drawWarden;
      window.drawWarden = function (P) {
        const r = origWarden.apply(this, arguments);
        try { drawPageOverlay(P); } catch (e) {}
        return r;
      };
    }

    /* wrap renderVault: draw the Library tab, and keep its active state in sync */
    if (typeof window.renderVault === "function") {
      const origRender = window.renderVault;
      window.renderVault = function () {
        const r = origRender.apply(this, arguments);
        try {
          const btn = document.getElementById("vtabLibrary");
          const on = currentVaultTab() === "library";
          const vault = document.getElementById("vault");
          if (vault) vault.classList.toggle("lor-mode", on);
          if (btn) btn.classList.toggle("on", on);
          if (on) renderLibrary();
        } catch (e) {}
        return r;
      };
    }

    /* the in-run hand follows the state machine: it opens with play, closes on
       pause / menu / death. setState is the single choke point for all of them. */
    if (typeof window.setState === "function") {
      const origSetState = window.setState;
      window.setState = function () {
        const r = origSetState.apply(this, arguments);
        try { renderHand(); } catch (e) {}
        return r;
      };
    }

    installLibraryTab();

    /* close the Library title overlay */
    const libClose = document.getElementById("libraryClose");
    if (libClose) libClose.addEventListener("click", function () {
      closeLibrary();
    });

    try { ModAPI.log("LIBRARY OF RUINA armed — Books, Key Pages, Combat Pages, Passives & E.G.O. online", "log"); } catch (e) {}
  })(window.ModAPI);
})();
