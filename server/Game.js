import { ARENA_TEMPLATES } from './arenas.js';
import { computeReachableCells, computeTntBlastEffect, hasLineOfSight as computeLineOfSight, getDoorHitbox as getDoorCollisionBox } from '../public/js/collision.js';

const CONFIG = {
    initialHp: Number(process.env.INITIAL_HP) || 3,
    actionsPerTurn: Number(process.env.ACTIONS_PER_TURN) || 3,
    startCushions: Number(process.env.START_CUSHIONS) || 2,
    startDoors: Number(process.env.START_DOORS) || 1,
    startArrows: Number(process.env.START_ARROWS) || 2,
    startTnt: Number(process.env.START_TNT) || 1,
    centerWinCushions: Number(process.env.CENTER_WIN_CUSHIONS) || 4,
    tntDamage: Number(process.env.TNT_DAMAGE) || 2
};

const REACH_CHECKED_ACTIONS = new Set([
    'PLACE_CUSHION', 'MOVE', 'PLACE_DOOR', 'TOGGLE_DOOR',
    'BREAK_DOOR', 'BREAK_CUSHION', 'PLACE_TNT'
]);

export class Game {
    constructor(groupId, members, templateName = 'classique') {

        this.groupId = groupId;
        this.mapName = Object.hasOwn(ARENA_TEMPLATES, templateName) ? templateName : 'classique';
        this.logs = [];
        this.winner = null;

        const template = ARENA_TEMPLATES[this.mapName];
        this.height = template.length;
        this.width = template[0].length;
        this.grid = [];
        const spawns = [];

        const PLAYER_COLORS = ['#3b82f6', '#ef4444', '#10b981', '#eab308', '#a855f7', '#ec4899'];

        // 1. Génération de la grille depuis le template
        for (let y = 0; y < this.height; y++) {
            const row = [];
            for (let x = 0; x < this.width; x++) {
                const char = template[y][x];
                if (char === '#') {
                    row.push({ type: 'wall' });
                } else if (char === 'C') {
                    row.push({ type: 'cushion', ownerID: null});
                } else if (char === 'S') {
                    row.push({ type: 'cushion' });
                    spawns.push({ x, y });
                } else if (char === 'T') {
                    row.push({ type: 'tnt', ownerId: null });
                } else if (char === 'D') {
                    row.push({ type: 'door', facing: 'N', isOpen: false });
                } else {
                    row.push({ type: 'empty' });
                }
            }
            this.grid.push(row);
        }

        // 2. Initialisation des joueurs sur les points de spawn
        if (!spawns.length) {
            throw new Error(`La carte "${this.mapName}" doit contenir au moins un spawn (S).`);
        }
        this.players = members.map((m, index) => {
            const spawn = spawns[index % spawns.length];
            this.grid[spawn.y][spawn.x].ownerId = m.id;
            return {
                id: m.id,
                pseudo: m.pseudo,
                color: PLAYER_COLORS[index % PLAYER_COLORS.length],
                x: spawn.x,
                y: spawn.y,
                hp: CONFIG.initialHp,
                actionsLeft: CONFIG.actionsPerTurn,
                inventory: {
                    cushions: CONFIG.startCushions,
                    doors: CONFIG.startDoors,
                    arrows: CONFIG.startArrows,
                    tnt: CONFIG.startTnt
                }
            };
        });

        this.turnNumber = 1;
        this.currentTurnIndex = Math.floor(Math.random() * this.players.length);
        this.log(`Partie démarrée (1er joueur tiré au sort). Tour 1 : ${this.getCurrentPlayer().pseudo} (tir interdit au tour 1).`);
    }

    log(msg) {
        const time = new Date().toLocaleTimeString('fr-FR', { hour12: false });
        this.logs.push(`[${time}] ${msg}`);
    }

    getCurrentPlayer() {
        return this.players[this.currentTurnIndex];
    }

    getPlayerAt(x, y) {
        return this.players.find(p => p.hp > 0 && p.x === x && p.y === y);
    }

    getReachabilityMap(player, reach = 3) {
        return computeReachableCells({
            grid: this.grid,
            players: this.players,
            originX: player.x,
            originY: player.y,
            ignorePlayerId: player.id,
            reach
        });
    }

    isCellReachable(player, x, y, reach = 3) {
        if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
        const map = this.getReachabilityMap(player, reach);
        return Boolean(map[y]?.[x]);
    }

    getDoorHitbox(x, y, door) {
        return getDoorCollisionBox(x, y, door);
    }

    hasLineOfSight(px, py, tx, ty) {
        return computeLineOfSight({
            grid: this.grid,
            players: this.players,
            originX: px,
            originY: py,
            targetX: tx,
            targetY: ty
        });
    }

