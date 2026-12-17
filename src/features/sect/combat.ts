import { ENDLESS_STAGE_ID, getStage, getStageSpeed } from './campaign.ts';
import type { StageId } from './campaign.ts';
import { TRIAL_DEPLOY_LIMIT, TRIAL_SEED, TRIAL_STAGE_ID } from './twin-trial.ts';
import { CELLS, ENEMY_NAMES, ENEMY_STATS, LANES, LANE_NAMES, PADS, getEndlessEnemyScale, makeCampaignWave, makeWave } from './combat-data.ts';
import type { EnemyKind, Lane, WavePreview } from './combat-data.ts';
import { BOSS_ENCOUNTERS, ENCOUNTER_VERSION, type BossVariant } from './encounters.ts';
import type { Disciple } from './model';
import { augmentedMaxHp, augmentMultiplier, getAugmentOffers, getCleaveMultiplier } from './augments.ts';
import type { AugmentChoice } from './augments.ts';
import {
  KILLS_PER_STONE, UPGRADE_COSTS, WAVE_STONE_REWARD, damageTakenMultiplier,
  getAttackCells, getSkillCells, getUpgradeLevel, healthMultiplier, isUpgradeSupported, powerMultiplier,
} from './upgrades.ts';
import type { UpgradeType } from './upgrades.ts';
import { getRefinementCost, getRefinementRank, isSpecialized, type RefinementType, type SpecializationId } from './specializations.ts';
import { applyAutoEconomy, type AutoEconomySettings, type EconomyUsage, type RoadTrap, type RoadTrapType } from './stone-economy.ts';
import { coversAlly, getArrayAuras, HASTE_INTERVAL_FACTOR, MARK_DAMAGE_BONUS, MARK_SHIELD_FACTOR, supportStrength } from './support.ts';
import {
  applyPathHit, BARRIER_ATTACK_MULTIPLIER, getPathEffects, isFrosted,
  PATH_BARRIER, PATH_BARRIER_TICKS, spreadBurn, takeBurnDamage,
} from './synergy.ts';

export {
  getNextRefinementPrice, getRefinementCost, getRefinementRank, getSpecialization,
  getSpecializationCost, getSpecializations, purchaseSpecialization, REFINEMENT_TYPES,
} from './specializations.ts';
export type { RefinementType, Specialization, SpecializationId } from './specializations.ts';
export { chooseAugment, getAugmentOffers } from './augments.ts';
export { CELLS, ENEMY_HINTS, ENEMY_NAMES, LANE_NAMES, PADS } from './combat-data.ts';
export { BOSS_ENCOUNTERS } from './encounters.ts';
export type { BossVariant } from './encounters.ts';
export type { EnemyKind, Lane, WavePreview } from './combat-data.ts';
export {
  KILLS_PER_STONE, UPGRADE_COSTS, UPGRADE_TYPES, WAVE_STONE_REWARD,
  getAttackCells, getSkillCells, getUpgradeDescription, getUpgradeLevel, isUpgradeSupported,
} from './upgrades.ts';
export type { UpgradeType } from './upgrades.ts';

export const WAVE_COUNT = 8;
export const STEP_MS = 100;
export const SPELL_COST = { sword: 2, mountain: 2, guard: 1 };
export type Spell = keyof typeof SPELL_COST;

export function getSwordDamage(state: BattleState): number {
  return 120 * augmentMultiplier(state, 'spells') * (state.bonuses?.damage ?? 1);
}
export const BATTLE_EFFECT_TICKS = 7;
export const MAX_BATTLE_EFFECTS = 64;

export type BattleEffectPoint =
  | { type: 'pad'; padId: number }
  | { type: 'gate' }
  | { type: 'cell'; cell: number }
  | ({ type: 'enemy' } & Pick<BattleEnemy, 'id' | 'cell' | 'progress' | 'lane'>);

type EnemyEffectPoint = Extract<BattleEffectPoint, { type: 'enemy' }>;

export interface BattleEffect {
  id: string;
  tick: number;
  kind: 'attack' | 'array' | 'talisman' | 'tonic' | 'mark' | 'haste' | 'rescue' | Spell | 'legacy' | 'enemy-attack' | 'enemy-cast' | 'burn' | 'trap';
  role?: Disciple['role'];
  bossVariant?: BossVariant;
  trapType?: RoadTrapType;
  from: BattleEffectPoint;
  to: BattleEffectPoint;
  displacedFrom?: EnemyEffectPoint;
  sunderHit?: true;
  damage?: number;
  healing?: number;
  defeated?: boolean;
}

export interface UnitConfig {
  variant: 0 | 1;
  eliteOnly: boolean;
  tonic: 'rescue' | 'haste';
  targetCell: number | null;
}

export interface BattleContribution {
  deployed: boolean;
  damage: number;
  kills: number;
  hpLost: number;
  shieldAbsorbed: number;
  blockTicks: number;
  controlled: number;
  interrupts: number;
  marks: number;
  auraAttacks: number;
  healing: number;
  hasteDoses: number;
}

export interface BattleUnit {
  disciple: Disciple;
  padId: number | null;
  hp: number;
  maxHp: number;
  config: UnitConfig;
  contribution?: BattleContribution;
  barrier: number;
  barrierTicks: number;
  hasteTicks: number;
  hasteSourcePad?: number | null;
  rescueTicks?: number;
  legacyTicks: number;
  cooldown: number;
  skillCooldown: number;
  tonics: number;
  lastAttackTick: number;
  lastHitTick: number;
  combo: number;
  comboId: number | null;
  upgrades?: Partial<Record<UpgradeType, number>>;
  specialization?: SpecializationId;
  refinements?: Partial<Record<RefinementType, number>>;
}

export interface BattleEnemy {
  id: number;
  kind: EnemyKind;
  bossVariant?: BossVariant;
  escort?: true;
  bossProtected?: boolean;
  bossTargetPad?: number;
  bossShieldTicks?: number;
  lane: Lane;
  cell: number;
  progress: number;
  hp: number;
  maxHp: number;
  shielded: boolean;
  markTicks?: number;
  markBonus?: number;
  castCell: number | null;
  castDone: boolean;
  castTicks: number;
  controlTicks: number;
  slowTicks: number;
  frostUntil?: number;
  burnUntil?: number;
  burnNextTick?: number;
  burnPower?: number;
  burnCanSpread?: boolean;
  embers?: { nextTick: number; pulses: number; damage: number; discipleId?: string };
  trapSlowTicks?: number;
  artifactSlowTicks?: number;
  artifactSlow?: number;
  immunityTicks: number;
  cooldown: number;
  lastHitTick: number;
}

interface Log { wave: number; tick: number; text: string }
interface Leak { wave: number; lane: Lane; kind: EnemyKind; damage: number; elapsedTicks?: number }
interface Fallen { wave: number; discipleId: string; name: string }
interface Spawn {
  tick: number;
  lane: Lane;
  kind: EnemyKind;
  castCell: number | null;
  bossVariant?: BossVariant;
  escort?: true;
}
export interface FormationChange { discipleId: string; padId: number | null }

export interface BattleBonuses {
  damage: number;
  health: number;
  /** Additional gate durability, in points. */
  gate: number;
}

export interface BattleState {
  speed?: 1 | 2 | 3;
  stageId?: StageId;
  trialFormation?: FormationChange[];
  augmentChoices?: AugmentChoice[];
  wavePlanVersion?: 2;
  encounterVersion?: typeof ENCOUNTER_VERSION;
  buildVersion?: 1;
  economyUsage?: EconomyUsage;
  roadTraps?: RoadTrap[];
  autoEconomy?: AutoEconomySettings;
  seed: number;
  phase: 'prepare' | 'battle' | 'won' | 'lost';
  paused: boolean;
  wave: number;
  tick: number;
  elapsedTicks: number;
  completedWaves: number;
  gate: number;
  gateMax?: number;
  bonuses?: BattleBonuses;
  retreated?: true;
  stones: number;
  kills?: number;
  qi: number;
  units: BattleUnit[];
  enemies: BattleEnemy[];
  effects?: readonly BattleEffect[];
  logs: Log[];
  leaks: Leak[];
  fallen: Fallen[];
  usedSpells: Spell[];
  legacyUsed: boolean;
  moved: string[];
  spawns: Spawn[];
  spawnIndex: number;
}

