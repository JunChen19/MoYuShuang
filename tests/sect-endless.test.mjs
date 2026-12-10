import assert from 'node:assert/strict';
import test from 'node:test';
import { AUGMENTS, augmentMultiplier, isSynergyAugment } from '../src/features/sect/augments.ts';
import { getCampaignMaterials, getStage, isStageId } from '../src/features/sect/campaign.ts';
import { getEndlessEnemyScale, makeCampaignWave, MAX_ENDLESS_WAVE_ENEMIES } from '../src/features/sect/combat-data.ts';
import {
  applyFormation, castSpell, chooseAugment, createBattle, getAugmentOffers, getGateMax,
  getPreview, getSwordDamage, purchaseUpgrade, retreatBattle, startWave, stepBattle,
} from '../src/features/sect/combat.ts';

const roles = (...roster) => roster.map((role, index) => ({ id: String(index), name: role, role, realm: 4, branch: 0 }));

test('无尽波表随种子和波数变化，每五波有首领并限制同波人数', () => {
  assert.equal(isStageId('endless'), true);
  assert.equal(getStage('endless').waveCount, Infinity);
  const count = plan => plan.groups.reduce((total, group) => total + group.count, 0);
  const plan = wave => makeCampaignWave('endless', 12345, wave);
  assert.equal(new Set(Array.from({ length: 12 }, (_, seed) =>
    JSON.stringify(makeCampaignWave('endless', seed, 9).groups))).size, 12);
  assert.ok(count(plan(10)) > count(plan(1)));
  for (let wave = 1; wave <= 600; wave++) {
    assert.ok(count(plan(wave)) <= MAX_ENDLESS_WAVE_ENEMIES);
    assert.equal(plan(wave).groups.some(group => group.kind === 'boss'), wave % 5 === 0);
  }
  for (const stat of ['health', 'speed', 'damage']) {
    assert.ok(getEndlessEnemyScale(40)[stat] > getEndlessEnemyScale(10)[stat]);
    assert.ok(getEndlessEnemyScale(10)[stat] > getEndlessEnemyScale(1)[stat]);
  }
  const reloaded = JSON.parse(JSON.stringify({ ...createBattle(12345, [], 'endless'), wave: 51 }));
  delete reloaded.encounterVersion;
  assert.deepEqual(getPreview(reloaded), plan(51));
});

test('无尽模式通过战役末波后仍可继续，撤阵只结算已守波数且可在战斗中结算', () => {
  const preparing = createBattle(0, [], 'endless');
  const active = { ...startWave(preparing), wave: 15, completedWaves: 14 };
  const next = stepBattle({ ...active, spawns: [] });
  assert.equal(next.phase, 'prepare');
  assert.equal(next.wave, 16);
  for (const state of [preparing, active, next]) {
    const retreated = retreatBattle(state);
    assert.equal(retreated.phase, 'lost');
    assert.equal(retreated.retreated, true);
    assert.equal(retreated.completedWaves, state.completedWaves);
    assert.equal(retreated.gate, state.gate);
    assert.equal(retreatBattle(retreated), retreated);
    assert.equal(startWave(retreated), retreated);
  }
  const finite = createBattle(0, [], 'citadel');
  assert.equal(retreatBattle(finite), finite);
  assert.equal(getCampaignMaterials('endless', false, 0, 8), 0);
  assert.equal(getCampaignMaterials('endless', false, 4, 0), 4);
  assert.equal(getCampaignMaterials('endless', false, 5, 8), 7);
  assert.equal(getCampaignMaterials('endless', false, 15, 0), 21);
});

test('无尽增幅可在首轮之后继续择取，状态紧凑且叠加逐次递减', () => {
  const baseAugments = Object.keys(AUGMENTS).filter(id => !isSynergyAugment(id));
  const chosen = [...baseAugments, 'frost', 'frostShatter', 'frostLock', 'barrier', 'barrierEdge'].map((id, index) =>
    ({ id, wave: (index + 1) * 3 + 1, ...(id === 'cleave' && { discipleId: '0' }) }));
  const completedWaves = (chosen.length + 1) * 3;
  let state = { ...createBattle(1, roles('sword'), 'endless'), wave: completedWaves + 1, completedWaves, augmentChoices: chosen };
  const offers = getAugmentOffers(state);
  assert.equal(offers.length, 3);
  assert.deepEqual(getAugmentOffers(JSON.parse(JSON.stringify(state))), offers);
  assert.equal(startWave(state), state);
  state = chooseAugment(state, offers[0]);
  assert.equal(getAugmentOffers(state).length, 0);
  assert.equal(startWave(state).phase, 'battle');
  for (let wave = completedWaves + 4; wave < 400; wave += 3) {
    state = { ...state, wave, completedWaves: wave - 1 };
    state = chooseAugment(state, getAugmentOffers(state)[0]);
  }
  assert.equal(state.augmentChoices.length, chosen.length);
  assert.ok(augmentMultiplier(state, 'speed') <= 1.4);
  assert.ok(augmentMultiplier(state, 'slow') >= 0.7);
});

