import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { LobbyManager } from './LobbyManager.js';
const lobby = new LobbyManager();

import { Game } from './Game.js';
const games = new Map(); // groupId -> instance de Game

const app = express();
app.use(express.static('public'));

const httpServer = createServer(app);
const io = new Server(httpServer);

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
        const group = lobby.joinGroup(sessionId, groupId);
        if (!group) return;

        socket.join(group.id);
        io.to(group.id).emit('group_updated', lobby.getGroupData(group.id));
        io.emit('players_updated', lobby.getAllPlayers());
    });

    // 5. Quitter le groupe
    socket.on('leave_group', () => {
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
    socket.on('start_game', () => {
        const player = lobby.players.get(sessionId);
        if (!player || !player.groupId) return;

        const group = lobby.groups.get(player.groupId);
        if (!group || group.hostId !== sessionId) return;

        const groupData = lobby.getGroupData(group.id);
        const game = new Game(group.id, groupData.members, 'classique');
        games.set(group.id, game);

        io.to(group.id).emit('game_started', game.getState());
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

    // 8. Fermeture / Refresh d'onglet
    socket.on('disconnect', () => {
        lobby.setOffline(sessionId, socket.id);
        io.emit('players_updated', lobby.getAllPlayers());
    });
});


const PORT = process.env.PORT || 3000;

httpServer.listen(PORT, () => {
    console.log("server démarré sur http://localhost:${PORT}");
});