type MutableBattleState = BattleState & { effects: BattleEffect[] };

export function getGateMax(state: Pick<BattleState, 'gateMax'>): number {
  return state.gateMax ?? 8;
}

export function createBattle(seed: number, disciples: readonly Disciple[], stageId?: StageId, bonuses?: BattleBonuses): BattleState {
  const gate = 8 + (bonuses?.gate ?? 0);
  return {
    seed: stageId === TRIAL_STAGE_ID ? TRIAL_SEED : seed >>> 0, wavePlanVersion: 2, phase: 'prepare', paused: false, wave: 1, tick: 0, elapsedTicks: 0, completedWaves: 0,
    ...(stageId && { stageId }),
    ...(stageId === ENDLESS_STAGE_ID && { encounterVersion: ENCOUNTER_VERSION }),
    buildVersion: 1,
    ...(bonuses && { bonuses: { ...bonuses }, gateMax: gate }),
    gate, stones: getStage(stageId).startingStones, kills: 0, qi: 4, enemies: [], effects: [], logs: [], leaks: [], fallen: [], usedSpells: [],
    legacyUsed: false, moved: [], spawns: [], spawnIndex: 0,
    units: disciples.map(disciple => {
      const maxHp = unitMaxHp(disciple, 0, bonuses?.health);
      return {
        disciple: { ...disciple }, padId: null, hp: maxHp, maxHp, barrier: 0, barrierTicks: 0,
        hasteTicks: 0, legacyTicks: 0, cooldown: 0, skillCooldown: 0, tonics: 0,
        combo: 0, comboId: null, lastAttackTick: -100, lastHitTick: -100,
        contribution: {
          deployed: false, damage: 0, kills: 0, hpLost: 0, shieldAbsorbed: 0, blockTicks: 0,
          controlled: 0, interrupts: 0, marks: 0, auraAttacks: 0, healing: 0, hasteDoses: 0,
        },
        config: { variant: disciple.variant ?? 0, eliteOnly: false, tonic: 'rescue', targetCell: null },
      };
    }),
  };
}

function availableUpgrade(
  state: BattleState, discipleId: string, type: UpgradeType, expectedLevel?: number,
) {
  if (state.phase !== 'prepare' && state.phase !== 'battle') return null;
  const unit = state.units.find(candidate => candidate.disciple.id === discipleId);
  if (!unit || unit.hp <= 0 || unit.padId === null || !PADS[unit.padId] || !isUpgradeSupported(unit, type)) return null;
  const level = getUpgradeLevel(unit, type);
  const cost = UPGRADE_COSTS[level];
  if (cost === undefined || state.stones < cost || (expectedLevel !== undefined && expectedLevel !== level)) return null;
  return { unit, level, cost };
}

export function getUpgradeCost(state: BattleState, discipleId: string, type: UpgradeType, expectedLevel?: number): number | null {
  return availableUpgrade(state, discipleId, type, expectedLevel)?.cost ?? null;
}

export function purchaseUpgrade(state: BattleState, discipleId: string, type: UpgradeType, expectedLevel?: number): BattleState {
  const offer = availableUpgrade(state, discipleId, type, expectedLevel);
  if (!offer) return state;
  const { unit, level, cost } = offer;
  const upgraded = { ...unit, upgrades: { ...unit.upgrades, [type]: level + 1 } };
  if (type === 'tank') {
    updateUnitMaxHp(state, upgraded);
  }
  if (type === 'speed' && unit.cooldown > 0) {
    upgraded.cooldown *= powerMultiplier(level) / powerMultiplier(level + 1);
  }
  return {
    ...state, stones: state.stones - cost,
    units: state.units.map(candidate => candidate === unit ? upgraded : candidate),
  };
}

export function purchaseRefinement(state: BattleState, discipleId: string, type: RefinementType, expectedRank?: number): BattleState {
  const cost = getRefinementCost(state, discipleId, type, expectedRank);
  if (cost === null) return state;
  return {
    ...state,
    stones: state.stones - cost,
    units: state.units.map(unit => {
      if (unit.disciple.id !== discipleId) return unit;
      const refined = { ...unit, refinements: { ...unit.refinements, [type]: getRefinementRank(unit, type) + 1 } };
      if (type === 'health') updateUnitMaxHp(state, refined);
      return refined;
    }),
  };
}

export function getPreview(state: BattleState, offset: 0 | 1 = 0): WavePreview | null {
  if (state.stageId) {
    const preview = makeCampaignWave(state.stageId, state.seed, state.wave + offset, state.encounterVersion);
    if (preview?.supply) preview.supply = {
      ...preview.supply, healPercent: Math.round(preview.supply.healPercent * augmentMultiplier(state, 'recovery')),
    };
    return preview;
  }
  // A wave already in progress resumes its saved spawn queue, including pre-reinforcement saves.
  const legacyWave = offset === 0 && state.phase === 'battle' && state.wavePlanVersion === undefined;
  return makeWave(state.seed, state.wave + offset, !legacyWave);
}

export function getFormationCost(state: BattleState, changes: readonly FormationChange[]): number | null {
  if (state.phase !== 'prepare' || !changes.length) return null;
  const destinations = new Map(changes.map(change => [change.discipleId, change.padId]));
  if (destinations.size !== changes.length) return null;
  const trial = state.stageId === TRIAL_STAGE_ID;
  const moved = new Set(state.moved);
  let cost = 0;
  for (const [id, padId] of destinations) {
    const unit = state.units.find(candidate => candidate.disciple.id === id);
    if (!unit || unit.hp <= 0 || unit.padId === padId) return null;
    if (padId === null ? !trial : !Number.isInteger(padId) || !PADS[padId]) return null;
    if (trial) continue;
    if (moved.has(id)) return null;
    if (unit.padId !== null) moved.add(id);
    cost += unit.padId === null ? 2 : 1;
  }
  const occupants = state.units.map(unit => {
    const destination = destinations.get(unit.disciple.id);
    return destination === undefined ? unit.padId : destination;
  }).filter(padId => padId !== null);
  if (new Set(occupants).size !== occupants.length) return null;
  if (trial) return occupants.length <= TRIAL_DEPLOY_LIMIT ? 0 : null;
  return moved.size <= 2 && cost <= state.stones ? cost : null;
}

export function applyFormation(state: BattleState, changes: readonly FormationChange[]): BattleState {
  const cost = getFormationCost(state, changes);
  if (cost === null) return state;
  const destinations = new Map(changes.map(change => [change.discipleId, change.padId]));
  const moved = state.stageId === TRIAL_STAGE_ID ? state.moved : [
    ...state.moved,
    ...state.units.filter(unit => unit.padId !== null && destinations.has(unit.disciple.id)).map(unit => unit.disciple.id),
  ];
  const units = state.units.map(unit => {
    const padId = destinations.get(unit.disciple.id);
    if (padId === undefined) return unit;
    const targetCells = padId === null ? [] : unit.disciple.role === 'body' ? PADS[padId].blockCells : getSkillCells(unit, padId);
    const targetCell = targetCells.includes(unit.config.targetCell ?? -1) ? unit.config.targetCell : null;
    return { ...unit, padId, config: { ...unit.config, targetCell } };
  });
  return { ...state, stones: state.stones - cost, units, moved };
}

