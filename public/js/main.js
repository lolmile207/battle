import { computeReachableCells, computeShootableCells, computeTntBlastEffect } from './collision.js';

function getOrCreateSessionId() {
    let id = sessionStorage.getItem('arene_session_id');
    if (!id) {
        id = crypto.randomUUID ? crypto.randomUUID() : `sess_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        sessionStorage.setItem('arene_session_id', id);
    }
    return id;
}

const socket = io({
    auth: { sessionId: getOrCreateSessionId() }
});

let myPlayer = null;
let myGroup = null;
let pendingInviteGroupId = null;
let gameState = null;
let thinkState = null;
let isThinking = false;
let selectedThinkEnemyId = null;
let selectedAction = 'MOVE';

// --- DOM ---
const screenLogin = document.getElementById('screen-login');
const screenLobby = document.getElementById('screen-lobby');
const screenGame = document.getElementById('screen-game');
const inputPseudo = document.getElementById('input-pseudo');
const loginError = document.getElementById('login-error');
const thinkModal = document.getElementById('modal-think');

// --- LOBBY EVENTS ---
document.getElementById('btn-login').onclick = () => socket.emit('login', inputPseudo.value);
inputPseudo.onkeypress = (event) => {
    if (event.key === 'Enter') socket.emit('login', inputPseudo.value);
};
document.getElementById('btn-create-group').onclick = () => socket.emit('create_group');
document.getElementById('btn-leave-group').onclick = () => socket.emit('leave_group');
document.getElementById('btn-start-game').onclick = () => socket.emit('start_game', document.getElementById('map-select').value);
document.getElementById('btn-rematch').onclick = () => socket.emit('start_game', gameState?.mapName || document.getElementById('map-select').value);
document.getElementById('btn-return-lobby').onclick = () => socket.emit('return_to_lobby');
document.getElementById('btn-accept-invite').onclick = () => {
    if (pendingInviteGroupId) {
        socket.emit('accept_invite', pendingInviteGroupId);
        document.getElementById('modal-invite').close();
    }
};
document.getElementById('btn-logout').onclick = () => {
    closeThink();
    socket.emit('logout');
    sessionStorage.removeItem('arene_session_id');
    location.reload();
};

// --- ACTIONS ---
for (const button of document.querySelectorAll('.action-btn, .think-action-btn')) {
    button.onclick = () => {
        selectedAction = button.dataset.action;
        updateActionButtonsUI();
        if (gameState) renderGame(gameState);
        if (isThinking && thinkState) renderGame(thinkState, { sandbox: true });
    };
}

for (const button of document.querySelectorAll('.craft-btn, .think-craft-btn')) {
    button.onclick = () => {
        const action = { type: button.dataset.craft };
        socket.emit(isThinking ? 'think_action' : 'game_action', action);
    };
}

document.getElementById('btn-export-logs').onclick = () => {
    if (!gameState) return;
    const blob = new Blob([gameState.logs.join('\n')], { type: 'text/plain' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `partie_${Date.now()}.txt`;
    link.click();
    URL.revokeObjectURL(link.href);
};

document.getElementById('btn-think').onclick = () => {
    if (gameState) socket.emit('think_start');
};
document.getElementById('btn-think-undo').onclick = () => socket.emit('think_undo');
document.getElementById('btn-think-redo').onclick = () => socket.emit('think_redo');
document.getElementById('btn-think-reset').onclick = () => socket.emit('think_reset');
document.getElementById('btn-think-close').onclick = closeThink;
document.getElementById('think-enemy-select').onchange = (event) => {
    selectedThinkEnemyId = event.target.value || null;
    if (thinkState) renderGame(thinkState, { sandbox: true });
};

thinkModal.addEventListener('close', () => {
    if (isThinking) socket.emit('think_close');
    isThinking = false;
    thinkState = null;
});

function closeThink() {
    if (isThinking) socket.emit('think_close');
    isThinking = false;
    thinkState = null;
    if (thinkModal.open) thinkModal.close();
}

function updateActionButtonsUI() {
    for (const button of document.querySelectorAll('.action-btn, .think-action-btn')) {
        const isSelected = button.dataset.action === selectedAction;
        button.classList.toggle('bg-black', isSelected);
        button.classList.toggle('text-white', isSelected);
        button.classList.toggle('hover:bg-gray-200', !isSelected);
    }
}
updateActionButtonsUI();

// --- SOCKET LISTENERS ---
socket.on('login_error', (message) => {
    loginError.textContent = message;
    loginError.classList.remove('hidden');
});

socket.on('login_success', (player) => {
    myPlayer = player;
    document.getElementById('header-pseudo').textContent = `CONNECTÉ : ${player.pseudo}`;
    document.getElementById('btn-logout').classList.remove('hidden');
    screenLogin.classList.add('hidden');
    screenLobby.classList.remove('hidden');
});

socket.on('session_restored', ({ player, group, gameState: restoredGame }) => {
    myPlayer = player;
    myGroup = group;
    document.getElementById('header-pseudo').textContent = `CONNECTÉ : ${player.pseudo}`;
    document.getElementById('btn-logout').classList.remove('hidden');
    screenLogin.classList.add('hidden');

    if (restoredGame) {
        screenLobby.classList.add('hidden');
        screenGame.classList.remove('hidden');
        renderGame(restoredGame);
    } else {
        screenLobby.classList.remove('hidden');
        if (group) {
            document.getElementById('no-group-view').classList.add('hidden');
            document.getElementById('in-group-view').classList.remove('hidden');
            document.getElementById('list-group-members').innerHTML = group.members
                .map(member => `<li>${member.pseudo} ${member.id === group.hostId ? '[HÔTE]' : ''}</li>`).join('');
            updateHostGameControls(group);
        }
    }
});

socket.on('players_updated', (players) => {
    const list = document.getElementById('list-players');
    list.innerHTML = '';
    players.forEach(player => {
        const item = document.createElement('li');
        item.className = 'flex justify-between items-center';
        const isMe = player.id === myPlayer?.id;
        item.innerHTML = `<span>${player.pseudo} ${isMe ? '(toi)' : ''}</span>`;

        if (myGroup && !isMe && player.groupId !== myGroup.id) {
            const button = document.createElement('button');
            button.className = 'border border-black px-2 py-0.5 text-xs hover:bg-black hover:text-white';
            button.textContent = 'Inviter';
            button.onclick = () => {
                socket.emit('send_invite', player.id);
                button.disabled = true;
                button.textContent = 'Invité';
            };
            item.appendChild(button);
        }
        list.appendChild(item);
    });
});

socket.on('group_updated', (group) => {
    myGroup = group;
    const noGroup = document.getElementById('no-group-view');
    const inGroup = document.getElementById('in-group-view');
    if (!group) {
        noGroup.classList.remove('hidden');
        inGroup.classList.add('hidden');
        return;
    }
    noGroup.classList.add('hidden');
    inGroup.classList.remove('hidden');

    document.getElementById('list-group-members').innerHTML = group.members
        .map(member => `<li>${member.pseudo} ${member.id === group.hostId ? '[HÔTE]' : ''}</li>`).join('');

    updateHostGameControls(group);
});

function updateHostGameControls(group) {
    const controls = document.getElementById('host-game-controls');
    const canStart = Boolean(group && group.hostId === myPlayer?.id && group.members.length >= 2);
    controls.classList.toggle('hidden', !canStart);
    controls.classList.toggle('flex', canStart);
}

socket.on('receive_invite', ({ groupId, fromPseudo }) => {
    pendingInviteGroupId = groupId;
    document.getElementById('invite-text').textContent = `${fromPseudo} t'invite dans son groupe.`;
    document.getElementById('modal-invite').showModal();
});

