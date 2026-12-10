import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BATTLE_EFFECT_TICKS, MAX_BATTLE_EFFECTS, CELLS, PADS, applyFormation, castLegacy, castSpell, configureUnit, createBattle, getFormationCost,
  getPreview, getSpellTargets, getUpgradeLevel, purchaseUpgrade, setPaused, startWave, stepBattle,
} from '../src/features/sect/combat.ts';

import { makeWave } from '../src/features/sect/combat-data.ts';

const roles = ['sword', 'mage', 'body', 'array', 'talisman', 'alchemist'];
const roster = (units, realm = 0, branch = 0) => units.map((role, index) => ({
  id: String(index), name: role + index, role, realm, branch,
}));

function deploy(state, ids) {
  return applyFormation(state, ids.map((padId, index) => ({ discipleId: String(index), padId })));
}

function playWave(state, spell = false) {
  state = startWave(state);
  for (let tick = 0; state.phase === 'battle' && tick < 900; tick++) {
    state = stepBattle(state);
    if (spell && state.enemies.some(enemy => enemy.cell === 14 && enemy.progress > 0.45 && enemy.hp <= 120)) {
      state = castSpell(state, 'sword', 14);
    }
  }
  assert.notEqual(state.phase, 'battle');
  return state;
}

function spawn(kind, id, overrides = {}) {
  return {
    id, kind, lane: 'north', cell: 1, progress: 0, hp: 180, maxHp: 180,
    shielded: kind === 'shield', castCell: null, castDone: true, castTicks: 0,
    controlTicks: 0, slowTicks: 0, immunityTicks: 0, cooldown: 0, lastHitTick: -100,
    ...overrides,
  };
}

function scenario(roles, pads, enemies, realm = 0, branch = 0) {
  return { ...startWave(deploy(createBattle(1, roster(roles, realm, branch)), pads)), spawns: [], enemies };
}

test('12 台射界落在 15 格路线，三支路各四格汇进归山道', () => {
  assert.equal(PADS.length, 12);
  assert.equal(CELLS.length, 15);
  for (const start of [0, 4, 8]) {
    const walked = [];
    for (let cell = start; cell !== null; cell = CELLS[cell].next) walked.push(cell);
    assert.deepEqual(walked, [start, start + 1, start + 2, start + 3, 12, 13, 14]);
  }
  for (const pad of PADS) assert.ok(pad.blockCells.every(cell => pad.cells.includes(cell)));
});

test('56 种三人阵容各跑两个镜像种子，按预告布阵守住第二波', t => {
  const cases = [];
  for (const [a, first] of roles.entries()) for (const [b, second] of roles.entries()) {
    if (b < a) continue;
    for (const third of roles.slice(b)) cases.push([first, second, third]);
  }
  const seedByLane = new Map();
  for (let seed = 1; seed <= 64 && seedByLane.size < 2; seed++) {
    const preview = getPreview(createBattle(seed, []));
    seedByLane.set(preview.groups[0].lane, seed);
  }
  assert.equal(cases.length, 56);
  assert.equal(seedByLane.size, 2);
  const results = [];
  for (const seed of seedByLane.values()) for (const units of cases) {
    const ordered = [...units].sort((a, b) => Number(a === 'body') - Number(b === 'body'));
    let state = createBattle(seed, roster(ordered));
    state = deploy(state, getPreview(state).hintPads);
    const first = playWave(state, true);
    const second = playWave(first, true);
    assert.equal(second.completedWaves, 2, units.join('/'));
    results.push({ roles: units.join('/'), gate: second.gate });
  }
  const minimum = Math.min(...results.map(result => result.gate));
  assert.ok(minimum >= 6);
  t.diagnostic(`${results.length} 场，最少剩余 ${minimum} 点山门`);
  t.diagnostic(`三炼丹师最少剩余 ${Math.min(...results.filter(result => result.roles === 'alchemist/alchemist/alchemist').map(result => result.gate))} 点山门`);
});