export function configureUnit(state: BattleState, id: string, config: Partial<UnitConfig>): BattleState {
  const unit = state.units.find(candidate => candidate.disciple.id === id);
  if (state.phase !== 'prepare' || !unit || unit.hp <= 0) return state;
  const { role, realm } = unit.disciple;
  const next = { ...unit.config };
  if ((config.variant === 0 || config.variant === 1) && (realm >= 3 || (realm === 2 && state.wave === 1))) next.variant = config.variant;
  if (role === 'talisman' && typeof config.eliteOnly === 'boolean') next.eliteOnly = config.eliteOnly;
  if (role === 'alchemist' && (config.tonic === 'rescue' || config.tonic === 'haste')) next.tonic = config.tonic;
  if ((role === 'body' || role === 'talisman') && (config.targetCell === null || (
    config.targetCell !== undefined && unit.padId !== null &&
    (role === 'body' ? PADS[unit.padId].blockCells : getSkillCells(unit)).includes(config.targetCell)
  ))) next.targetCell = config.targetCell;
  if (Object.keys(next).every(key => next[key as keyof UnitConfig] === unit.config[key as keyof UnitConfig])) return state;
  return { ...state, units: state.units.map(candidate => candidate === unit ? { ...unit, config: next } : candidate) };
}

export function startWave(state: BattleState): BattleState {
  const preview = getPreview(state);
  if (state.phase !== 'prepare' || !preview || getAugmentOffers(state).length) return state;
  const trialFormation = state.stageId === TRIAL_STAGE_ID
    ? activeUnits(state).map(unit => ({ discipleId: unit.disciple.id, padId: unit.padId }))
    : undefined;
  if (trialFormation && (trialFormation.length === 0 || trialFormation.length > TRIAL_DEPLOY_LIMIT)) return state;
  state = applyAutoEconomy(state, purchaseRefinement);
  const { barrier } = getPathEffects(state.augmentChoices);
  const spawns = preview.groups.flatMap(group => Array.from({ length: group.count }, (_, index) => ({
    tick: (group.firstMs + group.intervalMs * index) / STEP_MS,
    lane: group.lane, kind: group.kind, castCell: group.castCell,
    ...(group.bossVariant && { bossVariant: group.bossVariant }),
    ...(group.escort && { escort: group.escort }),
  }))).sort((a, b) => a.tick - b.tick);
  return {
    ...state, ...(trialFormation && { trialFormation }), wavePlanVersion: 2, phase: 'battle', paused: false, tick: 0, spawns, spawnIndex: 0, effects: [],
    units: state.units.map(unit => ({
      ...unit,
      ...(unit.contribution && unit.padId !== null && unit.hp > 0 && {
        contribution: { ...unit.contribution, deployed: true },
      }),
      cooldown: 0, skillCooldown: 0, combo: 0, comboId: null,
      tonics: (unit.disciple.role === 'alchemist' && unit.config.variant === 1 ? 2 : 3) + (isSpecialized(unit, 'alchemist-stock') ? 2 : 0),
      barrier: barrier && unit.padId !== null && unit.hp > 0 ? PATH_BARRIER : 0,
      barrierTicks: barrier && unit.padId !== null && unit.hp > 0 ? PATH_BARRIER_TICKS : 0,
      hasteTicks: 0, legacyTicks: 0,
      ...(state.stageId ? { hasteSourcePad: null, rescueTicks: 0 } : {}),
      lastAttackTick: -100, lastHitTick: -100,
    })),
  };
}

export function createTwinTrialRetry(
  previous: BattleState,
  disciples: readonly Disciple[] = previous.units.map(unit => unit.disciple),
  bonuses: BattleBonuses | undefined = previous.bonuses,
): BattleState {
  if (previous.stageId !== TRIAL_STAGE_ID) return previous;
  const fresh = {
    ...createBattle(TRIAL_SEED, disciples, TRIAL_STAGE_ID, bonuses),
    ...(previous.speed && { speed: previous.speed }),
  };
  const savedFormation = Array.isArray(previous.trialFormation)
    ? previous.trialFormation
    : activeUnits(previous).map(unit => ({ discipleId: unit.disciple.id, padId: unit.padId }));
  const roster = new Set(disciples.map(disciple => disciple.id));
  const changes = savedFormation.filter(change => change && roster.has(change.discipleId) &&
    change.padId !== null && Number.isInteger(change.padId) && PADS[change.padId]);
  const formed = applyFormation(fresh, changes);
  return formed.units.reduce((state, unit) => {
    const prior = previous.units.find(candidate => candidate.disciple.id === unit.disciple.id);
    if (!prior?.config) return state;
    const sameVariant = (prior.disciple.variant ?? 0) === (unit.disciple.variant ?? 0);
    return configureUnit(state, unit.disciple.id, {
      ...prior.config, variant: sameVariant ? prior.config.variant : unit.config.variant,
    });
  }, formed);
}

export function resetTwinTrial(snapshot: BattleState): BattleState {
  return createTwinTrialRetry(snapshot);
}

export function retreatBattle(state: BattleState): BattleState {
  if (state.stageId !== ENDLESS_STAGE_ID || (state.phase !== 'prepare' && state.phase !== 'battle')) return state;
  const next: BattleState = { ...state, phase: 'lost', retreated: true, paused: false, logs: [...state.logs] };
  log(next, '宗主主动撤阵');
  return next;
}

export function setPaused(state: BattleState, paused: boolean): BattleState {
  return state.phase === 'battle' && state.paused !== paused ? { ...state, paused } : state;
}

function mutableCopy(state: BattleState): MutableBattleState {
  return {
    ...state,
    units: state.units.map(unit => ({
      ...unit,
      ...(unit.contribution && { contribution: { ...unit.contribution } }),
    })),
    enemies: state.enemies.map(enemy => ({ ...enemy })),
    ...(state.roadTraps && { roadTraps: state.roadTraps.map(trap => ({ ...trap })) }),
    effects: state.effects?.slice(-MAX_BATTLE_EFFECTS) ?? [],
    logs: [...state.logs], leaks: [...state.leaks], fallen: [...state.fallen],
  };
}

function emitEffect(state: MutableBattleState, effect: Omit<BattleEffect, 'id' | 'tick'>) {
  const tick = state.elapsedTicks;
  const last = state.effects.at(-1);
  const sequence = last?.tick === tick ? Number(last.id.split(':')[2]) + 1 : 0;
  state.effects.push({ ...effect, id: `${state.wave}:${tick}:${sequence}`, tick });
  if (state.effects.length > MAX_BATTLE_EFFECTS) state.effects.shift();
}

function enemyPoint({ id, cell, progress, lane }: BattleEnemy): EnemyEffectPoint {
  return { type: 'enemy', id, cell, progress, lane };
}

function padPoint(padId: number): BattleEffectPoint {
  return { type: 'pad', padId };
}

function enemyEffect(
  state: MutableBattleState, kind: BattleEffect['kind'], from: BattleEffectPoint,
  enemy: BattleEnemy, previousHp: number, role?: Disciple['role'],
  details?: Pick<BattleEffect, 'displacedFrom' | 'sunderHit'>,
) {
  const damage = previousHp - enemy.hp;
  emitEffect(state, {
    kind, from, to: enemyPoint(enemy),
    ...(role ? { role } : {}),
    ...details,
    ...(damage > 0 ? { damage, defeated: enemy.hp === 0 } : {}),
  });
}

function log(state: BattleState, text: string) {
  state.logs.push({ wave: state.wave, tick: state.tick, text });
  if (state.logs.length > 100) state.logs.shift();
}

function realmMultiplier(disciple: Disciple) {
  return 1 + Math.min(disciple.realm * 0.0375, 0.15);
}

function unitMaxHp(disciple: Disciple, tankLevel: number, health = 1, refinementRank = 0) {
  const baseHp = Math.round((disciple.role === 'body' ? 210 : 130) * realmMultiplier(disciple));
  return Math.round(baseHp * (healthMultiplier(tankLevel) + 0.1 * refinementRank) * health * (disciple.artifact?.health ?? 1));
}

export function getBattleUnitMaxHp(state: BattleState, unit: BattleUnit): number {
  return augmentedMaxHp(
    unitMaxHp(unit.disciple, getUpgradeLevel(unit, 'tank'), state.bonuses?.health, getRefinementRank(unit, 'health')),
    augmentMultiplier(state, 'health'),
  );
}

