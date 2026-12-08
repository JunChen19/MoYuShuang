import assert from 'node:assert/strict';
import test from 'node:test';
import { applyFormation, configureUnit, createBattle, startWave, stepBattle } from '../src/features/sect/combat.ts';
import { getArrayAuras } from '../src/features/sect/support.ts';

function scenario(roles, pads, enemy = {}, stageId = 'mountain') {
  const roster = roles.map((role, index) => ({ id: String(index), name: role, role, realm: 0, branch: 0 }));
  const start = createBattle(1, roster, stageId || undefined);
  const prepared = applyFormation({ ...start, stones: 20 }, pads.map((padId, index) => ({ discipleId: String(index), padId })));
  prepared.enemies = [{
    id: 1, kind: 'shield', lane: 'north', cell: 1, progress: 0, hp: 3000, maxHp: 3000, shielded: true,
    castCell: null, castDone: true, castTicks: 0, controlTicks: 200, slowTicks: 0,
    immunityTicks: 0, cooldown: 0, lastHitTick: -100, ...enemy,
  }];
  return prepared;
}

function launch(prepared) {
  return { ...startWave(prepared), spawns: [] };
}

const damage = (state, role) => state.effects.find(effect => effect.kind === 'attack' && effect.role === role).damage;
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.001, `${actual} ≈ ${expected}`);

test('增幅阵只增强覆盖友方，重叠取最强，射程强化扩大覆盖', () => {
  const setup = scenario(['array', 'array', 'sword', 'mage'], [0, 2, 1, 4], { hp: 3000, shielded: false });
  setup.units[1].upgrades = { support: 2 };
  let auras = getArrayAuras(setup.units);
  assert.equal(auras.get(setup.units[2]).source, setup.units[1]);
  assert.equal(auras.has(setup.units[3]), false);
  near(damage(stepBattle(launch(setup)), 'sword'), 22 * 1.36);
  setup.units[1].upgrades = { support: 2, range: 3 };
  auras = getArrayAuras(setup.units);
  assert.equal(auras.get(setup.units[3]).source, setup.units[1]);
  const legacy = scenario(['array', 'sword'], [0, 1], { shielded: false }, null);
  near(damage(stepBattle(launch(legacy)), 'sword'), 22);
});

test('破抗印削弱护盾、提高承伤并自然到期，其他符修不会重复施加', () => {
  const prepared = scenario(['talisman', 'talisman', 'sword'], [0, 1, 2], { cell: 2 });
  const first = stepBattle(launch(prepared));
  near(damage(first, 'sword'), 22 * 0.85 * 1.2);
  assert.equal(first.enemies[0].markTicks, 40);
  assert.equal(first.effects.filter(effect => effect.kind === 'mark').length, 1);
  first.units.forEach(unit => { if (unit.disciple.role === 'talisman') unit.skillCooldown = 100; });
  const expired = stepBattle(first, 40);
  assert.equal(expired.enemies[0].markTicks, 0);
});

test('符修自动拦截读条，固定目标和仅精英按备战设置生效', () => {
  const prepared = scenario(['talisman'], [2]);
  const caster = { ...prepared.enemies[0], id: 2, kind: 'breaker', cell: 3, castTicks: 2, controlTicks: 0, immunityTicks: 20 };
  const scout = { ...caster, id: 3, kind: 'runner', cell: 2, castTicks: 0 };
  prepared.enemies = [caster, scout];
  const automatic = stepBattle(launch(prepared));
  assert.equal(automatic.enemies.find(enemy => enemy.id === 2).castTicks, 0);
  const fixed = configureUnit(prepared, '0', { targetCell: 2, eliteOnly: true });
  assert.equal(stepBattle(launch(fixed)).effects.some(effect => effect.kind === 'mark'), false);
});

test('提速丹缩短已有普攻间隔，救急丹及时治疗并记录反馈', () => {
  const prepared = scenario(['alchemist', 'sword'], [0, 1]);
  const haste = launch(configureUnit(prepared, '0', { tonic: 'haste' }));
  haste.units[1].cooldown = 10;
  const first = stepBattle(haste);
  assert.equal(first.units[1].hasteTicks, 75);
  assert.equal(first.units[1].hasteSourcePad, 0);
  assert.ok(first.effects.some(effect => effect.kind === 'haste' && effect.to.padId === 1));
  const after = stepBattle(first, 7);
  assert.equal(after.units[1].lastAttackTick, 8);
  assert.deepEqual(stepBattle(JSON.parse(JSON.stringify(first)), 7), after);

  const rescue = launch(prepared);
  rescue.units[1].hp = 90;
  const treated = stepBattle(rescue);
  assert.equal(treated.units[1].hp, 130);
  assert.equal(treated.units[1].rescueTicks, 12);
  assert.equal(treated.effects.find(effect => effect.kind === 'rescue').healing, 40);
});
