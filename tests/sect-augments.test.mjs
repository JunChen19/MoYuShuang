import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyFormation, castSpell, chooseAugment, createBattle, getAugmentOffers, getPreview, purchaseUpgrade, startWave, stepBattle,
} from '../src/features/sect/combat.ts';

const roster = roles => roles.map((role, index) => ({
  id: String(index), name: role + index, role, realm: 0, branch: 0,
}));

function stage(seed, roles) {
  return createBattle(seed, roster(roles), 'mountain');
}

function augment(state, id, discipleId) {
  return { ...state, augmentChoices: [...(state.augmentChoices ?? []), { id, discipleId, wave: 4 }] };
}

function enemy(id, overrides = {}) {
  return {
    id, kind: 'mob', lane: 'north', cell: 1, progress: 0, hp: 200, maxHp: 200,
    shielded: false, castCell: null, castDone: true, castTicks: 0, controlTicks: 0,
    slowTicks: 0, immunityTicks: 0, cooldown: 0, lastHitTick: -100, ...overrides,
  };
}

function scenario(roles, enemies) {
  const preparation = applyFormation(stage(1, roles), roles.map((_, index) => ({ discipleId: String(index), padId: 1 + index })));
  return { ...startWave(preparation), spawns: [], spawnIndex: 0, enemies };
}

function draftWith(id, roles = ['sword']) {
  for (let seed = 0; seed < 100; seed++) {
    const state = stepBattle({ ...startWave(stage(seed, roles)), wave: 3, completedWaves: 2, spawns: [], spawnIndex: 0 });
    if (getAugmentOffers(state).some(offer => offer.id === id)) return state;
  }
  assert.fail('No deterministic seed offered ' + id);
}

test('守完第三和第六波，候选随快照恢复且须先领取一次才能开战', () => {
  const pending = draftWith('cleave', ['sword', 'mage']);
  assert.equal(pending.wave, 4);
  const candidates = getAugmentOffers(pending);
  assert.equal(candidates.length, 3);
  assert.equal(new Set(candidates.map(offer => offer.id)).size, 3);
  assert.deepEqual(getAugmentOffers(JSON.parse(JSON.stringify(pending))), candidates);
  assert.equal(startWave(pending), pending);

  const chosen = candidates.find(offer => offer.id === 'cleave');
  assert.equal(chosen.discipleId, '0');
  assert.equal(chooseAugment(pending, { id: 'cleave', discipleId: '1' }), pending);
  const accepted = chooseAugment(pending, chosen);
  assert.equal(chooseAugment(accepted, candidates.find(offer => offer.id !== 'cleave')), accepted);
  const restored = JSON.parse(JSON.stringify(accepted));
  assert.deepEqual(getAugmentOffers(restored), []);
  assert.deepEqual(restored.augmentChoices, [{ ...chosen, wave: 4 }]);
  assert.equal(startWave(restored).phase, 'battle');

  const next = stepBattle({ ...startWave(restored), wave: 6, completedWaves: 5, spawns: [], spawnIndex: 0 });
  assert.equal(next.wave, 7);
  assert.deepEqual(next.augmentChoices, restored.augmentChoices);
  assert.equal(getAugmentOffers(next).length, 3);
  assert.ok(getAugmentOffers(next).every(offer => offer.id !== 'cleave'));
  assert.equal(startWave(next), next);
  assert.equal(stage(pending.seed, ['sword']).augmentChoices, undefined);
  assert.deepEqual(getAugmentOffers({ ...pending, stageId: undefined }), []);
  assert.deepEqual(getAugmentOffers({ ...pending, phase: 'won' }), []);
  assert.deepEqual(getAugmentOffers({ ...pending, phase: 'lost' }), []);
  const final = { ...startWave(restored), stageId: 'marsh', wave: 12, completedWaves: 11, spawns: [], spawnIndex: 0 };
  const won = stepBattle(final);
  assert.equal(won.phase, 'won');
  assert.deepEqual(getAugmentOffers(won), []);
  assert.deepEqual(getAugmentOffers({ ...won, phase: 'prepare', wave: 13 }), []);
});

