const STORAGE_KEY = "wizard-scorecard-v1";
const PLAYER_LIMIT = 6;
const ROUND_LIMIT = 20;

const playerCountSelect = document.querySelector("#player-count");
const newGameButton = document.querySelector("#new-game");
const playerHeadings = document.querySelector("#player-headings");
const roundsBody = document.querySelector("#rounds");
const gameStatus = document.querySelector("#game-status");
const saveStatus = document.querySelector("#save-status");

function createEmptyState() {
  return {
    playerCount: "auto",
    names: Array(PLAYER_LIMIT).fill(""),
    scores: Array.from(
      { length: ROUND_LIMIT },
      () => Array.from({ length: PLAYER_LIMIT }, () => ({ bid: "", tricks: "" })),
    ),
  };
}

function readSavedState() {
  let saved;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    showSaveError("Browser-Speicher ist nicht verfügbar; Änderungen werden nicht gespeichert.");
    return createEmptyState();
  }
  if (!saved) return createEmptyState();

  try {
    const parsed = JSON.parse(saved);
    const state = createEmptyState();

    if (parsed.playerCount === "auto" || ["3", "4", "5", "6"].includes(parsed.playerCount)) {
      state.playerCount = parsed.playerCount;
    }
    if (Array.isArray(parsed.names)) {
      state.names = state.names.map((_, index) => String(parsed.names[index] ?? ""));
    }
    if (Array.isArray(parsed.scores)) {
      state.scores = state.scores.map((round, roundIndex) =>
        round.map((score, playerIndex) => {
          const savedScore = parsed.scores[roundIndex]?.[playerIndex];
          return {
            bid: normalizeScore(savedScore?.bid, roundIndex + 1),
            tricks: normalizeScore(savedScore?.tricks, roundIndex + 1),
          };
        }),
      );
    }
    return state;
  } catch (error) {
    showSaveError("Gespeicherter Spielstand ist beschädigt und konnte nicht geladen werden.");
    return createEmptyState();
  }
}

function normalizeScore(value, maximum) {
  if (value === "" || value == null) return "";
  const score = Number(value);
  return Number.isInteger(score) && score >= 0 && score <= maximum ? String(score) : "";
}

let state = readSavedState();

function showSaveError(message) {
  saveStatus.textContent = message;
  saveStatus.classList.add("error");
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    saveStatus.textContent = "Spielstand wird lokal gespeichert";
    saveStatus.classList.remove("error");
  } catch (error) {
    showSaveError("Speichern nicht möglich – bitte Browser-Speicher prüfen.");
  }
}

function getPlayerCount() {
  if (state.playerCount !== "auto") return Number(state.playerCount);
  const namedPlayers = state.names.filter((name) => name.trim() !== "").length;
  return namedPlayers >= 3 ? namedPlayers : 3;
}

function getRoundCount(playerCount) {
  return Math.floor(60 / playerCount);
}

function getRoundPoints(bid, tricks) {
  return bid === tricks ? 20 + 10 * tricks : -10 * Math.abs(bid - tricks);
}

function renderHeadings(playerCount) {
  playerHeadings.querySelectorAll(".player-heading").forEach((heading) => heading.remove());

  for (let player = 0; player < PLAYER_LIMIT; player += 1) {
    const heading = document.createElement("th");
    heading.scope = "col";
    heading.className = `player-heading${player >= playerCount ? " inactive-player" : ""}`;

    const inner = document.createElement("div");
    inner.className = "player-heading-inner";

    const index = document.createElement("span");
    index.className = "player-index";
    index.textContent = `${player + 1}.`;

    const nameInput = document.createElement("input");
    nameInput.className = "name-input";
    nameInput.type = "text";
    nameInput.maxLength = 24;
    nameInput.placeholder = `Name ${player + 1}`;
    nameInput.value = state.names[player];
    nameInput.setAttribute("aria-label", `Name Spieler ${player + 1}`);
    nameInput.addEventListener("input", () => {
      const previousPlayerCount = getPlayerCount();
      state.names[player] = nameInput.value;
      saveState();
      if (getPlayerCount() !== previousPlayerCount) {
        const cursor = nameInput.selectionStart;
        render();
        const restoredInput = playerHeadings.querySelectorAll(".name-input")[player];
        restoredInput.focus();
        restoredInput.setSelectionRange(cursor, cursor);
      }
    });

    inner.append(index, nameInput);
    heading.append(inner);
    playerHeadings.append(heading);
  }
}

