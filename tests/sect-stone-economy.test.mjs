import assert from 'node:assert/strict';
import test from 'node:test';
import { createBattle, getGateMax, startWave } from '../src/features/sect/combat.ts';
import {
  applyAutoEconomy, configureAutoEconomy, getEconomyCost, getReviveCost, purchaseEconomy,
} from '../src/features/sect/stone-economy.ts';

function prepare(overrides = {}) {
  const disciple = { id: 'a', name: '甲', role: 'body', realm: 0, branch: 0 };
  return { ...createBattle(1, [disciple]), stones: 100, ...overrides };
}

const repair = { kind: 'repair' };
const revive = { kind: 'revive', discipleId: 'a' };
const replenish = { kind: 'replenish' };
const frost = cell => ({ kind: 'buildTrap', cell, trapType: 'frost' });
const refill = cell => ({ kind: 'refillTrap', cell });

test('山门每五波可修两次，耐久满或战斗中不可修', () => {
  const full = prepare();
  assert.equal(purchaseEconomy(full, repair), full);
  const initial = { ...full, gate: getGateMax(full) - 3 };
  const paid = purchaseEconomy(initial, repair);
  assert.equal(paid.stones, initial.stones - 8);
  assert.equal(paid.gate, initial.gate + 1);
  assert.deepEqual(initial.logs, []);
  const repairedTwice = purchaseEconomy(paid, repair);
  assert.equal(getEconomyCost({ ...repairedTwice, wave: 5 }, repair), null);
  const repairedNextBand = purchaseEconomy({ ...repairedTwice, wave: 6 }, repair);
  assert.equal(repairedNextBand.gate, getGateMax(full));
  assert.equal(repairedNextBand.economyUsage.repairs, 1);
  const active = { ...initial, phase: 'battle' };
  assert.equal(purchaseEconomy(active, repair), active);
});

test('救治保留倒地记录与强化，弟子恢复至六成气血并返回待布阵', () => {
  const initial = prepare({ fallen: [{ wave: 1, discipleId: 'a', name: '甲' }] });
  initial.units[0] = { ...initial.units[0], hp: 0, maxHp: 200, upgrades: { tank: 1 } };
  const rescued = purchaseEconomy(initial, revive);
  assert.equal(initial.units[0].hp, 0);
  assert.equal(rescued.units[0].hp, 120);
  assert.equal(rescued.units[0].padId, null);
  assert.deepEqual(rescued.units[0].upgrades, { tank: 1 });
  assert.equal(rescued.fallen, initial.fallen);
  assert.equal(rescued.stones, 80);
  const downAgain = { ...rescued, wave: 5, units: [{ ...rescued.units[0], hp: 0 }] };
  assert.equal(purchaseEconomy(downAgain, revive), downAgain);
  const nextBand = { ...downAgain, wave: 6 };
  assert.equal(getReviveCost(nextBand), 30);
  assert.equal(purchaseEconomy(nextBand, revive).stones, 50);
});

test('每波可补充两次真元，满真元时不消耗灵石', () => {
  const battle = prepare({ phase: 'battle', qi: 0 });
  const paid = purchaseEconomy(purchaseEconomy(battle, replenish), replenish);
  assert.equal(paid.qi, 2);
  assert.equal(paid.stones, 88);
  assert.equal(purchaseEconomy(paid, replenish), paid);
  const nextWave = { ...paid, wave: 2, qi: 3 };
  const full = purchaseEconomy(nextWave, replenish);
  assert.equal(full.qi, 4);
  assert.equal(full.economyUsage.qiPurchases, 1);
  assert.equal(purchaseEconomy(full, replenish), full);
});

test('路阵仅在备战时建于有效路格，同格不叠放，按缺失充能计费', () => {
  const initial = prepare();
  assert.equal(purchaseEconomy(initial, frost(15)), initial);
  assert.equal(purchaseEconomy(initial, frost(0.2)), initial);
  const placed = purchaseEconomy(initial, frost(14));
  assert.deepEqual(placed.roadTraps, [{ cell: 14, type: 'frost', charges: 3, cooldown: 0 }]);
  assert.equal(placed.stones, 92);
  assert.equal(purchaseEconomy(placed, frost(14)), placed);
  assert.equal(purchaseEconomy(placed, refill(14)), placed);
  const thunder = { kind: 'buildTrap', cell: 0, trapType: 'thunder' };
  const three = purchaseEconomy(purchaseEconomy(placed, thunder), frost(1));
  assert.equal(purchaseEconomy(three, frost(2)), three);
  const used = { ...three, roadTraps: three.roadTraps.map(trap => ({ ...trap, charges: 1 })) };
  const replenished = purchaseEconomy(used, refill(0));
  assert.equal(replenished.stones, three.stones - 7);
  assert.equal(replenished.roadTraps[1].charges, 3);
  assert.equal(used.roadTraps[1].charges, 1);
  const active = { ...used, phase: 'battle' };
  assert.equal(purchaseEconomy(active, refill(0)), active);
});

test('自动策略仅在备战执行选定强化和充能，保留预算且未启用时不支出', () => {
  const refine = (state, id, type) => {
    assert.equal(id, 'a');
    assert.equal(type, 'health');
    return state.stones >= 5 ? { ...state, stones: state.stones - 5 } : state;
  };
  const initial = prepare({ stones: 33, gate: 1, roadTraps: [{ cell: 14, type: 'frost', charges: 0, cooldown: 0 }] });
  assert.equal(applyAutoEconomy(initial, refine), initial);
  const configured = configureAutoEconomy(initial, { enabled: true, reserve: 20, discipleId: 'a', refinement: 'health', refillTraps: true });
  const paid = applyAutoEconomy(configured, refine);
  assert.equal(paid.stones, 20);
  assert.equal(paid.roadTraps[0].charges, 3);
  assert.equal(paid.gate, 1);
  assert.equal(initial.roadTraps[0].charges, 0);
  const active = { ...configured, phase: 'battle' };
  assert.equal(applyAutoEconomy(active, refine), active);
});


test('开战时自动精炼已布阵弟子，按当前阶梯计价并保留指定灵石', () => {
  const initial = prepare({ stones: 41 });
  initial.units[0] = { ...initial.units[0], padId: 2, upgrades: { tank: 3 } };
  const equipped = configureAutoEconomy(initial, { enabled: true, reserve: 20, discipleId: 'a', refinement: 'health' });
  const battle = startWave(equipped);
  assert.equal(battle.phase, 'battle');
  assert.equal(battle.stones, 21);
  assert.equal(battle.units[0].refinements.health, 2);
  assert.ok(battle.units[0].maxHp > initial.units[0].maxHp);
  assert.equal(equipped.units[0].refinements, undefined);
});
