/**
 * Règles géométriques partagées entre le serveur et le navigateur.
 * Les actions de portée 3 sont évaluées en lançant plusieurs segments vers
 * l'intérieur de chaque case. Une case est accessible dès qu'un point de sa
 * zone d'interaction est visible sans traverser un obstacle.
 */
export const ACTION_REACH = 3;
export const PLAYER_HITBOX_RADIUS = 0.15;
export const PLAYER_SHOOT_HITBOX_SIZE = 0.36;

const TARGET_SAMPLE_OFFSETS = [0.12, 0.246, 0.373, 0.5, 0.627, 0.754, 0.88];

export function getDoorHitbox(x, y, door) {
    const thickness = 2 / 16;
    const activeSide = {
        E: door.isOpen ? 'S' : 'E',
        S: door.isOpen ? 'W' : 'S',
        W: door.isOpen ? 'N' : 'W',
        N: door.isOpen ? 'E' : 'N'
    }[door.facing];

    switch (activeSide) {
        case 'E': return { xMin: x + 1 - thickness, yMin: y, xMax: x + 1, yMax: y + 1 };
        case 'S': return { xMin: x, yMin: y + 1 - thickness, xMax: x + 1, yMax: y + 1 };
        case 'W': return { xMin: x, yMin: y, xMax: x + thickness, yMax: y + 1 };
        case 'N': return { xMin: x, yMin: y, xMax: x + 1, yMax: y + thickness };
        default: return null;
    }
}

function expandBox(box, margin) {
    return {
        x: box.x,
        y: box.y,
        xMin: box.xMin - margin,
        yMin: box.yMin - margin,
        xMax: box.xMax + margin,
        yMax: box.yMax + margin
    };
}

/** Teste l'intersection d'un segment [A, B] avec un rectangle (slab method). */
export function segmentIntersectsBox(ax, ay, bx, by, box) {
    const dx = bx - ax;
    const dy = by - ay;
    let tMin = 0;
    let tMax = 1;

    if (Math.abs(dx) < 1e-9) {
        if (ax < box.xMin || ax > box.xMax) return false;
    } else {
        const tx1 = (box.xMin - ax) / dx;
        const tx2 = (box.xMax - ax) / dx;
        tMin = Math.max(tMin, Math.min(tx1, tx2));
        tMax = Math.min(tMax, Math.max(tx1, tx2));
    }

    if (Math.abs(dy) < 1e-9) {
        if (ay < box.yMin || ay > box.yMax) return false;
    } else {
        const ty1 = (box.yMin - ay) / dy;
        const ty2 = (box.yMax - ay) / dy;
        tMin = Math.max(tMin, Math.min(ty1, ty2));
        tMax = Math.min(tMax, Math.max(ty1, ty2));
    }

    return tMax >= tMin && tMax >= 0 && tMin <= 1;
}

function collectInteractionObstacles(grid, players, ignorePlayerId) {
    const obstacles = [];

    for (let y = 0; y < grid.length; y++) {
        for (let x = 0; x < grid[y].length; x++) {
            const cell = grid[y][x];
            if (cell.type === 'wall') {
                obstacles.push({ x, y, xMin: x, yMin: y, xMax: x + 1, yMax: y + 1 });
            } else if (cell.type === 'door') {
                const box = getDoorHitbox(x, y, cell);
                if (box) obstacles.push({ x, y, ...box });
            }
        }
    }

    for (const player of players) {
        if (player.hp <= 0 || player.id === ignorePlayerId) continue;
        const halfSize = PLAYER_SHOOT_HITBOX_SIZE / 2;
        obstacles.push({
            xMin: player.x + 0.5 - halfSize,
            yMin: player.y + 0.5 - halfSize,
            xMax: player.x + 0.5 + halfSize,
            yMax: player.y + 0.5 + halfSize
        });
    }

    return obstacles.map(box => expandBox(box, PLAYER_HITBOX_RADIUS));
}

/**
 * Renvoie une matrice [y][x] des cases atteignables depuis le joueur.
 * Une case est considérée atteignable si au moins un rayon atteint l'un des
 * points échantillonnés de sa zone d'interaction, sans traverser les murs,
 * les portes ou la hitbox d'un autre joueur. La hitbox du joueur est volontairement
 * plus petite que son badge visuel pour éviter des blocages trop généreux.
 */
