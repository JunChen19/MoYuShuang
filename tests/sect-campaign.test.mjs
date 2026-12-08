import assert from 'node:assert/strict';
import test from 'node:test';
import { STAGES, getCampaignMaterials } from '../src/features/sect/campaign.ts';
import { makeCampaignWave } from '../src/features/sect/combat-data.ts';
import {
  applyFormation, castSpell, chooseAugment, createBattle, getAugmentOffers, getPreview,
  getUpgradeLevel, purchaseUpgrade, startWave, stepBattle,
} from '../src/features/sect/combat.ts';

const roster = (roles, realm = 0) => roles.map((role, index) => ({
  id: String(index), name: role, role, realm, branch: 0,
}));

function deploy(state, pads) {
  return applyFormation(state, pads.map((padId, index) => ({ discipleId: String(index), padId })));
}

function enemy(kind, cell, overrides = {}) {
  return {
    id: 1, kind, lane: 'north', cell, progress: 0, hp: 180, maxHp: 180, shielded: false,
    castCell: null, castDone: true, castTicks: 0, controlTicks: 0, slowTicks: 0,
    immunityTicks: 0, cooldown: 0, lastHitTick: -100, ...overrides,
  };
}

test('关卡各有独立波表，补给和历练材料随关卡进度变化', () => {
  assert.deepEqual(STAGES.map(stage => stage.waveCount), [8, 12, 15]);
  for (const stage of STAGES) {
    const plans = Array.from({ length: stage.waveCount }, (_, i) => makeCampaignWave(stage.id, 1, i + 1));
    assert.equal(new Set(plans.map(plan => plan.title)).size > 1, true);
    assert.ok(new Set(plans.map(plan => JSON.stringify(plan.supply))).size >= 6);
    assert.ok(plans.every(plan => plan.groups.length > 0));
    assert.equal(makeCampaignWave(stage.id, 1, stage.waveCount + 1), null);
    assert.equal(getCampaignMaterials(stage.id, true, stage.waveCount, 8), stage.clearMaterials + 2);
    assert.equal(getCampaignMaterials(stage.id, true, stage.waveCount, 5), stage.clearMaterials + 1);
    assert.equal(getCampaignMaterials(stage.id, true, stage.waveCount, 4), stage.clearMaterials);
    assert.equal(getCampaignMaterials(stage.id, false, stage.waveCount - 1, 0), stage.partialMaterials);
    assert.equal(getCampaignMaterials(stage.id, false, 0, 0), 0);
  }
});

test('暮潮泽和赤霄关的种子改变援兵到达时段及构成，快照保留预告对应的出兵队列', () => {
  for (const stage of ['marsh', 'citadel']) {
    const variants = new Set();
    for (let seed = 0; seed < 16; seed++) {
      const wave = 8;
      const setup = { ...createBattle(seed, [], stage), wave, completedWaves: wave - 1 };
      const preview = getPreview(setup);
      const relief = preview.groups.find(group => group.intervalMs === 2400);
      assert.ok(relief);
      variants.add(`${relief.lane}-${relief.kind}-${relief.firstMs}`);
      assert.deepEqual(getPreview(JSON.parse(JSON.stringify(setup))), preview);
      assert.ok(startWave(setup).spawns.some(spawn =>
        spawn.tick === relief.firstMs / 100 && spawn.kind === relief.kind && spawn.lane === relief.lane));
    }
    assert.ok(variants.size > 3);
  }
});

test('结波实收补给与预告数值一致，并受真元和生命上限约束', () => {
  const prepared = deploy(createBattle(0, roster(['body']), 'marsh'), [11]);
  const supply = getPreview(prepared).supply;
  const started = startWave(prepared);
  const units = [{ ...started.units[0], hp: 60 }];
  const supplied = stepBattle({ ...started, qi: 3.5, units, spawns: [] });
  assert.equal(supplied.phase, 'prepare');
  assert.equal(supplied.stones, prepared.stones + supply.stones);
  assert.equal(supplied.qi, 4);
  assert.equal(supplied.units[0].hp, 60 + Math.round(units[0].maxHp * supply.healPercent / 100));
  assert.match(supplied.logs.at(-1).text, /真元 \+0\.5/);
});