    handleAction(playerId, action) {
        if (this.winner) return { error: 'La partie est terminée.' };

        const player = this.getCurrentPlayer();
        if (player.id !== playerId) return { error: "Ce n'est pas ton tour." };
        if (player.actionsLeft <= 0) return { error: "Plus d'actions ce tour-ci." };

        const { type, x, y } = action;
        const targetCell = (x !== undefined && y !== undefined) ? this.grid[y]?.[x] : null;

        // Toute action ciblant une case passe par la même validation de portée
        // et de collision. Le tir reste hors de portée 3, mais conserve sa ligne de vue.
        if (REACH_CHECKED_ACTIONS.has(type) && !this.isCellReachable(player, x, y)) {
            return { error: 'Case hors de portée ou masquée par un obstacle.' };
        }

        switch (type) {
            case 'PLACE_CUSHION':
                if (player.inventory.cushions <= 0) return { error: 'Aucun coussin en stock.' };
                if (!targetCell || targetCell.type !== 'empty' || this.getPlayerAt(x, y)) return { error: 'Case invalide.' };
                
                targetCell.type = 'cushion';
                targetCell.ownerId = player.id;
                player.inventory.cushions--;
                this.log(`${player.pseudo} pose un coussin en (${x},${y}).`);
                break;

            case 'MOVE':
                if (!targetCell || targetCell.type !== 'cushion') return { error: 'Tu ne peux te déplacer que sur un coussin.' };
                if (this.getPlayerAt(x, y)) return { error: 'Case occupée.' };

                player.x = x;
                player.y = y;
                this.log(`${player.pseudo} saute en (${x},${y}).`);
                break;

            case 'PLACE_DOOR': {
                if (player.inventory.doors <= 0) return { error: 'Aucune porte en stock.' };
                if (!targetCell || targetCell.type !== 'empty' || this.getPlayerAt(x, y)) return { error: 'Case invalide.' };

                // Orientation N/S/E/W selon la position relative au joueur
                const dx = x - player.x;
                const dy = y - player.y;
                let facing = 'E';
                if (Math.abs(dx) >= Math.abs(dy)) {
                    facing = dx >= 0 ? 'E' : 'W';
                } else {
                    facing = dy >= 0 ? 'S' : 'N';
                }

                targetCell.type = 'door';
                targetCell.facing = facing;
                targetCell.isOpen = false;
                player.inventory.doors--;
                this.log(`${player.pseudo} pose une porte [${facing}] en (${x},${y}).`);
                break;
            }

            case 'PLACE_TNT':
                if ((player.inventory.tnt ?? 0) <= 0) return { error: 'Aucune TNT en stock.' };
                if (!targetCell || targetCell.type !== 'empty' || this.getPlayerAt(x, y)) return { error: 'Case invalide pour la TNT.' };
                targetCell.type = 'tnt';
                targetCell.ownerId = player.id;
                player.inventory.tnt--;
                this.log(`${player.pseudo} pose une TNT en (${x},${y}).`);
                break;

            case 'TOGGLE_DOOR':
                if (!targetCell || targetCell.type !== 'door') return { error: "Ce n'est pas une porte." };

                targetCell.isOpen = !targetCell.isOpen;
                this.log(`${player.pseudo} ${targetCell.isOpen ? 'ouvre' : 'ferme'} la porte en (${x},${y}).`);
                break;

            case 'BREAK_DOOR':
                if (!targetCell || targetCell.type !== 'door') return { error: "Ce n'est pas une porte." };

                targetCell.type = 'empty';
                delete targetCell.facing;
                delete targetCell.isOpen;
                this.log(`${player.pseudo} détruit une porte en (${x},${y}).`);
                break;

            case 'SHOOT':
                if (this.turnNumber === 1) return { error: 'Impossible de tirer au tour 1 !' };
                if (player.inventory.arrows <= 0) return { error: 'Plus de flèches.' };
                if (x === player.x && y === player.y) return { error: 'Tu ne peux pas te tirer dessus.' };
                if (!this.hasLineOfSight(player.x, player.y, x, y)) return { error: 'Ligne de vue bloquée !' };

                player.inventory.arrows--;
                if (targetCell?.type === 'tnt') {
                    this.detonateTnt(x, y, player);
                    break;
                }

                const victim = this.getPlayerAt(x, y);
                if (victim) {
                    victim.hp--;
                    this.log(`${player.pseudo} tire sur ${victim.pseudo} ! (-1 PV, reste ${victim.hp})`);
                } else {
                    this.log(`${player.pseudo} tire une flèche dans le vide en (${x},${y}).`);
                }
                break;

            case 'BREAK_CUSHION':
                if (!targetCell || targetCell.type !== 'cushion') return { error: "Ce n'est pas un coussin." };
                if (this.getPlayerAt(x, y)) return { error: 'Impossible de casser un coussin occupé.' };

                targetCell.type = 'empty';
                delete targetCell.ownerId;
                this.log(`${player.pseudo} détruit un coussin en (${x},${y}).`);
                break;

            case 'CRAFT_DOOR':
                player.inventory.doors += 1;
                this.log(`${player.pseudo} fabrique +1 porte.`);
                break;

            case 'CRAFT_CUSHIONS':
                player.inventory.cushions += 2;
                this.log(`${player.pseudo} fabrique +2 coussins.`);
                break;

            case 'CRAFT_ARROWS':
                player.inventory.arrows += 2;
                this.log(`${player.pseudo} fabrique +2 flèches.`);
                break;

            case 'CRAFT_TNT':
                player.inventory.tnt = (player.inventory.tnt ?? 0) + 1;
                this.log(`${player.pseudo} fabrique +1 TNT.`);
                break;

            default:
                return { error: 'Action inconnue.' };
        }

        player.actionsLeft--;
        this.checkWinCondition();

        if (!this.winner && player.actionsLeft <= 0) {
            this.nextTurn();
        }

        return { success: true };
    }

