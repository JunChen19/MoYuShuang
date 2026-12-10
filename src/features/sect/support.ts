import { PADS } from './combat-data.ts';
import type { BattleUnit } from './combat.ts';
import { isSpecialized } from './specializations.ts';
import { getSkillCells, getUpgradeLevel, powerMultiplier } from './upgrades.ts';

export const ARRAY_DAMAGE_BONUS = 0.24;
export const MARK_DAMAGE_BONUS = 0.2;
export const MARK_SHIELD_FACTOR = 0.85;
export const HASTE_INTERVAL_FACTOR = 0.7;

export function supportStrength(unit: BattleUnit): number {
  return powerMultiplier(getUpgradeLevel(unit, 'support'));
}

export function coversAlly(source: BattleUnit, ally: BattleUnit): boolean {
  return ally.padId !== null && PADS[ally.padId].cells.some(cell => getSkillCells(source).includes(cell));
}

export function getArrayAuras(units: readonly BattleUnit[], campaign = true): Map<BattleUnit, { source: BattleUnit; bonus: number }> {
  const auras = new Map<BattleUnit, { source: BattleUnit; bonus: number }>();
  const placed = units.filter(unit => unit.hp > 0 && unit.padId !== null);
  for (const source of placed) {
    if (source.disciple.role !== 'array') continue;
    const bonus = (campaign ? ARRAY_DAMAGE_BONUS * supportStrength(source) : 0) +
      (isSpecialized(source, 'array-amplify') ? 0.18 : 0);
    if (!bonus) continue;
    for (const ally of placed) {
      if (ally === source || !coversAlly(source, ally) || (auras.get(ally)?.bonus ?? 0) >= bonus) continue;
      auras.set(ally, { source, bonus });
    }
  }
  return auras;
}