test('深泥、浅滩和下坡应用于不同路段', () => {
  const marsh = { ...startWave(createBattle(0, [], 'marsh')), spawns: [] };
  const west = stepBattle({ ...marsh, enemies: [enemy('mob', 0)] });
  const east = stepBattle({ ...marsh, enemies: [enemy('mob', 8, { lane: 'south' })] });
  const citadel = { ...startWave(createBattle(0, [], 'citadel')), spawns: [] };
  const lower = stepBattle({ ...citadel, enemies: [enemy('mob', 12)] });
  assert.ok(Math.abs(west.enemies[0].progress - 0.08) < 1e-9);
  assert.ok(Math.abs(east.enemies[0].progress - 0.115) < 1e-9);
  assert.ok(Math.abs(lower.enemies[0].progress - 0.118) < 1e-9);
});

test('斥候受减速影响更重，镇符卫抵抗法伤，破阵兽绕过阻挡且损门三点', () => {
  const base = { ...startWave(deploy(createBattle(1, roster(['body']), 'citadel'), [11])), spawns: [] };
  const slowed = stepBattle({ ...base, enemies: [enemy('runner', 0, { slowTicks: 5 })] });
  assert.ok(Math.abs(slowed.enemies[0].progress - 0.062) < 1e-9);
  const warden = castSpell({ ...base, enemies: [enemy('warden', 0)] }, 'sword', 0);
  assert.equal(warden.enemies[0].hp, 120);
  const beasts = stepBattle({ ...base, enemies: [
    enemy('siege', 13, { progress: 0.5 }),
    enemy('siege', 14, { id: 2, progress: 0.95 }),
    enemy('mob', 13, { id: 3, progress: 0.25 }),
  ] });
  assert.equal(beasts.gate, 5);
  assert.ok(beasts.enemies.find(candidate => candidate.id === 1).progress > 0.5);
  assert.equal(beasts.enemies.find(candidate => candidate.id === 3).progress, 0.25);
});

test('普通法修的法伤受镇符卫抗性影响，破抗印削减该抗性', () => {
  const base = { ...startWave(deploy(createBattle(0, roster(['mage']), 'marsh'), [11])), spawns: [] };
  const hpAfter = (markTicks) => stepBattle({ ...base, enemies: [enemy('warden', 13, { markTicks, markBonus: 0.2 })] }).enemies[0].hp;
  assert.equal(hpAfter(0), 180 - 28 * 0.5);
  assert.equal(hpAfter(10), 180 - 28 * 0.75 * 1.2);
});

for (const { id, name, waveCount } of STAGES) {
  test(name + '按正常升级和增益流程可守完全程', () => {
    for (const seed of [0, 1, 4]) {
      const opening = id === 'mountain';
      const units = opening ? roster(['sword', 'sword', 'sword']) : roster(['sword', 'mage', 'talisman', 'array'], 1);
      let state = deploy(createBattle(seed, units, id), opening ? [9, 10, 11] : [11, 9, 10, 5]);
      for (let wave = 1; wave <= waveCount && state.phase === 'prepare'; wave++) {
        const offers = getAugmentOffers(state);
        if (offers.length) state = chooseAugment(state, offers.find(offer => offer.id === 'damage') ?? offers[0]);
        for (let level = 0; level < 3; level++) {
          for (const type of ['range', 'damage', 'speed']) {
            for (const unit of state.units) {
              if (getUpgradeLevel(unit, type) === level) state = purchaseUpgrade(state, unit.disciple.id, type, level);
            }
          }
        }
        state = startWave(state);
        assert.equal(state.phase, 'battle');
        for (let tick = 0; tick < 900 && state.phase === 'battle'; tick++) {
          state = stepBattle(state);
          if (state.enemies.some(enemy => enemy.cell === 14 && enemy.progress > 0.45 &&
            enemy.hp <= (enemy.kind === 'warden' ? 60 : 120))) state = castSpell(state, 'sword', 14);
        }
      }
      assert.equal(state.phase, 'won');
      assert.equal(state.completedWaves, waveCount);
    }
  });
}
