import type { EnemyGroup, EnemyKind, Lane, WavePreview } from './combat-data.ts';

export const ENCOUNTER_VERSION = 1;
export const MAX_ENDLESS_WAVE_ENEMIES = 36;

export const BOSS_ENCOUNTERS = {
  charger: {
    name: '裂阵先锋',
    mechanic: '锁定前方一名弟子，蓄势 2.6 秒后冲击其阵位。',
    counter: '锁定提示出现后，用镇山或符修定身打断。护法可抵挡冲击。',
  },
  siphon: {
    name: '噬灵力士',
    mechanic: '蓄势后抽取射界内弟子的护盾，为自身维持 5 秒护盾。',
    counter: '吸盾前用定身打断，或把护法留到读条结束。御剑可穿过首领护盾。',
  },
  guardian: {
    name: '护阵统领',
    mechanic: '两翼阵卫存活时，统领所受伤害降低 45%。',
    counter: '优先击破带阵卫标记的举盾精英和镇符卫，再集火统领。',
  },
} as const;

export type BossVariant = keyof typeof BOSS_ENCOUNTERS;
const bossRotation: BossVariant[] = ['charger', 'siphon', 'guardian'];
const sideLanes: Lane[] = ['north', 'south'];
const sideName = { north: '北路', middle: '中路', south: '南路' };

const sidePads = {
  north: [1, 2, 11],
  middle: [4, 5, 11],
  south: [7, 8, 11],
};
const laneIndex = { north: 0, middle: 1, south: 2 };

function group(lane: Lane, kind: EnemyKind, count: number, firstMs: number, intervalMs = 0): EnemyGroup {
  return { lane, kind, count, firstMs, intervalMs, castCell: kind === 'breaker' ? laneIndex[lane] * 4 + 2 : null };
}

export function makeEndlessEncounter(waveSeed: number, wave: number): WavePreview {
  const side = sideLanes[waveSeed % 2];
  const opposite = sideLanes[1 - (waveSeed % 2)];
  const pattern = (wave - 1) % 3;
  const count = Math.min(MAX_ENDLESS_WAVE_ENEMIES, 5 + wave);
  const interval = Math.max(1800, 3600 - (wave - 1) * 110);
  const elites = Math.min(6, 1 + Math.floor(wave / 6));
  const split = Math.ceil((count - elites) / 2);
  const other = count - elites - split;
  const preview = {
    wave,
    supply: { stones: 3, mana: 1, healPercent: 30 },
  };

  if (wave % 5 === 0) {
    const bossVariant = bossRotation[(wave / 5 - 1) % bossRotation.length];
    const bossLane = bossVariant === 'guardian' ? 'middle' : side;
    const boss = { ...group(bossLane, 'boss', 1, 6500), bossVariant };
    boss.castCell = bossVariant === 'guardian' ? null : laneIndex[bossLane] * 4 + 2;
    const escorts = bossVariant === 'guardian'
      ? [
          { ...group(side, 'shield', 1, 4700), escort: true as const },
          { ...group(opposite, 'warden', 1, 5800), escort: true as const },
        ]
      : [group(bossLane, 'mob', 2, 2200, 1300)];
    const remaining = count - 3;
    const flanking = Math.floor(remaining / 3);
    const descriptor = BOSS_ENCOUNTERS[bossVariant];
    return {
      ...preview,
      title: descriptor.name,
      description: `${sideName[bossLane]}来袭。${descriptor.mechanic}`,
      bossVariant,
      counter: descriptor.counter,
      hintPads: sidePads[bossLane],
      supply: { stones: 5, mana: 2, healPercent: 45 },
      groups: [
        ...escorts, boss,
        group(bossLane, 'mob', remaining - flanking, 7600, interval),
        group(opposite, bossVariant === 'siphon' ? 'warden' : 'runner', flanking, 10200, interval + 500),
      ].sort((a, b) => a.firstMs - b.firstMs),
    };
  }
  if (pattern === 0) {
    return {
      ...preview,
      title: '举盾护送',
      description: `${sideName[side]}举盾精英先行，游寇接续，${sideName[opposite]}稍晚增援。`,
      counter: '用符修破抗印削弱举盾精英，再用剑修清理跟进游寇。',
      hintPads: sidePads[side],
      groups: [
        group(side, 'shield', elites, 1800, interval + 700),
        group(side, 'mob', split, 3200, interval),
        group(opposite, 'mob', other, 9200, interval + 500),
      ],
    };
  }
  if (pattern === 1) {
    return {
      ...preview,
      title: '双翼疾袭',
      description: `中路游寇先行，疾行斥候由${sideName[side]}和${sideName[opposite]}先后切入。`,
      counter: '两翼预留减速或短程输出。若前线守不住，可在归山道集中拦截。',
      hintPads: [sidePads[side][1], sidePads[opposite][1], 11],
      groups: [
        group('middle', 'mob', other, 1800, interval),
        group(side, 'runner', split, 3900, interval),
        group(opposite, 'runner', elites, 6500, interval + 400),
      ],
    };
  }
  return {
    ...preview,
    title: '错峰破阵',
    description: `中路拆防精英先压阵，${sideName[side]}破阵兽从侧翼晚到。`,
    counter: '控制分两次用，先打断拆防读条，等绕过阻挡的破阵兽进入射界再留敌。',
    hintPads: [4, sidePads[side][1], 11],
    groups: [
      group('middle', 'mob', split, 1800, interval),
      group('middle', 'breaker', Math.ceil(elites / 2), 4100, interval + 1100),
      group(opposite, 'mob', other - 1, 7900, interval + 400),
      group(side, 'siege', 1 + Math.floor(elites / 2), 10900, interval + 1600),
    ],
  };
}
