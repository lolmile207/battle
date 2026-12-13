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
let selectedAction = 'MOVE';

// --- DOM ---
const screenLogin = document.getElementById('screen-login');
const screenLobby = document.getElementById('screen-lobby');
const screenGame = document.getElementById('screen-game');
const inputPseudo = document.getElementById('input-pseudo');
const loginError = document.getElementById('login-error');

// --- LOBBY EVENTS ---
document.getElementById('btn-login').onclick = () => socket.emit('login', inputPseudo.value);
inputPseudo.onkeypress = (e) => { if (e.key === 'Enter') socket.emit('login', inputPseudo.value); };
document.getElementById('btn-create-group').onclick = () => socket.emit('create_group');
document.getElementById('btn-leave-group').onclick = () => socket.emit('leave_group');
document.getElementById('btn-start-game').onclick = () => socket.emit('start_game');
document.getElementById('btn-accept-invite').onclick = () => {
    if (pendingInviteGroupId) {
        socket.emit('accept_invite', pendingInviteGroupId);
        document.getElementById('modal-invite').close();
    }
};
document.getElementById('btn-logout').onclick = () => {
    socket.emit('logout');
    sessionStorage.removeItem('arene_session_id');
    location.reload();
};

// --- SELECTION D'ACTIONS EN JEU ---
document.querySelectorAll('.action-btn').forEach(btn => {
    btn.onclick = () => {
        selectedAction = btn.dataset.action;
        updateActionButtonsUI();
        if (gameState) renderGame(gameState);
    };
});

document.querySelectorAll('.craft-btn').forEach(btn => {
    btn.onclick = () => {
        socket.emit('game_action', { type: btn.dataset.craft });
    };
});

document.getElementById('btn-export-logs').onclick = () => {
    if (!gameState) return;
    const blob = new Blob([gameState.logs.join('\n')], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `partie_${Date.now()}.txt`;
    a.click();
};

function updateActionButtonsUI() {
    document.querySelectorAll('.action-btn').forEach(btn => {
        if (btn.dataset.action === selectedAction) {
            btn.classList.add('bg-black', 'text-white');
            btn.classList.remove('hover:bg-gray-200');
        } else {
            btn.classList.remove('bg-black', 'text-white');
            btn.classList.add('hover:bg-gray-200');
        }
    });
}
updateActionButtonsUI();

// --- SOCKET LISTENERS ---
socket.on('login_error', (msg) => {
    loginError.textContent = msg;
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
                .map(m => `<li>${m.pseudo} ${m.id === group.hostId ? '[HÔTE]' : ''}</li>`).join('');
            if (group.hostId === myPlayer.id && group.members.length >= 2) {
                document.getElementById('btn-start-game').classList.remove('hidden');
            }
        }
    }
});