socket.on('game_started', (state) => {
    closeThink();
    document.getElementById('game-over-panel').classList.add('hidden');
    screenLobby.classList.add('hidden');
    screenGame.classList.remove('hidden');
    renderGame(state);
});

socket.on('game_returned_to_lobby', () => {
    closeThink();
    gameState = null;
    document.getElementById('game-over-panel').classList.add('hidden');
    screenGame.classList.add('hidden');
    screenLobby.classList.remove('hidden');
});

socket.on('game_updated', (state) => {
    document.getElementById('game-error').classList.add('hidden');
    renderGame(state);
});

socket.on('game_error', (message) => {
    const error = document.getElementById('game-error');
    error.textContent = `ERREUR : ${message}`;
    error.classList.remove('hidden');
});

socket.on('think_updated', (state) => {
    thinkState = state;
    isThinking = true;
    document.getElementById('think-error').classList.add('hidden');
    if (!thinkModal.open) thinkModal.showModal();
    renderGame(state, { sandbox: true });
});

socket.on('think_error', (message) => {
    const error = document.getElementById('think-error');
    error.textContent = message;
    error.classList.remove('hidden');
});

function getGridCellElement(gridEl, width, x, y) {
    return gridEl.children[y * width + x] ?? null;
}

function clearHoverPreview(gridEl, infoEl, defaultMessage) {
    gridEl.querySelectorAll('[data-hover-preview]').forEach(element => element.remove());
    gridEl.querySelectorAll('[data-player-badge]').forEach(element => {
        element.classList.remove('ring-4', 'ring-red-600', 'ring-offset-1');
    });
    gridEl.querySelectorAll('[data-default-reach]').forEach(element => element.classList.remove('hidden'));
    infoEl.textContent = defaultMessage;
}

