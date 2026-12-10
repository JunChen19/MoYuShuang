import type { BattleState, BattleUnit } from './combat.ts';
import { PADS } from './combat-data.ts';
import type { Disciple } from './model';
import { getUpgradeLevel, UPGRADE_COSTS, type UpgradeType } from './upgrades.ts';

const SPECIALIZATIONS = {
  sword: [
    { id: 'sword-pierce', name: '破甲剑意', description: '普攻无视护盾减伤。', cost: 14, requires: 'damage' },
    { id: 'sword-duel', name: '诛邪剑意', description: '对同一精英的连续普攻每击额外增加 12% 伤害，最高 60%。', cost: 16, requires: 'damage' },
  ],
  mage: [
    { id: 'mage-embers', name: '余烬术', description: '普攻为主目标附加余烬，在 2 秒内额外造成 50% 伤害，重复命中刷新。', cost: 14, requires: 'damage' },
    { id: 'mage-surge', name: '共鸣术', description: '普攻每多命中一名敌人，本次全体伤害增加 12%，最高 60%。', cost: 16, requires: 'damage' },
  ],
  body: [
    { id: 'body-wall', name: '不动如山', description: '拦截总数与普通敌人拦截上限各 +1。', cost: 12, requires: 'tank' },
    { id: 'body-counter', name: '金刚反震', description: '受到拦截目标普攻时，反击该敌人，基础伤害 24。', cost: 14, requires: 'tank' },
  ],
  array: [
    { id: 'array-amplify', name: '聚灵阵', description: '对射界内的其他弟子额外提供 18 个百分点普攻增伤。', cost: 16, requires: 'support' },
    { id: 'array-slow', name: '凝滞阵', description: '射界内的敌人移动速度降低 25%，同类凝滞阵不叠加。', cost: 14, requires: 'support' },
  ],
  talisman: [
    { id: 'talisman-echo', name: '双生符', description: '每次符术可额外命中一名符合条件的敌人。', cost: 14, requires: 'support' },
    { id: 'talisman-bind', name: '镇魂符', description: '破抗印的易伤效果额外 +15 个百分点，持续时间延长 50%。定敌持续时间延长 50%。', cost: 16, requires: 'support' },
  ],
  alchemist: [
    { id: 'alchemist-stock', name: '随身药囊', description: '每波多携带 2 枚丹药，购买时立即补充 2 枚。', cost: 12, requires: 'support' },
    { id: 'alchemist-renewal', name: '回春丹香', description: '每 5 秒为作用范围内受伤最重的弟子恢复 12% 最大气血。', cost: 16, requires: 'support' },
  ],
} as const satisfies Record<Disciple['role'], readonly {
  id: string;
  name: string;
  description: string;
  cost: number;
  requires: UpgradeType;
}[]>;

export type Specialization = typeof SPECIALIZATIONS[Disciple['role']][number];
export type SpecializationId = Specialization['id'];
export const REFINEMENT_TYPES = ['damage', 'health'] as const;
export type RefinementType = typeof REFINEMENT_TYPES[number];

export function getSpecializations(role: Disciple['role']): readonly Specialization[] {
  return SPECIALIZATIONS[role] ?? [];
}

export function getSpecialization(unit: BattleUnit): Specialization | undefined {
  return getSpecializations(unit.disciple.role).find(choice => choice.id === unit.specialization);
}

export function isSpecialized(unit: BattleUnit, id: SpecializationId): boolean {
  return unit.specialization === id;
}

function eligibleUnit(state: BattleState, discipleId: string): BattleUnit | undefined {
  if ((state.phase !== 'prepare' && state.phase !== 'battle') || !Number.isSafeInteger(state.stones)) return undefined;
  return state.units.find(unit => unit.disciple.id === discipleId && unit.hp > 0 &&
    unit.padId !== null && Number.isInteger(unit.padId) && PADS[unit.padId]);
}

export function getSpecializationCost(state: BattleState, discipleId: string, id: SpecializationId): number | null {
  const unit = eligibleUnit(state, discipleId);
  if (!unit || getSpecialization(unit)) return null;
  const choice = getSpecializations(unit.disciple.role).find(candidate => candidate.id === id);
  return choice && getUpgradeLevel(unit, choice.requires) === UPGRADE_COSTS.length && state.stones >= choice.cost
    ? choice.cost : null;
}

export function purchaseSpecialization(state: BattleState, discipleId: string, id: SpecializationId): BattleState {
  const cost = getSpecializationCost(state, discipleId, id);
  if (cost === null) return state;
  return {
    ...state,
    stones: state.stones - cost,
    units: state.units.map(unit => unit.disciple.id === discipleId ? {
      ...unit, specialization: id,
      tonics: id === 'alchemist-stock' ? unit.tonics + 2 : unit.tonics,
    } : unit),
  };
}

const refinementCosts = [8];
while (true) {
  const previous = refinementCosts[refinementCosts.length - 1];
  const increment = Math.ceil(previous / 2);
  if (previous > Number.MAX_SAFE_INTEGER - increment) break;
  refinementCosts.push(previous + increment);
}

export function getRefinementRank(unit: BattleUnit, type: RefinementType): number {
  const rank = unit.refinements?.[type];
  return typeof rank === 'number' && Number.isSafeInteger(rank) && rank >= 0 && rank <= refinementCosts.length ? rank : 0;
}

export function getNextRefinementPrice(rank: number): number | null {
  return Number.isSafeInteger(rank) ? refinementCosts[rank] ?? null : null;
}

export function getRefinementCost(state: BattleState, discipleId: string, type: RefinementType, expectedRank?: number): number | null {
  if (!REFINEMENT_TYPES.includes(type)) return null;
  const unit = eligibleUnit(state, discipleId);
  if (!unit || getUpgradeLevel(unit, type === 'damage' ? 'damage' : 'tank') !== UPGRADE_COSTS.length) return null;
  const rank = getRefinementRank(unit, type);
  const cost = getNextRefinementPrice(rank);
  return cost !== null && state.stones >= cost && (expectedRank === undefined || rank === expectedRank) ? cost : null;
}
