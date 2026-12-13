import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/Game.js';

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