export function computeReachableCells({
    grid,
    players = [],
    originX,
    originY,
    ignorePlayerId,
    reach = ACTION_REACH
}) {
    const height = grid.length;
    const width = grid[0]?.length ?? 0;
    const reachable = Array.from({ length: height }, () => Array(width).fill(false));
    if (!width || !height || !Number.isFinite(originX) || !Number.isFinite(originY)) return reachable;

    const origin = { x: originX + 0.5, y: originY + 0.5 };
    const obstacles = collectInteractionObstacles(grid, players, ignorePlayerId);
    const expandedReach = reach + 1e-6;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const closestX = Math.max(x, Math.min(origin.x, x + 1));
            const closestY = Math.max(y, Math.min(origin.y, y + 1));
            if (Math.hypot(origin.x - closestX, origin.y - closestY) > expandedReach) continue;

            let cellReachable = false;
            for (const offsetY of TARGET_SAMPLE_OFFSETS) {
                const targetY = y + offsetY;
                for (const offsetX of TARGET_SAMPLE_OFFSETS) {
                    const targetX = x + offsetX;
                    if (Math.hypot(targetX - origin.x, targetY - origin.y) > expandedReach) continue;

                    let blocked = false;
                    for (const obstacle of obstacles) {
                        if (obstacle.x === x && obstacle.y === y) continue;
                        if (segmentIntersectsBox(origin.x, origin.y, targetX, targetY, obstacle)) {
                            blocked = true;
                            break;
                        }
                    }

                    if (!blocked) {
                        cellReachable = true;
                        break;
                    }
                }
                if (cellReachable) break;
            }

            reachable[y][x] = cellReachable;
        }
    }

    return reachable;
}

/**
 * Teste de ligne de tir. Cette géométrie est partagée avec le serveur afin que
 * l'aperçu au survol corresponde exactement à la validation d'un tir.
 */
export function hasLineOfSight({
    grid,
    players = [],
    originX,
    originY,
    targetX,
    targetY
}) {
    if (!Number.isInteger(originX) || !Number.isInteger(originY)
        || !Number.isInteger(targetX) || !Number.isInteger(targetY)
        || (originX === targetX && originY === targetY)
        || !grid[targetY]?.[targetX]) {
        return false;
    }

    const ox = originX + 0.5;
    const oy = originY + 0.5;
    const margin = (1 - PLAYER_SHOOT_HITBOX_SIZE) / 2;
    const targetBox = {
        xMin: targetX + margin,
        yMin: targetY + margin,
        xMax: targetX + 1 - margin,
        yMax: targetY + 1 - margin
    };

    const centerAngle = Math.atan2((targetY + 0.5) - oy, (targetX + 0.5) - ox);
    const corners = [
        { x: targetX + margin, y: targetY + margin },
        { x: targetX + 1 - margin, y: targetY + margin },
        { x: targetX + margin, y: targetY + 1 - margin },
        { x: targetX + 1 - margin, y: targetY + 1 - margin }
    ];
    let minOffset = Infinity;
    let maxOffset = -Infinity;

    for (const corner of corners) {
        let diff = Math.atan2(corner.y - oy, corner.x - ox) - centerAngle;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        minOffset = Math.min(minOffset, diff);
        maxOffset = Math.max(maxOffset, diff);
    }

    const minAngle = centerAngle + minOffset;
    const maxAngle = centerAngle + maxOffset;
    const obstacles = [];

    for (let y = 0; y < grid.length; y++) {
        for (let x = 0; x < (grid[y]?.length ?? 0); x++) {
            if ((x === originX && y === originY) || (x === targetX && y === targetY)) continue;
            const cell = grid[y][x];
            if (cell.type === 'wall') {
                obstacles.push({ xMin: x, yMin: y, xMax: x + 1, yMax: y + 1 });
            } else if (cell.type === 'door') {
                const box = getDoorHitbox(x, y, cell);
                if (box) obstacles.push(box);
            }
        }
    }

    for (const player of players) {
        if (player.hp <= 0 || (player.x === originX && player.y === originY)
            || (player.x === targetX && player.y === targetY)) continue;
        const halfSize = PLAYER_SHOOT_HITBOX_SIZE / 2;
        obstacles.push({
            xMin: player.x + 0.5 - halfSize,
            yMin: player.y + 0.5 - halfSize,
            xMax: player.x + 0.5 + halfSize,
            yMax: player.y + 0.5 + halfSize
        });
    }

    const rayIntersectsBox = (dx, dy, box, maxDist) => {
        let tMin = 0;
        let tMax = maxDist;

        if (Math.abs(dx) < 1e-9) {
            if (ox < box.xMin || ox > box.xMax) return false;
        } else {
            const tx1 = (box.xMin - ox) / dx;
            const tx2 = (box.xMax - ox) / dx;
            tMin = Math.max(tMin, Math.min(tx1, tx2));
            tMax = Math.min(tMax, Math.max(tx1, tx2));
        }

        if (Math.abs(dy) < 1e-9) {
            if (oy < box.yMin || oy > box.yMax) return false;
        } else {
            const ty1 = (box.yMin - oy) / dy;
            const ty2 = (box.yMax - oy) / dy;
            tMin = Math.max(tMin, Math.min(ty1, ty2));
            tMax = Math.min(tMax, Math.max(ty1, ty2));
        }

        return tMax >= tMin && tMin >= 0 && tMin <= maxDist;
    };

    const rayCount = 15;
    const distanceToTarget = Math.hypot((targetX + 0.5) - ox, (targetY + 0.5) - oy);
    for (let index = 0; index < rayCount; index++) {
        const ratio = index / (rayCount - 1);
        const angle = minAngle + ratio * (maxAngle - minAngle);
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        if (!rayIntersectsBox(dx, dy, targetBox, distanceToTarget + 1)) continue;

        let blocked = false;
        for (const obstacle of obstacles) {
            if (rayIntersectsBox(dx, dy, obstacle, distanceToTarget - 0.1)) {
                blocked = true;
                break;
            }
        }
        if (!blocked) return true;
    }

    return false;
}

