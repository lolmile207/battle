import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/Game.js';
import { ARENA_TEMPLATES } from '../server/arenas.js';
import { computeShootableCells, computeTntBlastEffect } from '../public/js/collision.js';

function makeGame() {
    const game = new Game('test', [
        { id: 'p1', pseudo: 'Alpha' },
        { id: 'p2', pseudo: 'Beta' }
    ]);
    game.grid = Array.from({ length: game.height }, () =>
        Array.from({ length: game.width }, () => ({ type: 'empty' }))
    );
    game.players[0].x = 4;
    game.players[0].y = 5;
    game.players[0].actionsLeft = 3;
    game.players[1].x = 10;
    game.players[1].y = 10;
    game.currentTurnIndex = 0;
    game.turnNumber = 2;
    return game;
}

test('une porte fermée masque les cases situées derrière elle pour les actions de portée', () => {
    const game = makeGame();
    game.grid[5][5] = { type: 'door', facing: 'E', isOpen: false };

    assert.equal(game.isCellReachable(game.players[0], 5, 5), true, 'la porte reste interactable depuis son côté accessible');
    assert.equal(game.isCellReachable(game.players[0], 6, 5), false, 'la case derrière le battant est masquée');

    const result = game.handleAction('p1', { type: 'PLACE_CUSHION', x: 6, y: 5 });
    assert.match(result.error, /masquée par un obstacle/);
    assert.equal(game.grid[5][6].type, 'empty');
});

test('ouvrir la porte rend à nouveau la case visible si le battant ne coupe plus les rayons', () => {
    const game = makeGame();
    game.grid[5][5] = { type: 'door', facing: 'E', isOpen: true };

    assert.equal(game.isCellReachable(game.players[0], 6, 5), true);
    const result = game.handleAction('p1', { type: 'PLACE_CUSHION', x: 6, y: 5 });
    assert.equal(result.success, true);
    assert.equal(game.grid[5][6].type, 'cushion');
});

test('une flèche qui atteint une TNT la fait exploser, détruit portes/coussins et inflige 2 PV', () => {
    const game = makeGame();
    game.players[0].x = 2;
    game.players[0].y = 5;
    game.players[1].x = 5;
    game.players[1].y = 5;
    game.grid[5][3] = { type: 'door', facing: 'N', isOpen: false };
    game.grid[4][4] = { type: 'door', facing: 'E', isOpen: false };
    game.grid[5][4] = { type: 'tnt', ownerId: 'p1' };
    game.grid[5][5] = { type: 'cushion', ownerId: 'p2' };

    const result = game.handleAction('p1', { type: 'SHOOT', x: 4, y: 5 });

    assert.equal(result.success, true);
    assert.equal(game.players[1].hp, 1);
    assert.equal(game.grid[5][4].type, 'empty');
    assert.equal(game.grid[5][5].type, 'empty');
    assert.equal(game.grid[5][3].type, 'empty');
    assert.equal(game.grid[4][4].type, 'empty');
    assert.match(game.logs.at(-1), /TNT déclenchée/);
});

test('un clone de partie permet de simuler sans modifier la vraie partie', () => {
    const game = makeGame();
    const sandbox = game.clone();
    const originalCushions = game.players[0].inventory.cushions;

    const result = sandbox.handleAction('p1', { type: 'CRAFT_CUSHIONS' });

    assert.equal(result.success, true);
    assert.equal(sandbox.players[0].inventory.cushions, originalCushions + 2);
    assert.equal(game.players[0].inventory.cushions, originalCushions);
    assert.notEqual(sandbox.logs, game.logs);
});

test('deux éliminations simultanées par TNT produisent une égalité plutôt qu’un soft-lock', () => {
    const game = makeGame();
    game.players[0].x = 4;
    game.players[0].y = 5;
    game.players[1].x = 5;
    game.players[1].y = 5;
    game.players[0].hp = 2;
    game.players[1].hp = 2;
    game.grid[5][4] = { type: 'tnt' };
    game.grid[5][3] = { type: 'empty' };
    game.detonateTnt(4, 5, game.players[0]);
    game.checkWinCondition();

    assert.equal(game.winner?.pseudo, 'ÉGALITÉ');
});


test('les TNT voisines déclenchent une réaction en chaîne sans exploser deux fois', () => {
    const game = makeGame();
    game.players[0].x = 4;
    game.players[0].y = 6;
    game.players[1].x = 6;
    game.players[1].y = 6;
    game.grid[5][4] = { type: 'tnt', ownerId: 'p1' };
    game.grid[5][5] = { type: 'tnt', ownerId: 'p2' };
    game.grid[5][6] = { type: 'tnt', ownerId: 'p2' };
    game.grid[5][8] = { type: 'tnt', ownerId: 'p2' }; // hors chaîne
    game.grid[6][5] = { type: 'cushion', ownerId: 'p1' };
    game.grid[4][6] = { type: 'door', facing: 'N', isOpen: false };

    game.detonateTnt(4, 5, game.players[0]);
    game.checkWinCondition();

    assert.equal(game.grid[5][4].type, 'empty');
    assert.equal(game.grid[5][5].type, 'empty');
    assert.equal(game.grid[5][6].type, 'empty');
    assert.equal(game.grid[5][8].type, 'tnt');
    assert.equal(game.grid[6][5].type, 'empty');
    assert.equal(game.grid[4][6].type, 'empty');
    assert.equal(game.players[0].hp, 1);
    assert.equal(game.players[1].hp, 1);
    assert.match(game.logs.at(-1), /3 TNT explosée/);
    assert.equal(game.winner, null);
});