test('排阵预览不扣灵石，须原子确认双人对调且每波最多移动两名', () => {
  const start = deploy(createBattle(1, roster(['body', 'mage', 'sword'])), [1, 2, 11]);
  const next = playWave(start);
  const swap = [{ discipleId: '0', padId: 2 }, { discipleId: '1', padId: 1 }];
  assert.equal(getFormationCost(next, swap), 2);
  assert.ok(next.stones >= 3);
  assert.deepEqual(next.units.map(unit => unit.padId), [1, 2, 11]);
  assert.equal(applyFormation(next, [swap[0]]), next);
  const changed = applyFormation(next, swap);
  assert.deepEqual(changed.units.map(unit => unit.padId), [2, 1, 11]);
  assert.equal(changed.stones, next.stones - 2);
  const extra = { ...changed, stones: 5 };
  assert.equal(applyFormation(extra, [{ discipleId: '2', padId: 10 }]), extra);
  assert.equal(applyFormation(startWave(next), swap).units[0].padId, 1);
});

test('JSON 断点恢复后暂停，继续单步和批量单步完全相同', () => {
  const start = startWave(deploy(createBattle(17, roster(['body', 'mage', 'sword'])), [1, 2, 11]));
  const checkpoint = stepBattle(start, 40);
  const resumed = setPaused(JSON.parse(JSON.stringify(checkpoint)), true);
  assert.equal(stepBattle(resumed, 100), resumed);
  assert.equal(castSpell(resumed, 'sword', 1), resumed);
  const batch = stepBattle(checkpoint, 100);
  let single = setPaused(resumed, false);
  for (let i = 0; i < 100; i++) single = stepBattle(single);
  assert.deepEqual(batch, single);
});

test('同一剑修第三击先破盾再扣血，不合计其他剑修的命中', () => {
  const enemy = spawn('shield', 1, { controlTicks: 80 });
  const start = scenario(['sword'], [1], [enemy]);
  const second = stepBattle(start, 11);
  assert.equal(second.enemies[0].shielded, true);
  const third = stepBattle(second, 10);
  assert.equal(third.enemies[0].shielded, false);
  assert.ok(Math.abs(third.enemies[0].hp - (180 - 22 * 0.65 * 2 - 22)) < 0.001);
  const synchronized = stepBattle(scenario(['sword', 'sword', 'sword'], [0, 1, 9], [enemy]), 1);
  assert.equal(synchronized.enemies[0].shielded, true);
});

test('体修先占两名杂兵，留位筑基保留一个精英位', () => {
  const pack = [
    spawn('mob', 1, { progress: 0.5 }), spawn('mob', 2, { progress: 0.3 }),
    spawn('shield', 3, { progress: 0.2 }),
  ];
  const common = stepBattle(scenario(['body'], [1], pack), 1);
  assert.equal(common.enemies.find(enemy => enemy.id === 2).progress, 0.3);
  assert.ok(common.enemies.find(enemy => enemy.id === 3).progress > 0.2);
  const reserved = stepBattle(scenario(['body'], [1], pack, 1, 0), 1);
  assert.ok(reserved.enemies.find(enemy => enemy.id === 2).progress > 0.3);
  assert.equal(reserved.enemies.find(enemy => enemy.id === 3).progress, 0.2);
});

test('仅精英符跳过同格小怪并打断读条，镇山目标相邻且连用受限', () => {
  let before = deploy(createBattle(1, roster(['talisman'])), [1]);
  before = configureUnit(before, '0', { eliteOnly: true, targetCell: 2 });
  before = {
    ...startWave(before), spawns: [],
    enemies: [spawn('mob', 1, { cell: 2 }), spawn('breaker', 2, { cell: 2, castTicks: 5 })],
  };
  const after = stepBattle(before);
  assert.equal(after.enemies.find(enemy => enemy.id === 1).controlTicks, 0);
  assert.equal(after.enemies.find(enemy => enemy.id === 2).castTicks, 0);
  assert.equal(after.enemies.find(enemy => enemy.id === 2).controlTicks, 20);
  assert.deepEqual(getSpellTargets(after, 'mountain', 3), [3, 12]);
  const spell = castSpell(after, 'mountain', 2);
  assert.equal(spell.qi, 2);
  assert.equal(castSpell(spell, 'mountain', 3), spell);
});

test('无符拆防可镇山打断，也可在读条完成前集火加御剑击杀', () => {
  for (const kind of ['breaker', 'boss']) {
    const target = spawn(kind, 1, { cell: 2, castTicks: 2, hp: 130 });
    const before = scenario(['sword'], [1], [target]);
    const interrupted = stepBattle(castSpell(before, 'mountain', 2), 2);
    assert.equal(interrupted.enemies[0].castTicks, 0);
    assert.equal(interrupted.units[0].hp, interrupted.units[0].maxHp);
    const struck = stepBattle(castSpell(stepBattle(before), 'sword', 2), 2);
    assert.equal(struck.completedWaves, 1);
    assert.equal(struck.units[0].hp, struck.units[0].maxHp);
  }
});

