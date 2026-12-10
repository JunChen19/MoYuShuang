import assert from 'node:assert/strict';
import test from 'node:test';
import { AUGMENTS, AUGMENT_PATHS, chooseAugment, getAugmentOffers, getRecommendedAugment } from '../src/features/sect/augments.ts';
import { applyFormation, createBattle, purchaseUpgrade, startWave, stepBattle } from '../src/features/sect/combat.ts';

const roster = role => [{ id: 'unit', name: '弟子', role, realm: 0, branch: 0 }];
const choice = (id, wave = 4) => ({ id, wave });
const draft = (wave, state) => ({ ...state, phase: 'prepare', wave, completedWaves: wave - 1 });

function target(id, hp = 200, controlTicks = 200) {
  return {
    id, kind: 'mob', lane: 'north', cell: 1, progress: 0, hp, maxHp: hp,
    shielded: false, castCell: null, castDone: true, castTicks: 0, controlTicks,
    slowTicks: 0, immunityTicks: 0, cooldown: 0, lastHitTick: -100,
  };
}

function battle(augmentChoices, enemies, role = 'sword') {
  const state = createBattle(1, roster(role), 'mountain');
  const deployed = applyFormation(state, [{ discipleId: 'unit', padId: 1 }]);
  return { ...startWave({ ...deployed, augmentChoices }), spawns: [], enemies };
}

test('新战局为全法修阵容提供流派，并优先提供同流派的后续增幅', () => {
  const starter = { frost: 'frost', burn: 'burn', barrier: 'barrier' };
  const followUp = { frost: 'frostShatter', burn: 'burnFlare', barrier: 'barrierEdge' };
  const capstone = { frost: 'frostLock', burn: 'burnSpread', barrier: 'barrierCycle' };
  const seen = new Set();
  for (let seed = 0; seed < 60; seed++) {
    const firstDraft = draft(4, createBattle(Math.imul(seed, 0x9e3779b9), roster('mage'), 'marsh'));
    const offers = getAugmentOffers(firstDraft);
    assert.equal(offers.length, 3);
    assert.ok(offers.every(offer => offer.id !== 'cleave'));
    assert.ok(offers.every(offer => !AUGMENT_PATHS[offer.id] || Object.values(starter).includes(offer.id)));
    const first = getRecommendedAugment(firstDraft, offers);
    const path = AUGMENT_PATHS[first.id];
    assert.equal(first.id, starter[path]);
    seen.add(path);
    const secondDraft = draft(7, chooseAugment(firstDraft, first));
    const secondOffers = getAugmentOffers(secondDraft);
    assert.deepEqual(getAugmentOffers(JSON.parse(JSON.stringify(secondDraft))), secondOffers);
    const second = getRecommendedAugment(secondDraft, secondOffers);
    assert.equal(second.id, followUp[path]);
    const thirdDraft = draft(10, chooseAugment(secondDraft, second));
    assert.equal(getRecommendedAugment(thirdDraft, getAugmentOffers(thirdDraft)).id, capstone[path]);
  }
  assert.equal(seen.size, 3);
});

test('最多兼修两系，另一系终式锁定后无尽仍提供三个通用增幅', () => {
  const paths = ['frost', 'frostShatter', 'frostLock', 'barrier'];
  const common = Object.keys(AUGMENTS).filter(id => !AUGMENT_PATHS[id] && id !== 'cleave');
  const augmentChoices = [...common, ...paths].map((id, index) => choice(id, (index + 1) * 3 + 1));
  const initial = { ...createBattle(138, roster('mage'), 'endless'), augmentChoices };
  const pending = draft(37, initial);
  const offers = getAugmentOffers(pending);
  assert.equal(offers.length, 3);
  assert.deepEqual(offers.filter(offer => AUGMENT_PATHS[offer.id]), [{ id: 'barrierEdge' }]);
  for (let seed = 1; seed <= 40; seed++) {
    const candidate = { ...pending, seed: Math.imul(seed, 0x9e3779b9) >>> 0 };
    assert.equal(chooseAugment(candidate, { id: 'burn' }), candidate);
  }
  const specialized = draft(40, chooseAugment(pending, { id: 'barrierEdge' }));
  const repeats = getAugmentOffers(specialized);
  assert.equal(repeats.length, 3);
  assert.equal(new Set(repeats.map(offer => offer.id)).size, 3);
  assert.ok(repeats.every(offer => common.includes(offer.id)));
  assert.equal(chooseAugment(specialized, { id: 'barrierCycle' }), specialized);
  assert.deepEqual(getAugmentOffers(JSON.parse(JSON.stringify(specialized))), repeats);
});

