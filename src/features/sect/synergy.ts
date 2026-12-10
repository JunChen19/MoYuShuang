import type { AugmentChoice } from './augments.ts';
import type { BattleEnemy } from './combat.ts';

export const PATH_BARRIER = 45;
export const PATH_BARRIER_TICKS = 120;
export const BARRIER_ATTACK_MULTIPLIER = 1.22;

const BURN_INTERVAL = 5;
const BURN_DURATION = 20;

export function getPathEffects(choices: readonly AugmentChoice[] = []) {
  let frostDuration = 0;
  let frostMovement = 1;
  let frostDamage = 1;
  let burnRatio = 0;
  let burnSpread = false;
  let barrier = false;
  let barrierEdge = false;
  let barrierCycle = false;
  for (const choice of choices) {
    switch (choice.id) {
      case 'frost': frostDuration = Math.max(frostDuration, 16); frostMovement = Math.min(frostMovement, 0.8); break;
      case 'frostShatter': frostDamage = 1.25; break;
      case 'frostLock': frostDuration = 24; frostMovement = 0.65; break;
      case 'burn': burnRatio = Math.max(burnRatio, 0.18); break;
      case 'burnFlare': burnRatio = 0.32; break;
      case 'burnSpread': burnSpread = true; break;
      case 'barrier': barrier = true; break;
      case 'barrierEdge': barrierEdge = true; break;
      case 'barrierCycle': barrierCycle = true; break;
    }
  }
  return { frostDuration, frostMovement, frostDamage, burnRatio, burnSpread, barrier, barrierEdge, barrierCycle };
}

export function isFrosted(enemy: BattleEnemy, tick: number): boolean {
  return (enemy.frostUntil ?? -1) >= tick;
}

function igniteEnemy(enemy: BattleEnemy, tick: number, power: number, canSpread: boolean) {
  if ((enemy.burnUntil ?? 0) < tick || enemy.burnNextTick === undefined) {
    enemy.burnNextTick = tick + BURN_INTERVAL;
    enemy.burnPower = 0;
  }
  enemy.burnUntil = tick + BURN_DURATION;
  enemy.burnPower = Math.max(enemy.burnPower ?? 0, power);
  enemy.burnCanSpread = canSpread;
}

export function applyPathHit(
  enemy: BattleEnemy, tick: number, attackPower: number, effects: ReturnType<typeof getPathEffects>,
) {
  if (enemy.hp <= 0) return;
  if (effects.frostDuration) enemy.frostUntil = tick + effects.frostDuration;
  if (effects.burnRatio) igniteEnemy(enemy, tick, attackPower * effects.burnRatio, effects.burnSpread);
}

export function spreadBurn(enemies: readonly BattleEnemy[], enemy: BattleEnemy, tick: number) {
  if (!enemy.burnCanSpread || (enemy.burnUntil ?? 0) < tick) return;
  let remaining = 2;
  for (const other of enemies) {
    if (other.hp <= 0 || other.cell !== enemy.cell || (other.burnUntil ?? -1) >= tick) continue;
    igniteEnemy(other, tick, enemy.burnPower ?? 0, false);
    if (--remaining === 0) break;
  }
}

export function takeBurnDamage(enemy: BattleEnemy, tick: number): number {
  if (enemy.hp <= 0 || enemy.burnNextTick !== tick || (enemy.burnUntil ?? 0) < tick) return 0;
  enemy.burnNextTick += BURN_INTERVAL;
  return enemy.burnPower ?? 0;
}
