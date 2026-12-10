import { ENDLESS_STAGE_ID, getStage } from './campaign.ts';
import type { BattleState } from './combat.ts';

export const AUGMENTS = {
  damage: { name: '同门砺刃', description: '全队普攻伤害 +20%。', multiplier: 1.2 },
  speed: { name: '疾风行诀', description: '全队普攻攻速 +20%。', multiplier: 1.2 },
  health: { name: '固本养元', description: '全队生命上限 +25%，存活弟子同时回复等量生命。', multiplier: 1.25 },
  slow: { name: '凝霜阵', description: '全场敌人移速降低 15%，与临时减速叠加。', multiplier: 0.85 },
  cleave: { name: '分锋诀', description: '指定弟子普攻时，对射界内第二个敌人追加一次 65% 伤害的普攻。', multiplier: 0.65 },
  defense: { name: '金钟护体', description: '全队受到的伤害降低 15%。', multiplier: 0.85 },
  spells: { name: '御剑真诀', description: '宗主御剑伤害从 120 提高至 160。', multiplier: 160 / 120 },
  recovery: { name: '回春灵泉', description: '每次守完一波，补给回复比例提高 50%（四舍五入）。', multiplier: 1.5 },
} as const;

export type AugmentId = keyof typeof AUGMENTS;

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
  if (!count) return 1;
  return 1 + (AUGMENTS[id].multiplier - 1) * stackStrength(count.stacks ?? 1);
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
  const available = (Object.keys(AUGMENTS) as AugmentId[]).filter(id => id !== 'cleave' || eligible.length > 0);
  const pool = available.filter(id => !state.augmentChoices?.some(choice => choice.id === id));
  const repeats = state.stageId === ENDLESS_STAGE_ID && pool.length < 3
    ? available.filter(id => !pool.includes(id)) : [];
  const offers: AugmentOffer[] = [];
  while ((pool.length || repeats.length) && offers.length < 3) {
    const candidates = pool.length ? pool : repeats;
    const [id] = candidates.splice(index(candidates.length), 1);
    offers.push(id === 'cleave' ? { id, discipleId: eligible[index(eligible.length)].disciple.id } : { id });
  }
  return offers;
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