test('旧存档按相同种子重现原版候选，且不会出现新流派', () => {
  const state = draft(4, { ...createBattle(17, roster('sword'), 'marsh'), buildVersion: undefined });
  assert.deepEqual(getAugmentOffers(state), [
    { id: 'health' }, { id: 'slow' }, { id: 'speed' },
  ]);
});

test('寒霜在命中后生效，减速叠加且碎霜只强化已挂霜的目标', () => {
  const enemies = [target(1, 200, 0)];
  const baseline = stepBattle(battle([], enemies));
  const first = stepBattle(battle([choice('frost'), choice('frostShatter'), choice('frostLock')], enemies));
  assert.equal(first.enemies[0].hp, baseline.enemies[0].hp);
  assert.equal(first.enemies[0].frostUntil, 25);
  const second = stepBattle(first);
  const normalSecond = stepBattle(baseline);
  const normalMovement = normalSecond.enemies[0].progress - baseline.enemies[0].progress;
  assert.ok(Math.abs(second.enemies[0].progress - first.enemies[0].progress - 0.65 * normalMovement) < 1e-10);
  assert.equal(stepBattle(second, 9).enemies[0].hp, 200 - 22 - 22 * 1.25);
});

test('灼烧击杀只算一次，同格传播最多两个且不会自行连续传递', () => {
  const running = battle([choice('burn'), choice('burnFlare'), choice('burnSpread')], [
    target(1, 24), target(2, 7), target(3), target(4), { ...target(5), cell: 11 },
  ]);
  const first = stepBattle(running);
  assert.equal(first.enemies.find(enemy => enemy.id === 1).hp, 2);
  assert.equal(first.enemies.find(enemy => enemy.id === 1).burnUntil, 21);
  first.units[0].cooldown = 100;
  const spread = stepBattle(first, 5);
  assert.equal(spread.kills, 1);
  assert.deepEqual(spread.enemies.toSorted((a, b) => a.id - b.id).map(enemy => [enemy.id, enemy.burnNextTick]), [
    [2, 11], [3, 11], [4, undefined], [5, undefined],
  ]);
  assert.equal(spread.effects.filter(effect => effect.kind === 'burn' && effect.defeated).length, 1);
  const next = stepBattle(JSON.parse(JSON.stringify(spread)), 5);
  assert.equal(next.kills, 2);
  assert.equal(next.enemies.find(enemy => enemy.id === 4).burnUntil, undefined);
});

test('金甲保护驻阵弟子，提升护盾内普攻且到期重新补充', () => {
  const running = battle([choice('barrier'), choice('barrierEdge'), choice('barrierCycle')], [target(1)]);
  assert.equal(running.units[0].barrier, 45);
  const initial = stepBattle(running);
  assert.equal(initial.enemies[0].hp, 200 - 22 * 1.22);
  initial.units[0].barrier = 0;
  assert.equal(stepBattle(initial, 10).enemies[0].hp, 200 - 22 * 1.22 - 22);
  initial.units[0].cooldown = 500;
  const refreshed = stepBattle(initial, 119);
  assert.equal(refreshed.units[0].barrier, 45);
  assert.equal(refreshed.units[0].barrierTicks, 120);
});

test('灼烧记录命中时的强化威力', () => {
  const initial = battle([choice('burn')], [target(1, 1000)]);
  const upgraded = purchaseUpgrade({ ...initial, stones: 20 }, 'unit', 'damage');
  const normal = stepBattle(initial, 6);
  const enhanced = stepBattle(upgraded, 6);
  const burnDamage = state => state.effects.find(effect => effect.kind === 'burn').damage;
  assert.ok(Math.abs(burnDamage(normal) - 22 * 0.18) < 1e-9);
  assert.ok(Math.abs(burnDamage(enhanced) - 22 * 1.25 * 0.18) < 1e-9);
});
