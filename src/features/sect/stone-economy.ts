import { getGateMax, type BattleState } from './combat.ts';
import { CELLS } from './combat-data.ts';
import type { RefinementType } from './specializations.ts';

export const REPAIR_GATE_COST = 8;
export const REPLENISH_QI_COST = 6;
export const TRAP_COST = { frost: 8, thunder: 10 } as const;
export const TRAP_MAX_CHARGES = 3;
export const MAX_ROAD_TRAPS = 3;
const MAX_QI = 4;
const MAX_AUTO_PURCHASES = 128;

export type RoadTrapType = keyof typeof TRAP_COST;

export interface RoadTrap {
  cell: number;
  type: RoadTrapType;
  charges: number;
  cooldown: number;
}

export interface EconomyUsage {
  band?: number;
  repairs?: number;
  revivals?: number;
  totalRevivals?: number;
  qiWave?: number;
  qiPurchases?: number;
}

export interface AutoEconomySettings {
  enabled: boolean;
  reserve: number;
  discipleId: string | null;
  refinement: RefinementType;
  refillTraps: boolean;
}

export const DEFAULT_AUTO_ECONOMY: Readonly<AutoEconomySettings> = {
  enabled: false, reserve: 20, discipleId: null, refinement: 'damage', refillTraps: false,
};

export type EconomyAction =
  | { kind: 'repair' }
  | { kind: 'revive'; discipleId: string }
  | { kind: 'replenish' }
  | { kind: 'buildTrap'; cell: number; trapType: RoadTrapType }
  | { kind: 'refillTrap'; cell: number };

function waveBand(wave: number): number {
  return Math.floor((wave - 1) / 5);
}

function getUsage(state: BattleState) {
  const usage = state.economyUsage;
  const band = waveBand(state.wave);
  return {
    band,
    repairs: usage?.band === band ? usage.repairs ?? 0 : 0,
    revivals: usage?.band === band ? usage.revivals ?? 0 : 0,
    totalRevivals: usage?.totalRevivals ?? 0,
    qiWave: state.wave,
    qiPurchases: usage?.qiWave === state.wave ? usage.qiPurchases ?? 0 : 0,
  };
}

export function getReviveCost(state: BattleState): number {
  return 20 + 10 * (state.economyUsage?.totalRevivals ?? 0);
}

export function getTrapRefillCost(trap: RoadTrap): number {
  return Math.ceil(TRAP_COST[trap.type] * (TRAP_MAX_CHARGES - trap.charges) / TRAP_MAX_CHARGES);
}

function quoteEconomy(state: BattleState, action: EconomyAction): number | null {
  const usage = getUsage(state);
  if (action.kind === 'replenish') {
    const active = state.phase === 'prepare' || state.phase === 'battle';
    return active && state.qi < MAX_QI && usage.qiPurchases < 2 ? REPLENISH_QI_COST : null;
  }
  if (state.phase !== 'prepare') return null;
  switch (action.kind) {
    case 'repair':
      return state.gate < getGateMax(state) && usage.repairs < 2 ? REPAIR_GATE_COST : null;
    case 'revive': {
      const unit = state.units.find(candidate => candidate.disciple.id === action.discipleId);
      return unit && unit.hp <= 0 && usage.revivals === 0 ? getReviveCost(state) : null;
    }
    case 'buildTrap': {
      const traps = state.roadTraps ?? [];
      const validType = action.trapType === 'frost' || action.trapType === 'thunder';
      if (!validType || !CELLS.some(cell => cell.id === action.cell) || traps.length >= MAX_ROAD_TRAPS || traps.some(trap => trap.cell === action.cell)) return null;
      return TRAP_COST[action.trapType];
    }
    case 'refillTrap': {
      const trap = state.roadTraps?.find(candidate => candidate.cell === action.cell);
      return trap && trap.charges < TRAP_MAX_CHARGES ? getTrapRefillCost(trap) : null;
    }
  }
}

export function getEconomyCost(state: BattleState, action: EconomyAction): number | null {
  const cost = quoteEconomy(state, action);
  return cost != null && cost > 0 && cost <= state.stones ? cost : null;
}

