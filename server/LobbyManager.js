export class LobbyManager {
    constructor() {
        this.players = new Map(); // sessionId -> { id, socketId, pseudo, groupId, online }
        this.groups = new Map();  // groupId -> { id, hostId, members: [] }
    }

    // Reconnexion automatique via sessionId au chargement de la page
    reconnect(sessionId, socketId) {
        const player = this.players.get(sessionId);
        if (!player) return null;

        player.socketId = socketId;
        player.online = true;
        return player;
    }

    addPlayer(sessionId, socketId, pseudo) {
        const cleanPseudo = pseudo.trim();
        if (!cleanPseudo) return { error: 'Le pseudo ne peut pas être vide.' };

        for (const p of this.players.values()) {
            if (p.id !== sessionId && p.pseudo.toLowerCase() === cleanPseudo.toLowerCase()) {
                return { error: 'Ce pseudo est déjà utilisé.' };
            }
        }

        const player = {
            id: sessionId,
            socketId,
            pseudo: cleanPseudo,
            groupId: null,
            online: true
        };
        this.players.set(sessionId, player);
        return { player };
    }

    // Marque simplement hors-ligne lors d'un F5 au lieu de détruire le joueur/la partie
    setOffline(sessionId, socketId) {
        const player = this.players.get(sessionId);
        if (player && player.socketId === socketId) {
            player.online = false;
        }
    }

    // Déconnexion volontaire (bouton Log off)
    logoutPlayer(sessionId) {
        const res = this.leaveGroup(sessionId);
        this.players.delete(sessionId);
        return res;
    }

    createGroup(hostId) {
        const player = this.players.get(hostId);
        if (!player) return null;

        this.leaveGroup(hostId);

        const groupId = `group_${hostId}`;
        const group = {
            id: groupId,
            hostId: hostId,
            members: [hostId]
        };

        this.groups.set(groupId, group);
        player.groupId = groupId;
        return group;
    }

    joinGroup(playerId, groupId) {
        const player = this.players.get(playerId);
        const group = this.groups.get(groupId);
        if (!player || !group) return null;

        this.leaveGroup(playerId);

        group.members.push(playerId);
        player.groupId = groupId;
        return group;
    }

    leaveGroup(playerId) {
        const player = this.players.get(playerId);
        if (!player || !player.groupId) return null;

        const groupId = player.groupId;
        const group = this.groups.get(groupId);
        player.groupId = null;

        if (!group) return null;

        group.members = group.members.filter(id => id !== playerId);

        if (group.members.length === 0) {
            this.groups.delete(groupId);
            return { deletedGroupId: groupId };
        }

        if (group.hostId === playerId) {
            group.hostId = group.members[0];
        }

        return { updatedGroup: this.getGroupData(groupId) };
    }

    getAllPlayers() {
        return Array.from(this.players.values()).filter(p => p.online);
    }

    getGroupData(groupId) {
        const group = this.groups.get(groupId);
        if (!group) return null;

        return {
            id: group.id,
            hostId: group.hostId,
            members: group.members.map(id => this.players.get(id)).filter(Boolean)
        };
    }
}