test('常驻建筑和装备加成进入战斗，并在续局与临阵升级中延续', () => {
  const disc = { ...roles('sword')[0], realm: 0, artifact: { damage: 1.3, health: 1.2, lifesteal: 0.2, slow: 0.2 } };
  const initial = createBattle(0, [disc], 'endless', { damage: 1.1, health: 1.1, gate: 2 });
  assert.equal(initial.gate, 10);
  assert.equal(getGateMax(JSON.parse(JSON.stringify(initial))), 10);
  assert.equal(initial.units[0].hp, 172);
  const deployed = applyFormation(initial, [{ discipleId: disc.id, padId: 11 }]);
  assert.equal(purchaseUpgrade(deployed, disc.id, 'tank').units[0].maxHp, 206);
  assert.equal(getSwordDamage(initial), 132);

  const started = startWave(deployed);
  const enemy = { id: 100, kind: 'mob', progress: 0, cell: 13, lane: 'middle', hp: 90, maxHp: 90,
    castCell: null, castDone: false, castTicks: 0, shielded: false, cooldown: 0, controlTicks: 0, slowTicks: 0,
    immunityTicks: 0, lastHitTick: -100 };
  const fought = stepBattle({ ...started, units: [{ ...started.units[0], hp: 100 }], enemies: [enemy] });
  assert.ok(Math.abs(fought.enemies[0].hp - (90 - 22 * 1.1 * 1.3)) < 1e-9);
  assert.ok(Math.abs(fought.units[0].hp - (100 + 22 * 1.1 * 1.3 * 0.2)) < 1e-9);
  assert.equal(fought.enemies[0].artifactSlow, 0.2);
  const resumed = stepBattle(JSON.parse(JSON.stringify(fought)));
  assert.ok(Math.abs(resumed.enemies[0].progress - 0.18) < 1e-9);
});

function defend(roster, legacy = false) {
  const positions = roster.map(({ id }, index) => ({ discipleId: id, padId: [11, 9, 10][index] }));
  const initial = createBattle(0, roster, 'endless');
  if (legacy) {
    delete initial.encounterVersion;
    delete initial.buildVersion;
  }
  let state = applyFormation(initial, positions);
  const waveLimit = legacy ? 45 : 120;
  while (state.phase === 'prepare' && state.wave <= waveLimit) {
    const offers = getAugmentOffers(state);
    if (offers.length) state = chooseAugment(state, offers.find(offer => offer.id === 'damage') ?? offers[0]);
    for (const type of ['range', 'damage', 'speed', 'tank']) {
      for (const { id } of roster) {
        for (let level = 0; level < 3; level++) state = purchaseUpgrade(state, id, type, level);
      }
    }
    state = startWave(state);
    for (let tick = 0; state.phase === 'battle' && tick < 900; tick++) {
      state = stepBattle(state);
      if (state.enemies.some(enemy => enemy.cell === 14 && enemy.progress > 0.5 &&
        enemy.hp <= getSwordDamage(state) * (enemy.kind === 'warden' ? 0.5 : 1))) {
        state = castSpell(state, 'sword', 14);
      }
    }
  }
  return state;
}

test('同一种子强化三剑修比单人守得更久，满境阵容仍终会失守', () => {
  const solo = defend(roles('sword'), true);
  const trio = defend(roles('sword', 'sword', 'sword'), true);
  assert.equal(solo.phase, 'lost');
  assert.equal(trio.phase, 'lost');
  assert.ok(solo.units[0].upgrades.damage === 3);
  assert.ok(trio.completedWaves > solo.completedWaves);
  assert.ok(trio.completedWaves > 15);
});

test('无尽战术波与流派增幅叠加，三人仍比单人守得更久且终会失守', () => {
  const solo = defend(roles('sword'));
  const trio = defend(roles('sword', 'sword', 'sword'));
  assert.equal(solo.phase, 'lost');
  assert.equal(trio.phase, 'lost');
  assert.ok(trio.completedWaves > solo.completedWaves);
});
