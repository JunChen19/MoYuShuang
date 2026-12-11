import { makeTwinTrialWave, TRIAL_STAGE_ID } from './twin-trial.ts';
import { ENDLESS_STAGE_ID, getStage, type StageId } from './campaign.ts';
import { ENCOUNTER_VERSION, MAX_ENDLESS_WAVE_ENEMIES, makeEndlessEncounter, type BossVariant } from './encounters.ts';

export { MAX_ENDLESS_WAVE_ENEMIES } from './encounters.ts';

export type Lane = 'north' | 'middle' | 'south';
export type EnemyKind = 'mob' | 'shield' | 'breaker' | 'boss' | 'runner' | 'warden' | 'siege';

export const LANE_NAMES = { north: '北路', middle: '中路', south: '南路', trunk: '归山道' };
export const ENEMY_NAMES: Record<EnemyKind, string> = {
  mob: '游寇', shield: '举盾精英', breaker: '拆防精英', boss: '攻山首领',
  runner: '疾行斥候', warden: '镇符卫', siege: '破阵兽',
};
const newEnemyHints = {
  runner: '行进快，受减速时速度降低 60%，可用缓行阵法减速，或用镇山定住。',
  warden: '法伤减半，可用剑修等普攻集火。',
  siege: '穿过体修的阻挡，须用控制留敌，入门扣 3 点山门。',
} satisfies Partial<Record<EnemyKind, string>>;
export const ENEMY_HINTS: Partial<Record<EnemyKind, string>> = newEnemyHints;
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
  bossVariant?: BossVariant;
  escort?: true;
}

export interface WaveSupply {
  stones: number;
  mana: number;
  healPercent: number;
}

export interface WavePreview {
  wave: number;
  title: string;
  description: string;
  groups: EnemyGroup[];
  hintPads: number[];
  supply?: WaveSupply;
  bossVariant?: BossVariant;
  counter?: string;
}

export const ENEMY_STATS = {
  mob: { hp: 60, speed: 1, hit: 5, interval: 10, gate: 1 },
  shield: { hp: 180, speed: 0.62, hit: 15, interval: 11, gate: 2 },
  breaker: { hp: 150, speed: 0.85, hit: 17, interval: 12, gate: 2 },
  boss: { hp: 270, speed: 0.55, hit: 24, interval: 13, gate: 2 },
  runner: { hp: 43, speed: 1.55, hit: 5, interval: 8, gate: 1 },
  warden: { hp: 125, speed: 0.8, hit: 10, interval: 10, gate: 2 },
  siege: { hp: 170, speed: 0.72, hit: 0, interval: 12, gate: 3 },
};

function group(lane: Lane, count: number, firstMs: number, intervalMs: number, kind: EnemyKind = 'mob', castOffset = 2): EnemyGroup {
  return { lane, kind, count, firstMs, intervalMs, castCell: kind === 'breaker' || kind === 'boss' ? LANES.indexOf(lane) * 4 + castOffset : null };
}

