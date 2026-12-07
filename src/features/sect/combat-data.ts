export type Lane = 'north' | 'middle' | 'south';
export type EnemyKind = 'mob' | 'shield' | 'breaker' | 'boss';

export const LANE_NAMES = { north: '北路', middle: '中路', south: '南路', trunk: '归山道' };
export const ENEMY_NAMES = { mob: '游寇', shield: '举盾精英', breaker: '拆防精英', boss: '攻山首领' };
export const LANES: Lane[] = ['north', 'middle', 'south'];
export const CELLS = [
  ...LANES.flatMap((lane, index) => [10, 22, 34, 46].map((x, segment) => ({
    id: index * 4 + segment, x, y: 22 + 28 * index, lane,
    next: segment === 3 ? 12 : index * 4 + segment + 1,
  }))),
  ...[60, 72, 84].map((x, index) => ({
    id: 12 + index, x, y: 50, lane: 'trunk' as const, next: index === 2 ? null : 13 + index,
  })),
];
export const PADS = [
  { id: 0, x: 17, y: 12, cells: [0, 1], blockCells: [1] },
  { id: 1, x: 29, y: 32, cells: [1, 2], blockCells: [1, 2] },
  { id: 2, x: 41, y: 12, cells: [2, 3], blockCells: [2, 3] },
  { id: 3, x: 17, y: 40, cells: [4, 5], blockCells: [5] },
  { id: 4, x: 29, y: 60, cells: [5, 6], blockCells: [5, 6] },
  { id: 5, x: 41, y: 40, cells: [6, 7], blockCells: [6, 7] },
  { id: 6, x: 17, y: 68, cells: [8, 9], blockCells: [9] },
  { id: 7, x: 29, y: 88, cells: [9, 10], blockCells: [9, 10] },
  { id: 8, x: 41, y: 68, cells: [10, 11], blockCells: [10, 11] },
  { id: 9, x: 55, y: 34, cells: [3, 7, 12], blockCells: [12] },
  { id: 10, x: 55, y: 66, cells: [7, 11, 12], blockCells: [12] },
  { id: 11, x: 78, y: 65, cells: [12, 13, 14], blockCells: [13, 14] },
];

export interface EnemyGroup {
  lane: Lane;
  kind: EnemyKind;
  count: number;
  firstMs: number;
  intervalMs: number;
  castCell: number | null;
}

export interface WavePreview {
  wave: number;
  title: string;
  description: string;
  groups: EnemyGroup[];
  hintPads: number[];
}

export const ENEMY_STATS = {
  mob: { hp: 60, speed: 1, hit: 5, interval: 10, gate: 1 },
  shield: { hp: 180, speed: 0.62, hit: 15, interval: 11, gate: 2 },
  breaker: { hp: 150, speed: 0.85, hit: 17, interval: 12, gate: 2 },
  boss: { hp: 270, speed: 0.55, hit: 24, interval: 13, gate: 2 },
};

function group(lane: Lane, count: number, firstMs: number, intervalMs: number, kind: EnemyKind = 'mob', castOffset = 2): EnemyGroup {
  return { lane, kind, count, firstMs, intervalMs, castCell: kind === 'breaker' || kind === 'boss' ? LANES.indexOf(lane) * 4 + castOffset : null };
}

