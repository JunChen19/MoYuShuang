import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyFormation, createBattle, getBattleUnitMaxHp, getNextRefinementPrice, getRefinementRank,
  getSpecializations, purchaseRefinement, purchaseSpecialization, purchaseUpgrade, startWave, stepBattle,
} from '../src/features/sect/combat.ts';
import { purchaseEconomy } from '../src/features/sect/stone-economy.ts';

function formation(roles) {
  const disciples = roles.map((role, index) => ({ id: String(index), name: role, role, realm: 0, branch: 0 }));
  return {
    ...applyFormation(createBattle(1, disciples), roles.map((_, index) => ({ discipleId: String(index), padId: index + 1 }))),
    stones: 100,
  };
}

function upgrade(state, type) {
  return [0, 1, 2].reduce((next, level) => purchaseUpgrade(next, '0', type, level), state);
}

function enemy(id, overrides = {}) {
  return {
    id, kind: 'mob', lane: 'north', cell: 1, progress: 0, hp: 900, maxHp: 900,
    shielded: false, castCell: null, castDone: true, castTicks: 0, controlTicks: 200,
    slowTicks: 0, immunityTicks: 0, cooldown: 0, lastHitTick: -100, ...overrides,
  };
}

function combat(state, enemies, ticks = 1) {
  return stepBattle({ ...startWave(state), spawns: [], enemies }, ticks);
}

test('六个职业各有两个专精，三级解锁，每战只选一次并随快照恢复', () => {
  for (const role of ['sword', 'mage', 'body', 'array', 'talisman', 'alchemist']) {
    const base = formation([role]);
    const [option, other] = getSpecializations(role);
    assert.equal(getSpecializations(role).length, 2);
    assert.equal(purchaseSpecialization(base, '0', option.id), base);
    const ready = upgrade(base, option.requires);
    const chosen = purchaseSpecialization(ready, '0', option.id);
    assert.equal(chosen.stones, ready.stones - option.cost);
    const saved = JSON.parse(JSON.stringify(chosen));
    assert.equal(saved.units[0].specialization, option.id);
    assert.equal(purchaseSpecialization(saved, '0', other.id), saved);
    assert.equal(createBattle(1, [saved.units[0].disciple]).units[0].specialization, undefined);
  }
});

test('剑修专精各自改变实战伤害，精炼增加基础普攻并拒绝重复等级', () => {
  const ready = upgrade(formation(['sword']), 'damage');
  const armored = enemy(1, { kind: 'shield', shielded: true });
  const pierce = purchaseSpecialization(ready, '0', 'sword-pierce');
  assert.equal(combat(pierce, [armored]).effects[0].damage, 38.5);
  assert.ok(combat(ready, [armored]).effects[0].damage < 38.5);
  const duel = purchaseSpecialization(ready, '0', 'sword-duel');
  const elite = enemy(1, { kind: 'breaker' });
  const attacks = combat(duel, [elite], 21);
  assert.ok(attacks.enemies[0].hp < combat(pierce, [elite], 21).enemies[0].hp);
  assert.equal(combat(duel, [enemy(1)]).effects[0].damage, combat(ready, [enemy(1)]).effects[0].damage);
  const refined = purchaseRefinement(ready, '0', 'damage', 0);
  assert.equal(refined.stones, ready.stones - 8);
  assert.equal(purchaseRefinement(refined, '0', 'damage', 0), refined);
  assert.equal(getRefinementRank(JSON.parse(JSON.stringify(refined)).units[0], 'damage'), 1);
  assert.ok(Math.abs(combat(refined, [enemy(1)]).effects[0].damage - (38.5 + 22 * 0.08)) < 1e-9);
});

test('法修余烬在后续步长跳伤，共鸣随同批目标数增伤', () => {
  const ready = upgrade(formation(['mage']), 'damage');
  const embers = purchaseSpecialization(ready, '0', 'mage-embers');
  const surge = purchaseSpecialization(ready, '0', 'mage-surge');
  const targets = [enemy(1), enemy(2)];
  assert.equal(combat(embers, targets, 6).effects.find(effect => effect.kind === 'burn').damage, 49 / 8);
  assert.ok(combat(surge, targets).effects[0].damage > combat(ready, targets).effects[0].damage);
});

test('体修专精影响拦截与反击，反击按真实伤害发放击杀', () => {
  const ready = upgrade(formation(['body']), 'tank');
  const wall = purchaseSpecialization(ready, '0', 'body-wall');
  const counter = purchaseSpecialization(ready, '0', 'body-counter');
  const targets = [1, 2, 3].map(id => enemy(id, { controlTicks: 0, hp: 15 }));
  assert.equal(combat(wall, targets).effects.filter(effect => effect.kind === 'enemy-attack').length, 3);
  assert.equal(combat(ready, targets).effects.filter(effect => effect.kind === 'enemy-attack').length, 2);
  assert.equal(combat(counter, targets).kills, 2);
});