function recordPurchase(state: BattleState, cost: number, text: string): BattleState {
  const log = { wave: state.wave, tick: state.tick, text: `${text}（灵石 −${cost}）` };
  return { ...state, stones: state.stones - cost, logs: [...state.logs.slice(-99), log] };
}

export function purchaseEconomy(state: BattleState, action: EconomyAction): BattleState {
  const cost = getEconomyCost(state, action);
  if (cost === null) return state;
  const usage = getUsage(state);
  switch (action.kind) {
    case 'repair':
      return {
        ...recordPurchase(state, cost, '修复山门耐久 +1'), gate: Math.min(getGateMax(state), state.gate + 1),
        economyUsage: { ...usage, repairs: usage.repairs + 1 },
      };
    case 'revive': {
      const units = state.units.map(unit => unit.disciple.id === action.discipleId ? {
        ...unit, hp: Math.max(1, Math.round(unit.maxHp * 0.6)), padId: null,
        barrier: 0, barrierTicks: 0, hasteTicks: 0, hasteSourcePad: null, rescueTicks: 0, legacyTicks: 0,
        config: { ...unit.config, targetCell: null },
      } : unit);
      const name = units.find(unit => unit.disciple.id === action.discipleId)?.disciple.name;
      return {
        ...recordPurchase(state, cost, `${name}获救，已返回待布阵`), units,
        economyUsage: { ...usage, revivals: usage.revivals + 1, totalRevivals: usage.totalRevivals + 1 },
      };
    }
    case 'replenish':
      return {
        ...recordPurchase(state, cost, '补充真元 +1'), qi: Math.min(MAX_QI, state.qi + 1),
        economyUsage: { ...usage, qiPurchases: usage.qiPurchases + 1 },
      };
    case 'buildTrap':
      return {
        ...recordPurchase(state, cost, action.trapType === 'frost' ? '布置寒霜阵' : '布置落雷阵'),
        roadTraps: [...(state.roadTraps ?? []), { cell: action.cell, type: action.trapType, charges: TRAP_MAX_CHARGES, cooldown: 0 }],
      };
    case 'refillTrap':
      return {
        ...recordPurchase(state, cost, '补充路阵充能'),
        roadTraps: state.roadTraps?.map(trap => trap.cell === action.cell ? { ...trap, charges: TRAP_MAX_CHARGES } : trap),
      };
  }
}

export function configureAutoEconomy(state: BattleState, changes: Partial<AutoEconomySettings>): BattleState {
  if (state.phase !== 'prepare' && state.phase !== 'battle') return state;
  const settings = { ...DEFAULT_AUTO_ECONOMY, ...state.autoEconomy };
  const reserve = typeof changes.reserve === 'number' && Number.isFinite(changes.reserve)
    ? Math.max(0, Math.floor(changes.reserve)) : settings.reserve;
  return { ...state, autoEconomy: { ...settings, ...changes, reserve } };
}

type PurchaseRefinement = (state: BattleState, discipleId: string, refinement: RefinementType) => BattleState;

export function applyAutoEconomy(state: BattleState, refine: PurchaseRefinement): BattleState {
  const settings = state.autoEconomy;
  if (state.phase !== 'prepare' || !settings?.enabled || state.stones <= settings.reserve) return state;
  const budget = { ...state, stones: state.stones - settings.reserve };
  let next = budget;
  if (settings.refillTraps) {
    const traps = [...(state.roadTraps ?? [])].sort((first, second) => first.cell - second.cell);
    for (const trap of traps) next = purchaseEconomy(next, { kind: 'refillTrap', cell: trap.cell });
  }
  if (settings.discipleId !== null) {
    for (let count = 0; count < MAX_AUTO_PURCHASES; count++) {
      const refined = refine(next, settings.discipleId, settings.refinement);
      if (refined.stones >= next.stones || refined.stones < 0) break;
      next = refined;
    }
  }
  return next === budget ? state : { ...next, stones: next.stones + settings.reserve };
}