function seededNumber(seed: number, index: number): number {
  let value = (seed ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
  value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
  return (value ^ (value >>> 15)) >>> 0;
}

function seedBit(seed: number, index: number): boolean {
  return (seededNumber(seed, index) & 1) === 1;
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

function supply(stones: number, mana: number, healPercent: number): WaveSupply {
  return { stones, mana, healPercent };
}

const mountainSupplies = [
  supply(2, 1, 35), supply(3, 1, 25), supply(2, 2, 35), supply(3, 1, 45),
  supply(4, 1, 25), supply(2, 2, 50), supply(3, 2, 40),
];

const entry = (title: string, description: string, hintPads: number[], supply: WaveSupply, ...groups: EnemyGroup[]) =>
  ({ title, description, hintPads, supply, groups });

const north = [1, 2, 11];
const south = [7, 8, 11];
const center = [4, 5, 11];
const pass = [9, 10, 11];

const marshWaves = [
  entry('浅滩渡口', '南路浅滩加速，先在南路提前拦截。', south, supply(2, 1, 25),
    group('south', 4, 2400, 4400), group('north', 2, 11000, 4700)),
  entry('踏水斥候', newEnemyHints.runner, south, supply(3, 1, 30),
    group('south', 3, 2700, 4400, 'runner'), group('middle', 3, 5400, 4200)),
  entry('深泥后队', '北路速度慢，北路先发的后队会和南路在归山道相遇。', pass, supply(2, 2, 35),
    group('north', 4, 2300, 3900), group('south', 4, 7100, 3900)),
  entry('苇叶符卫', newEnemyHints.warden, center, supply(3, 1, 40),
    group('middle', 4, 2300, 3500), group('middle', 2, 7000, 6500, 'warden'), group('north', 3, 6400, 3600)),
  entry('两津轮袭', '北路先发，南路斥候后至。归山道需要留守。', north, supply(4, 1, 25),
    group('north', 5, 2400, 3500), group('south', 4, 6100, 4000, 'runner'), group('middle', 1, 15000, 0, 'shield')),
  entry('潮生三口', '中路举盾，南北两路各有一批斥候，镇山可留住合流敌群。', pass, supply(2, 2, 35),
    group('north', 3, 2200, 4300, 'runner'), group('middle', 4, 3500, 3700), group('south', 3, 6800, 4600, 'runner'),
    group('middle', 1, 11300, 0, 'shield')),
  entry('破堤施术', '北路拆防读条，南路斥候抄近路。控制可打断读条。', north, supply(3, 1, 45),
    group('north', 5, 2700, 3100), group('north', 2, 6500, 7200, 'breaker'), group('south', 4, 7600, 3500, 'runner')),
  entry('符卫过汊', '南路镇符卫带领游寇，适合提前安排普攻集火。', south, supply(3, 2, 30),
    group('south', 5, 2400, 3400), group('south', 2, 4600, 7800, 'warden'), group('middle', 4, 8200, 3700)),
  entry('月下水阵', '中路首领随后入场，先清北路与南路的快兵。', pass, supply(4, 1, 35),
    group('north', 5, 2300, 3400), group('south', 5, 3500, 3000, 'runner'), group('middle', 1, 16000, 0, 'boss')),
  entry('回潮争渡', '中路镇符卫与北路举盾精英汇流，两路应尽量分别处理。', center, supply(2, 2, 50),
    group('north', 4, 2200, 3200), group('north', 2, 5500, 7300, 'shield'), group('middle', 3, 5500, 4700, 'warden'),
    group('south', 4, 8200, 3400)),
  entry('雾外奔袭', '斥候成群，南北节奏错开。留住南路敌群可减轻后段压力。', south, supply(4, 2, 30),
    group('north', 4, 2200, 3400, 'runner'), group('middle', 4, 3500, 3400), group('south', 5, 8200, 3100, 'runner'),
    group('middle', 1, 15000, 0, 'breaker')),
  entry('暮潮尽头', '首领从深泥压阵，南路符卫趁潮抵近，提早削薄两侧兵线。', pass, supply(0, 0, 0),
    group('north', 5, 2200, 3400), group('north', 1, 7600, 0, 'boss', 1), group('middle', 4, 3200, 3200, 'runner'),
    group('south', 3, 4800, 4900, 'warden'), group('south', 4, 7800, 3200)),
];

const citadelWaves = [
  entry('石阶哨兵', '先守中路，北路援兵在尾段抵达。', center, supply(3, 1, 30),
    group('middle', 5, 2300, 4100), group('north', 3, 10800, 3900)),
  entry('破阵初鸣', newEnemyHints.siege, center, supply(2, 2, 35),
    group('middle', 4, 2200, 3600), group('middle', 1, 7100, 0, 'siege'), group('south', 3, 7900, 3400)),
  entry('赤石急坡', '归山道加速，北路的斥候适合在第一段控住。', north, supply(4, 1, 30),
    group('north', 4, 2500, 3700, 'runner'), group('south', 5, 3300, 3700)),
  entry('北门重步', '北路先出举盾精英，南路拆防精英随后读条。', north, supply(3, 1, 45),
    group('north', 5, 2400, 3300), group('north', 2, 6800, 8300, 'shield'),
    group('south', 4, 5300, 3500), group('south', 1, 11100, 0, 'breaker')),
  entry('焰墙两翼', '两翼各有破阵兽，控制要留给无法阻挡的目标。', pass, supply(4, 2, 25),
    group('north', 4, 2600, 3800), group('south', 5, 3500, 3300),
    group('north', 1, 6200, 0, 'siege'), group('south', 1, 12600, 0, 'siege')),
  entry('玄石符墙', '中路符卫抗法伤，侧路用游寇扰阵。', center, supply(3, 1, 40),
    group('north', 4, 2900, 3300), group('middle', 3, 4600, 5700, 'warden'), group('south', 4, 6500, 3300)),
  entry('兽蹄回响', '中路两只破阵兽接续进场，要留出时间逐只集火。', center, supply(2, 2, 50),
    group('middle', 5, 2600, 3300), group('middle', 2, 6800, 8600, 'siege'),
    group('north', 4, 7600, 3100, 'runner'), group('south', 3, 10100, 3700)),
  entry('烽楼会师', '北路首领压阵，中路和南路在同一时段冲关。', pass, supply(4, 1, 30),
    group('north', 4, 2500, 3400), group('north', 1, 8100, 0, 'boss'),
    group('middle', 5, 4500, 3100), group('south', 5, 4800, 3100)),
  entry('关前飞尘', '侧路斥候会较早汇流，中路拆防则在后半段读条。', pass, supply(3, 2, 35),
    group('north', 5, 2400, 3100, 'runner'), group('south', 5, 3100, 3100, 'runner'),
    group('middle', 4, 4500, 3600), group('middle', 2, 9100, 6400, 'breaker')),
  entry('符兽并进', '南路先来镇符卫，随后破阵兽沿南路快攻。', south, supply(5, 1, 25),
    group('north', 5, 2400, 3300), group('middle', 4, 3900, 3300),
    group('south', 3, 2800, 4000, 'warden'), group('south', 2, 8300, 8100, 'siege')),
  entry('烽烟压道', '南北两路首领分先后出发。镇山在首领读条时施放更有效。', pass, supply(3, 2, 45),
    group('north', 5, 2300, 3200), group('south', 5, 3200, 3200), group('middle', 4, 3900, 3400, 'runner'),
    group('north', 1, 7200, 0, 'boss'), group('south', 1, 15600, 0, 'boss')),
  entry('赤铁先锋', '破阵兽由北及南依次到场，留意换路后的集火位置。', pass, supply(4, 1, 35),
    group('north', 1, 2900, 0, 'siege'), group('middle', 1, 8500, 0, 'siege'), group('south', 1, 14300, 0, 'siege'),
    group('north', 5, 2300, 3100), group('middle', 4, 3500, 3400), group('south', 5, 4300, 3000)),
  entry('三关封火', '中路符卫寿长，南北拆防会同时寻找目标。', center, supply(3, 2, 50),
    group('middle', 4, 2400, 4700, 'warden'), group('north', 2, 5100, 7200, 'breaker'),
    group('south', 2, 5300, 7200, 'breaker'), group('north', 5, 2200, 3200), group('south', 5, 3300, 3200)),
  entry('山隘决战', '斥候夹带破阵兽分路冲刺，控制和伤害要分段投入。', pass, supply(5, 2, 40),
    group('north', 5, 2400, 3100, 'runner'), group('south', 5, 3300, 3000, 'runner'),
    group('north', 2, 5200, 8000, 'siege'), group('south', 2, 7300, 8300, 'siege'), group('middle', 5, 4300, 3200)),
  entry('赤霄守关', '首领走中路，两侧由符卫和破阵兽掩护，避免把火力堆在单一台位。', pass, supply(0, 0, 0),
    group('north', 4, 2600, 3200), group('north', 2, 7100, 6200, 'warden'),
    group('middle', 5, 3400, 3100), group('middle', 2, 7900, 9200, 'boss', 1),
    group('south', 4, 4300, 3400, 'runner'), group('south', 2, 8700, 7800, 'siege')),
];

export function getEndlessEnemyScale(wave: number) {
  const depth = wave - 1;
  return {
    health: 1 + depth * 0.072 + (depth * 0.024) ** 2,
    damage: 1 + depth * 0.065 + (depth * 0.017) ** 2,
    speed: 1 + Math.min(1, depth * 0.025),
  };
}

const endlessElites: EnemyKind[] = ['shield', 'breaker', 'warden', 'siege'];

function makeEndlessWave(seed: number, wave: number): WavePreview {
  const waveSeed = seededNumber(seed, wave);
  const firstLane = waveSeed % LANES.length;
  const laneAt = (index: number) => LANES[(firstLane + index) % LANES.length];
  const bossWave = wave % 5 === 0;
  const count = Math.min(MAX_ENDLESS_WAVE_ENEMIES, 5 + wave);
  const elites = Math.min(7, Math.floor(wave / 3)) + Number(bossWave);
  const interval = Math.max(1600, 3900 - (wave - 1) * 120);
  const laneCount = Math.min(3, wave);
  const mainGroupCount = count - elites;
  const groups = Array.from({ length: laneCount }, (_, index) => group(
    laneAt(index), Math.floor(mainGroupCount / laneCount) + Number(index < mainGroupCount % laneCount),
    2300 + index * (waveSeed % 2 === 0 ? 900 : 3100), interval,
    wave >= 3 && seedBit(waveSeed, index) ? 'runner' : 'mob',
  ));
  for (let index = 0; index < elites; index++) {
    const kind = bossWave && index === 0 ? 'boss'
      : endlessElites[seededNumber(waveSeed, index + 3) % (wave < 8 ? 2 : endlessElites.length)];
    groups.push(group(laneAt(seededNumber(waveSeed, index + 10) % laneCount), 1, 6400 + index * 2100, 0, kind));
  }
  return {
    wave,
    title: bossWave ? '首领攻山' : '无尽来袭',
    description: bossWave ? '首领率队攻山，入门扣两点山门。' : `${LANE_NAMES[laneAt(0)]}首先来敌。敌军随波次壮大。`,
    hintPads: laneCount === 1 ? [north, center, south][firstLane] : pass,
    supply: supply(bossWave ? 5 : 3, bossWave ? 2 : 1, bossWave ? 45 : 30),
    groups: groups.sort((a, b) => a.firstMs - b.firstMs),
  };
}

export function makeCampaignWave(
  stageId: StageId, seed: number, wave: number, encounterVersion?: typeof ENCOUNTER_VERSION,
): WavePreview | null {
  if (!Number.isSafeInteger(wave) || wave < 1) return null;
  if (stageId === ENDLESS_STAGE_ID) {
    return encounterVersion === ENCOUNTER_VERSION
      ? makeEndlessEncounter(seededNumber(seed, wave), wave)
      : makeEndlessWave(seed, wave);
  }
  if (wave > getStage(stageId).waveCount) return null;
  if (stageId === TRIAL_STAGE_ID) return makeTwinTrialWave();
  if (stageId === 'mountain') {
    const preview = makeWave(seed, wave);
    return preview && { ...preview, supply: { ...(mountainSupplies[wave - 1] ?? supply(0, 0, 0)) } };
  }

  const plan = (stageId === 'marsh' ? marshWaves : citadelWaves)[wave - 1];
  // 赤霄关两翼地形相同，随种子镜像。暮潮泽保留深泥与浅滩的方位。
  const mirrored = stageId === 'citadel' && seedBit(seed, 0);
  const flipLane = { north: 'south', middle: 'middle', south: 'north' } as const;
  const mirrorText = (text: string) => mirrored
    ? text.replace(/[北南]/g, direction => direction === '北' ? '南' : '北')
    : text;
  const groups = plan.groups.map(({ lane, count, firstMs, intervalMs, kind, castCell }) =>
    group(mirrored ? flipLane[lane] : lane, count, firstMs, intervalMs, kind, castCell === null ? 2 : castCell % 4));

  let description = mirrorText(plan.description);
  if (wave >= 3) {
    const left = seedBit(seed, wave * 3 + 1) ? 'north' : 'south';
    const early = seedBit(seed, wave * 3 + 2);
    const firstMs = early ? 5200 : 14700;
    const count = wave >= 8 ? 2 : 1;
    const kind = wave >= 5 && seedBit(seed, wave * 3 + 3) ? 'runner' : 'mob';
    groups.push(group(left, count, firstMs, 2400, kind));
    description += `${LANE_NAMES[left]}${early ? '前段' : '后段'}另有${ENEMY_NAMES[kind]}支援。`;
  }
  return {
    ...plan, wave, description, title: mirrorText(plan.title),
    supply: { ...plan.supply },
    groups: groups.sort((a, b) => a.firstMs - b.firstMs),
    hintPads: plan.hintPads.map(pad => {
      if (!mirrored) return pad;
      if (pad <= 2) return pad + 6;
      return pad >= 6 && pad <= 8 ? pad - 6 : pad;
    }),
  };
}