/** Matrice des cases sur lesquelles une flèche peut avoir une ligne de vue. */
export function computeShootableCells({
    grid,
    players = [],
    originX,
    originY
}) {
    const height = grid.length;
    const width = grid[0]?.length ?? 0;
    const shootable = Array.from({ length: height }, () => Array(width).fill(false));

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (x === originX && y === originY) continue;
            shootable[y][x] = hasLineOfSight({
                grid,
                players,
                originX,
                originY,
                targetX: x,
                targetY: y
            });
        }
    }

    return shootable;
}

/**
 * Simule l'empreinte complète d'une explosion, réactions en chaîne comprises.
 * Les murs ne sont pas détruits et n'arrêtent pas les explosions. Les TNT,
 * portes et coussins sont détruits ; chaque joueur touché est compté une fois.
 */
export function computeTntBlastEffect({ grid, players = [], originX, originY, radius = Math.SQRT2 }) {
    if (!grid[originY]?.[originX] || grid[originY][originX].type !== 'tnt') {
        return { detonationCenters: [], blastCells: [], destroyedCells: [], affectedPlayerIds: [] };
    }

    const queue = [{ x: originX, y: originY }];
    const queued = new Set([`${originX},${originY}`]);
    const blastCells = new Map();
    const destroyedCells = new Map();
    const affectedPlayerIds = new Set();

    for (let index = 0; index < queue.length; index++) {
        const center = queue[index];
        for (let y = Math.max(0, Math.floor(center.y - radius)); y <= Math.min(grid.length - 1, Math.ceil(center.y + radius)); y++) {
            for (let x = Math.max(0, Math.floor(center.x - radius)); x <= Math.min((grid[y]?.length ?? 0) - 1, Math.ceil(center.x + radius)); x++) {
                if (Math.hypot(x - center.x, y - center.y) > radius + 1e-9) continue;

                const key = `${x},${y}`;
                blastCells.set(key, { x, y });
                const cell = grid[y][x];
                if (cell.type === 'tnt' || cell.type === 'door' || cell.type === 'cushion') {
                    destroyedCells.set(key, { x, y, type: cell.type });
                    if (cell.type === 'tnt' && !queued.has(key)) {
                        queued.add(key);
                        queue.push({ x, y });
                    }
                }
            }
        }

        for (const player of players) {
            if (player.hp > 0 && Math.hypot(player.x - center.x, player.y - center.y) <= radius + 1e-9) {
                affectedPlayerIds.add(player.id);
            }
        }
    }

    return {
        detonationCenters: queue,
        blastCells: [...blastCells.values()],
        destroyedCells: [...destroyedCells.values()],
        affectedPlayerIds: [...affectedPlayerIds]
    };
}
