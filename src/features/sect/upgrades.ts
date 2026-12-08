import { CELLS, PADS } from './combat-data.ts';
import type { BattleUnit } from './combat.ts';
import type { Disciple } from './model';

export const UPGRADE_TYPES = ['damage', 'speed', 'range', 'support', 'tank'] as const;
export type UpgradeType = typeof UPGRADE_TYPES[number];
export const UPGRADE_COSTS = [2, 3, 4] as const;
export const KILLS_PER_STONE = 3;
export const WAVE_STONE_REWARD = 3;

const POWER_PER_LEVEL = 0.25;
const HEALTH_PER_LEVEL = 0.2;
const DEFENSE_PER_LEVEL = 0.1;

export function isUpgradeSupported(unit: BattleUnit, type: UpgradeType): boolean {
  if (!UPGRADE_TYPES.includes(type)) return false;
  const { role } = unit.disciple;
  return type !== 'support' || role === 'array' || role === 'talisman' || role === 'alchemist';
}

function validLevel(level: number | undefined): number {
  return typeof level === 'number' && Number.isInteger(level) ? Math.min(UPGRADE_COSTS.length, Math.max(0, level)) : 0;
}

export function getUpgradeLevel(unit: BattleUnit, type: UpgradeType): number {
  return isUpgradeSupported(unit, type) ? validLevel(unit.upgrades?.[type]) : 0;
}

export const powerMultiplier = (level: number) => 1 + POWER_PER_LEVEL * level;
export const healthMultiplier = (level: number) => 1 + HEALTH_PER_LEVEL * level;
export const damageTakenMultiplier = (level: number) => 1 - DEFENSE_PER_LEVEL * level;

export function getUpgradeDescription(type: UpgradeType, level: number, role?: Disciple['role'], campaign = false): string {
  const rank = validLevel(level);
  const powerPercent = Math.round(POWER_PER_LEVEL * rank * 100);
  switch (type) {
    case 'damage': return `普攻基础伤害 +${powerPercent}%`;
    case 'speed': return `普攻攻速 +${powerPercent}%`;
    case 'range': return `沿道路扩展 ${rank} 层射界`;
    case 'support':
      switch (role) {
        case 'array': return `聚怪目标上限 +${rank}，控制时长${campaign ? '与阵法增伤效果' : ''} +${powerPercent}%`;
        case 'talisman': return campaign ? `破抗印易伤、持续时间与符伤 +${powerPercent}%` : `定敌时长与符伤 +${powerPercent}%`;
        case 'alchemist': return `治疗量、药盾与药效时长 +${powerPercent}%`;
        default: return `辅助技能强度 +${powerPercent}%`;
      }
    case 'tank': return `基础生命 +${Math.round(HEALTH_PER_LEVEL * rank * 100)}%，承伤 −${Math.round(DEFENSE_PER_LEVEL * rank * 100)}%`;
  }
}

const roadNeighbors = CELLS.map(cell => [
  ...CELLS.filter(other => other.next === cell.id).map(other => other.id),
  ...(cell.next === null ? [] : [cell.next]),
]);

const skillRanges = PADS.map(pad => {
  const cells = new Set(pad.cells);
  const levels = [Object.freeze([...cells])];
  for (const _ of UPGRADE_COSTS) {
    for (const cell of [...cells]) {
      for (const neighbor of roadNeighbors[cell]) cells.add(neighbor);
    }
    levels.push(Object.freeze([...cells]));
  }
  return levels;
});

function mageSplash(aim: readonly number[], lingering: boolean): readonly number[] {
  const cells = new Set(aim);
  for (const cell of aim) {
    const next = CELLS[cell].next;
    if (next === null) continue;
    cells.add(next);
    const further = CELLS[next].next;
    if (lingering && further !== null) cells.add(further);
  }
  return Object.freeze([...cells]);
}

const mageRanges = skillRanges.map(levels => levels.map(aim => [mageSplash(aim, false), mageSplash(aim, true)]));
const noCells: readonly number[] = Object.freeze([]);

export function getSkillCells(
  unit: BattleUnit, padId = unit.padId, rangeLevel = getUpgradeLevel(unit, 'range'),
): readonly number[] {
  return padId === null ? noCells : skillRanges[padId]?.[validLevel(rangeLevel)] ?? noCells;
}

export function getAttackCells(
  unit: BattleUnit, padId = unit.padId, rangeLevel = getUpgradeLevel(unit, 'range'),
): readonly number[] {
  if (unit.disciple.role !== 'mage') return getSkillCells(unit, padId, rangeLevel);
  const lingering = Number(unit.disciple.realm > 0 && unit.disciple.branch === 0);
  return padId === null ? noCells : mageRanges[padId]?.[validLevel(rangeLevel)]?.[lingering] ?? noCells;
}