function hideDefaultReachOverlays(gridEl) {
    gridEl.querySelectorAll('[data-default-reach]').forEach(element => element.classList.add('hidden'));
}

function addHoverMap(gridEl, width, map, className, previewName) {
    for (let y = 0; y < map.length; y++) {
        for (let x = 0; x < (map[y]?.length ?? 0); x++) {
            if (!map[y][x]) continue;
            const cell = getGridCellElement(gridEl, width, x, y);
            if (!cell) continue;
            const overlay = document.createElement('div');
            overlay.className = `absolute inset-0 pointer-events-none z-20 ${className}`;
            overlay.dataset.hoverPreview = previewName;
            cell.appendChild(overlay);
        }
    }
}

function showPlayerHoverPreview(gridEl, infoEl, state, player, defaultMessage) {
    clearHoverPreview(gridEl, infoEl, defaultMessage);
    hideDefaultReachOverlays(gridEl);
    const reachMap = computeReachableCells({
        grid: state.grid,
        players: state.players,
        originX: player.x,
        originY: player.y,
        ignorePlayerId: player.id
    });
    const shootMap = computeShootableCells({
        grid: state.grid,
        players: state.players,
        originX: player.x,
        originY: player.y
    });

    addHoverMap(gridEl, state.width, reachMap, 'border-2 border-sky-600 bg-sky-300/25', 'click');
    addHoverMap(gridEl, state.width, shootMap, 'border-2 border-amber-500 bg-amber-200/30', 'arrow');

    const countCells = map => map.reduce((total, row) => total + row.filter(Boolean).length, 0);
    infoEl.textContent = `${player.pseudo} — clic : ${countCells(reachMap)} case(s) en portée · flèche : ${countCells(shootMap)} case(s) en ligne de tir.`;
}