function updateUnitMaxHp(state: BattleState, unit: BattleUnit) {
  const maxHp = getBattleUnitMaxHp(state, unit);
  if (unit.hp > 0) unit.hp = Math.min(maxHp, unit.hp + maxHp - unit.maxHp);
  unit.maxHp = maxHp;
}

function activeUnits(state: BattleState) {
  return state.units.filter((unit): unit is BattleUnit & { padId: number } => unit.padId !== null && unit.hp > 0);
}

function enemyOrder(a: BattleEnemy, b: BattleEnemy) {
  return stage(b) - stage(a) || b.progress - a.progress || a.id - b.id;
}

function stage(enemy: BattleEnemy) {
  return enemy.cell < 12 ? enemy.cell % 4 : enemy.cell - 8;
}

function enemyName(enemy: BattleEnemy): string {
  return enemy.bossVariant ? BOSS_ENCOUNTERS[enemy.bossVariant].name : ENEMY_NAMES[enemy.kind];
}

function guardEscortAlive(state: BattleState): boolean {
  return state.enemies.some(enemy => enemy.escort && enemy.hp > 0);
}

function bossCastTargets(enemy: BattleEnemy, units: ReturnType<typeof activeUnits>) {
  const nextCell = CELLS[enemy.cell].next;
  return units.filter(unit => {
    const cells = PADS[unit.padId].cells;
    return cells.includes(enemy.cell) || (nextCell !== null && cells.includes(nextCell));
  });
}

function stopEnemy(state: BattleState, enemy: BattleEnemy, ticks: number, force = false, bossLimit = 10, source?: BattleContribution) {
  if (!force && enemy.immunityTicks > 0 && !enemy.castTicks) return false;
  if (enemy.castTicks) {
    if (source) source.interrupts++;
    enemy.castTicks = 0;
    if (enemy.bossTargetPad !== undefined) delete enemy.bossTargetPad;
    log(state, enemyName(enemy) + '的读条被打断');
  }
  enemy.controlTicks = Math.max(enemy.controlTicks, enemy.kind === 'boss' ? Math.min(ticks, bossLimit) : ticks);
  enemy.immunityTicks = Math.max(enemy.immunityTicks, enemy.controlTicks + (isElite(enemy) ? 15 : 8));
  return true;
}

function hasShield(enemy: BattleEnemy): boolean {
  return enemy.shielded || (enemy.bossShieldTicks ?? 0) > 0;
}

function enemyDamage(
  state: BattleState, enemy: BattleEnemy, damage: number,
  school: 'physical' | 'piercingPhysical' | 'magic' | 'piercingMagic' = 'physical', attacker?: BattleUnit, resolved = false,
  shieldPierce = 0,
) {
  if (enemy.hp <= 0) return;
  const marked = Boolean(state.stageId) && (enemy.markTicks ?? 0) > 0;
  const physicalShield = marked ? MARK_SHIELD_FACTOR : 0.65;
  const guard = hasShield(enemy) && (school === 'physical' || school === 'magic')
    ? physicalShield + (1 - physicalShield) * shieldPierce
    : 1;
  const resistance = enemy.kind === 'warden' && (school === 'magic' || school === 'piercingMagic') ? (marked ? 0.75 : 0.5) : 1;
  const artifact = attacker?.disciple.artifact;
  const multiplier = attacker ? (state.bonuses?.damage ?? 1) * (artifact?.damage ?? 1) : 1;
  const protection = enemy.bossVariant === 'guardian' && guardEscortAlive(state) ? 0.55 : 1;
  const previousHp = enemy.hp;
  enemy.hp = Math.max(0, enemy.hp - (resolved ? damage : damage * multiplier * guard * resistance * protection * (marked ? 1 + (enemy.markBonus ?? 0) : 1)));
  if (attacker?.contribution) recordDamage(attacker.contribution, previousHp, enemy.hp);
  if (attacker && artifact?.lifesteal) {
    attacker.hp = Math.min(attacker.maxHp, attacker.hp + (previousHp - enemy.hp) * artifact.lifesteal);
  }
  if (enemy.hp > 0 && artifact?.slow && (!enemy.artifactSlowTicks || artifact.slow >= (enemy.artifactSlow ?? 0))) {
    enemy.artifactSlow = artifact.slow;
    enemy.artifactSlowTicks = 15;
  }
  enemy.lastHitTick = state.tick;
  if (enemy.hp === 0) {
    state.kills = (state.kills ?? 0) + 1;
    if (state.stageId !== TRIAL_STAGE_ID && state.kills % KILLS_PER_STONE === 0) state.stones++;
    if (enemy.burnCanSpread) spreadBurn(state.enemies, enemy, state.tick);
  }
}

function recordDamage(contribution: BattleContribution, previousHp: number, hp: number) {
  contribution.damage += previousHp - hp;
  if (previousHp > 0 && hp === 0) contribution.kills++;
}

function applyUnitDamage(state: BattleState, unit: BattleUnit, damage: number) {
  unit.lastHitTick = state.tick;
  damage *= damageTakenMultiplier(getUpgradeLevel(unit, 'tank')) * augmentMultiplier(state, 'defense');
  const absorbed = Math.min(damage, unit.barrier);
  unit.barrier -= absorbed;
  const previousHp = unit.hp;
  unit.hp = Math.max(0, unit.hp - (damage - absorbed));
  if (unit.contribution) {
    unit.contribution.hpLost += previousHp - unit.hp;
    unit.contribution.shieldAbsorbed += absorbed;
  }
  if (unit.hp === 0) {
    unit.padId = null;
    state.fallen.push({ wave: state.wave, discipleId: unit.disciple.id, name: unit.disciple.name });
    log(state, unit.disciple.name + '倒地');
  }
}

function moveEnemies(state: BattleState, frostMovement: number) {
  const stageSpeed = state.stageId === ENDLESS_STAGE_ID ? getEndlessEnemyScale(state.wave).speed : 1;
  const movement = augmentMultiplier(state, 'slow') * stageSpeed;
  const units = activeUnits(state);
  const slowField = new Set(units.filter(unit => isSpecialized(unit, 'array-slow')).flatMap(unit => getSkillCells(unit)));
  const blockers = new Map<number, ReturnType<typeof activeUnits>[number]>();
  const counts = new Map<string, { total: number; mobs: number }>();
  for (const enemy of state.enemies.sort(enemyOrder)) {
    if (enemy.hp <= 0) continue;
    enemy.controlTicks = Math.max(0, enemy.controlTicks - 1);
    enemy.slowTicks = Math.max(0, enemy.slowTicks - 1);
    if (enemy.artifactSlowTicks) enemy.artifactSlowTicks--;
    if (enemy.trapSlowTicks) enemy.trapSlowTicks--;
    if (enemy.markTicks) enemy.markTicks--;
    if (enemy.bossShieldTicks) enemy.bossShieldTicks--;
    enemy.immunityTicks = Math.max(0, enemy.immunityTicks - 1);
    enemy.cooldown = Math.max(0, enemy.cooldown - 1);
    const blocker = enemy.kind === 'siege' ? undefined : units.find(unit => {
      if (unit.disciple.role !== 'body') return false;
      const pad = PADS[unit.padId];
      if (enemy.cell !== (unit.config.targetCell ?? pad.blockCells[0])) return false;
      const occupied = counts.get(unit.disciple.id) ?? { total: 0, mobs: 0 };
      const reserve = unit.disciple.realm >= 1 && unit.disciple.branch === 0;
      const extra = (unit.legacyTicks > 0 ? 2 : 0) + Number(isSpecialized(unit, 'body-wall'));
      return occupied.total < 2 + extra && (isElite(enemy) || !reserve || occupied.mobs < 1 + extra);
    });
    if (blocker) {
      blockers.set(enemy.id, blocker);
      const occupied = counts.get(blocker.disciple.id) ?? { total: 0, mobs: 0 };
      counts.set(blocker.disciple.id, { total: occupied.total + 1, mobs: occupied.mobs + Number(!isElite(enemy)) });
    }
    const canCast = enemy.castCell === enemy.cell || (enemy.bossVariant && enemy.castCell !== null && blocker);
    if (canCast && !enemy.castDone && (!enemy.bossVariant || !enemy.controlTicks)) {
      enemy.castDone = true;
      enemy.castTicks = 26;
      if (enemy.bossVariant === 'charger') {
        const target = bossCastTargets(enemy, units).sort((a, b) => a.hp - b.hp || a.padId - b.padId)[0];
        if (target) enemy.bossTargetPad = target.padId;
        log(state, target ? enemyName(enemy) + '蓄势冲击' + target.disciple.name : enemyName(enemy) + '蓄势冲击');
      } else {
        log(state, LANE_NAMES[enemy.lane] + enemyName(enemy) + '开始读条');
      }
    }
    if (blocker?.contribution && !enemy.controlTicks && !enemy.castTicks) blocker.contribution.blockTicks++;
    if (blocker || enemy.controlTicks || enemy.castTicks) continue;
    const slowed = enemy.slowTicks ? enemy.kind === 'runner' ? 0.4 : 0.65 : 1;
    const terrain = getStageSpeed(state.stageId, CELLS[enemy.cell].lane);
    const artifactSlow = enemy.artifactSlowTicks ? 1 - (enemy.artifactSlow ?? 0) : 1;
    const trapSlow = enemy.trapSlowTicks ? 0.7 : 1;
    enemy.progress += ENEMY_STATS[enemy.kind].speed * (STEP_MS / 1000) * slowed * (slowField.has(enemy.cell) ? 0.75 : 1) * movement * terrain * artifactSlow * trapSlow * (isFrosted(enemy, state.tick) ? frostMovement : 1);
    if (enemy.progress < 1 - 1e-9) continue;
    const next = CELLS[enemy.cell].next;
    if (next !== null) {
      enemy.cell = next;
      enemy.progress = Math.max(0, enemy.progress - 1);
      continue;
    }
    const gateHit = ENEMY_STATS[enemy.kind].gate;
    const damage = state.stageId === TRIAL_STAGE_ID ? Math.min(state.gate, gateHit) : gateHit;
    state.gate = Math.max(0, state.gate - damage);
    state.leaks.push({ wave: state.wave, lane: enemy.lane, kind: enemy.kind, damage, elapsedTicks: state.elapsedTicks });
    log(state, LANE_NAMES[enemy.lane] + enemyName(enemy) + '入门，山门损失' + damage + '点');
    enemy.hp = 0;
    if (!state.gate) break;
  }
  return blockers;
}

