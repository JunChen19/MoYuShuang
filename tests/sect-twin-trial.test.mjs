import assert from 'node:assert/strict';
import test from 'node:test';
import { getCampaignMaterials, getStage, isStageId } from '../src/features/sect/campaign.ts';
import { CELLS, makeCampaignWave } from '../src/features/sect/combat-data.ts';
import {
  applyFormation, configureUnit, createBattle, createTwinTrialRetry, getFormationCost, getPreview, resetTwinTrial, startWave, stepBattle,
} from '../src/features/sect/combat.ts';
import { isTwinTrialClear, TRIAL_SEED, TRIAL_STAGE_ID } from '../src/features/sect/twin-trial.ts';

const roster = (...roles) => roles.map((role, index) => ({ id: String(index), name: role, role, realm: 0, branch: 0 }));
const trial = (...roles) => createBattle(42, roster(...roles), TRIAL_STAGE_ID);
const formation = (...pads) => pads.map((padId, index) => ({ discipleId: String(index), padId }));

test('试炼固定种子且仅北盾南潮一波，不结算常规材料', () => {
  assert.ok(isStageId(TRIAL_STAGE_ID));
  assert.equal(getStage(TRIAL_STAGE_ID).waveCount, 1);
  assert.equal(getCampaignMaterials(TRIAL_STAGE_ID, true, 1, 8), 0);
  assert.equal(getCampaignMaterials(TRIAL_STAGE_ID, false, 0, 0), 0);
  const state = trial('sword');
  assert.equal(state.seed, TRIAL_SEED);
  assert.equal(state.stones, 0);
  const wave = getPreview(state);
  assert.deepEqual(wave, makeCampaignWave(TRIAL_STAGE_ID, 123456789, 1));
  assert.ok(wave.groups.every(group =>
    (group.lane === 'north' && group.kind === 'shield') || (group.lane === 'south' && group.kind === 'mob')));
  assert.equal(getPreview(state, 1), null);
});

test('全宗可选，试炼备战可免费重排、替换、下阵并限制三席', () => {
  const prepare = trial('sword', 'mage', 'body', 'array', 'talisman', 'alchemist');
  assert.equal(prepare.units.length, 6);
  assert.equal(startWave(prepare), prepare);
  assert.equal(getFormationCost(prepare, formation(0, 1, 2, 3)), null);
  assert.equal(getFormationCost(prepare, formation(0, 0)), null);
  assert.equal(getFormationCost(prepare, formation(0, 1, 2)), 0);
  let state = applyFormation(prepare, formation(0, 1, 2));
  const replace = [{ discipleId: '0', padId: null }, { discipleId: '5', padId: 0 }];
  state = applyFormation(state, replace);
  for (const padId of [3, 4, 5]) {
    state = applyFormation(state, [{ discipleId: '5', padId }]);
  }
  assert.deepEqual(state.units.map(unit => unit.padId), [null, 1, 2, null, null, 5]);
  assert.equal(state.stones, 0);
  const started = startWave(state);
  assert.equal(applyFormation(started, [{ discipleId: '5', padId: null }]), started);
  const campaign = applyFormation(createBattle(42, roster('sword'), 'mountain'), formation(0));
  assert.equal(getFormationCost(campaign, formation(null)), null);
});

test('重试重置战斗并复原开战阵位，倒地时被清空的阵位也会复原', () => {
  const start = startWave({ ...applyFormation(trial('sword', 'body'), formation(1, 8)), speed: 3 });
  const failed = {
    ...start, phase: 'lost', gate: 0, qi: 0, completedWaves: 0, tick: 400, elapsedTicks: 400,
    units: [start.units[0], { ...start.units[1], hp: 0, padId: null }],
  };
  const retried = resetTwinTrial(JSON.parse(JSON.stringify(failed)));
  assert.equal(retried.phase, 'prepare');
  assert.equal(retried.elapsedTicks, 0);
  assert.equal(retried.speed, 3);
  assert.equal(retried.seed, TRIAL_SEED);
  assert.equal(retried.gate, start.gate);
  assert.equal(retried.qi, start.qi);
  assert.equal(retried.units[1].hp, retried.units[1].maxHp);
  assert.deepEqual(retried.units.map(unit => unit.padId), [1, 8]);
  assert.deepEqual(startWave(retried).spawns, start.spawns);
});

test('基础三剑和混合阵容都能守住两路，漏门不解锁招式', () => {
  for (const [roles, pads] of [
    [['sword', 'sword', 'sword'], [1, 8, 11]],
    [['sword', 'mage', 'talisman'], [9, 10, 11]],
  ]) {
    const prepared = applyFormation(trial(...roles), formation(...pads));
    let state = startWave(prepared);
    while (state.phase === 'battle' && state.elapsedTicks < 700) state = stepBattle(state, 20);
    assert.equal(isTwinTrialClear(state), true);
    assert.equal(state.stones, 0);
    assert.ok(state.elapsedTicks > 500 && state.elapsedTicks < 650);
    assert.equal(isTwinTrialClear({ ...state, stageId: 'mountain' }), false);
    assert.equal(isTwinTrialClear({ ...state, gate: 7, leaks: [{ lane: 'south' }] }), false);
  }
});

function enemy(id, kind, cell, progress) {
  return {
    id, kind, lane: 'north', cell, progress, hp: 180, maxHp: 180, shielded: kind === 'shield',
    castCell: null, castDone: true, castTicks: 0, controlTicks: 0, slowTicks: 0,
    immunityTicks: 0, cooldown: 0, lastHitTick: -100,
  };
}