socket.on('players_updated', (players) => {
    const list = document.getElementById('list-players');
    list.innerHTML = '';
    players.forEach(p => {
        const li = document.createElement('li');
        li.className = 'flex justify-between items-center';
        const isMe = p.id === myPlayer?.id;
        li.innerHTML = `<span>${p.pseudo} ${isMe ? '(toi)' : ''}</span>`;

        if (myGroup && !isMe && p.groupId !== myGroup.id) {
            const btn = document.createElement('button');
            btn.className = 'border border-black px-2 py-0.5 text-xs hover:bg-black hover:text-white';
            btn.textContent = 'Inviter';
            btn.onclick = () => {
                socket.emit('send_invite', p.id);
                btn.disabled = true;
                btn.textContent = 'Invité';
            };
            li.appendChild(btn);
        }
        list.appendChild(li);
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

    const membersList = document.getElementById('list-group-members');
    membersList.innerHTML = group.members.map(m => `<li>${m.pseudo} ${m.id === group.hostId ? '[HÔTE]' : ''}</li>`).join('');

    const btnStart = document.getElementById('btn-start-game');
    if (group.hostId === myPlayer?.id && group.members.length >= 2) {
        btnStart.classList.remove('hidden');
    } else {
        btnStart.classList.add('hidden');
    }
});

socket.on('receive_invite', ({ groupId, fromPseudo }) => {
    pendingInviteGroupId = groupId;
    document.getElementById('invite-text').textContent = `${fromPseudo} t'invite dans son groupe.`;
    document.getElementById('modal-invite').showModal();
});

socket.on('game_started', (state) => {
    screenLobby.classList.add('hidden');
    screenGame.classList.remove('hidden');
    renderGame(state);
});

socket.on('game_updated', (state) => {
    document.getElementById('game-error').classList.add('hidden');
    renderGame(state);
});

socket.on('game_error', (msg) => {
    const err = document.getElementById('game-error');
    err.textContent = `ERREUR : ${msg}`;
    err.classList.remove('hidden');
});

// --- RENDU DE L'ARÈNE ---
function isWithinReach(px, py, tx, ty, reach = 3) {
    const cx = px + 0.5;
    const cy = py + 0.5;
    const closestX = Math.max(tx, Math.min(cx, tx + 1));
    const closestY = Math.max(ty, Math.min(cy, ty + 1));
    return Math.hypot(cx - closestX, cy - closestY) <= reach;
}

function renderGame(state) {
    gameState = state;
    const me = state.players.find(p => p.id === myPlayer.id);
    const isMyTurn = state.currentTurnPlayerId === myPlayer.id;
    const activePlayer = state.players.find(p => p.id === state.currentTurnPlayerId);

    // En-tête de tour
    const turnInd = document.getElementById('turn-indicator');
    if (state.winner) {
        turnInd.textContent = `PARTIE TERMINÉE - VAINQUEUR : ${state.winner.pseudo}`;
    } else {
        turnInd.textContent = isMyTurn ? '>>> C\'EST TON TOUR <<<' : `TOUR DE : ${activePlayer?.pseudo}`;
    }
    document.getElementById('actions-indicator').textContent = `Actions : ${activePlayer?.actionsLeft || 0}/3`;

    // Grille
    const gridEl = document.getElementById('arena-grid');
    gridEl.style.gridTemplateColumns = `repeat(${state.width}, 2.5rem)`;
    gridEl.innerHTML = '';

    const midX = Math.floor(state.width / 2);
    const midY = Math.floor(state.height / 2);

    for (let y = 0; y < state.height; y++) {
        for (let x = 0; x < state.width; x++) {
            const cellData = state.grid[y][x];
            const playerHere = state.players.find(p => p.hp > 0 && p.x === x && p.y === y);
            const isCenterZone = Math.abs(x - midX) <= 1 && Math.abs(y - midY) <= 1;

            const div = document.createElement('div');
            div.className = 'w-10 h-10 border-r border-b border-black flex items-center justify-center text-xs cursor-pointer relative overflow-hidden';

            // Délimitation discrète de la zone centrale 3x3
            if (isCenterZone) {
                div.classList.add('bg-amber-50');
            }

            // 1. MURS
            if (cellData.type === 'wall') {
                div.innerHTML = `<img src="/assets/wall.png" alt="mur" class="w-full h-full object-cover" />`;
            } 
            // 2. COUSSINS (Texture N&B + Filtre couleur façon Minecraft)
            else if (cellData.type === 'cushion') {
                const owner = state.players.find(p => p.id === cellData.ownerId);
                const tintColor = owner ? owner.color : '#a3a3a3'; // Gris si coussin neutre de départ

                div.innerHTML = `
                    <img src="/assets/cushion.png" alt="coussin" class="w-full h-full object-cover" />
                    <div class="absolute inset-0 mix-blend-multiply opacity-75 pointer-events-none" style="background-color: ${tintColor};"></div>
                `;
            } 
            // 3. PORTES (Texture unique pivotant autour de son gond en sens horaire)
            else if (cellData.type === 'door') {
                // Angle de base quand la porte est fermée (en supposant door.png dessinée collée en haut / Nord)
                const baseAngle = { N: 0, E: 90, S: 180, W: 270 }[cellData.facing] || 0;
                // Ouverture = +90° en sens horaire autour du gond
                const totalAngle = baseAngle + (cellData.isOpen ? 90 : 0);

                // Point de pivot (gond) dans la case selon l'orientation
                const hingePos = {
                    N: 'top: 2px; right: 2px;',    // Gond Nord-Est
                    E: 'bottom: 2px; right: 2px;', // Gond Sud-Est
                    S: 'bottom: 2px; left: 2px;',  // Gond Sud-Ouest
                    W: 'top: 2px; left: 2px;'      // Gond Nord-Ouest
                }[cellData.facing];

                div.innerHTML = `
                    <img src="/assets/door.png" alt="porte" 
                         class="w-full h-full object-contain transition-transform duration-150" 
                         style="transform: rotate(${totalAngle}deg);" />
                    <span class="absolute w-1.5 h-1.5 bg-black rounded-full z-10" style="${hingePos}"></span>
                `;
            }

            // 4. JOUEURS (Affiché par-dessus le coussin)
            if (playerHere) {
                const badge = document.createElement('div');
                badge.className = 'absolute inset-1 border border-black flex items-center justify-center font-bold text-[10px] text-white shadow-sm z-10';
                badge.style.backgroundColor = playerHere.color;
                badge.textContent = playerHere.pseudo.slice(0, 3).toUpperCase();
                div.appendChild(badge);
            }

            // 5. PRÉVISUALISATION PORTÉE CIRCULAIRE (Reach 3)
            if (isMyTurn && me && selectedAction !== 'SHOOT' && cellData.type !== 'wall') {
                if (isWithinReach(me.x, me.y, x, y, 3)) {
                    const ring = document.createElement('div');
                    ring.className = 'absolute inset-0 border-2 border-blue-500 pointer-events-none z-20';
                    div.appendChild(ring);
                }
            }

            div.onclick = () => {
                if (!isMyTurn || state.winner) return;
                socket.emit('game_action', { type: selectedAction, x, y });
            };

            gridEl.appendChild(div);
        }
    }

    // Stats & Inventaires
    const statsEl = document.getElementById('game-players-stats');
    statsEl.innerHTML = state.players.map(p => `
        <div class="border border-gray-400 p-2 ${p.hp <= 0 ? 'opacity-40 line-through' : ''}">
            <div class="font-bold flex justify-between items-center">
                <span class="flex items-center gap-1.5">
                    <span class="inline-block w-3 h-3 border border-black" style="background-color: ${p.color};"></span>
                    ${p.pseudo}
                </span>
                <span>PV: ${p.hp}/3</span>
            </div>
            <div>Coussins: ${p.inventory.cushions} | Portes: ${p.inventory.doors} | Flèches: ${p.inventory.arrows}</div>
        </div>
    `).join('');

    // Logs
    const logsEl = document.getElementById('game-logs');
    logsEl.innerHTML = state.logs.map(l => `<div>${l}</div>`).join('');
    logsEl.scrollTop = logsEl.scrollHeight;
}