test('阵法和镇山同刻按指令顺序生效，波尾等待被挡敌人处理', () => {
  const target = spawn('mob', 1);
  const before = scenario(['array', 'body'], [1, 2], [target]);
  const controlled = stepBattle(castSpell(before, 'mountain', 1));
  assert.equal(controlled.enemies[0].cell, 1);
  assert.equal(controlled.enemies[0].controlTicks, 29);
  assert.equal(controlled.phase, 'battle');
  const gathered = stepBattle(before);
  assert.equal(gathered.enemies[0].cell, 2);
  assert.equal(gathered.phase, 'battle');
  assert.equal(stepBattle(gathered, 200).completedWaves, 1);
});

test('最后一击允许弟子和敌人同刻倒地，护法吸收一次承伤', () => {
  const target = spawn('mob', 1, { hp: 10 });
  const start = scenario(['body'], [1], [target]);
  start.units[0].hp = 4;
  const exchanged = stepBattle(start);
  assert.equal(exchanged.completedWaves, 1);
  assert.equal(exchanged.fallen.length, 1);
  const protectedState = stepBattle(castSpell(start, 'guard', '0'));
  assert.equal(protectedState.fallen.length, 0);
  assert.equal(protectedState.units[0].barrier, 75);
});

test('结丹定型与元婴换式、化神全宗共用一次传承', () => {
  const start = createBattle(1, roster(['mage', 'body', 'sword'], 2));
  const changed = configureUnit(start, '0', { variant: 1 });
  assert.equal(changed.units[0].config.variant, 1);
  assert.equal(configureUnit({ ...changed, wave: 2 }, '0', { variant: 0 }).units[0].config.variant, 1);
  const ascended = createBattle(1, roster(['body', 'sword'], 4));
  assert.equal(configureUnit({ ...ascended, wave: 2 }, '0', { variant: 1 }).units[0].config.variant, 1);
  const battle = startWave(deploy(ascended, [1, 2]));
  const legacy = castLegacy(battle, '0');
  assert.equal(legacy.units[0].legacyTicks, 40);
  assert.equal(castLegacy(legacy, '1'), legacy);
});

test('结丹六职选变式时同时承担相应代价', () => {
  const firstStrike = (role, variant) => {
    let state = deploy(createBattle(0, roster([role], 2)), [1]);
    state = configureUnit(state, '0', { variant });
    state = startWave(state);
    state.enemies = [spawn('shield', 1, { hp: 160, controlTicks: 0 })];
    return stepBattle(state);
  };
  for (const role of roles) {
    const normal = firstStrike(role, 0);
    const changed = firstStrike(role, 1);
    const base = normal.units[0];
    const form = changed.units[0];
    if (role === 'sword' || role === 'mage') assert.ok(form.cooldown > base.cooldown);
    if (role === 'mage' || role === 'talisman') assert.ok(changed.enemies[0].hp < normal.enemies[0].hp);
    if (role === 'body') assert.ok(changed.enemies[0].hp > normal.enemies[0].hp);
    if (role === 'array' || role === 'talisman') assert.equal(form.skillCooldown, base.skillCooldown + 15);
    if (role === 'alchemist') assert.equal(form.tonics, base.tonics - 1);
  }
});

test('三名炼气剑修以本局收入强化后可守完八波', () => {
  let state = deploy(createBattle(0, roster(['sword', 'sword', 'sword'])), [9, 10, 11]);
  while (state.phase === 'prepare') {
    for (let level = 0; level < 3; level++) {
      for (const type of ['range', 'damage', 'speed']) {
        for (const unit of state.units) {
          if (getUpgradeLevel(unit, type) === level) state = purchaseUpgrade(state, unit.disciple.id, type, level);
        }
      }
    }
    state = playWave(state, true);
  }
  assert.equal(state.phase, 'won');
  assert.equal(state.completedWaves, 8);
  assert.ok(state.units.some(unit => getUpgradeLevel(unit, 'damage') >= 2));
});