function activateRoadTraps(state: MutableBattleState) {
  if (!state.roadTraps?.length) return;
  const healthScale = state.stageId === ENDLESS_STAGE_ID ? getEndlessEnemyScale(state.wave).health : 1;
  const thunderDamage = 45 * (state.bonuses?.damage ?? 1) * Math.sqrt(healthScale);
  for (const trap of state.roadTraps) {
    trap.cooldown = Math.max(0, trap.cooldown - 1);
    if (!trap.charges || trap.cooldown) continue;
    const targets = state.enemies.filter(enemy => enemy.hp > 0 && enemy.cell === trap.cell).slice(0, 4);
    if (!targets.length) continue;
    let damage = 0;
    for (const enemy of targets) {
      if (trap.type === 'frost') {
        enemy.trapSlowTicks = Math.max(enemy.trapSlowTicks ?? 0, 30);
      } else {
        enemy.shielded = false;
        enemy.bossShieldTicks = 0;
        const previousHp = enemy.hp;
        enemyDamage(state, enemy, thunderDamage, 'piercingPhysical');
        damage += previousHp - enemy.hp;
      }
    }
    trap.charges--;
    trap.cooldown = 10;
    emitEffect(state, {
      kind: 'trap', trapType: trap.type, from: { type: 'cell', cell: trap.cell }, to: enemyPoint(targets[0]),
      ...(damage > 0 ? { damage, defeated: targets[0].hp === 0 } : {}),
    });
  }
}

function adjacentUnits(state: BattleState, unit: BattleUnit & { padId: number }) {
  return activeUnits(state).filter(other => coversAlly(unit, other));
}

function unitSkill(state: MutableBattleState, unit: BattleUnit & { padId: number }) {
  if (unit.skillCooldown) return;
  const { role, realm, branch } = unit.disciple;
  const { variant, targetCell, eliteOnly, tonic } = unit.config;
  const pad = PADS[unit.padId];
  const cells = getSkillCells(unit);
  const visible = state.enemies.filter(enemy => enemy.hp > 0 && cells.includes(enemy.cell));
  const support = getUpgradeLevel(unit, 'support');
  const strength = supportStrength(unit);
  const enhancedTicks = (ticks: number) => Math.round(ticks * strength);

  if (role === 'array') {
    const inward = pad.id === 11 ? 13 : pad.cells[pad.cells.length - 1];
    const targets = visible.filter(enemy => {
      if (enemy.immunityTicks > 0) return false;
      const next = CELLS[enemy.cell].next;
      return next === inward || (next !== null && cells.includes(next) &&
        (!pad.cells.includes(enemy.cell) || !pad.cells.includes(next)));
    }).slice(0, (realm && branch === 0 ? 4 : 3) + support);
    for (const enemy of targets) {
      const origin = enemyPoint(enemy);
      if (enemy.kind === 'boss') {
        const previousSlow = enemy.slowTicks;
        enemy.slowTicks = Math.max(enemy.slowTicks, enhancedTicks(24));
        if (unit.contribution && enemy.slowTicks > previousSlow) unit.contribution.controlled++;
        enemy.immunityTicks = enhancedTicks(24);
      } else {
        enemy.cell = CELLS[enemy.cell].next!;
        enemy.progress = 0;
        stopEnemy(state, enemy, enhancedTicks(realm >= 2 && variant ? 12 : 6), false, 10, unit.contribution);
        if (unit.contribution) unit.contribution.controlled++;
        if (realm && branch === 1) enemy.slowTicks = Math.max(enemy.slowTicks, enhancedTicks(20));
      }
      enemyEffect(state, 'array', padPoint(unit.padId), enemy, enemy.hp, role,
        enemy.cell === origin.cell ? undefined : { displacedFrom: origin });
    }
    if (targets.length) unit.skillCooldown = realm >= 2 && variant ? 75 : 60;
  }

  if (role === 'talisman') {
    const echo = isSpecialized(unit, 'talisman-echo');
    const bind = isSpecialized(unit, 'talisman-bind') ? 1.5 : 1;
    const targets = state.stageId
      ? visible.filter(enemy => (targetCell === null || enemy.cell === targetCell) &&
        (!eliteOnly || isElite(enemy)) && (!(enemy.markTicks ?? 0) || enemy.castTicks > 0))
        .sort((a, b) => Number(b.castTicks > 0) - Number(a.castTicks > 0) ||
          Number(isElite(b)) - Number(isElite(a)) || enemyOrder(a, b))
      : visible.filter(enemy => enemy.cell === (targetCell ?? pad.cells[0]) &&
        (!eliteOnly || enemy.kind !== 'mob') && (enemy.immunityTicks === 0 || enemy.castTicks));
    for (const target of targets.slice(0, echo ? 2 : 1)) {
      const previousHp = target.hp;
      if (state.stageId) {
        const remaining = target.markTicks ?? 0;
        target.markTicks = Math.max(remaining, enhancedTicks((realm && branch === 1 ? 55 : 40) * bind));
        target.markBonus = Math.max(remaining ? target.markBonus ?? 0 : 0, MARK_DAMAGE_BONUS * strength + (bind > 1 ? 0.15 : 0));
        if (unit.contribution) unit.contribution.marks++;
        if (target.castTicks) stopEnemy(state, target, enhancedTicks(8 * bind), false, 10, unit.contribution);
        unit.skillCooldown = realm && branch === 0 ? 44 : 52;
      } else {
        if (!stopEnemy(state, target, enhancedTicks((realm && branch === 1 ? 30 : 20) * bind), false, enhancedTicks(10 * bind), unit.contribution)) continue;
        if (unit.contribution) unit.contribution.controlled++;
        unit.skillCooldown = realm && branch === 0 ? 60 : 70;
      }
      if (realm >= 2 && variant) {
        unit.skillCooldown += 15;
        enemyDamage(state, target, 25 * strength, 'piercingMagic', unit);
      }
      enemyEffect(state, state.stageId ? 'mark' : 'talisman', padPoint(unit.padId), target, previousHp, role);
    }
  }

  if (role === 'alchemist' && unit.tonics > 0) {
    const allies = adjacentUnits(state, unit);
    const target = state.stageId && tonic === 'haste'
      ? allies.filter(ally => !ally.hasteTicks &&
        state.enemies.some(enemy => enemy.hp > 0 && getSkillCells(ally).includes(enemy.cell)))
        .sort((a, b) => attackPriority(b) - attackPriority(a))[0]
      : tonic === 'rescue'
      ? allies.filter(ally => ally.hp <= ally.maxHp * (state.stageId ? 0.72 : 0.65)).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0]
      : visible.length || state.enemies.some(enemy => enemy.hp > 0 && allies.some(ally => PADS[ally.padId].cells.includes(enemy.cell)))
        ? allies.find(ally => !ally.hasteTicks) : undefined;
    if (target) {
      const previousHp = target.hp;
      if (tonic === 'rescue') {
        const healing = state.stageId ? realm && branch === 0 ? 67 : 52 : realm && branch === 0 ? 50 : 35;
        target.hp = Math.min(target.maxHp, target.hp + healing * strength);
        if (unit.contribution) unit.contribution.healing += target.hp - previousHp;
        if (state.stageId) target.rescueTicks = 12;
      } else {
        target.hasteTicks = enhancedTicks(state.stageId ? realm && branch === 1 ? 100 : 75 : realm && branch === 1 ? 65 : 45);
        if (unit.contribution) unit.contribution.hasteDoses++;
        if (state.stageId) target.hasteSourcePad = unit.padId;
      }
      if (realm >= 2 && variant) {
        target.barrier = Math.max(target.barrier, 25 * strength);
        target.barrierTicks = Math.max(target.barrierTicks, enhancedTicks(50));
      }
      unit.tonics--;
      unit.skillCooldown = 13;
      emitEffect(state, {
        kind: state.stageId ? tonic : 'tonic', role, from: padPoint(unit.padId), to: padPoint(target.padId),
        ...(state.stageId && tonic === 'rescue' ? { healing: target.hp - previousHp } : {}),
      });
    }
  }
}