    detonateTnt(x, y, triggerPlayer) {
        const effect = computeTntBlastEffect({
            grid: this.grid,
            players: this.players,
            originX: x,
            originY: y,
            radius: Math.SQRT2
        });

        for (const cell of effect.destroyedCells) {
            this.grid[cell.y][cell.x] = { type: 'empty' };
        }

        const affectedIds = new Set(effect.affectedPlayerIds);
        const damagedPlayers = [];
        for (const victim of this.players) {
            if (!affectedIds.has(victim.id)) continue;
            victim.hp = Math.max(0, victim.hp - CONFIG.tntDamage);
            damagedPlayers.push(`${victim.pseudo} (-2 PV, reste ${victim.hp})`);
        }

        const damageLog = damagedPlayers.length
            ? ` Joueurs touchés : ${damagedPlayers.join(', ')}.`
            : ' Aucun joueur touché.';
        this.log(`TNT déclenchée par ${triggerPlayer.pseudo} en (${x},${y}) : ${effect.detonationCenters.length} TNT explosée(s), ${effect.destroyedCells.length} élément(s) détruit(s).${damageLog}`);
    }

    clone() {
        return Object.assign(Object.create(Game.prototype), structuredClone(this));
    }

    nextTurn() {
        const alivePlayers = this.players.filter(p => p.hp > 0);
        if (alivePlayers.length <= 1) return;

        do {
            this.currentTurnIndex = (this.currentTurnIndex + 1) % this.players.length;
        } while (this.players[this.currentTurnIndex].hp <= 0);

        this.turnNumber++;
        const nextP = this.getCurrentPlayer();
        nextP.actionsLeft = CONFIG.actionsPerTurn;
        this.log(`--- Tour ${this.turnNumber} : ${nextP.pseudo} (${nextP.actionsLeft} actions) ---`);
    }

    checkWinCondition() {
        // 1. Victoire par élimination
        const alive = this.players.filter(p => p.hp > 0);
        if (alive.length === 0) {
            this.winner = { id: null, pseudo: 'ÉGALITÉ' };
            this.log('ÉGALITÉ : tous les joueurs ont été éliminés.');
            return;
        }
        if (alive.length === 1) {
            this.winner = alive[0];
            this.log(`VICTOIRE DE ${this.winner.pseudo.toUpperCase()} PAR ÉLIMINATION !`);
            return;
        }

        const midX = Math.floor(this.width / 2);
        const midY = Math.floor(this.height / 2);
        let playerControl = Array(this.players.length).fill(0);

        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const cell = this.grid[midY + dy][midX + dx];
                if (cell.type !== 'cushion' || !cell.ownerId) {
                    continue;
                }
                const playerIndex = this.players.findIndex(player => player.id === cell.ownerId);
                if (playerIndex !== -1) playerControl[playerIndex]++;
                if (playerControl[playerIndex] >= CONFIG.centerWinCushions) {
                    this.winner = this.players[playerIndex];
                    this.log(`VICTOIRE DE ${this.winner.pseudo.toUpperCase()} PAR CONTRÔLE DU CENTRE 3x3 !`);
                }
            }
        }
    }

    getState() {
        return {
            width: this.width,
            height: this.height,
            mapName: this.mapName,
            grid: this.grid,
            players: this.players,
            currentTurnPlayerId: this.getCurrentPlayer()?.id,
            turnNumber: this.turnNumber,
            winner: this.winner,
            logs: this.logs
        };
    }
}