test('最后一击记录实际命中位置，敌人移除后仍可显示，到下一波清空', () => {
  const enemy = spawn('mob', 1, { hp: 15, progress: 0.46, controlTicks: 4 });
  const start = scenario(['sword'], [1], [enemy]);
  const after = stepBattle(start);
  assert.equal(after.phase, 'prepare');
  assert.deepEqual(after.enemies, []);
  assert.deepEqual(after.effects, [{
    id: '1:1:0', tick: 1, kind: 'attack', role: 'sword',
    from: { type: 'pad', padId: 1 },
    to: { type: 'enemy', id: 1, cell: 1, progress: 0.46, lane: 'north' },
    damage: 15, defeated: true,
  }]);
  assert.deepEqual(start.effects, []);
  assert.deepEqual(startWave(after).effects, []);
});

test('法修覆盖实际范围，阵修记录推阵起落位置，符和丹记录各自目标', () => {
  const mob = spawn('mob', 1, { progress: 0.25, controlTicks: 4 });
  const mage = stepBattle(scenario(['mage'], [0], [mob, spawn('mob', 2, { cell: 2 })]));
  assert.deepEqual(mage.effects.map(({ to }) => to.id), [2, 1]);
  const array = stepBattle(scenario(['array'], [1], [mob]));
  const move = array.effects.find(({ kind }) => kind === 'array');
  assert.deepEqual(move.displacedFrom, { type: 'enemy', id: 1, cell: 1, progress: 0.25, lane: 'north' });
  assert.equal(move.to.cell, 2);
  assert.equal(move.to.progress, 0);
  assert.deepEqual(move.from, { type: 'pad', padId: 1 });

  const talisman = stepBattle(scenario(['talisman'], [1], [mob]));
  assert.equal(talisman.effects.find(({ kind }) => kind === 'talisman').to.id, 1);
  const rescue = scenario(['alchemist', 'body'], [0, 1], [mob]);
  rescue.units[1].hp = 1;
  const tonic = stepBattle(rescue).effects.find(({ kind }) => kind === 'tonic');
  assert.deepEqual(tonic.from, { type: 'pad', padId: 0 });
  assert.deepEqual(tonic.to, { type: 'pad', padId: 1 });
});

test('宗主指令记录受击者与空格，化神传承从施法弟子出发', () => {
  const enemy = spawn('boss', 1, { hp: 180, cell: 2, progress: 0.28 });
  const battle = scenario(['mage'], [1], [enemy], 4);
  const mountain = castSpell(battle, 'mountain', 2);
  assert.deepEqual(mountain.effects.map(({ to }) => to), [
    { type: 'enemy', id: 1, cell: 2, progress: 0.28, lane: 'north' },
    { type: 'cell', cell: 3 },
  ]);
  assert.deepEqual(mountain.effects[0].from, { type: 'gate' });
  const guard = castSpell(mountain, 'guard', '0');
  assert.deepEqual(guard.effects.at(-1).to, { type: 'pad', padId: 1 });
  assert.equal(new Set(guard.effects.map(({ id }) => id)).size, 3);
  const sword = castSpell(battle, 'sword', 2);
  assert.equal(sword.effects[0].damage, 120);
  const legacy = castLegacy(sword, '0');
  assert.equal(legacy.effects.at(-1).damage, 60);
  assert.equal(legacy.effects.at(-1).defeated, true);
  assert.deepEqual(legacy.effects.at(-1).from, { type: 'pad', padId: 1 });
  assert.equal(legacy.effects.at(-1).role, 'mage');
});

test('旧存档可生成事件，暂停保持快照，固定步长清理过期事件并限制数量', () => {
  const enemies = Array.from({ length: MAX_BATTLE_EFFECTS + 2 }, (_, index) => spawn('boss', index + 1, { cell: 2 }));
  const { effects: ignored, ...oldSave } = scenario(['mage'], [1], enemies);
  assert.deepEqual(ignored, []);
  const after = stepBattle(oldSave);
  assert.equal(after.effects.length, MAX_BATTLE_EFFECTS);
  assert.equal(new Set(after.effects.map(({ id }) => id)).size, MAX_BATTLE_EFFECTS);
  assert.equal(oldSave.effects, undefined);
  const paused = setPaused(JSON.parse(JSON.stringify(after)), true);
  assert.deepEqual(paused.effects, after.effects);
  assert.equal(stepBattle(paused, BATTLE_EFFECT_TICKS), paused);
  const playing = setPaused(paused, false);
  assert.deepEqual(stepBattle(playing, BATTLE_EFFECT_TICKS - 1).effects, after.effects);
  assert.deepEqual(stepBattle(playing, BATTLE_EFFECT_TICKS).effects, []);
});