function isElite(enemy: BattleEnemy): boolean {
  return enemy.kind !== 'mob' && enemy.kind !== 'runner';
}

function attackPriority(unit: BattleUnit): number {
  const role = unit.disciple.role;
  return role === 'sword' || role === 'mage' ? 2 : role === 'alchemist' ? 0 : 1;
}

function unitAttacks(
  state: MutableBattleState, units: ReturnType<typeof activeUnits>, paths: ReturnType<typeof getPathEffects>,
) {
  const auras = getArrayAuras(units, Boolean(state.stageId));
  const attackDamage = augmentMultiplier(state, 'damage');
  const attackSpeed = augmentMultiplier(state, 'speed');
  for (const unit of units) {
    const { role, realm, branch } = unit.disciple;
    const variant = realm >= 2 && unit.config.variant === 1;
    const aim = getSkillCells(unit);
    const sunder = unit.disciple.technique === 'sunder';
    const shieldPierce = sunder ? 0.65 : 0;
    const attackModifier = (enemy: BattleEnemy) => sunder && !hasShield(enemy) ? 0.85 : 1;
    const [target, secondary] = state.enemies.filter(enemy => enemy.hp > 0 && aim.includes(enemy.cell))
      .sort((a, b) => (sunder ? Number(hasShield(b)) - Number(hasShield(a)) : 0) || enemyOrder(a, b));
    if (!target || target.id !== unit.comboId) {
      unit.combo = 0;
      unit.comboId = target?.id ?? null;
    }
    if (!target) unit.cooldown = Math.max(0, unit.cooldown);
    if (!target || unit.cooldown > 1e-9) continue;
    const baseInterval = role === 'mage' ? 20 : role === 'sword' && realm && branch === 1 ? 8 : 10;
    const interval = baseInterval + (variant && role === 'sword' ? 1 : variant && role === 'mage' ? 3 : 0);
    const hastenedInterval = !state.stageId && unit.hasteTicks > 0 ? Math.ceil(interval * HASTE_INTERVAL_FACTOR) : interval;
    unit.cooldown += hastenedInterval / (powerMultiplier(getUpgradeLevel(unit, 'speed')) * attackSpeed);
    unit.lastAttackTick = state.tick;
    const scale = realmMultiplier(unit.disciple);
    const strengthened = powerMultiplier(getUpgradeLevel(unit, 'damage')) + 0.08 * getRefinementRank(unit, 'damage');
    const aura = auras.get(unit);
    const auraMultiplier = 1 + (aura?.bonus ?? 0);
    if (aura?.source.contribution) aura.source.contribution.auraAttacks++;
    const from = padPoint(unit.padId);
    const barrierDamage = paths.barrierEdge && unit.barrier > 0 ? BARRIER_ATTACK_MULTIPLIER : 1;
    const generalDamage = attackDamage * auraMultiplier * barrierDamage;
    const frostDamage = (enemy: BattleEnemy) => isFrosted(enemy, state.tick) ? paths.frostDamage : 1;
    const onHit = (enemy: BattleEnemy, baseDamage: number) => {
      if (!paths.frostDuration && !paths.burnRatio) return;
      const attackPower = baseDamage * (state.bonuses?.damage ?? 1) * (unit.disciple.artifact?.damage ?? 1);
      applyPathHit(enemy, state.tick, attackPower, paths);
    };
    if (role === 'mage') {
      const cells = getAttackCells(unit);
      const affected = state.enemies.filter(enemy => enemy.hp > 0 && cells.includes(enemy.cell));
      const surge = isSpecialized(unit, 'mage-surge') ? 1 + 0.12 * Math.min(5, affected.length - 1) : 1;
      for (const enemy of affected) {
        const previousHp = enemy.hp;
        const sunderHit = sunder && hasShield(enemy);
        const singleElite = realm && branch === 1 && isElite(enemy) && affected.length === 1;
        const damage = (28 * strengthened + (singleElite ? 10 : 0)) * scale * generalDamage * surge * attackModifier(enemy);
        enemyDamage(state, enemy, damage * frostDamage(enemy), variant ? 'piercingMagic' : 'magic', unit, false, shieldPierce);
        if (enemy === target && enemy.hp > 0 && isSpecialized(unit, 'mage-embers')) {
          const dealt = previousHp - enemy.hp;
          enemy.embers = { nextTick: state.tick + 5, pulses: 4, damage: dealt / 8, discipleId: unit.disciple.id };
        }
        onHit(enemy, damage);
        enemyEffect(state, 'attack', from, enemy, previousHp, role, sunderHit ? { sunderHit: true } : undefined);
      }
      continue;
    }
    const targetModifier = attackModifier(target);
    const sunderHit = sunder && hasShield(target);
    if (role === 'sword' && ++unit.combo >= (realm && branch === 0 ? 2 : 3) && target.shielded) {
      target.shielded = false;
      log(state, unit.disciple.name + '连击破盾');
    }
    const baseDamage = role === 'sword' ? 22 : role === 'body' && variant ? 10 : 14;
    const duel = isSpecialized(unit, 'sword-duel') && isElite(target) ? 1 + 0.12 * Math.min(5, unit.combo) : 1;
    const school = isSpecialized(unit, 'sword-pierce') ? 'piercingPhysical' : 'physical';
    const damage = baseDamage * scale * strengthened * generalDamage;
    const primaryDamage = damage * targetModifier;
    const previousHp = target.hp;
    const targetFrostDamage = frostDamage(target);
    enemyDamage(state, target, primaryDamage * targetFrostDamage * duel, school, unit, false, shieldPierce);
    if (role === 'sword' && variant && unit.combo % 3 === 0) {
      enemyDamage(state, target, 12 * generalDamage * targetModifier * targetFrostDamage, 'piercingMagic', unit);
    }
    onHit(target, primaryDamage * duel);
    enemyEffect(state, 'attack', from, target, previousHp, role, sunderHit ? { sunderHit: true } : undefined);
    const cleave = secondary ? getCleaveMultiplier(state, unit.disciple.id) : 0;
    if (secondary && cleave) {
      const previousHp = secondary.hp;
      const sunderHit = sunder && hasShield(secondary);
      const cleaveDamage = damage * cleave * attackModifier(secondary);
      enemyDamage(state, secondary, cleaveDamage * frostDamage(secondary), school, unit, false, shieldPierce);
      onHit(secondary, cleaveDamage);
      enemyEffect(state, 'attack', from, secondary, previousHp, role, sunderHit ? { sunderHit: true } : undefined);
    }
    if (role === 'body' && variant) unit.hp = Math.min(unit.maxHp, unit.hp + 4);
  }
}