function showTntHoverPreview(gridEl, infoEl, state, x, y, defaultMessage) {
    clearHoverPreview(gridEl, infoEl, defaultMessage);
    hideDefaultReachOverlays(gridEl);
    const effect = computeTntBlastEffect({
        grid: state.grid,
        players: state.players,
        originX: x,
        originY: y,
        radius: Math.SQRT2
    });
    if (!effect.detonationCenters.length) return;

    for (const cellPosition of effect.blastCells) {
        const cell = getGridCellElement(gridEl, state.width, cellPosition.x, cellPosition.y);
        if (!cell) continue;
        const overlay = document.createElement('div');
        overlay.className = 'absolute inset-0 pointer-events-none z-20 border border-red-500 bg-red-500/20';
        overlay.dataset.hoverPreview = 'blast';
        cell.appendChild(overlay);
    }

    for (const cellPosition of effect.destroyedCells) {
        const cell = getGridCellElement(gridEl, state.width, cellPosition.x, cellPosition.y);
        if (!cell) continue;
        const overlay = document.createElement('div');
        overlay.className = 'absolute inset-0 pointer-events-none z-20 border-4 border-red-700 bg-red-600/30';
        overlay.dataset.hoverPreview = 'blast-hit';
        cell.appendChild(overlay);
    }

    for (const playerId of effect.affectedPlayerIds) {
        const player = state.players.find(candidate => candidate.id === playerId);
        if (!player) continue;
        const cell = getGridCellElement(gridEl, state.width, player.x, player.y);
        const badge = cell?.querySelector('[data-player-badge]');
        badge?.classList.add('ring-4', 'ring-red-600', 'ring-offset-1');
    }

    const counts = effect.destroyedCells.reduce((result, cell) => {
        result[cell.type] = (result[cell.type] ?? 0) + 1;
        return result;
    }, {});
    const destroyedSummary = [
        counts.tnt ? `${counts.tnt} TNT` : null,
        counts.door ? `${counts.door} porte(s)` : null,
        counts.cushion ? `${counts.cushion} coussin(s)` : null
    ].filter(Boolean).join(', ') || 'aucun objet destructible';
    const affectedNames = state.players
        .filter(player => effect.affectedPlayerIds.includes(player.id))
        .map(player => player.pseudo);
    const playersSummary = affectedNames.length ? ` · joueurs touchés (-2 PV) : ${affectedNames.join(', ')}` : ' · aucun joueur touché';
    infoEl.textContent = `Explosion en chaîne : ${effect.detonationCenters.length} TNT · ${destroyedSummary}${playersSummary}.`;
}

function computeCellSizePx(width, height, sandbox = false) {
    const maxBoardWidth = sandbox ? Math.min(window.innerWidth * 0.62, 680) : Math.min(window.innerWidth - 580, 740);
    const maxBoardHeight = window.innerHeight - (sandbox ? 340 : 250);
    const available = Math.max(320, Math.min(maxBoardWidth > 260 ? maxBoardWidth : window.innerWidth - 48, maxBoardHeight));
    const rawSize = Math.floor(available / Math.max(width, height));
    return Math.max(18, Math.min(40, rawSize));
}

