import assert from 'node:assert/strict';
import test from 'node:test';
import {
  KILLS_PER_STONE, UPGRADE_COSTS, WAVE_STONE_REWARD, applyFormation, castLegacy, castSpell,
  configureUnit, createBattle, getAttackCells, getSkillCells, getUpgradeCost, getUpgradeLevel,
  purchaseUpgrade, setPaused, startWave, stepBattle,
} from '../src/features/sect/combat.ts';

function battle(roles, pads, realm = 0) {
  const roster = roles.map((role, index) => ({ id: String(index), name: role, role, realm, branch: 0 }));
  const state = applyFormation(createBattle(1, roster), pads.map((padId, index) => ({ discipleId: String(index), padId })));
  return { ...state, stones: 20 };
}

function enemy(id, overrides = {}) {
  return {
    id, kind: 'mob', lane: 'north', cell: 1, progress: 0, hp: 900, maxHp: 900,
    shielded: false, castCell: null, castDone: true, castTicks: 0, controlTicks: 200,
    slowTicks: 0, immunityTicks: 0, cooldown: 0, lastHitTick: -100, ...overrides,
  };
}

function withEnemies(state, enemies) {
  return { ...startWave(state), spawns: [], enemies };
}

test('每阶扣 2/3/4，校验预期等级，暂停可升，换台跨波随人，开新局重置', () => {
  const fresh = createBattle(1, [{ id: 'a', name: 'a', role: 'sword', realm: 0, branch: 0 }]);
  assert.equal(fresh.stones, 6);
  assert.equal(purchaseUpgrade(fresh, 'a', 'damage'), fresh);
  const base = battle(['sword', 'body'], [1, 2]);
  assert.equal(getUpgradeLevel(base.units[0], 'damage'), 0);
  assert.equal(purchaseUpgrade(base, '0', 'support'), base);
  const [firstCost, secondCost, finalCost] = UPGRADE_COSTS;
  assert.equal(getUpgradeCost(base, '0', 'damage', 0), firstCost);
  const first = purchaseUpgrade(base, '0', 'damage', 0);
  assert.equal(purchaseUpgrade(first, '0', 'damage', 0), first);
  assert.equal(first.stones, 20 - firstCost);
  assert.equal(getUpgradeLevel(base.units[0], 'damage'), 0);

  const paused = setPaused(withEnemies(first, []), true);
  const second = purchaseUpgrade(paused, '0', 'damage', 1);
  assert.equal(second.paused, true);
  assert.equal(second.stones, 20 - firstCost - secondCost);
  const resumed = setPaused(JSON.parse(JSON.stringify(second)), false);
  const between = stepBattle(resumed);
  assert.equal(between.phase, 'prepare');
  assert.equal(between.stones, resumed.stones + WAVE_STONE_REWARD);
  const moved = applyFormation(between, [{ discipleId: '0', padId: 2 }, { discipleId: '1', padId: 1 }]);
  assert.equal(moved.units[0].padId, 2);
  assert.equal(getUpgradeLevel(moved.units[0], 'damage'), 2);
  assert.equal(getUpgradeLevel(moved.units[1], 'damage'), 0);
  const third = purchaseUpgrade(moved, '0', 'damage', 2);
  assert.equal(third.stones, moved.stones - finalCost);
  assert.equal(getUpgradeCost(third, '0', 'damage'), null);
  assert.equal(purchaseUpgrade(third, '0', 'damage'), third);
  assert.equal(third.units[0].disciple.realm, 0);
  assert.equal(getUpgradeLevel(createBattle(1, [third.units[0].disciple]).units[0], 'damage'), 0);

  for (const inaccessible of [
    { ...base, stones: 1 }, { ...base, phase: 'won' }, { ...base, phase: 'lost' },
    { ...base, units: [{ ...base.units[0], hp: 0 }] },
  ]) assert.equal(purchaseUpgrade(inaccessible, '0', 'speed'), inaccessible);
});

test('普攻增伤与攻速作用于实战，持续目标的间隔保留小数精度', () => {
  const base = battle(['sword'], [1]);
  const wounded = stepBattle(withEnemies(purchaseUpgrade(base, '0', 'damage'), [enemy(1)]));
  assert.equal(wounded.effects[0].damage, 27.5);
  const faster = [0, 1, 2].reduce(state => purchaseUpgrade(state, '0', 'speed'), base);
  const quickHits = stepBattle(withEnemies(faster, [enemy(1)]), 41).enemies[0];
  const slowHits = stepBattle(withEnemies(base, [enemy(1)]), 41).enemies[0];
  assert.equal(quickHits.hp, 900 - 22 * 8);
  assert.equal(slowHits.hp, 900 - 22 * 5);
});