test('辅助专精改变增伤、减速、符术目标及丹药和恢复', () => {
  const enemies = [enemy(1), enemy(2)];
  const array = upgrade(formation(['array', 'sword']), 'support');
  const amplify = purchaseSpecialization(array, '0', 'array-amplify');
  assert.ok(combat(amplify, enemies).effects.at(-1).damage > combat(array, enemies).effects.at(-1).damage);
  const slow = purchaseSpecialization(array, '0', 'array-slow');
  const moving = [enemy(1, { controlTicks: 0, immunityTicks: 50 })];
  assert.ok(combat(slow, moving).enemies[0].progress < combat(array, moving).enemies[0].progress);

  const talisman = upgrade(formation(['talisman']), 'support');
  const echo = purchaseSpecialization(talisman, '0', 'talisman-echo');
  const bind = purchaseSpecialization(talisman, '0', 'talisman-bind');
  assert.equal(combat(echo, enemies).effects.filter(effect => effect.kind === 'talisman').length, 2);
  assert.equal(combat(bind, [enemy(1, { controlTicks: 0 })]).enemies[0].controlTicks, 53);

  const alchemist = upgrade(formation(['alchemist']), 'support');
  const stock = purchaseSpecialization(alchemist, '0', 'alchemist-stock');
  const renewal = purchaseSpecialization(alchemist, '0', 'alchemist-renewal');
  assert.equal(startWave(stock).units[0].tonics, 5);
  const previous = renewal.units[0].hp - 20;
  const started = startWave({ ...renewal, units: [{ ...renewal.units[0], hp: previous }] });
  const healed = stepBattle({ ...started, tick: 49, spawns: [], enemies: [enemy(1)] });
  assert.ok(healed.units[0].hp > previous);
  assert.equal(healed.units[0].tonics, 3);
});

test('体魄精炼与法宝、词缀叠加，最大气血随复活和旧档保留', () => {
  const ready = upgrade(formation(['body']), 'tank');
  const wounded = {
    ...ready, augmentChoices: [{ id: 'health', wave: 3 }],
    units: ready.units.map(unit => ({ ...unit, disciple: { ...unit.disciple, artifact: { health: 1.2 } }, maxHp: 504, hp: 491 })),
  };
  const refined = purchaseRefinement(wounded, '0', 'health', 0);
  assert.equal(refined.units[0].maxHp, 535);
  assert.equal(refined.units[0].hp, 522);
  assert.equal(getBattleUnitMaxHp(refined, refined.units[0]), 535);
  const dead = { ...refined, units: [{ ...refined.units[0], hp: 0, padId: null }] };
  const saved = JSON.parse(JSON.stringify(dead));
  assert.equal(purchaseEconomy(saved, { kind: 'revive', discipleId: '0' }).units[0].hp, Math.round(535 * 0.6));
  assert.equal(getRefinementRank(ready.units[0], 'health'), 0);
  assert.deepEqual([0, 1, 2, 3, 4].map(getNextRefinementPrice), [8, 12, 18, 27, 41]);
  let rank = 0;
  while (getNextRefinementPrice(rank) !== null) assert.ok(Number.isSafeInteger(getNextRefinementPrice(rank++)));
  assert.ok(rank > 70);
  assert.equal(purchaseRefinement(ready, '0', 'damage'), ready);
});

test('落雷破盾、最多命中四名，消耗充能与冷却，击杀仅结算一次', () => {
  const ready = purchaseEconomy(formation([]), { kind: 'buildTrap', cell: 1, trapType: 'thunder' });
  const targets = [1, 2, 3, 4, 5].map(id => enemy(id, { hp: 42, shielded: true, bossShieldTicks: 50 }));
  const first = combat(ready, [...targets, enemy(6, { cell: 2 })]);
  assert.equal(ready.roadTraps[0].charges, 3);
  assert.deepEqual(first.roadTraps[0], { cell: 1, type: 'thunder', charges: 2, cooldown: 10 });
  assert.deepEqual(first.enemies.map(target => target.id), [6, 5]);
  assert.equal(first.kills, 4);
  assert.equal(first.stones, ready.stones + 1);
  assert.equal(first.effects.find(effect => effect.kind === 'trap').damage, 42 * 4);
  const resumed = JSON.parse(JSON.stringify(first));
  const cooling = stepBattle(resumed, 9);
  assert.equal(cooling.roadTraps[0].charges, 2);
  assert.equal(cooling.kills, 4);
  const second = stepBattle(cooling);
  assert.equal(second.roadTraps[0].charges, 1);
  assert.equal(second.kills, 5);
  assert.equal(second.stones, first.stones);
  assert.deepEqual(second, stepBattle(first, 10));
});

test('寒霜阵减速，旧战斗快照没有路阵字段仍可直接继续', () => {
  const oldSave = JSON.parse(JSON.stringify(formation([])));
  assert.equal(oldSave.roadTraps, undefined);
  const ready = purchaseEconomy(oldSave, { kind: 'buildTrap', cell: 1, trapType: 'frost' });
  const targets = [enemy(1, { controlTicks: 0 })];
  const frozen = combat(ready, targets, 2);
  const ordinary = combat(oldSave, targets, 2);
  assert.equal(frozen.roadTraps[0].charges, 2);
  assert.equal(frozen.enemies[0].trapSlowTicks, 29);
  assert.equal(frozen.enemies[0].hp, ordinary.enemies[0].hp);
  assert.ok(frozen.enemies[0].progress < ordinary.enemies[0].progress);
});