test('分锋诀只给指定弟子，对两个不同目标造成普攻伤害', () => {
  const enemies = [enemy(1), enemy(2), enemy(3)];
  const start = scenario(['sword'], enemies);
  const withCleave = stepBattle(augment(start, 'cleave', '0'));
  assert.deepEqual(withCleave.enemies.map(target => target.hp), [178, 200 - 22 * 0.65, 200]);
  assert.deepEqual(withCleave.effects.filter(effect => effect.kind === 'attack').map(effect => effect.to.id), [1, 2]);
  const withoutCleave = stepBattle(augment(start, 'cleave', 'other'));
  assert.deepEqual(withoutCleave.enemies.map(target => target.hp), [178, 200, 200]);
  const mageStart = scenario(['mage'], enemies);
  assert.deepEqual(stepBattle(augment(mageStart, 'cleave', '0')).enemies, stepBattle(mageStart).enemies);
});

test('群体普攻伤害与攻速分别叠乘个人强化', () => {
  const start = scenario(['sword'], [enemy(1, { controlTicks: 100 })]);
  const boosted = stepBattle(augment(augment(purchaseUpgrade(purchaseUpgrade({ ...start, stones: 9 }, '0', 'damage'), '0', 'speed'), 'damage'), 'speed'));
  assert.equal(boosted.enemies[0].hp, 200 - 22 * 1.25 * 1.2);
  assert.equal(boosted.units[0].cooldown, 10 / (1.25 * 1.2));
});

test('最大生命增幅与体魄可任意顺序叠乘，存活弟子保留原有已损失生命', () => {
  let pending = draftWith('health', ['body', 'mage']);
  pending = applyFormation({ ...pending, stones: 8 }, [{ discipleId: '0', padId: 1 }]);
  pending.units[0].hp -= 50;
  pending.units[1].hp = 0;
  const offer = getAugmentOffers(pending).find(offer => offer.id === 'health');
  const picked = chooseAugment(pending, offer);
  assert.equal(picked.units[0].maxHp, Math.round(pending.units[0].maxHp * 1.25));
  assert.equal(picked.units[0].maxHp - picked.units[0].hp, 50);
  assert.equal(picked.units[1].hp, 0);
  const upgradeThenPick = chooseAugment(purchaseUpgrade(pending, '0', 'tank'), offer);
  const pickThenUpgrade = purchaseUpgrade(picked, '0', 'tank');
  assert.deepEqual(pickThenUpgrade.units, upgradeThenPick.units);
});

test('凝霜减速与临时减速叠乘，金钟降低体修实受伤害', () => {
  const running = scenario([], [enemy(1, { slowTicks: 10 })]);
  const slowed = stepBattle(augment(running, 'slow'));
  assert.ok(Math.abs(slowed.enemies[0].progress - stepBattle(running).enemies[0].progress * 0.85) < 1e-10);

  const melee = scenario(['body'], [enemy(1)]);
  const normalHp = stepBattle(melee).units[0].hp;
  const wardedHp = stepBattle(augment(melee, 'defense')).units[0].hp;
  assert.ok(normalHp < melee.units[0].hp);
  assert.ok(Math.abs((melee.units[0].hp - normalHp) * 0.85 - (melee.units[0].hp - wardedHp)) < 1e-10);
});

test('御剑增幅提高法术伤害，回春增幅在战后治疗驻阵弟子', () => {
  const raid = scenario([], [enemy(1)]);
  assert.equal(castSpell(augment(raid, 'spells'), 'sword', 1).enemies[0].hp, 40);
  const before = scenario(['body'], []);
  before.units[0].hp = 25;
  const boosted = augment(before, 'recovery');
  const recovery = getPreview(boosted).supply.healPercent;
  assert.equal(recovery, Math.round(getPreview(before).supply.healPercent * 1.5));
  assert.equal(stepBattle(boosted).units[0].hp, 25 + Math.round(before.units[0].maxHp * recovery / 100));
});
