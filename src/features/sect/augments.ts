import { ENDLESS_STAGE_ID, getStage } from './campaign.ts';
import type { BattleState } from './combat.ts';

const BASE_AUGMENTS = {
  damage: { name: '同门砺刃', description: '全队普攻伤害 +20%。', multiplier: 1.2 },
  speed: { name: '疾风行诀', description: '全队普攻攻速 +20%。', multiplier: 1.2 },
  health: { name: '固本养元', description: '全队生命上限 +25%，存活弟子同时回复等量生命。', multiplier: 1.25 },
  slow: { name: '凝霜阵', description: '全场敌人移速降低 15%，与临时减速叠加。', multiplier: 0.85 },
  cleave: { name: '分锋诀', description: '指定弟子普攻时，对射界内第二个敌人追加一次 65% 伤害的普攻。', multiplier: 0.65 },
  defense: { name: '金钟护体', description: '全队受到的伤害降低 15%。', multiplier: 0.85 },
  spells: { name: '御剑真诀', description: '宗主御剑伤害从 120 提高至 160。', multiplier: 160 / 120 },
  recovery: { name: '回春灵泉', description: '每次守完一波，补给回复比例提高 50%（四舍五入）。', multiplier: 1.5 },
} as const;

export const AUGMENTS = {
  ...BASE_AUGMENTS,
  frost: { name: '寒锋印', description: '普攻使敌人霜寒 1.6 秒，移速降低 20%。' },
  frostShatter: { name: '碎霜诀', description: '对已经霜寒的敌人，普攻伤害提高 25%。' },
  frostLock: { name: '玄冰锁', description: '霜寒减速提高至 35%，持续时间延长至 2.4 秒。' },
  burn: { name: '离火印', description: '普攻点燃敌人 2 秒，每 0.5 秒造成该次普攻威力 18% 的基础灼烧伤害。重复命中刷新持续时间，保留最高威力。' },
  burnFlare: { name: '炼焰诀', description: '基础灼烧伤害提高至普攻威力的 32%。' },
  burnSpread: { name: '星火燎原', description: '被普攻点燃的敌人阵亡时，点燃同格至多 2 名未燃烧敌人。传递的火焰只能由普攻再次激活传播。' },
  barrier: { name: '金甲阵', description: '每波开始时，驻阵弟子获得 45 点护盾，持续 12 秒。' },
  barrierEdge: { name: '护甲反锋', description: '有护盾的弟子普攻伤害提高 22%。' },
  barrierCycle: { name: '周天金甲', description: '每 12 秒为驻阵弟子重新补充至至少 45 点护盾，持续 12 秒。' },
} as const;

export type AugmentId = keyof typeof AUGMENTS;
export type PathId = 'frost' | 'burn' | 'barrier';
type BaseAugmentId = keyof typeof BASE_AUGMENTS;

export const PATH_NAMES: Record<PathId, string> = {
  frost: '寒霜', burn: '灼烧', barrier: '护盾',
};

const PATH_TIERS = {
  frost: ['frost', 'frostShatter', 'frostLock'],
  burn: ['burn', 'burnFlare', 'burnSpread'],
  barrier: ['barrier', 'barrierEdge', 'barrierCycle'],
} as const;

const PATH_IDS = Object.keys(PATH_TIERS) as PathId[];
const MAX_STARTED_PATHS = 2;
const CAPSTONE_TIER = 2;
const BASE_AUGMENT_IDS = Object.keys(BASE_AUGMENTS) as BaseAugmentId[];

export const AUGMENT_PATHS: Partial<Record<AugmentId, PathId>> = Object.fromEntries(
  PATH_IDS.flatMap(path => PATH_TIERS[path].map(id => [id, path])),
);

export function isSynergyAugment(id: AugmentId): boolean {
  return Boolean(AUGMENT_PATHS[id]);
}

export interface AugmentOffer {
  id: AugmentId;
  discipleId?: string;
}

export interface AugmentChoice extends AugmentOffer {
  wave: number;
  stacks?: number;
}

export function augmentMultiplier(state: BattleState, id: AugmentId): number {
  const count = state.augmentChoices?.find(choice => choice.id === id);
  const augment = AUGMENTS[id];
  if (!count || !('multiplier' in augment)) return 1;
  return 1 + (augment.multiplier - 1) * stackStrength(count.stacks ?? 1);
}

function stackStrength(stacks: number): number {
  return 2 - 0.5 ** (stacks - 1);
}

