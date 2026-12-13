import { ARENA_TEMPLATES } from './arenas.js';
import { computeReachableCells, getDoorHitbox as getDoorCollisionBox, PLAYER_SHOOT_HITBOX_SIZE } from '../public/js/collision.js';

const REACH_CHECKED_ACTIONS = new Set([
    'PLACE_CUSHION', 'MOVE', 'PLACE_DOOR', 'TOGGLE_DOOR',
    'BREAK_DOOR', 'BREAK_CUSHION', 'PLACE_TNT'
]);

export class Game {
    constructor(groupId, members, templateName = 'classique') {

        this.groupId = groupId;
        this.logs = [];
        this.winner = null;

        const template = ARENA_TEMPLATES[templateName] || ARENA_TEMPLATES.classique;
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
                } else {
                    row.push({ type: 'empty' });
                }
            }
            this.grid.push(row);
        }

        // 2. Initialisation des joueurs sur les points de spawn
        this.players = members.map((m, index) => {
            const spawn = spawns[index % spawns.length];
            this.grid[spawn.y][spawn.x].ownerId = m.id; // Le coussin de départ lui appartient
            return {
                id: m.id,
                pseudo: m.pseudo,
                color: PLAYER_COLORS[index % PLAYER_COLORS.length],
                x: spawn.x,
                y: spawn.y,
                hp: 3,
                actionsLeft: 3,
                inventory: {
                    cushions: 2,
                    doors: 1,
                    arrows: 2,
                    tnt: 1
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

    // Test d'intersection Rayon / Rectangle (Slab method)
    rayIntersectsBox(ox, oy, dx, dy, box, maxDist) {
        let tmin = 0;
        let tmax = maxDist;

        if (Math.abs(dx) < 1e-9) {
            if (ox < box.xMin || ox > box.xMax) return false;
        } else {
            const tx1 = (box.xMin - ox) / dx;
            const tx2 = (box.xMax - ox) / dx;
            tmin = Math.max(tmin, Math.min(tx1, tx2));
            tmax = Math.min(tmax, Math.max(tx1, tx2));
        }

        if (Math.abs(dy) < 1e-9) {
            if (oy < box.yMin || oy > box.yMax) return false;
        } else {
            const ty1 = (box.yMin - oy) / dy;
            const ty2 = (box.yMax - oy) / dy;
            tmin = Math.max(tmin, Math.min(ty1, ty2));
            tmax = Math.min(tmax, Math.max(ty1, ty2));
        }

        return tmax >= tmin && tmin >= 0 && tmin <= maxDist;
    }

    // Hitbox de joueur volontairement réduite (0.36 x 0.36).
    getTargetAngleRange(ox, oy, tx, ty) {
        const margin = (1 - PLAYER_SHOOT_HITBOX_SIZE) / 2;
        const corners = [
            { x: tx + margin, y: ty + margin },
            { x: tx + 1 - margin, y: ty + margin },
            { x: tx + margin, y: ty + 1 - margin },
            { x: tx + 1 - margin, y: ty + 1 - margin }
        ];

        const centerAngle = Math.atan2((ty + 0.5) - oy, (tx + 0.5) - ox);
        let minOffset = Infinity;
        let maxOffset = -Infinity;

        for (const c of corners) {
            let diff = Math.atan2(c.y - oy, c.x - ox) - centerAngle;
            while (diff > Math.PI) diff -= 2 * Math.PI;
            while (diff < -Math.PI) diff += 2 * Math.PI;
            minOffset = Math.min(minOffset, diff);
            maxOffset = Math.max(maxOffset, diff);
        }

        return {
            minAngle: centerAngle + minOffset,
            maxAngle: centerAngle + maxOffset
        };
    }

    // Lance plusieurs rayons entre angle min et angle max ; retourne true si au moins 1 rayon touche la cible
    hasLineOfSight(px, py, tx, ty) {
        const ox = px + 0.5;
        const oy = py + 0.5;
        if (!Number.isInteger(tx) || !Number.isInteger(ty) || !this.grid[ty]?.[tx]) return false;
        const margin = (1 - PLAYER_SHOOT_HITBOX_SIZE) / 2;
        const targetBox = { xMin: tx + margin, yMin: ty + margin, xMax: tx + 1 - margin, yMax: ty + 1 - margin };
        const { minAngle, maxAngle } = this.getTargetAngleRange(ox, oy, tx, ty);

        // On collecte tous les obstacles (murs, portes, autres joueurs)
        const obstacles = [];
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                if ((x === px && y === py) || (x === tx && y === ty)) continue;
                const cell = this.grid[y][x];
                if (cell.type === 'wall') {
                    obstacles.push({ xMin: x, yMin: y, xMax: x + 1, yMax: y + 1 });
                } else if (cell.type === 'door') {
                    obstacles.push(this.getDoorHitbox(x, y, cell));
                } else if (this.getPlayerAt(x, y)) {
                    const halfSize = PLAYER_SHOOT_HITBOX_SIZE / 2;
                    obstacles.push({ xMin: x + 0.5 - halfSize, yMin: y + 0.5 - halfSize, xMax: x + 0.5 + halfSize, yMax: y + 0.5 + halfSize });
                }
            }
        }

        const RAY_COUNT = 15;
        for (let i = 0; i < RAY_COUNT; i++) {
            const t = RAY_COUNT === 1 ? 0.5 : i / (RAY_COUNT - 1);
            const angle = minAngle + t * (maxAngle - minAngle);
            const dx = Math.cos(angle);
            const dy = Math.sin(angle);

            // Distance jusqu'au point d'entrée de la cible sur ce rayon
            const distToTarget = Math.hypot((tx + 0.5) - ox, (ty + 0.5) - oy);
            if (!this.rayIntersectsBox(ox, oy, dx, dy, targetBox, distToTarget + 1)) continue;

            // Vérifie si un obstacle coupe ce rayon avant la cible
            let blocked = false;
            for (const obs of obstacles) {
                if (this.rayIntersectsBox(ox, oy, dx, dy, obs, distToTarget - 0.1)) {
                    blocked = true;
                    break;
                }
            }

            if (!blocked) return true; // Au moins un rayon a touché !
        }

        return false;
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
                    this.log(`🎯 ${player.pseudo} tire sur ${victim.pseudo} ! (-1 PV, reste ${victim.hp})`);
                } else {
                    this.log(`💨 ${player.pseudo} tire une flèche dans le vide en (${x},${y}).`);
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
        const radius = 1;
        const queue = [{ x, y }];
        const queued = new Set([`${x},${y}`]);
        const affectedPlayers = new Set();
        let destroyedObjects = 0;

        // Chaque TNT déclenchée ajoute sa propre explosion à la file.
        // Le Set évite toute double détonation, même si plusieurs explosions
        // se recouvrent ou si les TNT forment une boucle.
        for (let index = 0; index < queue.length; index++) {
            const center = queue[index];
            const centerCell = this.grid[center.y]?.[center.x];
            if (centerCell?.type === 'tnt') {
                this.grid[center.y][center.x] = { type: 'empty' };
                destroyedObjects++;
            }

            for (let cy = Math.max(0, center.y - 1); cy <= Math.min(this.height - 1, center.y + 1); cy++) {
                for (let cx = Math.max(0, center.x - 1); cx <= Math.min(this.width - 1, center.x + 1); cx++) {
                    if (Math.hypot(cx - center.x, cy - center.y) > radius + 1e-9) continue;

                    const cell = this.grid[cy][cx];
                    if (cell.type === 'tnt') {
                        const key = `${cx},${cy}`;
                        if (!queued.has(key)) {
                            queued.add(key);
                            queue.push({ x: cx, y: cy });
                        }
                        this.grid[cy][cx] = { type: 'empty' };
                        destroyedObjects++;
                    } else if (cell.type === 'door' || cell.type === 'cushion') {
                        this.grid[cy][cx] = { type: 'empty' };
                        destroyedObjects++;
                    }
                }
            }

            for (const victim of this.players) {
                if (victim.hp > 0 && Math.hypot(victim.x - center.x, victim.y - center.y) <= radius + 1e-9) {
                    affectedPlayers.add(victim);
                }
            }
        }

        // Les zones de souffle d'une même chaîne sont traitées comme une seule
        // déflagration : une cible ne subit donc pas plusieurs fois les 2 dégâts
        // simplement parce que plusieurs TNT proches ont explosé.
        const damagedPlayers = [];
        for (const victim of affectedPlayers) {
            victim.hp = Math.max(0, victim.hp - 2);
            damagedPlayers.push(`${victim.pseudo} (-2 PV, reste ${victim.hp})`);
        }

        const damageLog = damagedPlayers.length
            ? ` Joueurs touchés : ${damagedPlayers.join(', ')}.`
            : ' Aucun joueur touché.';
        this.log(`💥 TNT déclenchée par ${triggerPlayer.pseudo} en (${x},${y}) : ${queue.length} TNT explosée(s), ${destroyedObjects} élément(s) détruit(s).${damageLog}`);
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
        nextP.actionsLeft = 3;
        this.log(`--- Tour ${this.turnNumber} : ${nextP.pseudo} (3 actions) ---`);
    }

    checkWinCondition() {
        // 1. Victoire par élimination
        const alive = this.players.filter(p => p.hp > 0);
        if (alive.length === 0) {
            this.winner = { id: null, pseudo: 'ÉGALITÉ' };
            this.log('🤝 ÉGALITÉ : tous les joueurs ont été éliminés.');
            return;
        }
        if (alive.length === 1) {
            this.winner = alive[0];
            this.log(`🏆 VICTOIRE DE ${this.winner.pseudo.toUpperCase()} PAR ÉLIMINATION !`);
            return;
        }

        // 2. Victoire par contrôle du carré central 3x3
        const midX = Math.floor(this.width / 2);
        const midY = Math.floor(this.height / 2);
        let centerOwnerId = null;
        let fullControl = true;

        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const cell = this.grid[midY + dy][midX + dx];
                if (cell.type !== 'cushion' || !cell.ownerId) {
                    fullControl = false;
                    break;
                }
                if (centerOwnerId === null) {
                    centerOwnerId = cell.ownerId;
                } else if (cell.ownerId !== centerOwnerId) {
                    fullControl = false;
                    break;
                }
            }
            if (!fullControl) break;
        }

        if (fullControl && centerOwnerId) {
            this.winner = this.players.find(p => p.id === centerOwnerId);
            this.log(`🏆 VICTOIRE DE ${this.winner.pseudo.toUpperCase()} PAR CONTRÔLE DU CENTRE 3x3 !`);
        }
    }

    getState() {
        return {
            width: this.width,
            height: this.height,
            grid: this.grid,
            players: this.players,
            currentTurnPlayerId: this.getCurrentPlayer()?.id,
            turnNumber: this.turnNumber,
            winner: this.winner,
            logs: this.logs
        };
    }
}
