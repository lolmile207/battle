import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { LobbyManager } from './LobbyManager.js';
const lobby = new LobbyManager();

import { Game } from './Game.js';
import { ARENA_TEMPLATES } from './arenas.js';
const games = new Map(); // groupId -> instance de Game
const thinkSessions = new Map(); // sessionId -> bac à sable privé du joueur

const app = express();
app.use(express.static('public'));
app.get('/health', (_req, res) => res.sendStatus(200));

const httpServer = createServer(app);
const io = new Server(httpServer, {
    cors: { origin: process.env.CORS_ORIGIN || '*' }
});

io.on('connection', (socket) => {
    const sessionId = socket.handshake.auth?.sessionId;
    if (!sessionId) return socket.disconnect();

    // Tentative de reprise automatique de session (ex: après F5)
    const existingPlayer = lobby.reconnect(sessionId, socket.id);
    if (existingPlayer) {
        if (existingPlayer.groupId) {
            socket.join(existingPlayer.groupId);
        }
        const activeGame = existingPlayer.groupId ? games.get(existingPlayer.groupId) : null;
        socket.emit('session_restored', {
            player: existingPlayer,
            group: existingPlayer.groupId ? lobby.getGroupData(existingPlayer.groupId) : null,
            gameState: activeGame ? activeGame.getState() : null
        });
        io.emit('players_updated', lobby.getAllPlayers());
    }

    // 1. Connexion initiale avec pseudo
    socket.on('login', (pseudo) => {
        const result = lobby.addPlayer(sessionId, socket.id, pseudo);
        if (result.error) {
            return socket.emit('login_error', result.error);
        }

        socket.emit('login_success', result.player);
        io.emit('players_updated', lobby.getAllPlayers());
    });

    // 1b. Déconnexion volontaire (Log off)
    socket.on('logout', () => {
        thinkSessions.delete(sessionId);
        const player = lobby.players.get(sessionId);
        const oldGroupId = player?.groupId;
        const res = lobby.logoutPlayer(sessionId);

        if (oldGroupId) socket.leave(oldGroupId);
        if (res?.updatedGroup) {
            io.to(res.updatedGroup.id).emit('group_updated', res.updatedGroup);
        }
        io.emit('players_updated', lobby.getAllPlayers());
    });

    // 2. Créer un groupe
    socket.on('create_group', () => {
        thinkSessions.delete(sessionId);
        const group = lobby.createGroup(sessionId);
        if (!group) return;

        socket.join(group.id);
        socket.emit('group_updated', lobby.getGroupData(group.id));
        io.emit('players_updated', lobby.getAllPlayers());
    });

    // 3. Envoyer une invitation à un joueur (via son sessionId)
    socket.on('send_invite', (targetSessionId) => {
        const sender = lobby.players.get(sessionId);
        const target = lobby.players.get(targetSessionId);
        if (!sender || !sender.groupId || !target) return;

        io.to(target.socketId).emit('receive_invite', {
            groupId: sender.groupId,
            fromPseudo: sender.pseudo
        });
    });

    // 4. Accepter une invitation
    socket.on('accept_invite', (groupId) => {
        thinkSessions.delete(sessionId);
        const group = lobby.joinGroup(sessionId, groupId);
        if (!group) return;

        socket.join(group.id);
        io.to(group.id).emit('group_updated', lobby.getGroupData(group.id));
        io.emit('players_updated', lobby.getAllPlayers());
    });

    // 5. Quitter le groupe
    socket.on('leave_group', () => {
        thinkSessions.delete(sessionId);
        const player = lobby.players.get(sessionId);
        const oldGroupId = player?.groupId;
        const res = lobby.leaveGroup(sessionId);

        if (oldGroupId) socket.leave(oldGroupId);
        socket.emit('group_updated', null);

        if (res?.updatedGroup) {
            io.to(res.updatedGroup.id).emit('group_updated', res.updatedGroup);
        }
        io.emit('players_updated', lobby.getAllPlayers());
    });

    // 6. Lancer la partie
    socket.on('start_game', (requestedMapName = 'classique') => {
        const player = lobby.players.get(sessionId);
        if (!player || !player.groupId) return;

        const group = lobby.groups.get(player.groupId);
        if (!group || group.hostId !== sessionId) return;

        const previousGame = games.get(group.id);
        if (previousGame && !previousGame.winner) {
            return socket.emit('game_error', 'Une partie est déjà en cours.');
        }

        const groupData = lobby.getGroupData(group.id);
        const mapName = Object.hasOwn(ARENA_TEMPLATES, requestedMapName) ? requestedMapName : 'classique';
        const game = new Game(group.id, groupData.members, mapName);
        games.set(group.id, game);

        io.to(group.id).emit('game_started', game.getState());
    });

    // Retour collectif au lobby après une partie terminée. Le groupe est conservé.
    socket.on('return_to_lobby', () => {
        const player = lobby.players.get(sessionId);
        if (!player?.groupId) return;
        const game = games.get(player.groupId);
        if (!game?.winner) return socket.emit('game_error', 'La partie doit être terminée pour revenir au lobby.');

        games.delete(player.groupId);
        for (const memberId of lobby.groups.get(player.groupId)?.members ?? []) {
            const member = lobby.players.get(memberId);
            if (member?.socketId) io.to(member.socketId).emit('game_returned_to_lobby');
        }
    });

    // 7. Action en jeu
    socket.on('game_action', (action) => {
        const player = lobby.players.get(sessionId);
        if (!player || !player.groupId) return;

        const game = games.get(player.groupId);
        if (!game) return;

        const result = game.handleAction(sessionId, action);
        if (result.error) {
            return socket.emit('game_error', result.error);
        }

        io.to(player.groupId).emit('game_updated', game.getState());
    });

    // 8. Think : une copie serveur privée, sans mutation de la vraie partie.
    socket.on('think_start', () => {
        const player = lobby.players.get(sessionId);
        const game = player?.groupId ? games.get(player.groupId) : null;
        if (!player || !game) return socket.emit('think_error', 'Aucune partie active à analyser.');

        const initialGame = game.clone();
        thinkSessions.set(sessionId, {
            groupId: player.groupId,
            initialGame,
            game: initialGame.clone(),
            history: [],
            redoHistory: []
        });
        socket.emit('think_updated', initialGame.getState());
    });

    socket.on('think_action', (action) => {
        const player = lobby.players.get(sessionId);
        const sandbox = thinkSessions.get(sessionId);
        if (!player || !sandbox || player.groupId !== sandbox.groupId) {
            return socket.emit('think_error', 'Bac à sable indisponible. Rouvre le mode Think.');
        }
        if (!action || typeof action !== 'object') {
            return socket.emit('think_error', 'Action invalide.');
        }

        const activePlayer = sandbox.game.getCurrentPlayer();
        if (!activePlayer) return socket.emit('think_error', 'Aucun joueur actif dans cette variante.');

        const beforeAction = sandbox.game.clone();
        const result = sandbox.game.handleAction(activePlayer.id, action);
        if (result.error) return socket.emit('think_error', result.error);

        sandbox.history.push(beforeAction);
        sandbox.redoHistory = [];
        if (sandbox.history.length > 200) sandbox.history.shift();
        socket.emit('think_updated', sandbox.game.getState());
    });

    socket.on('think_undo', () => {
        const sandbox = thinkSessions.get(sessionId);
        if (!sandbox) return socket.emit('think_error', 'Aucun bac à sable ouvert.');
        const previousState = sandbox.history.pop();
        if (!previousState) return socket.emit('think_error', 'Aucun coup à annuler.');
        sandbox.redoHistory.push(sandbox.game.clone());
        sandbox.game = previousState;
        socket.emit('think_updated', sandbox.game.getState());
    });

    socket.on('think_redo', () => {
        const sandbox = thinkSessions.get(sessionId);
        if (!sandbox) return socket.emit('think_error', 'Aucun bac à sable ouvert.');
        const nextState = sandbox.redoHistory.pop();
        if (!nextState) return socket.emit('think_error', 'Aucun coup à rétablir.');
        sandbox.history.push(sandbox.game.clone());
        sandbox.game = nextState;
        socket.emit('think_updated', sandbox.game.getState());
    });

    socket.on('think_reset', () => {
        const sandbox = thinkSessions.get(sessionId);
        if (!sandbox) return socket.emit('think_error', 'Aucun bac à sable ouvert.');
        sandbox.game = sandbox.initialGame.clone();
        sandbox.history = [];
        sandbox.redoHistory = [];
        socket.emit('think_updated', sandbox.game.getState());
    });

    socket.on('think_close', () => {
        thinkSessions.delete(sessionId);
    });

    // 9. Fermeture / Refresh d'onglet
    socket.on('disconnect', () => {
        thinkSessions.delete(sessionId);
        lobby.setOffline(sessionId, socket.id);
        io.emit('players_updated', lobby.getAllPlayers());
    });
});


const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

httpServer.listen(PORT, HOST, () => {
    console.log(`server démarré sur http://${HOST}:${PORT}`);
});

httpServer.listen(PORT, () => {
    console.log(`server démarré sur http://localhost:${PORT}`);
});
