(() => {
  "use strict";
  console.log("[LUMEN] boot");

  const NORTH = 1;
  const EAST = 2;
  const SOUTH = 4;
  const WEST = 8;
  const STORAGE_KEY = "lumen_save_v2";
  const TIPS = [
    "先找到中央亮点，顺着导体的端口向外推演。",
    "死路不是无用信息：它常常决定了整条回路的方向。",
    "三星只看旋转次数，目标数通常只比完美解多一次。",
    "卡住时先找只有一个端口的边缘节点，从外向内反推。",
    "一次只专注一段通路，不要让整张棋盘同时占据大脑。",
  ];
  const DIRS = [
    { name: "north", bit: NORTH, dx: 0, dy: -1, opposite: SOUTH },
    { name: "east", bit: EAST, dx: 1, dy: 0, opposite: WEST },
    { name: "south", bit: SOUTH, dx: 0, dy: 1, opposite: NORTH },
    { name: "west", bit: WEST, dx: -1, dy: 0, opposite: EAST },
  ];

  const elements = {
    app: document.querySelector("#app"),
    board: document.querySelector("#gameBoard"),
    level: document.querySelector("#levelValue"),
    score: document.querySelector("#scoreValue"),
    combo: document.querySelector("#comboValue"),
    comboPill: document.querySelector("#comboPill"),
    modeLabel: document.querySelector("#modeLabel"),
    stageTitle: document.querySelector("#stageTitle"),
    time: document.querySelector("#timeValue"),
    coverage: document.querySelector("#coverageValue"),
    coverageBar: document.querySelector("#coverageBar"),
    moves: document.querySelector("#movesValue"),
    par: document.querySelector("#parValue"),
    optimal: document.querySelector("#optimalValue"),
    starCondition: document.querySelector("#starCondition"),
    dailyStreak: document.querySelector("#dailyStreak"),
    tip: document.querySelector("#tipText"),
    hintButton: document.querySelector("#hintButton"),
    hintCount: document.querySelector("#hintCount"),
    resetButton: document.querySelector("#resetButton"),
    soundButton: document.querySelector("#soundButton"),
    helpButton: document.querySelector("#helpButton"),
    homeButton: document.querySelector("#homeButton"),
    startButton: document.querySelector("#startButton"),
    dailyButton: document.querySelector("#dailyButton"),
    startOverlay: document.querySelector("#startOverlay"),
    helpOverlay: document.querySelector("#helpOverlay"),
    winOverlay: document.querySelector("#winOverlay"),
    maxLevelValue: document.querySelector("#maxLevelValue"),
    winEyebrow: document.querySelector("#winEyebrow"),
    winTitle: document.querySelector("#winTitle"),
    winStars: [...document.querySelectorAll("#winStars span")],
    winScore: document.querySelector("#winScore"),
    winTime: document.querySelector("#winTime"),
    winMoves: document.querySelector("#winMoves"),
    winPar: document.querySelector("#winPar"),
    winNote: document.querySelector("#winNote"),
    nextButton: document.querySelector("#nextButton"),
    shareButton: document.querySelector("#shareButton"),
    backHomeButton: document.querySelector("#backHomeButton"),
    toast: document.querySelector("#toast"),
  };

  let save = loadSave();
  let state = createEmptyState();
  let timerId = null;
  let toastId = null;
  let audioContext = null;
  let rotateSequence = 0;
  let previousCoverage = -1;

  initialize();

  function createEmptyState() {
    return {
      mode: "endless",
      level: 1,
      runId: "",
      runScore: 0,
      moves: 0,
      optimal: 0,
      hintsLeft: 3,
      rotations: [],
      puzzled: [],
      source: 0,
      powered: new Set(),
      complete: false,
      playing: false,
      preview: true,
      startedAt: 0,
      pausedElapsed: 0,
      replayCount: 0,
      lastWin: null,
      scrollY: 0,
    };
  }

  function initialize() {
    elements.soundButton.classList.toggle("is-muted", !save.soundOn);
    elements.soundButton.setAttribute("aria-label", save.soundOn ? "关闭声音" : "开启声音");
    document.body.classList.add("modal-open");
    updatePersistentUI();
    preparePreview();
    bindEvents();
    registerServiceWorker();
  }

  function bindEvents() {
    elements.startButton.addEventListener("click", () => {
      unlockAudio();
      const level = Math.max(1, Number(save.maxLevel) || 1);
      startGame("endless", level, true);
    });

    elements.dailyButton.addEventListener("click", () => {
      unlockAudio();
      startGame("daily", 1, true);
    });

    elements.hintButton.addEventListener("click", useHint);
    elements.resetButton.addEventListener("click", resetCurrentPuzzle);
    elements.soundButton.addEventListener("click", toggleSound);
    elements.helpButton.addEventListener("click", () => openOverlay("helpOverlay"));
    elements.homeButton.addEventListener("click", openHome);
    elements.nextButton.addEventListener("click", goToNextGame);
    elements.shareButton.addEventListener("click", shareResult);
    elements.backHomeButton.addEventListener("click", openHome);

    document.querySelectorAll("[data-close]").forEach((button) => {
      button.addEventListener("click", () => closeOverlay(button.dataset.close));
    });

    elements.winOverlay.addEventListener("click", (event) => {
      if (event.target === elements.winOverlay) {
        return;
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && elements.helpOverlay.classList.contains("is-open")) {
        closeOverlay("helpOverlay");
      }
    });

    window.addEventListener("resize", debounce(() => {
      if (state.playing) updateBoardGeometry();
    }, 120));

    document.addEventListener("visibilitychange", () => {
      if (document.hidden && state.playing && !state.complete) {
        state.pausedElapsed = elapsedSeconds();
      } else if (!document.hidden && state.playing && !state.complete) {
        state.startedAt = Date.now() - state.pausedElapsed * 1000;
      }
    });
  }

  function preparePreview() {
    const level = Math.max(1, Number(save.maxLevel) || 1);
    state.mode = "endless";
    state.level = level;
    state.runId = "preview";
    loadPuzzle({ startTimer: false, preview: true });
  }

  function startGame(mode, level, newRun = false) {
    if (newRun) {
      state.runId = mode === "daily" ? `daily-${todayKey()}` : randomRunId();
      state.runScore = 0;
    }

    state.mode = mode;
    state.level = level;
    state.replayCount = 0;
    closeAllOverlays();
    loadPuzzle({ startTimer: true, preview: false });
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  }

  function loadPuzzle({ startTimer = true, preview = false } = {}) {
    clearInterval(timerId);
    const size = boardSize(state.level, state.mode);
    const seed = puzzleSeed(state.mode, state.level, state.runId, state.replayCount);
    const puzzle = buildPuzzle(size, seed);
    const rotations = scramblePuzzle(puzzle, seed ^ 0x9e3779b9, 0);

    state.puzzle = puzzle;
    state.rotations = rotations;
    state.moves = 0;
    state.optimal = optimalMoves(puzzle, rotations);
    state.hintsLeft = 3;
    state.powered = new Set();
    state.complete = false;
    state.playing = !preview;
    state.preview = preview;
    state.startedAt = Date.now();
    state.pausedElapsed = 0;
    previousCoverage = -1;

    renderBoard();
    updateModeUI();
    updatePersistentUI();
    updateGameUI();
    evaluateBoard({ initial: true });
    syncDebugSnapshot();

    if (startTimer && !preview) {
      startClock();
    } else {
      elements.time.textContent = "00:00";
    }

    elements.tip.textContent = TIPS[(state.level - 1) % TIPS.length];
    elements.hintButton.disabled = false;
    elements.resetButton.disabled = preview;
  }

  function boardSize(level, mode) {
    if (mode === "daily") {
      return 5;
    }
    if (level <= 2) {
      return 4;
    }
    if (level <= 8) {
      return 5;
    }
    return 6;
  }

  function puzzleSeed(mode, level, runId, replayCount) {
    if (mode === "daily") {
      return hashString(`LUMEN-DAILY-${todayKey()}-${replayCount}`);
    }
    return hashString(`${runId || "run"}-${level}-${replayCount}`);
  }

  function buildPuzzle(size, seed) {
    const count = size * size;
    const rng = mulberry32(seed);
    const root = Math.floor(rng() * count);
    const adjacency = Array.from({ length: count }, () => []);
    const visited = Array(count).fill(false);
    const stack = [root];
    visited[root] = true;

    while (stack.length) {
      const current = stack[stack.length - 1];
      const neighbors = shuffledNeighbors(current, size, rng).filter((index) => !visited[index]);

      if (!neighbors.length) {
        stack.pop();
        continue;
      }

      const next = neighbors[0];
      adjacency[current].push(next);
      adjacency[next].push(current);
      visited[next] = true;
      stack.push(next);
    }

    const distances = treeDistances(root, adjacency);
    const leaves = adjacency
      .map((neighbors, index) => ({ index, degree: neighbors.length, distance: distances[index] }))
      .filter((node) => node.degree === 1);
    const maxDistance = Math.max(...leaves.map((leaf) => leaf.distance));
    const farLeaves = leaves.filter((leaf) => leaf.distance >= maxDistance * 0.68);
    const source = farLeaves[Math.floor(rng() * farLeaves.length)]?.index ?? root;

    const ports = adjacency.map((neighbors, index) => {
      let bits = 0;
      for (const neighbor of neighbors) {
        const direction = directionBetween(index, neighbor, size);
        if (direction) {
          bits |= direction.bit;
        }
      }
      return bits;
    });

    return { size, count, adjacency, ports, source, seed };
  }

  function shuffledNeighbors(index, size, rng) {
    const x = index % size;
    const y = Math.floor(index / size);
    const result = [];

    for (const direction of DIRS) {
      const nx = x + direction.dx;
      const ny = y + direction.dy;
      if (nx >= 0 && nx < size && ny >= 0 && ny < size) {
        result.push(ny * size + nx);
      }
    }

    for (let i = result.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function treeDistances(root, adjacency) {
    const result = Array(adjacency.length).fill(Infinity);
    const queue = [root];
    result[root] = 0;

    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const current = queue[cursor];
      for (const neighbor of adjacency[current]) {
        if (result[neighbor] === Infinity) {
          result[neighbor] = result[current] + 1;
          queue.push(neighbor);
        }
      }
    }

    return result;
  }

  function directionBetween(from, to, size) {
    const fromX = from % size;
    const fromY = Math.floor(from / size);
    const toX = to % size;
    const toY = Math.floor(to / size);
    const dx = toX - fromX;
    const dy = toY - fromY;
    return DIRS.find((direction) => direction.dx === dx && direction.dy === dy);
  }

  function scramblePuzzle(puzzle, seed, variant) {
    const rng = mulberry32((seed + variant * 0x85ebca6b) >>> 0);
    let rotations;
    let attempts = 0;

    do {
      rotations = puzzle.ports.map((bits, index) => {
        if (index === puzzle.source || bits === 15) {
          return 0;
        }
        return 1 + Math.floor(rng() * 3);
      });
      attempts += 1;
    } while (computePower(puzzle, rotations).size === puzzle.count && attempts < 30);

    return rotations;
  }

  function optimalMoves(puzzle, rotations) {
    let total = 0;
    for (let index = 0; index < puzzle.count; index += 1) {
      if (index === puzzle.source) {
        continue;
      }
      total += minRotationDistance(puzzle.ports[index], rotations[index]);
    }
    return total;
  }

  function minRotationDistance(baseBits, currentRotation) {
    let best = 4;
    for (let target = 0; target < 4; target += 1) {
      if (rotatePorts(baseBits, target) !== baseBits) {
        continue;
      }
      const distance = (target - currentRotation + 4) % 4;
      best = Math.min(best, distance);
    }
    return best === 4 ? 0 : best;
  }

  function rotatePorts(bits, rotation) {
    const shift = ((rotation % 4) + 4) % 4;
    if (shift === 0) {
      return bits;
    }
    return ((bits << shift) | (bits >> (4 - shift))) & 15;
  }

  function computePower(puzzle, rotations) {
    const { size, count, ports, source } = puzzle;
    const powered = new Set([source]);
    const queue = [source];

    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const current = queue[cursor];
      const currentBits = rotatePorts(ports[current], rotations[current]);
      const x = current % size;
      const y = Math.floor(current / size);

      for (const direction of DIRS) {
        if (!(currentBits & direction.bit)) {
          continue;
        }
        const nx = x + direction.dx;
        const ny = y + direction.dy;
        if (nx < 0 || nx >= size || ny < 0 || ny >= size) {
          continue;
        }
        const neighbor = ny * size + nx;
        const neighborBits = rotatePorts(ports[neighbor], rotations[neighbor]);
        if (!(neighborBits & direction.opposite) || powered.has(neighbor)) {
          continue;
        }
        powered.add(neighbor);
        queue.push(neighbor);
      }
    }

    return powered;
  }

  function renderBoard() {
    const { size, count, ports, source } = state.puzzle;
    elements.board.innerHTML = "";
    elements.board.style.gridTemplateColumns = `repeat(${size}, minmax(0, 1fr))`;
    elements.board.style.gridTemplateRows = `repeat(${size}, minmax(0, 1fr))`;
    elements.board.setAttribute("aria-rowcount", String(size));
    elements.board.setAttribute("aria-colcount", String(size));

    for (let index = 0; index < count; index += 1) {
      const row = Math.floor(index / size) + 1;
      const column = (index % size) + 1;
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "tile";
      tile.dataset.index = String(index);
      tile.setAttribute("role", "gridcell");
      tile.setAttribute("aria-rowindex", String(row));
      tile.setAttribute("aria-colindex", String(column));
      tile.setAttribute(
        "aria-label",
        `第 ${row} 行，第 ${column} 列${index === source ? "，能量核心" : ""}`,
      );

      if (index === source) {
        tile.classList.add("is-source");
      }

      const rotor = document.createElement("span");
      rotor.className = "rotor";
      rotor.style.transform = `rotate(${state.rotations[index] * 90}deg)`;

      for (const direction of DIRS) {
        if (ports[index] & direction.bit) {
          const port = document.createElement("i");
          port.className = `port ${direction.name}`;
          rotor.append(port);
        }
      }

      const core = document.createElement("i");
      core.className = "node-core";
      tile.append(rotor, core);
      tile.addEventListener("click", () => rotateTile(index));
      elements.board.append(tile);
    }
  }

  function rotateTile(index) {
    if (!state.playing || state.complete || !state.puzzle) {
      return;
    }

    state.rotations[index] = (state.rotations[index] + 1) % 4;
    state.moves += 1;
    rotateSequence += 1;
    playRotateSound(index);

    const tile = elements.board.querySelector(`[data-index="${index}"]`);
    const rotor = tile?.querySelector(".rotor");
    if (rotor) {
      rotor.style.transform = `rotate(${state.rotations[index] * 90}deg)`;
    }

    updateMoveCounters();

    window.setTimeout(() => {
      evaluateBoard();
    }, 105);
  }

  function evaluateBoard({ initial = false } = {}) {
    const beforeCoverage = previousCoverage;
    state.powered = computePower(state.puzzle, state.rotations);
    const coverage = state.powered.size / state.puzzle.count;
    const percentage = Math.round(coverage * 100);

    elements.coverage.textContent = `${percentage}%`;
    elements.coverageBar.style.width = `${percentage}%`;

    for (let index = 0; index < state.puzzle.count; index += 1) {
      const tile = elements.board.querySelector(`[data-index="${index}"]`);
      if (!tile) {
        continue;
      }
      const isPowered = state.powered.has(index);
      const wasPowered = tile.classList.contains("is-powered");
      tile.classList.toggle("is-powered", isPowered);

      if (!initial && isPowered && !wasPowered) {
        tile.classList.add("is-complete");
        window.setTimeout(() => tile.classList.remove("is-complete"), 620);
      }
    }

    if (!initial && beforeCoverage >= 0 && percentage > beforeCoverage) {
      playConnectSound(Math.min(5, Math.floor(percentage / 16)));
    }
    previousCoverage = percentage;

    if (!initial && state.powered.size === state.puzzle.count && !state.complete) {
      finishRound();
    }
    syncDebugSnapshot();
  }

  function finishRound() {
    state.complete = true;
    state.playing = false;
    clearInterval(timerId);
    elements.board.classList.add("is-locking");
    elements.resetButton.disabled = true;
    elements.hintButton.disabled = true;
    elements.board.querySelectorAll(".is-hinted").forEach((tile) => tile.classList.remove("is-hinted"));

    const seconds = Math.max(1, Math.round((Date.now() - state.startedAt) / 1000));
    const extraMoves = Math.max(0, state.moves - state.optimal);
    const stars = extraMoves <= 1 ? 3 : extraMoves <= state.puzzle.size + 1 ? 2 : 1;
    const precisionBonus = Math.max(0, 760 - extraMoves * 95);
    const speedBonus = Math.max(0, 520 - seconds * 4);
    const base = state.puzzle.count * 42;
    const multiplier = state.mode === "daily" ? 1.3 : 1;
    const earned = Math.round((base + precisionBonus + speedBonus) * multiplier);

    state.runScore += earned;
    save.bestScore = Math.max(Number(save.bestScore) || 0, state.runScore);
    save.gamesPlayed = (Number(save.gamesPlayed) || 0) + 1;
    save.efficientStreak = stars === 3 ? (Number(save.efficientStreak) || 0) + 1 : 0;
    save.soundOn = save.soundOn !== false;

    if (state.mode === "endless") {
      save.maxLevel = Math.max(Number(save.maxLevel) || 1, state.level + 1);
    } else {
      save.dailyHistory = {
        ...(save.dailyHistory || {}),
        [todayKey()]: { score: earned, stars, seconds },
      };
      trimDailyHistory(save.dailyHistory);
    }

    writeSave();
    updatePersistentUI();
    state.lastWin = {
      stars,
      seconds,
      moves: state.moves,
      optimal: state.optimal,
      score: earned,
      size: state.puzzle.size,
    };

    window.setTimeout(() => {
      showWinModal(state.lastWin);
      playSuccess();
      burstConfetti();
      if (navigator.vibrate) {
        navigator.vibrate([20, 40, 30]);
      }
    }, 480);
  }

  function showWinModal(result) {
    closeAllOverlays();
    elements.winEyebrow.textContent =
      state.mode === "daily" ? "今日挑战完成" : result.stars === 3 ? "完美回路" : "回路闭合";
    elements.winTitle.textContent = result.stars === 3 ? "零余步光路。" : "全盘点亮。";
    elements.winScore.textContent = formatNumber(result.score);
    elements.winTime.textContent = formatTime(result.seconds);
    elements.winMoves.textContent = String(result.moves);
    elements.winPar.textContent = String(result.optimal);
    elements.winStars.forEach((star, index) => {
      star.classList.remove("is-earned");
      window.setTimeout(() => {
        if (index < result.stars) {
          star.classList.add("is-earned");
        }
      }, 260 + index * 130);
    });

    if (result.stars === 3) {
      elements.winNote.textContent = "几乎完美的旋转。思路、节奏和执行，都还在最佳状态。";
    } else if (result.stars === 2) {
      elements.winNote.textContent = `通路完成。再少 ${result.moves - result.optimal - 1} 次多余旋转，就能拿到三星。`;
    } else {
      elements.winNote.textContent = `已经接通。最优解只需要 ${result.optimal} 次旋转，下次试试从边缘反推。`;
    }

    elements.nextButton.querySelector("span").textContent =
      state.mode === "daily" ? "继续闯关" : "下一局";
    openOverlay("winOverlay");
  }

  function goToNextGame() {
    closeAllOverlays();
    if (state.mode === "daily") {
      state.mode = "endless";
      state.level = Math.max(1, Number(save.maxLevel) || 1);
      state.runId = randomRunId();
      state.replayCount = 0;
      loadPuzzle({ startTimer: true, preview: false });
    } else {
      state.level += 1;
      state.replayCount = 0;
      loadPuzzle({ startTimer: true, preview: false });
    }
    updatePersistentUI();
  }

  function resetCurrentPuzzle() {
    if (!state.playing || state.complete) {
      return;
    }
    clearInterval(timerId);
    state.replayCount += 1;
    state.runScore = Math.max(0, state.runScore);
    loadPuzzle({ startTimer: true, preview: false });
    showToast("本局已重新打乱");
    playResetSound();
  }

  function useHint() {
    if (!state.playing || state.complete) {
      return;
    }
    if (state.hintsLeft <= 0) {
      showToast("本局提示已经用完");
      return;
    }

    const hintIndex = findHintTile();
    if (hintIndex == null) {
      showToast("把你看见的端口再核对一次");
      return;
    }

    state.hintsLeft -= 1;
    elements.hintCount.textContent = `剩余 ${state.hintsLeft} 次`;
    elements.hintButton.disabled = state.hintsLeft === 0;
    const tile = elements.board.querySelector(`[data-index="${hintIndex}"]`);
    if (tile) {
      tile.classList.remove("is-hinted");
      void tile.offsetWidth;
      tile.classList.add("is-hinted");
      window.setTimeout(() => tile.classList.remove("is-hinted"), 2350);
      tile.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    showToast("闪光的导体需要改变方向");
    playHintSound();
  }

  function findHintTile() {
    const { adjacency, source } = state.puzzle;
    const queue = [source];
    const seen = new Set(queue);

    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const current = queue[cursor];
      if (current !== source && rotatePorts(state.puzzle.ports[current], state.rotations[current]) !== state.puzzle.ports[current]) {
        return current;
      }
      for (const neighbor of adjacency[current]) {
        if (!seen.has(neighbor)) {
          seen.add(neighbor);
          queue.push(neighbor);
        }
      }
    }

    return state.rotations.findIndex(
      (rotation, index) => index !== source && rotatePorts(state.puzzle.ports[index], rotation) !== state.puzzle.ports[index],
    );
  }

  function startClock() {
    clearInterval(timerId);
    updateClock();
    timerId = window.setInterval(updateClock, 250);
  }

  function updateClock() {
    if (!state.playing || state.complete) {
      return;
    }
    elements.time.textContent = formatTime(elapsedSeconds());
  }

  function elapsedSeconds() {
    if (!state.startedAt) {
      return 0;
    }
    return Math.max(0, Math.floor((Date.now() - state.startedAt) / 1000));
  }

  function updateGameUI() {
    elements.moves.textContent = String(state.moves);
    elements.par.textContent = String(state.optimal);
    elements.optimal.textContent = `${state.optimal} 次`;
    elements.starCondition.textContent = `≤ ${state.optimal + 1} 次`;
    elements.hintCount.textContent = `剩余 ${state.hintsLeft} 次`;
    elements.coverage.textContent = "0%";
    elements.coverageBar.style.width = "0%";
  }

  function updateMoveCounters() {
    elements.moves.textContent = String(state.moves);
    if (state.moves > state.optimal + 1 && state.playing) {
      elements.moves.style.color = "var(--coral)";
    }
  }

  function updateModeUI() {
    if (state.mode === "daily") {
      elements.modeLabel.textContent = `今日挑战 · ${formatShortDate()}`;
      elements.level.textContent = "今日";
      elements.stageTitle.textContent = "5 × 5 每日晶格";
    } else {
      elements.modeLabel.textContent = "无尽模式";
      elements.level.textContent = String(state.level).padStart(2, "0");
      elements.stageTitle.textContent = `接通所有晶体 · ${state.puzzle.size}×${state.puzzle.size}`;
    }
    elements.score.textContent = formatNumber(state.runScore);
    updateComboUI();
    elements.moves.style.color = "";
  }

  function updatePersistentUI() {
    elements.maxLevelValue.textContent = String(Math.max(1, Number(save.maxLevel) || 1)).padStart(2, "0");
    elements.dailyStreak.textContent = `${calculateDailyStreak()} 天`;
    elements.startButton.querySelector("span").textContent =
      Number(save.maxLevel) > 1 ? "继续光域" : "进入光域";
    updateComboUI();
  }

  function updateComboUI() {
    const streak = Math.max(0, Number(save.efficientStreak) || 0);
    elements.combo.textContent = `×${Math.max(1, streak || 1)}`;
    elements.comboPill.classList.toggle("is-hot", streak >= 3);
  }

  function openHome() {
    state.playing = false;
    clearInterval(timerId);
    closeAllOverlays();
    updatePersistentUI();
    elements.startOverlay.classList.add("is-open");
    document.body.classList.add("modal-open");
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  }

  function openOverlay(id) {
    closeAllOverlays({ preserveScroll: true });
    const overlay = document.getElementById(id);
    if (!overlay) {
      return;
    }
    state.scrollY = window.scrollY;
    overlay.classList.add("is-open");
    document.body.classList.add("modal-open");
    const focusable = overlay.querySelector("button");
    window.setTimeout(() => focusable?.focus({ preventScroll: true }), 80);
  }

  function closeOverlay(id) {
    const overlay = document.getElementById(id);
    if (!overlay) {
      return;
    }
    overlay.classList.remove("is-open");
    const hasOpen = [...document.querySelectorAll(".overlay.is-open")].length > 0;
    document.body.classList.toggle("modal-open", hasOpen);
  }

  function closeAllOverlays({ preserveScroll = false } = {}) {
    document.querySelectorAll(".overlay.is-open").forEach((overlay) => overlay.classList.remove("is-open"));
    document.body.classList.remove("modal-open");
    if (!preserveScroll && state.scrollY) {
      state.scrollY = 0;
    }
  }

  function toggleSound() {
    save.soundOn = !save.soundOn;
    elements.soundButton.classList.toggle("is-muted", !save.soundOn);
    elements.soundButton.setAttribute("aria-label", save.soundOn ? "关闭声音" : "开启声音");
    writeSave();
    if (save.soundOn) {
      unlockAudio();
      playConnectSound(2);
      showToast("声音已开启");
    } else {
      showToast("声音已关闭");
    }
  }

  function unlockAudio() {
    if (save.soundOn === false) {
      return;
    }
    const AudioEngine = window.AudioContext || window.webkitAudioContext;
    if (!AudioEngine) {
      return;
    }
    if (!audioContext) {
      audioContext = new AudioEngine();
    }
    if (audioContext.state === "suspended") {
      audioContext.resume();
    }
  }

  function tone(frequency, duration = 0.08, volume = 0.035, type = "sine", delay = 0) {
    if (save.soundOn === false || !audioContext) {
      return;
    }
    const start = audioContext.currentTime + delay;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  function playRotateSound(index) {
    unlockAudio();
    const frequency = 185 + (index % 7) * 13 + (rotateSequence % 4) * 7;
    tone(frequency, 0.055, 0.018, "triangle");
  }

  function playConnectSound(level = 0) {
    unlockAudio();
    tone(340 + level * 38, 0.1, 0.022, "sine");
  }

  function playHintSound() {
    unlockAudio();
    tone(520, 0.12, 0.025, "sine");
    tone(700, 0.13, 0.018, "sine", 0.09);
  }

  function playResetSound() {
    unlockAudio();
    tone(280, 0.08, 0.018, "triangle");
    tone(210, 0.11, 0.018, "triangle", 0.07);
  }

  function playSuccess() {
    unlockAudio();
    [392, 523.25, 659.25, 783.99].forEach((frequency, index) => {
      tone(frequency, 0.42, 0.028, "sine", index * 0.11);
      tone(frequency / 2, 0.5, 0.012, "triangle", index * 0.11);
    });
  }

  function burstConfetti() {
    const colors = ["#78f5cd", "#d6ff76", "#ff7557", "#e8fff7"];
    for (let index = 0; index < 32; index += 1) {
      const piece = document.createElement("i");
      piece.className = "confetti";
      piece.style.left = `${10 + Math.random() * 80}vw`;
      piece.style.top = `${18 + Math.random() * 20}vh`;
      piece.style.background = colors[Math.floor(Math.random() * colors.length)];
      piece.style.setProperty("--drift", `${-100 + Math.random() * 200}px`);
      piece.style.setProperty("--spin", `${-480 + Math.random() * 960}deg`);
      piece.style.animationDelay = `${Math.random() * 0.28}s`;
      document.body.append(piece);
      window.setTimeout(() => piece.remove(), 2400);
    }
  }

  function shareResult() {
    if (!state.lastWin) {
      return;
    }
    const stars = "★★★★★".slice(0, state.lastWin.stars);
    const starsText = `${stars}${"☆".repeat(3 - state.lastWin.stars)}`;
    const modeText = state.mode === "daily" ? "今日挑战" : `无尽第 ${state.level} 关`;
    const url = location.href.split("#")[0];
    const text = `我在《折光 LUMEN》完成了${modeText}\n${starsText}  ${state.lastWin.moves}/${state.lastWin.optimal} 步  ·  ${formatTime(state.lastWin.seconds)}\n来试试你的光路：${url}`;
    copyText(text)
      .then(() => showToast("战绩已复制，去挑战朋友吧"))
      .catch(() => showToast("复制失败，请截屏分享"));
  }

  async function copyText(text) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    textArea.style.opacity = "0";
    document.body.append(textArea);
    textArea.select();
    document.execCommand("copy");
    textArea.remove();
  }

  function showToast(message) {
    clearTimeout(toastId);
    elements.toast.textContent = message;
    elements.toast.classList.add("is-visible");
    toastId = window.setTimeout(() => elements.toast.classList.remove("is-visible"), 2100);
  }

  function calculateDailyStreak() {
    const history = save.dailyHistory || {};
    let streak = 0;
    const cursor = new Date();
    cursor.setHours(12, 0, 0, 0);

    while (history[dateKey(cursor)]) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    return streak;
  }

  function trimDailyHistory(history) {
    const entries = Object.entries(history).sort(([a], [b]) => b.localeCompare(a));
    for (const [key] of entries.slice(120)) {
      delete history[key];
    }
  }

  function loadSave() {
    const fallback = {
      maxLevel: 1,
      bestScore: 0,
      gamesPlayed: 0,
      efficientStreak: 0,
      soundOn: true,
      dailyHistory: {},
    };
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      return { ...fallback, ...(stored || {}) };
    } catch {
      return fallback;
    }
  }

  function writeSave() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
    } catch {
      // The game still works when storage is unavailable.
    }
  }

  function todayKey() {
    return dateKey(new Date());
  }

  function dateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function formatShortDate() {
    const date = new Date();
    return `${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
  }

  function formatTime(seconds) {
    const safeSeconds = Math.max(0, Math.floor(seconds));
    const minutes = Math.floor(safeSeconds / 60);
    return `${String(minutes).padStart(2, "0")}:${String(safeSeconds % 60).padStart(2, "0")}`;
  }

  function formatNumber(value) {
    return Math.max(0, Number(value) || 0).toLocaleString("zh-CN");
  }

  function hashString(text) {
    let hash = 2166136261;
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function mulberry32(seed) {
    let value = seed >>> 0;
    return function random() {
      value = (value + 0x6d2b79f5) | 0;
      let result = value;
      result = Math.imul(result ^ (result >>> 15), 1 | result);
      result ^= result + Math.imul(result ^ (result >>> 7), 61 | result);
      return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randomRunId() {
    if (window.crypto?.getRandomValues) {
      const values = new Uint32Array(2);
      window.crypto.getRandomValues(values);
      return `${values[0].toString(36)}-${values[1].toString(36)}`;
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  function updateBoardGeometry() {
    if (!state.puzzle) {
      return;
    }
    elements.board.dataset.size = String(state.puzzle.size);
  }

  function debounce(fn, delay) {
    let timeout;
    return (...args) => {
      clearTimeout(timeout);
      timeout = window.setTimeout(() => fn(...args), delay);
    };
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      });
    }
  }

  function syncDebugSnapshot() {
    if (!state.puzzle) {
      return;
    }
    elements.board.dataset.testSnapshot = JSON.stringify({
      mode: state.mode,
      level: state.level,
      size: state.puzzle.size,
      source: state.puzzle.source,
      ports: state.puzzle.ports,
      adjacency: state.puzzle.adjacency,
      rotations: state.rotations,
      optimal: state.optimal,
      moves: state.moves,
      powered: state.powered.size,
      complete: state.complete,
      playing: state.playing,
    });
  }

  // Exposed for lightweight automated verification without affecting gameplay.
  window.LumenDebug = {
    buildPuzzle,
    computePower,
    optimalMoves,
    scramblePuzzle,
    rotatePorts,
    boardSize,
    snapshot: () => ({
      mode: state.mode,
      level: state.level,
      size: state.puzzle?.size,
      source: state.puzzle?.source,
      ports: state.puzzle ? [...state.puzzle.ports] : [],
      rotations: [...state.rotations],
      optimal: state.optimal,
      moves: state.moves,
      powered: state.powered.size,
      complete: state.complete,
      playing: state.playing,
    }),
  };
  console.log("[LUMEN] ready");
})();