test('射界跨一层道路邻格，实际攻击与符修可配格同步，体修仍在近格阻挡', () => {
  const base = battle(['body', 'talisman'], [1, 2]);
  const ranged = purchaseUpgrade(purchaseUpgrade(base, '0', 'range'), '1', 'range');
  assert.deepEqual(new Set(getSkillCells(ranged.units[0])), new Set([0, 1, 2, 3]));
  assert.deepEqual(new Set(getAttackCells(ranged.units[0], 11)), new Set([3, 7, 11, 12, 13, 14]));
  assert.equal(configureUnit(ranged, '0', { targetCell: 0 }), ranged);
  const chosen = configureUnit(ranged, '1', { targetCell: 12 });
  assert.equal(chosen.units[1].config.targetCell, 12);
  const stepped = stepBattle(withEnemies(chosen, [
    enemy(1, { cell: 0, controlTicks: 0 }), enemy(2, { cell: 12 }),
  ]));
  assert.equal(stepped.enemies.find(item => item.id === 1).progress, 0.1);
  assert.ok(stepped.effects.some(effect => effect.kind === 'attack' && effect.to.id === 1));
  assert.ok(stepped.effects.some(effect => effect.kind === 'talisman' && effect.to.id === 2));

  const mage = purchaseUpgrade(battle(['mage'], [1]), '0', 'range');
  const splashed = stepBattle(withEnemies(mage, [enemy(1, { cell: 3 }), enemy(2, { cell: 12 })]));
  assert.ok(getAttackCells(mage.units[0]).includes(12));
  assert.ok(splashed.effects.some(effect => effect.kind === 'attack' && effect.to.id === 2));
});

test('三种辅助各自增强技能，坦度提高最大生命并减免实际受击', () => {
  const array = purchaseUpgrade(battle(['array'], [1]), '0', 'support');
  const pulled = stepBattle(withEnemies(array, [1, 2, 3, 4].map(id => enemy(id, { controlTicks: 0 }))));
  assert.equal(pulled.effects.filter(effect => effect.kind === 'array').length, 4);
  assert.ok(pulled.enemies.every(item => item.controlTicks === 8));
  const talisman = configureUnit(purchaseUpgrade(battle(['talisman'], [1], 2), '0', 'support'), '0', { variant: 1 });
  const sealed = stepBattle(withEnemies(talisman, [enemy(1, { controlTicks: 0 })]));
  assert.equal(sealed.effects.find(effect => effect.kind === 'talisman').damage, 31.25);
  assert.equal(sealed.enemies[0].controlTicks, 25);

  const doctor = purchaseUpgrade(battle(['alchemist', 'body'], [0, 1]), '0', 'support');
  doctor.units[1].hp = 50;
  assert.equal(stepBattle(withEnemies(doctor, [enemy(1, { cell: 14 })])).units[1].hp, 93.75);
  const haste = configureUnit(doctor, '0', { tonic: 'haste' });
  assert.equal(stepBattle(withEnemies(haste, [enemy(1)])).units[0].hasteTicks, 56);

  const body = battle(['body'], [1]);
  body.units[0].hp -= 20;
  const tough = purchaseUpgrade(body, '0', 'tank');
  assert.equal(tough.units[0].maxHp, 252);
  assert.equal(tough.units[0].hp, 232);
  const hit = stepBattle(withEnemies(tough, [enemy(1, { controlTicks: 0 })]));
  assert.equal(hit.units[0].hp, 227.5);
});

test('御剑、传承、普攻末击累计发钱，漏怪与重复伤害不发钱，旧档可继续', () => {
  const base = battle(['sword'], [1], 4);
  delete base.kills;
  const start = withEnemies(base, [enemy(1, { cell: 4, hp: 100 }), enemy(2, { hp: 10 }),
    enemy(3, { cell: 2, hp: 100 }), enemy(4, { cell: 14, progress: 0.95, controlTicks: 0 })]);
  const sword = castSpell(start, 'sword', 4);
  assert.equal(sword.kills, 1);
  assert.equal(sword.stones, start.stones);
  const legacy = castLegacy(sword, '0');
  assert.equal(legacy.kills, 2);
  assert.equal(legacy.stones, start.stones);
  assert.equal(castLegacy(legacy, '0'), legacy);
  const last = stepBattle(legacy);
  assert.equal(last.kills, KILLS_PER_STONE);
  assert.equal(last.leaks.length, 1);
  assert.equal(last.stones, start.stones + 1 + WAVE_STONE_REWARD);
  assert.equal(last.phase, 'prepare');
  assert.equal(stepBattle(last), last);
});