// --- RENDU DE L'ARÈNE ---
function renderGame(state, { sandbox = false } = {}) {
    if (!sandbox) gameState = state;

    const me = state.players.find(player => player.id === myPlayer?.id);
    const activePlayer = state.players.find(player => player.id === state.currentTurnPlayerId);
    const isMyTurn = state.currentTurnPlayerId === myPlayer?.id;
    const canInteract = sandbox ? Boolean(activePlayer) : isMyTurn;

    const turnIndicator = document.getElementById(sandbox ? 'think-turn-indicator' : 'turn-indicator');
    const actionsIndicator = document.getElementById(sandbox ? 'think-actions-indicator' : 'actions-indicator');
    if (state.winner) {
        turnIndicator.textContent = `PARTIE TERMINÉE - VAINQUEUR : ${state.winner.pseudo}`;
    } else {
        const prefix = sandbox ? '[THINK] ' : '';
        turnIndicator.textContent = `${prefix}${isMyTurn && !sandbox ? '>>> C\'EST TON TOUR <<<' : `TOUR DE : ${activePlayer?.pseudo ?? '—'}`}`;
    }
    actionsIndicator.textContent = `Actions : ${activePlayer?.actionsLeft ?? 0}/${state.actionsPerTurn ?? 3}`;

    if (!sandbox) {
        const gameOverPanel = document.getElementById('game-over-panel');
        gameOverPanel.classList.toggle('hidden', !state.winner);
        if (state.winner) {
            document.getElementById('game-over-result').textContent = state.winner.id
                ? `Victoire de ${state.winner.pseudo} !`
                : 'Égalité !';
            const canRematch = Boolean(myGroup && myGroup.hostId === myPlayer?.id);
            document.getElementById('btn-rematch').classList.toggle('hidden', !canRematch);
            document.getElementById('game-over-hint').textContent = canRematch
                ? 'Tu es hôte : tu peux relancer une partie sur la même carte. Le groupe sera conservé. Le retour au menu principal concerne tout le groupe.'
                : 'Le retour au menu principal termine la partie pour tout le groupe, qui reste constitué.';
        }
    }

    const enemySelect = sandbox ? document.getElementById('think-enemy-select') : null;
    let enemyPlayer = null;
    if (sandbox && enemySelect) {
        const currentSelection = selectedThinkEnemyId || enemySelect.value;
        const enemies = state.players.filter(player => player.hp > 0 && player.id !== activePlayer?.id);
        enemySelect.innerHTML = enemies.length
            ? enemies.map(player => `<option value="${player.id}">${player.pseudo}</option>`).join('')
            : '<option value="">Aucun adversaire vivant</option>';
        selectedThinkEnemyId = enemies.some(player => player.id === currentSelection)
            ? currentSelection
            : (enemies[0]?.id ?? null);
        enemySelect.value = selectedThinkEnemyId ?? '';
        enemyPlayer = enemies.find(player => player.id === selectedThinkEnemyId) ?? null;
    }

    const showActiveReach = sandbox || (isMyTurn && selectedAction !== 'SHOOT');
    const activeReachMap = showActiveReach && activePlayer
        ? computeReachableCells({
            grid: state.grid,
            players: state.players,
            originX: activePlayer.x,
            originY: activePlayer.y,
            ignorePlayerId: activePlayer.id
        })
        : null;
    const enemyReachMap = sandbox && enemyPlayer
        ? computeReachableCells({
            grid: state.grid,
            players: state.players,
            originX: enemyPlayer.x,
            originY: enemyPlayer.y,
            ignorePlayerId: enemyPlayer.id
        })
        : null;

    const gridEl = document.getElementById(sandbox ? 'think-arena-grid' : 'arena-grid');
    const hoverInfoEl = document.getElementById(sandbox ? 'think-arena-hover-info' : 'arena-hover-info');
    const hoverDefaultMessage = 'Survole une TNT pour prévisualiser son explosion, ou un joueur pour afficher ses portées.';
    hoverInfoEl.textContent = hoverDefaultMessage;
    const cellPx = computeCellSizePx(state.width, state.height, sandbox);
    gridEl.style.gridTemplateColumns = `repeat(${state.width}, ${cellPx}px)`;
    gridEl.innerHTML = '';

    const midX = Math.floor(state.width / 2);
    const midY = Math.floor(state.height / 2);

    for (let y = 0; y < state.height; y++) {
        for (let x = 0; x < state.width; x++) {
            const cellData = state.grid[y][x];
            const playerHere = state.players.find(player => player.hp > 0 && player.x === x && player.y === y);
            const isCenterZone = Math.abs(x - midX) <= 1 && Math.abs(y - midY) <= 1;

            const cell = document.createElement('div');
            cell.className = 'border-r border-b border-black flex items-center justify-center text-xs cursor-pointer relative overflow-hidden';
            cell.style.width = `${cellPx}px`;
            cell.style.height = `${cellPx}px`;
            cell.dataset.gridX = String(x);
            cell.dataset.gridY = String(y);
            if (isCenterZone) cell.classList.add('bg-amber-50');

            if (cellData.type === 'wall') {
                cell.innerHTML = '<img src="/assets/wall.png" alt="mur" class="w-full h-full object-cover" />';
            } else if (cellData.type === 'cushion') {
                const owner = state.players.find(player => player.id === cellData.ownerId);
                const tintColor = owner ? owner.color : '#a3a3a3';
                cell.innerHTML = `
                    <img src="/assets/cushion.png" alt="coussin" class="w-full h-full object-cover" />
                    <div class="absolute inset-0 mix-blend-multiply opacity-75 pointer-events-none" style="background-color: ${tintColor};"></div>
                `;
            } else if (cellData.type === 'door') {
                const baseAngle = { N: 0, E: 90, S: 180, W: 270 }[cellData.facing] || 0;
                const totalAngle = baseAngle + (cellData.isOpen ? 90 : 0);
                const hingePos = {
                    N: 'top: 2px; right: 2px;',
                    E: 'bottom: 2px; right: 2px;',
                    S: 'bottom: 2px; left: 2px;',
                    W: 'top: 2px; left: 2px;'
                }[cellData.facing];
                cell.innerHTML = `
                    <img src="/assets/door.png" alt="porte" class="w-full h-full object-contain transition-transform duration-150" style="transform: rotate(${totalAngle}deg);" />
                    <span class="absolute w-1.5 h-1.5 bg-black rounded-full z-10" style="${hingePos}"></span>
                `;
            } else if (cellData.type === 'tnt') {
                cell.innerHTML = '<div class="w-full h-full flex items-center justify-center bg-orange-200 style="font-size: ${Math.max(12, Math.floor(cellPx * 0.55))}px;" border border-orange-600" title="Survole pour prévisualiser le souffle et les réactions en chaîne">💣</div>';
                cell.addEventListener('pointerenter', () => showTntHoverPreview(gridEl, hoverInfoEl, state, x, y, hoverDefaultMessage));
                cell.addEventListener('pointerleave', () => clearHoverPreview(gridEl, hoverInfoEl, hoverDefaultMessage));
            }

            if (activeReachMap?.[y]?.[x]) {
                const ring = document.createElement('div');
                ring.className = 'absolute inset-0 border-2 border-blue-500 bg-blue-200/10 pointer-events-none z-20';
                ring.dataset.defaultReach = 'true';
                cell.appendChild(ring);
            }
            if (enemyReachMap?.[y]?.[x]) {
                const ring = document.createElement('div');
                ring.className = 'absolute inset-1 border border-dashed border-red-600 bg-red-200/20 pointer-events-none z-20';
                ring.dataset.defaultReach = 'true';
                cell.appendChild(ring);
            }

            if (playerHere) {
                const badge = document.createElement('div');
                badge.className = 'absolute inset-1 border border-black flex items-center justify-center font-bold style.fontSize = Math.max(8, Math.floor(cellPx * 0.28))px text-white shadow-sm z-30';
                badge.dataset.playerBadge = 'true';
                badge.style.backgroundColor = playerHere.color;
                badge.textContent = playerHere.pseudo.slice(0, 3).toUpperCase();
                badge.title = `Survole pour voir les portées de ${playerHere.pseudo}`;
                badge.addEventListener('pointerenter', () => showPlayerHoverPreview(gridEl, hoverInfoEl, state, playerHere, hoverDefaultMessage));
                badge.addEventListener('pointerleave', () => clearHoverPreview(gridEl, hoverInfoEl, hoverDefaultMessage));
                cell.appendChild(badge);
            }

            cell.onclick = () => {
                if (!canInteract || state.winner) return;
                socket.emit(sandbox ? 'think_action' : 'game_action', { type: selectedAction, x, y });
            };
            gridEl.appendChild(cell);
        }
    }

    const statsEl = document.getElementById(sandbox ? 'think-players-stats' : 'game-players-stats');
    statsEl.innerHTML = state.players.map(player => `
        <div class="border border-gray-400 p-2 ${player.hp <= 0 ? 'opacity-40 line-through' : ''}">
            <div class="font-bold flex justify-between items-center">
                <span class="flex items-center gap-1.5">
                    <span class="inline-block w-3 h-3 border border-black" style="background-color: ${player.color};"></span>
                    ${player.pseudo}
                </span>
                <span>PV: ${player.hp}/3</span>
            </div>
            <div>Coussins: ${player.inventory.cushions} | Portes: ${player.inventory.doors} | Flèches: ${player.inventory.arrows} | TNT: ${player.inventory.tnt ?? 0}</div>
        </div>
    `).join('');

    const logsEl = document.getElementById(sandbox ? 'think-logs' : 'game-logs');
    logsEl.innerHTML = state.logs.map(log => `<div>${log}</div>`).join('');
    logsEl.scrollTop = logsEl.scrollHeight;
}

window.addEventListener('resize', () => {
    if (gameState && !screenGame.classList.contains('hidden')) renderGame(gameState);
    if (isThinking && thinkState) renderGame(thinkState, { sandbox: true });
});