function seedBit(seed: number, index: number): boolean {
  let value = (seed ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
  value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
  return ((value ^ (value >>> 15)) & 1) === 1;
}

export function makeWave(seed: number, wave: number, includeReinforcements = true): WavePreview | null {
  const left = seedBit(seed, 0) ? 'north' : 'south';
  const right = left === 'north' ? 'south' : 'north';
  const firstPads = left === 'north' ? [1, 2, 11] : [7, 8, 11];
  if (wave === 1) return {
    wave, title: '疏散游寇', description: '同一路疏散来袭。将两名弟子布在相邻台位，第三人守归山道。',
    groups: [group(left, 4, 2500, 4900)], hintPads: firstPads,
  };
  if (wave === 2) return {
    wave, title: '双路错峰', description: '原路游寇先来，对侧随后。可以留一人守归山道，御剑照应对侧。',
    groups: [group(left, 3, 2600, 5000), group(right, 2, 18300, 4700)], hintPads: firstPads,
  };
  if (wave < 3 || wave > 8) return null;

  const node = wave < 7 ? Math.floor((wave - 3) / 2) + 1 : wave - 4;
  const converge = seedBit(seed, node) === (wave % 2 === 1);
  const late = wave >= 7;
  const first = seedBit(seed, node + 4) ? left : right;
  const second = first === left ? right : left;
  const approach = first === 'north' ? [1, 2] : [7, 8];
  if (!includeReinforcements) return legacyWave(wave, converge, first, second, approach);

  const frontLoaded = seedBit(seed, wave + 12);
  const bulk = wave >= 5 ? 5 : 4;

  if (converge) {
    const reinforcement = frontLoaded ? first : second;
    return {
      wave, title: late ? '三路攻山' : '同潮汇流',
      description: `三路游寇近同步进入归山道，${LANE_NAMES[reinforcement]}在${frontLoaded ? '前段' : '后段'}加派援兵。${late ? '首领抗控制，入门扣两点。' : '范围伤和阻挡可应付合流。'}`,
      groups: [
        group(first, bulk, 2500, 4300),
        group('middle', bulk, 2800, 4300),
        group(second, bulk, 3300, 4300),
        group(reinforcement, wave >= 6 ? 2 : 1, frontLoaded ? 4600 : 13300, 4300),
        ...(wave >= 5 ? [group('middle', 1, 14800, 0, 'shield')] : []),
        ...(late ? [group(reinforcement, 1, wave === 8 ? 15500 : 19300, 0, 'boss')] : []),
        ...(wave === 8 ? [group('middle', 1, 20400, 0)] : []),
      ].sort((a, b) => a.firstMs - b.firstMs),
      hintPads: [9, 10, 11],
    };
  }

  const relief = frontLoaded ? 'middle' : second;
  const reliefMs = frontLoaded ? 6700 : 12800;
  const bossLane = frontLoaded ? first : 'middle';
  return {
    wave, title: late ? '错峰攻山' : '错峰拆防',
    description: `${LANE_NAMES[first]}先压进，${LANE_NAMES[relief]}的援兵在${frontLoaded ? '前段' : '后段'}集中到场。拆防精英有台则拆防，无台则蓄盾。符术、镇山或击杀可中断读条，精英入门扣两点。`,
    groups: [
      group(first, bulk, 2300, 4000),
      group(first, 1, 6200, 0, 'breaker'),
      group(second, bulk, 5900, 4000),
      group(second, 1, 14100, 0, wave >= 5 ? 'breaker' : 'shield'),
      group(relief, wave >= 5 ? 3 : 2, reliefMs, 1800),
      ...(wave >= 4 ? [group('middle', 1, 16100, 0)] : []),
      ...(wave >= 6 ? [group('middle', 1, 18400, 0)] : []),
      ...(late ? [group(bossLane, 1, 19400, 0, 'boss', 1)] : []),
      ...(wave === 8 ? [group(first, 1, 18300, 0)] : []),
    ].sort((a, b) => a.firstMs - b.firstMs),
    hintPads: [...approach, 11],
  };
}

// Already-started waves in older saves retain their original spawn tables.
function legacyWave(wave: number, converge: boolean, first: Lane, second: Lane, approach: number[]): WavePreview {
  const major = wave >= 5;
  const late = wave >= 7;
  if (converge) return {
    wave, title: late ? '三路攻山' : '同潮汇流',
    description: late ? '三路齐发，首领压阵。首领抗控制，漏门扣两点山门。' : '三路近同步出兵，游寇会在归山道重叠。范围伤和阻挡能延长输出时间。',
    groups: [
      group(first, 3 + Number(major) + Number(late), 2500, 6100),
      group('middle', 3 + Number(major), 2500, 6100),
      group(second, 3 + Number(major) + Number(late), 3200, 6100),
      ...(major ? [group('middle', 1, late ? 36500 : 29200, 0, late ? 'boss' : 'shield')] : []),
    ],
    hintPads: [9, 10, 11],
  };
  return {
    wave, title: late ? '双路破阵' : '错峰拆防',
    description: '精英分路读条，有台则拆防，无台则蓄盾。符术、镇山或击杀可中断，精英入门扣两点。',
    groups: [
      group(first, 3 + Number(late), 2300, 6200),
      group(first, 1, 7200, 0, 'breaker'),
      group(second, 3 + Number(late), 4800, 6900),
      group(second, 1, 17600, 0, major ? 'breaker' : 'shield'),
      ...(major ? [group('middle', 2, late ? 31800 : 28100, 5300)] : []),
      ...(late ? [group(first, 1, 39400, 0, 'boss', 1)] : []),
    ],
    hintPads: [...approach, 11],
  };
}
