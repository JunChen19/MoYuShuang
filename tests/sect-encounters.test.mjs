import assert from 'node:assert/strict';
import test from 'node:test';

import { applyFormation, castSpell, createBattle, getPreview, startWave, stepBattle } from '../src/features/sect/combat.ts';
import { MAX_ENDLESS_WAVE_ENEMIES, makeCampaignWave } from '../src/features/sect/combat-data.ts';

const version = createBattle(0, [], 'endless').encounterVersion;

test('战术波保持预算，上场时间与预告一致，首领每五波轮换', () => {
  const makePlan = (wave, seed = 6) => makeCampaignWave('endless', seed, wave, version);
  assert.deepEqual([1, 2, 3].map(wave => makePlan(wave).title), ['举盾护送', '双翼疾袭', '错峰破阵']);
  assert.deepEqual([5, 10, 15, 20].map(wave => makePlan(wave).bossVariant), ['charger', 'siphon', 'guardian', 'charger']);
  assert.ok(new Set(Array.from({ length: 12 }, (_, seed) => JSON.stringify(makePlan(12, seed)))).size > 1);
  for (let wave = 1; wave <= 600; wave++) {
    const plan = makePlan(wave);
    assert.ok(plan.groups.every(group => group.count > 0));
    assert.ok(plan.groups.reduce((sum, group) => sum + group.count, 0) <= MAX_ENDLESS_WAVE_ENEMIES);
    assert.ok(plan.counter);
  }
  const wave = 15;
  const before = JSON.parse(JSON.stringify({ ...createBattle(6, [], 'endless'), wave }));
  const preview = getPreview(before);
  const started = startWave(before);
  const advertised = preview.groups.flatMap(group => Array.from({ length: group.count }, (_, index) => ({
    ...group, tick: (group.firstMs + group.intervalMs * index) / 100,
  }))).sort((a, b) => a.tick - b.tick);
  assert.deepEqual(started.spawns, advertised.map(({ count, firstMs, intervalMs, ...spawn }) => spawn));
  const bossSpawn = started.spawns.find(entry => entry.bossVariant);
  const active = stepBattle(started, bossSpawn.tick);
  assert.equal(active.enemies.find(enemy => enemy.kind === 'boss').bossProtected, true);
  assert.deepEqual(active.enemies.filter(enemy => enemy.escort).map(enemy => enemy.lane).sort(), ['north', 'south']);
});

test('旧无尽战局恢复时使用原波表，保留已在途的普通首领', () => {
  const { encounterVersion, ...legacy } = createBattle(7, [], 'endless');
  const state = startWave({ ...legacy, wave: 5 });
  const serialized = JSON.parse(JSON.stringify(state));
  assert.equal(getPreview(serialized).title, '首领攻山');
  assert.equal(getPreview(serialized, 1).counter, undefined);
  const bossSpawn = serialized.spawns.find(spawn => spawn.kind === 'boss');
  const resumed = stepBattle(serialized, bossSpawn.tick);
  assert.equal(resumed.enemies.find(enemy => enemy.kind === 'boss').bossVariant, undefined);
  assert.equal(resumed.encounterVersion, undefined);
});

test('首领锁定阵位后可打断，未打断的冲击有伤害上限', () => {
  const state = scene('charger');
  const charging = stepBattle(state);
  const boss = charging.enemies[0];
  assert.ok(boss.castTicks > 0);
  assert.equal(boss.bossTargetPad, 11);
  const interrupted = castSpell(charging, 'mountain', boss.cell);
  assert.equal(interrupted.enemies[0].castTicks, 0);
  assert.equal(interrupted.enemies[0].bossTargetPad, undefined);
  assert.match(interrupted.logs.at(-2).text, /裂阵先锋.*打断/);
  const recovered = stepBattle(interrupted, boss.castTicks);
  assert.equal(recovered.units[0].hp, state.units[0].maxHp);
  assert.equal(recovered.enemies[0].castDone, true);
  assert.equal(recovered.enemies[0].castTicks, 0);
  const hit = stepBattle(charging, boss.castTicks);
  assert.ok(Math.abs(hit.units[0].hp - state.units[0].maxHp * 0.58) < 1e-9);
  assert.ok(hit.effects.some(effect => effect.kind === 'enemy-cast' && effect.bossVariant === 'charger'));
});

test('噬灵只抽取正值护盾，御剑伤害无视获得的首领护盾', () => {
  const state = scene('siphon');
  const charged = stepBattle(state);
  const shielded = castSpell(charged, 'guard', 'disc');
  const drained = stepBattle(shielded, charged.enemies[0].castTicks);
  assert.equal(drained.units[0].barrier, 45);
  assert.equal(drained.enemies[0].bossShieldTicks, 50);
  assert.ok(drained.effects.some(effect => effect.bossVariant === 'siphon' && effect.from.type === 'pad'));
  const pierced = castSpell(drained, 'sword', 12);
  assert.equal(pierced.enemies[0].hp, drained.enemies[0].hp - 120);
  const withoutShield = stepBattle(charged, charged.enemies[0].castTicks);
  assert.equal(withoutShield.enemies[0].bossShieldTicks, undefined);
});

test('护阵统领的减伤来自存活阵卫，阵卫倒下立即解除', () => {
  const state = scene('guardian');
  const escort = { ...state.enemies[0], id: 1, kind: 'shield', bossVariant: undefined, escort: true, cell: 4, hp: 80 };
  const guarded = stepBattle({ ...state, enemies: [...state.enemies, escort] });
  const struck = castSpell(guarded, 'sword', 12);
  assert.equal(struck.enemies.find(enemy => enemy.kind === 'boss').hp, 434);
  const unguarded = castSpell(guarded, 'sword', escort.cell);
  assert.equal(unguarded.enemies.find(enemy => enemy.kind === 'boss').bossProtected, false);
  const exposed = castSpell({ ...unguarded, usedSpells: [] }, 'sword', 12);
  assert.equal(exposed.enemies.find(enemy => enemy.kind === 'boss').hp, 380);
});

function scene(bossVariant) {
  const disc = { id: 'disc', name: '守阵弟子', role: 'sword', realm: 0, branch: 0 };
  const base = startWave(applyFormation(createBattle(0, [disc], 'endless'), [{ discipleId: disc.id, padId: 11 }]));
  const boss = {
    id: 2, kind: 'boss', bossVariant, lane: 'middle', cell: 12, progress: 0, hp: 500, maxHp: 500,
    shielded: false, castCell: bossVariant === 'guardian' ? null : 12,
    castDone: false, castTicks: 0, controlTicks: 0, slowTicks: 0, immunityTicks: 0, cooldown: 0, lastHitTick: -100,
  };
  const units = base.units.map(unit => ({ ...unit, cooldown: 100, skillCooldown: 100 }));
  return { ...base, wave: 15, spawns: [], units, enemies: [boss] };
}