test('更新前已开战的存档继续原波表，下一波采用增援波表', () => {
  const seed = 19;
  const wave = 4;
  const resumed = { ...startWave({ ...createBattle(seed, []), wave }), wavePlanVersion: undefined };
  assert.deepEqual(getPreview(resumed), makeWave(seed, wave, false));
  assert.deepEqual(getPreview(resumed, 1), makeWave(seed, wave + 1));
  assert.notDeepEqual(getPreview(resumed), makeWave(seed, wave));
  const following = startWave({ ...resumed, phase: 'prepare', wave: wave + 1 });
  assert.deepEqual(getPreview(following), makeWave(seed, wave + 1));
});

test('贡献只记实际扣血与最后一击，跨存档和波次累计', () => {
  const start = scenario(['sword'], [1], [spawn('mob', 1, { hp: 5 })]);
  const after = stepBattle(start);
  assert.equal(start.units[0].contribution.damage, 0);
  assert.equal(after.units[0].contribution.damage, 5);
  assert.equal(after.units[0].contribution.kills, 1);

  const saved = JSON.parse(JSON.stringify(after));
  const next = { ...startWave(saved), spawns: [], enemies: [
    spawn('mob', 1, { hp: 30 }), spawn('shield', 2, { hp: 180, controlTicks: 5 }),
  ] };
  const cast = castSpell(next, 'sword', 1);
  assert.deepEqual(cast.units[0].contribution, saved.units[0].contribution);
  const fought = stepBattle(cast);
  assert.equal(fought.units[0].contribution.damage, 5 + cast.enemies[0].hp - fought.enemies[0].hp);
  assert.equal(fought.units[0].contribution.kills, 1);
});

test('实战贡献统计承伤、护盾吸收、实际治疗、控敌和打断', () => {
  const target = spawn('mob', 1);
  const before = scenario(['alchemist', 'body'], [0, 1], [target]);
  const body = before.units[1];
  body.hp = 2;
  body.barrier = 3;
  body.barrierTicks = 10;
  const after = stepBattle(before);
  assert.equal(after.units[0].contribution.healing, 35);
  assert.equal(after.units[1].contribution.blockTicks, 1);
  assert.equal(after.units[1].contribution.shieldAbsorbed, 3);
  assert.equal(after.units[1].contribution.hpLost, 37 - after.units[1].hp);

  const array = stepBattle(scenario(['array'], [1], [target]));
  assert.equal(array.units[0].contribution.controlled, 1);
  const talisman = stepBattle(scenario(['talisman'], [1], [spawn('breaker', 1, { castTicks: 3 })]));
  assert.equal(talisman.units[0].contribution.interrupts, 1);
});

test('余烬延迟伤害归给原施术弟子，历史存档不补造贡献', () => {
  const state = scenario(['mage'], [1], [spawn('mob', 1, { hp: 30, controlTicks: 20 })]);
  state.units[0].specialization = 'mage-embers';
  const attacked = stepBattle(state);
  assert.equal(attacked.units[0].contribution.damage, 28);
  const finished = stepBattle(attacked, 5);
  assert.equal(finished.units[0].contribution.damage, 30);
  assert.equal(finished.units[0].contribution.kills, 1);

  const old = JSON.parse(JSON.stringify(state));
  delete old.units[0].contribution;
  const resumed = stepBattle(old, 6);
  assert.equal(resumed.completedWaves, 1);
  assert.equal(resumed.units[0].contribution, undefined);
  assert.equal(startWave(resumed).units[0].contribution, undefined);
});

test('关卡贡献记录实际增幅普攻、施加符印和派发提速丹', () => {
  const enemy = spawn('breaker', 1, { cell: 1, controlTicks: 10, castTicks: 4 });
  const state = scenario(['array', 'sword', 'alchemist'], [0, 1, 2], [enemy]);
  const [array, sword, alchemist] = state.units;
  alchemist.config.tonic = 'haste';
  array.skillCooldown = 20;
  const after = stepBattle({ ...state, stageId: 'mountain' });
  assert.ok(after.units[0].contribution.auraAttacks > 0);
  assert.ok(after.units[1].contribution.damage > 22);
  assert.equal(sword.contribution.damage, 0);
  assert.equal(after.units[2].contribution.hasteDoses, 1);
  assert.equal(after.units[1].hasteTicks, 75);

  const marked = stepBattle({ ...scenario(['talisman'], [1], [enemy]), stageId: 'mountain' });
  assert.equal(marked.units[0].contribution.marks, 1);
  assert.equal(marked.units[0].contribution.interrupts, 1);
});