export function getCleaveMultiplier(state: BattleState, discipleId: string): number {
  const choice = state.augmentChoices?.find(choice => choice.id === 'cleave' && choice.discipleId === discipleId);
  return choice ? Math.min(1, AUGMENTS.cleave.multiplier * stackStrength(choice.stacks ?? 1)) : 0;
}

export function getAugmentOffers(state: BattleState): AugmentOffer[] {
  if (!state.stageId || state.phase !== 'prepare' || state.completedWaves < 3 ||
    state.completedWaves % 3 !== 0 || state.wave !== state.completedWaves + 1 ||
    state.wave > getStage(state.stageId).waveCount ||
    state.augmentChoices?.some(choice => choice.wave === state.wave)) return [];

  const eligible = state.units.filter(unit => unit.hp > 0 && unit.disciple.role !== 'mage');
  let seed = (state.seed ^ Math.imul(state.wave, 0x9e3779b9)) >>> 0;
  const index = (size: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 0x100000000) * size);
  };
  const available = BASE_AUGMENT_IDS.filter(id => id !== 'cleave' || eligible.length > 0);
  const pool: AugmentId[] = available.filter(id => !state.augmentChoices?.some(choice => choice.id === id));
  const offers: AugmentOffer[] = [];
  if (state.buildVersion === 1) {
    const owned = new Set(state.augmentChoices?.map(choice => choice.id));
    const startedPaths = PATH_IDS.filter(path => owned.has(PATH_TIERS[path][0])).length;
    const hasCapstone = PATH_IDS.some(path => owned.has(PATH_TIERS[path][CAPSTONE_TIER]));
    const options = PATH_IDS.flatMap(path => {
      const tier = PATH_TIERS[path].findIndex(id => !owned.has(id));
      if (tier < 0 || (tier === 0 && startedPaths >= MAX_STARTED_PATHS) ||
        (tier === CAPSTONE_TIER && hasCapstone)) return [];
      return [{ id: PATH_TIERS[path][tier], tier }];
    });
    if (options.length) {
      const highestTier = Math.max(...options.map(option => option.tier));
      const compatible = options.filter(option => option.tier === highestTier);
      const selected = compatible[index(compatible.length)];
      offers.push({ id: selected.id });
      pool.push(...options.filter(option => option !== selected).map(option => option.id));
    }
  }
  const repeats = state.stageId === ENDLESS_STAGE_ID && pool.length < 3
    ? available.filter(id => !pool.includes(id)) : [];
  while ((pool.length || repeats.length) && offers.length < 3) {
    const candidates = pool.length ? pool : repeats;
    const [id] = candidates.splice(index(candidates.length), 1);
    offers.push(id === 'cleave' ? { id, discipleId: eligible[index(eligible.length)].disciple.id } : { id });
  }
  return offers;
}

export function getRecommendedAugment(state: BattleState, offers: readonly AugmentOffer[]): AugmentOffer | undefined {
  const owned = new Set(state.augmentChoices?.map(choice => choice.id));
  const followUps = offers.map(offer => {
    const path = AUGMENT_PATHS[offer.id];
    const tier = path ? PATH_TIERS[path].findIndex(id => id === offer.id) : -1;
    const compatible = path && tier > 0 && PATH_TIERS[path].slice(0, tier).every(id => owned.has(id));
    return { offer, score: compatible ? tier + 1 : tier === 0 ? 1 : 0 };
  });
  return followUps.sort((first, second) => second.score - first.score)[0]?.offer;
}

export function chooseAugment(state: BattleState, requested: AugmentOffer): BattleState {
  const offer = getAugmentOffers(state).find(offer => offer.id === requested.id && offer.discipleId === requested.discipleId);
  if (!offer) return state;
  const choices = state.augmentChoices ?? [];
  const prior = choices.find(choice => choice.id === offer.id && choice.discipleId === offer.discipleId);
  const chosen = { ...offer, wave: state.wave, ...(prior && { stacks: (prior.stacks ?? 1) + 1 }) };
  const next = { ...state, augmentChoices: [...choices.filter(choice => choice !== prior), chosen] };
  const healthChange = augmentMultiplier(next, 'health') / augmentMultiplier(state, 'health');
  return {
    ...next,
    units: offer.id === 'health' ? state.units.map(unit => {
      const maxHp = augmentedMaxHp(unit.maxHp, healthChange);
      return { ...unit, maxHp, hp: unit.hp > 0 ? unit.hp + maxHp - unit.maxHp : 0 };
    }) : state.units,
  };
}

export function augmentedMaxHp(maxHp: number, multiplier: number): number {
  return Math.round(maxHp * multiplier);
}