function renderRounds(playerCount, roundCount) {
  roundsBody.replaceChildren();

  for (let round = 0; round < ROUND_LIMIT; round += 1) {
    const row = document.createElement("tr");
    const roundIsActive = round < roundCount;
    if (!roundIsActive) row.className = "inactive-round";

    const roundHeading = document.createElement("th");
    roundHeading.scope = "row";
    roundHeading.textContent = String(round + 1);
    row.append(roundHeading);

    for (let player = 0; player < PLAYER_LIMIT; player += 1) {
      const cell = document.createElement("td");
      const playerIsActive = player < playerCount;
      if (!playerIsActive) cell.className = "inactive-player-cell";

      const fields = document.createElement("div");
      fields.className = "round-fields";

      const savedScore = state.scores[round][player];
      const bidInput = createScoreInput("Ansage", player, round, savedScore.bid, round + 1);
      const tricksInput = createScoreInput("Gemachte Stiche", player, round, savedScore.tricks, round + 1);
      const total = document.createElement("output");
      total.className = "total-score";
      total.setAttribute("aria-label", `Spieler ${player + 1}, Runde ${round + 1}, Gesamtpunkte`);

      const isEditable = roundIsActive && playerIsActive;
      bidInput.disabled = !isEditable;
      tricksInput.disabled = !isEditable;
      fields.append(bidInput, tricksInput, total);
      cell.append(fields);
      row.append(cell);
    }

    roundsBody.append(row);
  }

  for (let player = 0; player < playerCount; player += 1) {
    updateTotals(player, roundCount);
  }
}

function createScoreInput(label, player, round, value, maximum) {
  const input = document.createElement("input");
  input.className = "score-input";
  input.type = "number";
  input.inputMode = "numeric";
  input.min = "0";
  input.max = String(maximum);
  input.step = "1";
  input.value = normalizeScore(value, maximum);
  input.setAttribute("aria-label", `Spieler ${player + 1}, Runde ${round + 1}, ${label}`);
  input.addEventListener("input", () => {
    input.setCustomValidity("");
    if (!input.validity.valid) {
      input.setCustomValidity(`Bitte eine ganze Zahl zwischen 0 und ${maximum} eingeben.`);
      input.reportValidity();
      return;
    }
    state.scores[round][player][label === "Ansage" ? "bid" : "tricks"] = input.value;
    saveState();
    updateTotals(player, getRoundCount(getPlayerCount()));
  });
  return input;
}

function updateTotals(player, roundCount) {
  let runningTotal = 0;
  let complete = true;

  for (let round = 0; round < ROUND_LIMIT; round += 1) {
    const total = roundsBody.rows[round]?.cells[player + 1]?.querySelector(".total-score");
    if (!total) continue;
    total.textContent = "";

    if (round >= roundCount || !complete) continue;
    const { bid, tricks } = state.scores[round][player];
    if (bid === "" || tricks === "") {
      complete = false;
      continue;
    }

    runningTotal += getRoundPoints(Number(bid), Number(tricks));
    total.textContent = String(runningTotal);
  }
}

function render() {
  const playerCount = getPlayerCount();
  const roundCount = getRoundCount(playerCount);
  playerCountSelect.value = state.playerCount;
  gameStatus.textContent = `${playerCount} Spieler · ${roundCount} Runden`;
  renderHeadings(playerCount);
  renderRounds(playerCount, roundCount);
}

playerCountSelect.addEventListener("change", () => {
  state.playerCount = playerCountSelect.value;
  saveState();
  render();
});

newGameButton.addEventListener("click", () => {
  if (!window.confirm("Möchtest du den Spielstand wirklich löschen und ein neues Spiel beginnen?")) return;
  state = createEmptyState();
  saveState();
  render();
});

render();
