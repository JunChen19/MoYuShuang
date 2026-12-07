import assert from 'node:assert/strict';
import test from 'node:test';
import { ENEMY_STATS, makeWave } from '../src/features/sect/combat-data.ts';
import {
  STEP_MS, applyFormation, castSpell, createBattle, getPreview, purchaseUpgrade, startWave, stepBattle,
} from '../src/features/sect/combat.ts';

function previewSpawns(preview) {
  return preview.groups.flatMap(({ lane, kind, count, firstMs, intervalMs, castCell }) =>
    Array.from({ length: count }, (_, index) => ({
      tick: (firstMs + index * intervalMs) / STEP_MS, lane, kind, castCell,
    })),
  ).sort((a, b) => a.tick - b.tick);
}

test('第 3 波起增加敌人数和实际同场峰值，末批出兵时间仍在前两波范围内', () => {
  for (let seed = 0; seed < 32; seed++) {
    for (let wave = 1; wave <= 8; wave++) {
      const before = previewSpawns(makeWave(seed, wave, false));
      const after = previewSpawns(makeWave(seed, wave));
      if (wave <= 2) {
        assert.deepEqual(after, before);
        assert.equal(after.length, wave + 3);
        continue;
      }

      const context = `种子 ${seed} 第 ${wave} 波`;
      assert.ok(after.length >= before.length + 4, context);
      assert.ok(after.at(-1).tick <= 23000 / STEP_MS, context);

      function peak(spawns) {
        // Keep the empty battlefield running so leaks cannot end the measurement early.
        let state = { ...startWave({ ...createBattle(seed, []), wave }), gate: 100, spawns };
        let busiest = 0;
        while (state.phase === 'battle') {
          state = stepBattle(state);
          busiest = Math.max(busiest, state.enemies.length);
        }
        return busiest;
      }

      const busiest = peak(after);
      assert.ok(busiest >= 7 && busiest >= peak(before) + (wave >= 6 ? 2 : 1), context);
    }
  }
});

test('相同先攻路线会因种子得到前后段增援和不同增援路线', () => {
  for (let wave = 3; wave <= 8; wave++) {
    const patterns = new Map();
    for (let seed = 0; seed < 64; seed++) {
      const forecast = makeWave(seed, wave);
      assert.deepEqual(forecast, makeWave(seed, wave));
      const primary = forecast.groups[0].lane;
      const variants = patterns.get(`${forecast.title}/${primary}`) ?? [];
      const relief = forecast.groups.find(group => group.kind === 'mob' && group.count < 4);
      variants.push(relief);
      patterns.set(`${forecast.title}/${primary}`, variants);
    }
    assert.equal(patterns.size, 4);
    for (const variants of patterns.values()) {
      assert.equal(new Set(variants.map(group => group.lane)).size, 2);
      assert.equal(new Set(variants.map(group => group.firstMs)).size, 2);
    }
  }
});

test('下一波预警与实际开波的出兵间隔、路线、读条格和属性一致', () => {
  for (let seed = 0; seed < 8; seed++) {
    for (let wave = 2; wave <= 8; wave++) {
      const before = { ...createBattle(seed, []), gate: 100, wave: wave - 1 };
      const preview = getPreview(before, 1);
      const forecast = previewSpawns(preview);
      let battle = startWave({ ...before, wave });

      for (const [index, expected] of forecast.entries()) {
        assert.ok(Number.isInteger(expected.tick));
        while (battle.tick < expected.tick) battle = stepBattle(battle);
        const spawned = battle.enemies.find(enemy => enemy.id === index + 1);
        assert.deepEqual(
          { tick: battle.tick, lane: spawned.lane, kind: spawned.kind, castCell: spawned.castCell },
          expected,
        );
        assert.equal(spawned.maxHp, ENEMY_STATS[expected.kind].hp);
      }
      assert.equal(battle.spawnIndex, forecast.length);
    }
  }
});

test('法修射界和输出强化配合剑修、体修，128 个种子均能守完八波', t => {
  const roles = ['mage', 'sword', 'body'];
  const disciples = roles.map((role, index) => ({ id: String(index), name: role, realm: 0, branch: 0, role }));
  const formation = [9, 10, 11].map((padId, index) => ({ discipleId: disciples[index].id, padId }));
  const upgrades = [
    ['0', 'range'], ['0', 'damage'], ['0', 'speed'], ['0', 'damage'], ['0', 'range'],
    ['2', 'tank'], ['0', 'speed'], ['0', 'damage'], ['0', 'speed'],
    ['1', 'range'], ['1', 'damage'], ['1', 'speed'],
  ];
  let minimumGate = 8;
  for (let seed = 0; seed < 128; seed++) {
    let state = applyFormation(createBattle(seed, disciples), formation);
    let bought = 0;
    while (state.phase === 'prepare') {
      while (bought < upgrades.length) {
        const upgraded = purchaseUpgrade(state, ...upgrades[bought]);
        if (upgraded === state) break;
        state = upgraded;
        bought++;
      }
      state = startWave(state);
      while (state.phase === 'battle') {
        state = stepBattle(state);
        if (state.enemies.some(enemy => enemy.cell === 14 && enemy.progress > 0.45 && enemy.hp <= 120)) {
          state = castSpell(state, 'sword', 14);
        }
      }
    }
    assert.equal(state.phase, 'won', `种子 ${seed}`);
    assert.equal(state.completedWaves, 8);
    assert.ok(bought >= 6, `种子 ${seed} 至少购入首六项强化`);
    minimumGate = Math.min(minimumGate, state.gate);
  }
  t.diagnostic(`最低剩余 ${minimumGate} 点山门`);
});