function resolveBossCast(
  state: MutableBattleState, enemy: BattleEnemy, strikes: Map<BattleUnit, number>, damageScale: number,
) {
  const from = enemyPoint(enemy);
  if (enemy.bossVariant === 'charger') {
    const target = activeUnits(state).find(unit => unit.padId === enemy.bossTargetPad);
    delete enemy.bossTargetPad;
    if (!target) return;
    const damage = Math.min(78 * damageScale, target.maxHp * 0.42);
    strikes.set(target, (strikes.get(target) ?? 0) + damage);
    emitEffect(state, { kind: 'enemy-cast', bossVariant: enemy.bossVariant, from, to: padPoint(target.padId) });
    log(state, enemyName(enemy) + '冲击命中' + target.disciple.name);
    return;
  }
  if (enemy.bossVariant === 'siphon') {
    const targets = bossCastTargets(enemy, activeUnits(state)).filter(unit => unit.barrier > 0);
    for (const target of targets) {
      target.barrier -= Math.min(35, target.barrier);
      emitEffect(state, { kind: 'enemy-cast', bossVariant: enemy.bossVariant, from: padPoint(target.padId), to: from });
    }
    if (targets.length) {
      enemy.bossShieldTicks = 50;
      log(state, enemyName(enemy) + '吸取' + targets.length + '名弟子的护盾');
    }
  }
}

function enemyAttacks(state: MutableBattleState, blockers: ReturnType<typeof moveEnemies>) {
  const strikes = new Map<BattleUnit, number>();
  const damageScale = state.stageId === ENDLESS_STAGE_ID ? getEndlessEnemyScale(state.wave).damage : 1;
  for (const enemy of state.enemies) {
    if (enemy.hp <= 0 || enemy.controlTicks) continue;
    if (enemy.castTicks) {
      if (--enemy.castTicks > 0) continue;
      if (enemy.bossVariant) {
        resolveBossCast(state, enemy, strikes, damageScale);
        continue;
      }
      const target = activeUnits(state)
        .filter(unit => PADS[unit.padId].cells.includes(enemy.cell) || PADS[unit.padId].cells.includes(CELLS[enemy.cell].next ?? -1))
        .sort((a, b) => a.hp - b.hp)[0];
      if (target) {
        strikes.set(target, (strikes.get(target) ?? 0) + (enemy.kind === 'boss' ? 100 : 68) * damageScale);
        emitEffect(state, { kind: 'enemy-cast', from: enemyPoint(enemy), to: padPoint(target.padId) });
        log(state, ENEMY_NAMES[enemy.kind] + '拆防命中' + target.disciple.name);
      } else if (enemy.kind === 'breaker') {
        enemy.shielded = true;
        const point = enemyPoint(enemy);
        emitEffect(state, { kind: 'enemy-cast', from: point, to: point });
        log(state, LANE_NAMES[enemy.lane] + '拆防精英蓄成护盾');
      }
      continue;
    }
    const target = blockers.get(enemy.id);
    if (!target || enemy.cooldown) continue;
    const sturdy = target.disciple.realm >= 1 && target.disciple.branch === 1;
    strikes.set(target, (strikes.get(target) ?? 0) + ENEMY_STATS[enemy.kind].hit * damageScale * (sturdy ? 0.7 : 1));
    emitEffect(state, { kind: 'enemy-attack', from: enemyPoint(enemy), to: padPoint(target.padId) });
    enemy.cooldown = ENEMY_STATS[enemy.kind].interval;
    if (isSpecialized(target, 'body-counter')) {
      const previousHp = enemy.hp;
      enemyDamage(state, enemy, 24, 'physical', target);
      enemyEffect(state, 'attack', padPoint(target.padId), enemy, previousHp, 'body');
    }
  }
  return strikes;
}

function tickBattle(state: MutableBattleState) {
  state.tick++;
  state.elapsedTicks++;
  const paths = getPathEffects(state.augmentChoices);
  state.effects = state.effects.filter(effect => state.elapsedTicks - effect.tick < BATTLE_EFFECT_TICKS);
  while (state.spawnIndex < state.spawns.length && state.spawns[state.spawnIndex].tick <= state.tick) {
    const spawn = state.spawns[state.spawnIndex++];
    const scale = state.stageId === ENDLESS_STAGE_ID ? getEndlessEnemyScale(state.wave).health : 1;
    const maxHp = Math.round(ENEMY_STATS[spawn.kind].hp * scale);
    state.enemies.push({
      id: state.spawnIndex, kind: spawn.kind, lane: spawn.lane, cell: LANES.indexOf(spawn.lane) * 4,
      ...(spawn.bossVariant && { bossVariant: spawn.bossVariant }),
      ...(spawn.escort && { escort: spawn.escort }),
      progress: 0, hp: maxHp, maxHp, shielded: spawn.kind === 'shield', castCell: spawn.castCell,
      castDone: false, castTicks: 0, controlTicks: 0, slowTicks: 0, immunityTicks: 0, cooldown: 0, lastHitTick: -100,
    });
  }
  for (const unit of activeUnits(state)) {
    if (unit.cooldown > 0) unit.cooldown -= state.stageId && unit.hasteTicks ? 1 / HASTE_INTERVAL_FACTOR : 1;
    unit.skillCooldown = Math.max(0, unit.skillCooldown - 1);
    unit.legacyTicks = Math.max(0, unit.legacyTicks - 1);
    unit.hasteTicks = Math.max(0, unit.hasteTicks - 1);
    if (unit.rescueTicks) unit.rescueTicks--;
    unit.barrierTicks = Math.max(0, unit.barrierTicks - 1);
    if (!unit.barrierTicks) unit.barrier = 0;
    if (isSpecialized(unit, 'alchemist-renewal') && state.tick % 50 === 0) {
      const target = adjacentUnits(state, unit).filter(ally => ally.hp < ally.maxHp)
        .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (target) {
        const healing = Math.min(target.maxHp * 0.12, target.maxHp - target.hp);
        target.hp += healing;
        if (unit.contribution) unit.contribution.healing += healing;
        emitEffect(state, { kind: 'rescue', role: 'alchemist', from: padPoint(unit.padId), to: padPoint(target.padId), healing });
      }
    }
    if (paths.barrierCycle && state.tick % PATH_BARRIER_TICKS === 0) {
      unit.barrier = Math.max(unit.barrier, PATH_BARRIER);
      unit.barrierTicks = Math.max(unit.barrierTicks, PATH_BARRIER_TICKS);
    }
  }
  if (paths.burnRatio) {
    for (const enemy of state.enemies) {
      const damage = takeBurnDamage(enemy, state.tick);
      if (!damage) continue;
      const previousHp = enemy.hp;
      enemyDamage(state, enemy, damage, 'piercingMagic');
      enemyEffect(state, 'burn', enemyPoint(enemy), enemy, previousHp);
    }
  }
  for (const enemy of state.enemies) {
    if (enemy.hp <= 0 || !enemy.embers || state.tick < enemy.embers.nextTick) continue;
    const { damage, pulses, discipleId } = enemy.embers;
    if (pulses > 1) enemy.embers = { ...enemy.embers, nextTick: state.tick + 5, pulses: pulses - 1 };
    else delete enemy.embers;
    const previousHp = enemy.hp;
    enemyDamage(state, enemy, damage, 'piercingMagic', undefined, true);
    const source = state.units.find(unit => unit.disciple.id === discipleId)?.contribution;
    if (source) recordDamage(source, previousHp, enemy.hp);
    enemyEffect(state, 'burn', enemyPoint(enemy), enemy, previousHp);
  }
  const blockers = moveEnemies(state, paths.frostMovement);
  if (!state.gate) {
    finishTick(state);
    return;
  }
  activateRoadTraps(state);
  const units = activeUnits(state);
  for (const unit of units) unitSkill(state, unit);
  const strikes = enemyAttacks(state, blockers);
  unitAttacks(state, units, paths);
  for (const [unit, damage] of strikes) applyUnitDamage(state, unit, damage);
  finishTick(state);
}