test('fabriquer une TNT ajoute une unité et consomme une action', () => {
    const game = makeGame();
    game.players[0].inventory.tnt = 0;

    const result = game.handleAction('p1', { type: 'CRAFT_TNT' });

    assert.equal(result.success, true);
    assert.equal(game.players[0].inventory.tnt, 1);
    assert.equal(game.players[0].actionsLeft, 2);
    assert.match(game.logs.at(-1), /fabrique \+1 TNT/);
});

test('la prévisualisation TNT inclut exactement les explosions en chaîne et leurs cibles', () => {
    const game = makeGame();
    game.players[0].x = 4;
    game.players[0].y = 6;
    game.players[1].x = 6;
    game.players[1].y = 6;
    game.grid[5][4] = { type: 'tnt', ownerId: 'p1' };
    game.grid[5][5] = { type: 'tnt', ownerId: 'p2' };
    game.grid[5][6] = { type: 'tnt', ownerId: 'p2' };
    game.grid[5][8] = { type: 'tnt', ownerId: 'p2' };
    game.grid[6][5] = { type: 'cushion', ownerId: 'p1' };
    game.grid[4][6] = { type: 'door', facing: 'N', isOpen: false };

    const preview = computeTntBlastEffect({
        grid: game.grid,
        players: game.players,
        originX: 4,
        originY: 5
    });

    assert.equal(preview.detonationCenters.length, 3);
    assert.deepEqual(new Set(preview.affectedPlayerIds), new Set(['p1', 'p2']));
    assert.equal(preview.destroyedCells.filter(cell => cell.type === 'tnt').length, 3);
    assert.equal(preview.destroyedCells.some(cell => cell.type === 'cushion' && cell.x === 5 && cell.y === 6), true);
    assert.equal(preview.destroyedCells.some(cell => cell.type === 'door' && cell.x === 6 && cell.y === 4), true);
    assert.equal(preview.destroyedCells.some(cell => cell.x === 8 && cell.y === 5), false);
});

test('l’aperçu des flèches utilise la même ligne de vue que la validation serveur', () => {
    const game = makeGame();
    game.players[0].x = 2;
    game.players[0].y = 5;
    game.players[1].x = 10;
    game.players[1].y = 10;
    game.grid[5][4] = { type: 'wall' };

    const map = computeShootableCells({
        grid: game.grid,
        players: game.players,
        originX: 2,
        originY: 5
    });

    assert.equal(map[5][4], true, 'la case du mur elle-même peut être ciblée');
    assert.equal(map[5][5], false, 'le mur bloque les cases derrière lui');
    assert.equal(map[4][3], game.hasLineOfSight(2, 5, 3, 4));
});


test('le rayon TNT sqrt(2) inclut les diagonales, détruit leurs blocs et chaîne les TNT', () => {
    const game = makeGame();
    game.players[0].x = 4;
    game.players[0].y = 5;
    game.players[1].x = 3;
    game.players[1].y = 4; // distance sqrt(2) : touché en diagonale
    game.grid[5][4] = { type: 'tnt', ownerId: 'p1' };
    game.grid[4][5] = { type: 'door', facing: 'N', isOpen: false };
    game.grid[4][3] = { type: 'cushion', ownerId: 'p2' };
    game.grid[6][5] = { type: 'tnt', ownerId: 'p2' }; // TNT en diagonale : réaction en chaîne

    const preview = computeTntBlastEffect({
        grid: game.grid,
        players: game.players,
        originX: 4,
        originY: 5
    });

    assert.equal(preview.detonationCenters.length, 2);
    assert.equal(preview.blastCells.some(cell => cell.x === 5 && cell.y === 4), true);
    assert.equal(preview.destroyedCells.some(cell => cell.type === 'door' && cell.x === 5 && cell.y === 4), true);
    assert.equal(preview.destroyedCells.some(cell => cell.type === 'cushion' && cell.x === 3 && cell.y === 4), true);
    assert.equal(preview.affectedPlayerIds.includes('p2'), true);

    game.detonateTnt(4, 5, game.players[0]);
    assert.equal(game.grid[4][5].type, 'empty');
    assert.equal(game.grid[4][3].type, 'empty');
    assert.equal(game.grid[6][5].type, 'empty');
    assert.equal(game.players[1].hp, 1);
});


test('les cartes disponibles sont valides et disposent de au moins 2 points de départ', () => {
    assert.deepEqual(Object.keys(ARENA_TEMPLATES), ['classique', 'couloirs', 'forteresse']);
    for (const [mapName, template] of Object.entries(ARENA_TEMPLATES)) {
        const size = template.length;
        assert.equal(size >= 5 && size % 2 === 1, true, `${mapName}: hauteur impaire >= 5`);
        assert.equal(template.every(row => row.length === size), true, `${mapName}: carte carrée`);
        assert.equal(template.join('').split('S').length - 1 >= 2, true, `${mapName}: au moins 2 spawns`);
        const mid = Math.floor(size / 2);
        for (let y = mid - 1; y <= mid + 1; y++) {
            for (let x = mid - 1; x <= mid + 1; x++) {
                assert.notEqual(template[y][x], '#', `${mapName}: zone centrale jouable`);
            }
        }
        const game = new Game('test', [
            { id: 'p1', pseudo: 'Alpha' },
            { id: 'p2', pseudo: 'Beta' }
        ], mapName);
        assert.equal(game.mapName, mapName);
        assert.equal(game.width, size);
        assert.equal(game.height, size);
        assert.equal(game.players.length, 2);
    }
});

test('une carte inconnue retombe sur la carte classique', () => {
    const game = new Game('test', [
        { id: 'p1', pseudo: 'Alpha' },
        { id: 'p2', pseudo: 'Beta' }
    ], 'carte-inconnue');
    assert.equal(game.mapName, 'classique');
});