test('最后一名漏敌只计实际损失的山门耐久，并归入来路', () => {
  const prepared = applyFormation(trial('sword'), formation(0));
  const started = startWave(prepared);
  const gateCell = CELLS.findIndex(cell => cell.next === null);
  assert.ok(gateCell >= 0);
  const leaker = enemy(1, 'shield', gateCell, 0.99);
  const failed = stepBattle({ ...started, gate: 1, enemies: [leaker], spawns: [] });
  assert.equal(failed.phase, 'lost');
  assert.deepEqual(failed.leaks, [{ wave: 1, lane: 'north', kind: 'shield', damage: 1, elapsedTicks: 1 }]);
});

function attack(roles, technique, enemies) {
  const disciples = roster(...roles).map(disciple => ({ ...disciple, technique }));
  const initial = startWave(applyFormation(createBattle(1, disciples, 'citadel'), formation(1)));
  return stepBattle({ ...initial, enemies, spawns: [] });
}

function hit(roles, technique, enemies) {
  return attack(roles, technique, enemies).enemies.map(enemy => 180 - enemy.hp);
}

test('破阵式使普通攻击优先攻击带盾目标，以无盾伤害换部分穿盾', () => {
  const crowded = [enemy(1, 'mob', 2, 0.2), enemy(2, 'shield', 1, 0.2)];
  assert.deepEqual(hit(['sword'], undefined, crowded), [22, 0]);
  const [mob, shield] = hit(['sword'], 'sunder', crowded);
  assert.equal(mob, 0);
  assert.ok(Math.abs(shield - 22 * (0.65 + 0.35 * 0.65)) < 1e-9);
  assert.ok(Math.abs(hit(['sword'], 'sunder', crowded.slice(0, 1))[0] - 22 * 0.85) < 1e-9);
  const [mageMob, mageShield] = hit(['mage'], 'sunder', crowded);
  assert.ok(Math.abs(mageMob - 28 * 0.85) < 1e-9);
  assert.ok(Math.abs(mageShield - 28 * (0.65 + 0.35 * 0.65)) < 1e-9);
});

test('破阵式特效仅标记普攻命中的带盾目标，法修逐个落点判断', () => {
  const enemies = [enemy(1, 'mob', 2, 0.2), enemy(2, 'shield', 1, 0.2)];
  const getFlags = state => state.effects.map(effect => [effect.to.id, effect.sunderHit]);
  assert.deepEqual(getFlags(attack(['mage'], 'sunder', enemies)), [[1, undefined], [2, true]]);
  assert.deepEqual(getFlags(attack(['mage'], undefined, enemies)), [[1, undefined], [2, undefined]]);
});

test('从宗门再进入试炼会采用新装备变式，局内重试保留开战变式', () => {
  const disciple = { ...roster('mage')[0], realm: 3, variant: 1 };
  const prepared = applyFormation(createBattle(42, [disciple], TRIAL_STAGE_ID), formation(10));
  const started = startWave(configureUnit(prepared, disciple.id, { variant: 0 }));
  assert.equal(resetTwinTrial(started).units[0].config.variant, 0);
  const reentered = createTwinTrialRetry(started, [{ ...disciple, variant: 0, technique: 'sunder' }]);
  assert.equal(reentered.units[0].config.variant, 0);
  assert.equal(reentered.units[0].disciple.technique, 'sunder');
  const reenteredAgain = createTwinTrialRetry(reentered, [disciple]);
  assert.equal(reenteredAgain.units[0].config.variant, 1);
});

test('漏敌复盘记录模拟时间且保留实际扣减', () => {
  let state = startWave(applyFormation(trial('sword'), formation(0)));
  for (let step = 0; step < 4000 && state.phase === 'battle'; step++) state = stepBattle(state);
  assert.ok(state.leaks.length > 0);
  assert.ok(state.leaks.every(leak => Number.isInteger(leak.elapsedTicks) && leak.elapsedTicks > 0));
  assert.deepEqual(state.leaks.map(leak => leak.elapsedTicks), state.leaks.map(leak => leak.elapsedTicks).sort((a, b) => a - b));
  assert.equal(state.leaks.reduce((sum, leak) => sum + leak.damage, 0), trial('sword').gate - state.gate);
});

test('出场时间表的数量与首末模拟秒数对应实际开战队列', async () => {
  const { getEnemySchedule } = await import('../src/features/sect/enemy-schedule.ts');
  const prepared = applyFormation(trial('sword'), formation(0));
  const preview = getPreview(prepared);
  const started = startWave(prepared);
  const schedule = getEnemySchedule(preview);
  assert.equal(schedule.reduce((sum, group) => sum + group.count, 0), started.spawns.length);
  schedule.forEach((group, index) => {
    const source = preview.groups[index];
    const expectedTicks = Array.from({ length: source.count }, (_, n) => (source.firstMs + n * source.intervalMs) / 100);
    expectedTicks.forEach(tick => assert.ok(started.spawns.some(spawn => spawn.tick === tick && spawn.kind === group.kind && spawn.lane === group.lane)));
    assert.equal(group.firstSeconds, Math.min(...expectedTicks) / 10);
    assert.equal(group.lastSeconds, Math.max(...expectedTicks) / 10);
  });
});