function finishTick(state: BattleState) {
  state.enemies = state.enemies.filter(enemy => enemy.hp > 0);
  const guardian = state.enemies.find(enemy => enemy.bossVariant === 'guardian');
  if (guardian) guardian.bossProtected = guardEscortAlive(state);
  if (!state.gate) {
    state.phase = 'lost';
    return;
  }
  if (state.enemies.length || state.spawnIndex !== state.spawns.length) return;
  state.completedWaves = state.wave;
  log(state, '守过第' + state.wave + '波');
  const supply = state.stageId ? getPreview(state)?.supply : undefined;
  if (supply) {
    const mana = Math.min(supply.mana, 4 - state.qi);
    let recovered = 0;
    state.qi += mana;
    state.stones += supply.stones;
    for (const unit of activeUnits(state)) {
      const healing = Math.min(unit.maxHp - unit.hp, Math.round(unit.maxHp * supply.healPercent / 100));
      unit.hp += healing;
      recovered += healing;
    }
    if (supply.stones || mana || recovered) {
      log(state, '补给：灵石 +' + supply.stones + '，真元 +' + mana + '，弟子共恢复 ' + Math.round(recovered) + ' 气血');
    }
  } else {
    state.qi = Math.min(4, state.qi + 1);
    for (const unit of activeUnits(state)) unit.hp = Math.min(unit.maxHp, unit.hp + 53);
  }
  if (state.stageId !== ENDLESS_STAGE_ID && state.wave === getStage(state.stageId).waveCount) {
    state.phase = 'won';
    return;
  }
  state.phase = 'prepare';
  state.wave++;
  state.tick = 0;
  if (!state.stageId) state.stones += WAVE_STONE_REWARD;
  state.moved = [];
  state.usedSpells = [];
}

export function stepBattle(state: BattleState, ticks = 1): BattleState {
  if (state.phase !== 'battle' || state.paused || !Number.isFinite(ticks) || ticks < 1) return state;
  const next = mutableCopy(state);
  for (let i = 0; i < Math.floor(ticks) && next.phase === 'battle'; i++) tickBattle(next);
  return next;
}

export function getSpellTargets(state: BattleState, spell: Spell, target: number | string): number[] {
  if (spell === 'guard') {
    const unit = activeUnits(state).find(candidate => candidate.disciple.id === target);
    return unit ? [...PADS[unit.padId].cells] : [];
  }
  if (typeof target !== 'number' || !Number.isInteger(target) || !CELLS[target]) return [];
  const neighbor = CELLS[target].next ?? (target > 0 ? target - 1 : null);
  return spell === 'mountain' && neighbor !== null ? [target, neighbor] : [target];
}

export function castSpell(state: BattleState, spell: Spell, target: number | string): BattleState {
  if (state.phase !== 'battle' || state.paused || state.usedSpells.includes(spell) || state.qi < SPELL_COST[spell]) return state;
  const targets = getSpellTargets(state, spell, target);
  if (!targets.length) return state;
  const next = mutableCopy(state);
  const from = { type: 'gate' } as const;
  next.qi -= SPELL_COST[spell];
  next.usedSpells = [...next.usedSpells, spell];
  if (spell === 'guard') {
    const unit = activeUnits(next).find(candidate => candidate.disciple.id === target)!;
    unit.barrier = Math.max(unit.barrier, 80);
    unit.barrierTicks = Math.max(unit.barrierTicks, 60);
    emitEffect(next, { kind: 'guard', from, to: padPoint(unit.padId) });
    log(next, '护法庇护' + unit.disciple.name);
  } else {
    const enemies = next.enemies.filter(enemy => targets.includes(enemy.cell));
    for (const enemy of enemies) {
      const previousHp = enemy.hp;
      if (spell === 'sword') enemyDamage(next, enemy, getSwordDamage(next), 'piercingMagic');
      else stopEnemy(next, enemy, 30, true);
      enemyEffect(next, spell, from, enemy, previousHp);
    }
    for (const cell of targets) {
      if (!enemies.some(enemy => enemy.cell === cell)) emitEffect(next, { kind: spell, from, to: { type: 'cell', cell } });
    }
    log(next, (spell === 'sword' ? '御剑' : '镇山') + '命中' + enemies.length + '名敌人');
    finishTick(next);
  }
  return next;
}

export function castLegacy(state: BattleState, discipleId: string): BattleState {
  const unit = activeUnits(state).find(candidate => candidate.disciple.id === discipleId);
  if (state.phase !== 'battle' || state.paused || state.legacyUsed || unit?.disciple.realm !== 4) return state;
  const next = mutableCopy(state);
  const caster = activeUnits(next).find(candidate => candidate.disciple.id === discipleId)!;
  const cells = getSkillCells(caster);
  const targets = next.enemies.filter(enemy => cells.includes(enemy.cell)).sort(enemyOrder);
  const role = caster.disciple.role;
  const from = padPoint(caster.padId);
  const previousEffect = next.effects.at(-1);
  next.legacyUsed = true;
  switch (role) {
    case 'sword':
      if (targets[0]) {
        const enemy = targets[0];
        const previousHp = enemy.hp;
        enemy.shielded = false;
        enemyDamage(next, enemy, 150, 'piercingMagic', caster);
        enemyEffect(next, 'legacy', from, enemy, previousHp, role);
      }
      break;
    case 'mage':
      for (const enemy of targets) {
        const previousHp = enemy.hp;
        enemyDamage(next, enemy, 95, 'piercingMagic', caster);
        enemyEffect(next, 'legacy', from, enemy, previousHp, role);
      }
      break;
    case 'body':
      caster.legacyTicks = 40;
      break;
    case 'array':
      for (const enemy of targets) {
        stopEnemy(next, enemy, 40, true, 10, caster.contribution);
        if (caster.contribution) caster.contribution.controlled++;
        enemyEffect(next, 'legacy', from, enemy, enemy.hp, role);
      }
      break;
    case 'talisman':
      for (const enemy of targets) {
        const previousHp = enemy.hp;
        stopEnemy(next, enemy, 30, true, 10, caster.contribution);
        if (caster.contribution) caster.contribution.controlled++;
        enemyDamage(next, enemy, 35, 'piercingMagic', caster);
        enemyEffect(next, 'legacy', from, enemy, previousHp, role);
      }
      break;
    case 'alchemist':
      for (const ally of adjacentUnits(next, caster)) {
        const previousHp = ally.hp;
        ally.hp = Math.min(ally.maxHp, ally.hp + 60);
        if (caster.contribution) caster.contribution.healing += ally.hp - previousHp;
        ally.barrier = Math.max(ally.barrier, 60);
        ally.barrierTicks = Math.max(ally.barrierTicks, 60);
        emitEffect(next, { kind: 'legacy', role, from, to: padPoint(ally.padId) });
      }
      break;
  }
  if (next.effects.at(-1) === previousEffect) {
    emitEffect(next, { kind: 'legacy', role, from, to: from });
  }
  log(next, caster.disciple.name + '发动传承术');
  finishTick(next);
  return next;
}
