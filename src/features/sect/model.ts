import { getCampaignMaterials, getStage, isStageId } from './campaign.ts'
import { battleArtifactDrop, changeProgression, getExpeditionDisciples, getProgressionBonuses, isOwnedArtifact, isProgression, MAX_BUILDING_LEVEL, openingProgression } from './progression.ts'
import type { ArtifactStats, OwnedArtifact, Progression, ProgressionAction } from './progression.ts'
import { applyFormation, configureUnit, createBattle, resetTwinTrial, type BattleState, type UnitConfig } from './combat.ts'
import { CELLS, PADS } from './combat-data.ts'
import { isTwinTrialClear, TRIAL_DEPLOY_LIMIT, TRIAL_SEED, TRIAL_STAGE_ID } from './twin-trial.ts'

export type Role = 'sword' | 'mage' | 'body' | 'array' | 'talisman' | 'alchemist'
export type Branch = 0 | 1
export type Technique = 'sunder'

export interface Disciple {
  id: string
  name: string
  role: Role
  realm: number
  branch: Branch
  variant?: Branch
  technique?: Technique
  artifact?: ArtifactStats
}

export const ROLE_INFO = {
  sword: { name: '剑修', description: '持续单体输出，连续三剑可破盾。', branches: ['破锋 · 两次连击即可破盾', '追袭 · 缩短普攻间隔'] },
  mage: { name: '法修', description: '攻击覆盖格，并波及后一格。', branches: ['余焰 · 余波多延伸一格', '破邪 · 单独命中精英时附加伤害'] },
  body: { name: '体修', description: '阻挡敌人并承受攻击。', branches: ['留位 · 保留一个精英阻挡位', '坚守 · 降低被阻挡敌人的普攻伤害'] },
  array: { name: '阵法师', description: '聚怪并减速首领，新关卡中为覆盖友方提升普攻伤害。', branches: ['聚众 · 每次最多聚四敌', '缓行 · 聚怪后短暂减速'] },
  talisman: { name: '符修', description: '打断读条，新关卡中施加破抗印，削弱敌方护盾并令敌人承受更多伤害。', branches: ['急符 · 更快备符', '久缚 · 控制或破抗印持续更久'] },
  alchemist: { name: '炼丹师', description: '按备战设置为覆盖友方派发救急丹或提速丹。', branches: ['厚药 · 救急丹多回复生命', '续劲 · 提速丹持续更久'] },
} as const satisfies Record<Role, { name: string; description: string; branches: readonly [string, string] }>

export const REALM_NAMES = ['炼气', '筑基', '结丹', '元婴', '化神'] as const
export const BREAKTHROUGH_COSTS = [2, 4, 6, 8] as const
export const EXPANSION_COST = 3
export const RECRUIT_COST = 2
export const MAX_SEATS = 6
export const FOUNDING_SEATS = 3
const SAVE_VERSION = 1
const WAVE_COUNT = 8
const ROLES = Object.keys(ROLE_INFO) as Role[]
const FAMILY_NAMES = ['沈', '柳', '顾', '苏', '谢', '林']
const GIVEN_NAMES = ['清越', '问舟', '明霜', '长岚', '听雨', '照微']

export interface Seat {
  id: number
  disciple: Disciple | null
  candidates: readonly Disciple[]
  refreshed: boolean
}

export interface SavedBattle<T> {
  id: string
  seed: number
  snapshot: T
}

export interface BattleResult<T> {
  battleId: string
  won: boolean
  completedWaves: number
  materials: number
  report: T
  artifactDrop?: OwnedArtifact
  unlockedTechnique?: Technique
  returned?: true
}

export const TRIAL_FORMATION_SLOTS = [0, 1] as const
export type TrialFormationSlot = typeof TRIAL_FORMATION_SLOTS[number]
export type TrialFormation = readonly { discipleId: string; padId: number; config?: UnitConfig }[]
export type TrialFormations = readonly [TrialFormation | null, TrialFormation | null]

export interface SectSave<T> extends Progression {
  version: typeof SAVE_VERSION
  revision: number
  materials: number
  seats: readonly Seat[]
  battle: SavedBattle<T> | null
  lastResult: BattleResult<T> | null
  settledBattleIds: readonly string[]
  sunderUnlocked?: true
  lastTrialResult?: BattleResult<T>
  trialBattleIds?: readonly string[]
  trialFormations?: TrialFormations
}

export type SectAction<T> =
  | { type: 'refresh'; seatId: number }
  | { type: 'recruit'; seatId: number; candidateId: string }
  | { type: 'expand' }
  | { type: 'breakthrough'; discipleId: string; branch?: Branch }
  | { type: 'configure'; discipleId: string; variant: Branch }
  | { type: 'configureTechnique'; discipleId: string; technique?: Technique }
  | { type: 'saveTrialFormation' | 'applyTrialFormation'; battleId: string; slot: TrialFormationSlot }
  | { type: 'restoreTrialFormation'; battleId: string }
  | { type: 'retryTrial'; battleId: string; nextBattleId: string }
  | { type: 'exitTrial'; battleId: string }
  | { type: 'begin'; battle: SavedBattle<T> }
  | { type: 'snapshot'; battleId: string; snapshot: T }
  | { type: 'settle'; battleId: string; won: boolean; completedWaves: number; report?: T }
  | { type: 'returnFromResult'; battleId: string }
  | { type: 'dismissResult'; battleId: string }
  | ProgressionAction

export function sectStorageKey(accountId?: string | null) {
  return accountId ? `moyushuang:sect:account:${encodeURIComponent(accountId)}` : 'moyushuang:sect:guest'
}

function drawSeat(id: number, refreshed = false): Seat {
  const pool = [...ROLES]
  const candidates = Array.from({ length: 3 }, () => {
    const [role] = pool.splice(Math.floor(Math.random() * pool.length), 1)
    const name = FAMILY_NAMES[id - 1] + GIVEN_NAMES[(ROLES.indexOf(role) + Number(refreshed)) % ROLES.length]
    return { id: `${id}-${Number(refreshed)}-${role}`, name, role, realm: 0, branch: 0 as const }
  })
  return { id, disciple: null, candidates, refreshed }
}

function openingSave<T>(): SectSave<T> {
  return {
    ...openingProgression(),
    version: SAVE_VERSION,
    revision: 0,
    materials: 0,
    seats: [drawSeat(1), { id: 2, disciple: null, candidates: [], refreshed: false }, { id: 3, disciple: null, candidates: [], refreshed: false }],
    battle: null,
    lastResult: null,
    settledBattleIds: [],
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isInteger(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function isBranch(value: unknown): value is Branch {
  return value === 0 || value === 1
}

function isDisciple(value: unknown): value is Disciple {
  if (!isRecord(value)) return false
  return isId(value.id) && isId(value.name) && ROLES.includes(value.role as Role)
    && isInteger(value.realm, 0, REALM_NAMES.length - 1) && isBranch(value.branch)
    && value.artifact === undefined
    && (value.technique === undefined || value.technique === 'sunder')
    && (value.variant === undefined || (value.realm >= 2 && isBranch(value.variant)))
}

function isTrialConfig(value: unknown): value is UnitConfig {
  return isRecord(value) && Object.keys(value).every(key => ['variant', 'eliteOnly', 'tonic', 'targetCell'].includes(key))
    && isBranch(value.variant) && typeof value.eliteOnly === 'boolean'
    && (value.tonic === 'rescue' || value.tonic === 'haste')
    && (value.targetCell === null || isInteger(value.targetCell, 0, CELLS.length - 1))
}

function isTrialFormation(value: unknown): value is TrialFormation {
  if (!Array.isArray(value) || value.length === 0 || value.length > TRIAL_DEPLOY_LIMIT) return false
  const disciples = new Set<string>()
  const pads = new Set<number>()
  for (const place of value) {
    if (!isRecord(place) || !isId(place.discipleId) || !isInteger(place.padId, 0) || !PADS[place.padId]
      || disciples.has(place.discipleId) || pads.has(place.padId)
      || (place.config !== undefined && !isTrialConfig(place.config))) return false
    disciples.add(place.discipleId)
    pads.add(place.padId)
  }
  return true
}

export function isAvailableTrialFormation(formation: unknown, roster: readonly Pick<Disciple, 'id'>[]): formation is TrialFormation {
  return isTrialFormation(formation) && formation.every(place => roster.some(disciple => disciple.id === place.discipleId))
}

/** Rebuild a saved lineup from current disciples; shared by application and preview. */
export function resolveTrialFormation(disciples: readonly Disciple[], formation: TrialFormation, bonuses?: BattleState['bonuses']) {
  const fresh = createBattle(TRIAL_SEED, disciples, TRIAL_STAGE_ID, bonuses)
  const defaults = applyFormation(fresh, formation)
  let battle = defaults
  for (const place of formation) {
    if (place.config) battle = configureUnit(battle, place.discipleId, place.config)
  }
  return { defaults, battle }
}

export function getTrialOpeningFormation(report: BattleState | undefined): TrialFormation | undefined {
  return isTrialFormation(report?.trialFormation) ? report.trialFormation : undefined
}

function getDeployedFormation(battle: BattleState): TrialFormation {
  return battle.units.flatMap(unit => unit.padId === null || unit.hp <= 0
    ? [] : [{ discipleId: unit.disciple.id, padId: unit.padId }])
}

export function compareTrialFormations(report: BattleState, current: BattleState) {
  const opening = getTrialOpeningFormation(report)
  if (!opening) return undefined
  const previousByPad = new Map(opening.map(place => [place.padId, place.discipleId]))
  const currentByPad = new Map(getDeployedFormation(current).map(place => [place.padId, place.discipleId]))
  const pads = new Set([...previousByPad.keys(), ...currentByPad.keys()])
  return [...pads].sort((first, second) => first - second).map(padId => ({
    padId, previous: previousByPad.get(padId), current: currentByPad.get(padId),
  }))
}

function isTwinTrialSnapshot(value: unknown): value is BattleState {
  return isRecord(value) && value.stageId === TRIAL_STAGE_ID && value.seed === TRIAL_SEED
    && (value.phase === 'prepare' || value.phase === 'battle' || value.phase === 'won' || value.phase === 'lost')
    && Array.isArray(value.leaks) && Array.isArray(value.units)
    && value.units.every(unit => isRecord(unit) && isRecord(unit.disciple)
      && isRecord(unit.config) && (unit.padId === null || isInteger(unit.padId, 0)))
}

function isBattle(value: unknown): value is SavedBattle<unknown> {
  return isRecord(value) && isId(value.id) && isInteger(value.seed, 0, 0xffffffff)
    && value.snapshot !== undefined && value.snapshot !== null
    && (stageOf(value.snapshot) !== TRIAL_STAGE_ID
      || (value.seed === TRIAL_SEED && isTwinTrialSnapshot(value.snapshot)))
}

function stageOf(report: unknown) {
  return isRecord(report) ? report.stageId : undefined
}

function gateMaximum(gateMax: unknown): number | null {
  if (gateMax === undefined) return 8
  return isInteger(gateMax, 8, 8 + MAX_BUILDING_LEVEL) ? gateMax : null
}

function isOutcome(won: unknown, completedWaves: unknown, report: unknown): completedWaves is number {
  const stageId = stageOf(report)
  if (stageId === TRIAL_STAGE_ID) {
    if (!isTwinTrialSnapshot(report) || report.completedWaves !== completedWaves) return false
    const gateMax = gateMaximum(report.gateMax)
    if (gateMax === null || won !== isTwinTrialClear(report)) return false
    return report.phase === 'won'
      ? completedWaves === 1 && isInteger(report.gate, 1, gateMax)
      : report.phase === 'lost' && completedWaves === 0 && report.gate === 0
  }
  if (stageId !== undefined) {
    if (!isStageId(stageId) || !isRecord(report) || report.completedWaves !== completedWaves) return false
    const gateMax = gateMaximum(report.gateMax)
    if (gateMax === null) return false
    const total = getStage(stageId).waveCount
    if (stageId === 'endless') {
      return won === false && report.phase === 'lost' && isInteger(completedWaves, 0)
        && (report.retreated === true ? isInteger(report.gate, 1, gateMax) : report.gate === 0)
    }
    return won === true
      ? report.phase === 'won' && completedWaves === total && isInteger(report.gate, 1, gateMax)
      : won === false && report.phase === 'lost' && report.gate === 0 && isInteger(completedWaves, 0, total - 1)
  }
  return won === true
    ? completedWaves === WAVE_COUNT
    : won === false && isInteger(completedWaves, 0, WAVE_COUNT - 1)
}

export function battleMaterials(won: boolean, completedWaves: number, report?: unknown) {
  if (stageOf(report) === TRIAL_STAGE_ID) return 0
  if (isRecord(report) && isStageId(report.stageId)) {
    const gateMax = gateMaximum(report.gateMax)
    if (gateMax !== null && isInteger(report.gate, 0, gateMax)) {
      return getCampaignMaterials(report.stageId, won, completedWaves, report.gate, gateMax)
    }
  }
  return won ? 6 : Math.min(3, Math.floor(completedWaves / 2))
}

function isResult(value: unknown): value is BattleResult<unknown> {
  return isRecord(value) && isId(value.battleId) && isOutcome(value.won, value.completedWaves, value.report)
    && (value.returned === undefined || value.returned === true)
    && value.materials === battleMaterials(value.won === true, value.completedWaves, value.report)
    && (value.unlockedTechnique === undefined
      || (value.unlockedTechnique === 'sunder' && isTwinTrialClear(value.report)))
    && (value.artifactDrop === undefined || (stageOf(value.report) !== TRIAL_STAGE_ID && isOwnedArtifact(value.artifactDrop)
      && value.completedWaves > 0 && value.artifactDrop.id === `drop:${value.battleId}`
      && value.artifactDrop.level === 1 && value.artifactDrop.equippedTo === null))
    && value.report !== undefined && value.report !== null
}

function isBattleIdList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isId) && new Set(value).size === value.length
}

function hasBattleId<T>(save: SectSave<T>, id: string) {
  return save.settledBattleIds.includes(id) || (save.trialBattleIds?.includes(id) ?? false)
}

function isSave<T>(value: unknown): value is SectSave<T> {
  if (!isRecord(value) || value.version !== SAVE_VERSION || !isInteger(value.revision, 0)
    || !isInteger(value.materials, 0) || !Array.isArray(value.seats)
    || !isInteger(value.seats.length, FOUNDING_SEATS, MAX_SEATS)
    || !isBattleIdList(value.settledBattleIds)
    || (value.trialBattleIds !== undefined && (!isBattleIdList(value.trialBattleIds) || value.trialBattleIds.length > 2))
    || (value.trialFormations !== undefined && (!Array.isArray(value.trialFormations)
      || value.trialFormations.length !== TRIAL_FORMATION_SLOTS.length
      || !value.trialFormations.every(formation => formation === null || isTrialFormation(formation))))
    || (value.sunderUnlocked !== undefined && value.sunderUnlocked !== true)) return false
  const { settledBattleIds, trialBattleIds } = value
  if (trialBattleIds?.some(id => settledBattleIds.includes(id))) return false

  let hasFoundingDraft = false
  const discipleIds = new Set<string>()
  const recruitedIds = new Set<string>()
  for (let index = 0; index < value.seats.length; index++) {
    const seat: unknown = value.seats[index]
    if (!isRecord(seat) || seat.id !== index + 1 || typeof seat.refreshed !== 'boolean'
      || !Array.isArray(seat.candidates)) return false
    if (isDisciple(seat.disciple)) {
      if (seat.candidates.length || discipleIds.has(seat.disciple.id)
        || (seat.disciple.technique && value.sunderUnlocked !== true)
        || (hasFoundingDraft && index < FOUNDING_SEATS)) return false
      discipleIds.add(seat.disciple.id)
      recruitedIds.add(seat.disciple.id)
      continue
    }
    if (seat.disciple !== null) return false
    if (hasFoundingDraft && index < FOUNDING_SEATS) {
      if (seat.candidates.length || seat.refreshed) return false
      continue
    }
    if (seat.candidates.length !== 3 || !seat.candidates.every(isDisciple)
      || new Set(seat.candidates.map((candidate) => candidate.role)).size !== 3) return false
    for (const candidate of seat.candidates) {
      if (candidate.realm !== 0 || candidate.technique || discipleIds.has(candidate.id)) return false
      discipleIds.add(candidate.id)
    }
    if (index < FOUNDING_SEATS) hasFoundingDraft = true
  }

  if (!isProgression(value, recruitedIds)) return false
  if (hasFoundingDraft && (value.seats.length !== FOUNDING_SEATS || value.materials !== 0
    || settledBattleIds.length || trialBattleIds?.length || value.battle !== null
    || value.lastResult !== null || value.lastTrialResult !== undefined || value.sunderUnlocked)) return false
  if (value.battle !== null) {
    if (!isBattle(value.battle)) return false
    const { id } = value.battle
    if (settledBattleIds.includes(id) || trialBattleIds?.includes(id)) return false
  }
  if (value.lastResult !== null && (!isResult(value.lastResult)
    || stageOf(value.lastResult.report) === TRIAL_STAGE_ID
    || !settledBattleIds.includes(value.lastResult.battleId))) return false
  if (value.lastTrialResult !== undefined) {
    if (!isResult(value.lastTrialResult)
      || stageOf(value.lastTrialResult.report) !== TRIAL_STAGE_ID
      || !trialBattleIds?.includes(value.lastTrialResult.battleId)
      || (value.lastTrialResult.won && value.sunderUnlocked !== true)) return false
  }
  return true
}

function readOrCreate<T>(key: string): SectSave<T> {
  const raw = localStorage.getItem(key)
  if (raw !== null) {
    const parsed: unknown = JSON.parse(raw)
    const legacy = isRecord(parsed) && !['buildings', 'artifacts', 'market'].some(field => Object.hasOwn(parsed, field))
    const save = legacy ? { ...parsed, ...openingProgression() } : parsed
    if (!isSave<T>(save)) throw new Error('无法读取宗门存档，存档版本或内容不受支持。')
    return save
  }
  const save = openingSave<T>()
  localStorage.setItem(key, JSON.stringify(save))
  return save
}

function finishTrial<T>(save: SectSave<T>, battle: SavedBattle<T>, snapshot: BattleState): SectSave<T> {
  const { completedWaves, phase } = snapshot
  if (phase !== 'won' && phase !== 'lost') {
    const lastResultId = save.lastTrialResult?.battleId
    return { ...save, battle: null, trialBattleIds: lastResultId ? [battle.id, lastResultId] : [battle.id] }
  }

  const won = isTwinTrialClear(snapshot)
  if (!isOutcome(won, completedWaves, snapshot)) return save
  const unlockedTechnique = won && !save.sunderUnlocked ? 'sunder' : undefined
  return {
    ...save,
    battle: null,
    trialBattleIds: [battle.id],
    ...(unlockedTechnique && { sunderUnlocked: true as const }),
    lastTrialResult: {
      battleId: battle.id,
      won,
      completedWaves,
      materials: 0,
      report: battle.snapshot,
      ...(unlockedTechnique && { unlockedTechnique }),
    },
  }
}

function changeSect<T>(save: SectSave<T>, action: SectAction<T>): SectSave<T> {
  const founded = save.seats.slice(0, FOUNDING_SEATS).every((seat) => seat.disciple !== null)
  switch (action.type) {
    case 'refresh':
    case 'recruit': {
      if (save.battle) return save
      const seat = save.seats.find((entry) => entry.id === action.seatId)
      if (!seat || seat.disciple || seat.candidates.length === 0) return save
      if (action.type === 'refresh') {
        if (seat.refreshed) return save
        return { ...save, seats: save.seats.map((entry) => entry === seat ? drawSeat(seat.id, true) : entry) }
      }
      const cost = seat.id <= FOUNDING_SEATS ? 0 : RECRUIT_COST
      const disciple = seat.candidates.find((candidate) => candidate.id === action.candidateId)
      if (!disciple || save.materials < cost) return save
      return {
        ...save,
        materials: save.materials - cost,
        seats: save.seats.map((entry) => {
          if (entry === seat) return { ...seat, disciple, candidates: [] }
          if (seat.id < FOUNDING_SEATS && entry.id === seat.id + 1) return drawSeat(entry.id)
          return entry
        }),
      }
    }
    case 'expand':
      if (!founded || save.battle || save.seats.length >= MAX_SEATS || save.materials < EXPANSION_COST) return save
      return {
        ...save,
        materials: save.materials - EXPANSION_COST,
        seats: [...save.seats, drawSeat(save.seats.length + 1)],
      }
    case 'breakthrough':
    case 'configure':
    case 'configureTechnique': {
      if (!founded || save.battle) return save
      const seat = save.seats.find((entry) => entry.disciple?.id === action.discipleId)
      const disciple = seat?.disciple
      if (!disciple) return save
      if (action.type === 'configureTechnique') {
        if (!save.sunderUnlocked || disciple.technique === action.technique
          || (action.technique !== undefined && action.technique !== 'sunder')) return save
        const { technique: _technique, ...original } = disciple
        const updated = action.technique ? { ...original, technique: action.technique } : original
        return {
          ...save,
          seats: save.seats.map(entry => entry === seat ? { ...entry, disciple: updated } : entry),
        }
      }
      if (action.type === 'configure') {
        if (disciple.realm < 2 || !isBranch(action.variant) || (disciple.variant ?? 0) === action.variant) return save
        return {
          ...save,
          seats: save.seats.map((entry) => entry === seat ? { ...entry, disciple: { ...disciple, variant: action.variant } } : entry),
        }
      }
      const cost = BREAKTHROUGH_COSTS[disciple.realm]
      if (cost === undefined || save.materials < cost) return save
      const branch = disciple.realm === 0 ? action.branch : disciple.branch
      if (!isBranch(branch)) return save
      const promoted: Disciple = {
        ...disciple,
        realm: disciple.realm + 1,
        branch,
      }
      return {
        ...save,
        materials: save.materials - cost,
        seats: save.seats.map((entry) => entry === seat ? { ...entry, disciple: promoted } : entry),
      }
    }
    case 'saveTrialFormation':
    case 'applyTrialFormation':
    case 'restoreTrialFormation': {
      const active = save.battle
      const previous = active?.snapshot
      if (!founded || !active || active.id !== action.battleId
        || !isTwinTrialSnapshot(previous) || previous.phase !== 'prepare') return save
      if (action.type !== 'restoreTrialFormation' && !TRIAL_FORMATION_SLOTS.includes(action.slot)) return save
      const disciples = getExpeditionDisciples(save)
      const formations = save.trialFormations ?? [null, null]
      if (action.type === 'saveTrialFormation') {
        const formation = getDeployedFormation(previous).map(place => {
          const config = previous.units.find(unit => unit.disciple.id === place.discipleId)!.config
          return { ...place, config: { variant: config.variant, eliteOnly: config.eliteOnly, tonic: config.tonic, targetCell: config.targetCell } }
        })
        if (!isAvailableTrialFormation(formation, disciples)) return save
        const trialFormations: TrialFormations = action.slot === 0
          ? [formation, formations[1]] : [formations[0], formation]
        return { ...save, trialFormations }
      }
      const report = save.lastTrialResult?.report
      const formation = action.type === 'restoreTrialFormation'
        ? getTrialOpeningFormation(isTwinTrialSnapshot(report) ? report : undefined)
        : formations[action.slot]
      if (!isAvailableTrialFormation(formation, disciples)) return save
      const { battle: formed } = resolveTrialFormation(disciples, formation, getProgressionBonuses(save))
      const snapshot = previous.speed === undefined ? formed : { ...formed, speed: previous.speed }
      return { ...save, battle: { ...active, snapshot: snapshot as T } }
    }
    case 'retryTrial':
    case 'exitTrial': {
      const active = save.battle
      const result = save.lastTrialResult
      if (active && active.id !== action.battleId) return save
      if (!active && result?.battleId !== action.battleId) return save
      const snapshot = active ? active.snapshot : result?.report
      if (!isTwinTrialSnapshot(snapshot)) return save
      if (action.type === 'retryTrial'
        && (!isId(action.nextBattleId) || action.nextBattleId === action.battleId || hasBattleId(save, action.nextBattleId))) return save

      const finished = active ? finishTrial(save, active, snapshot) : save
      if (active && finished === save) return save
      const lastTrialResult = finished.lastTrialResult
      const returned = lastTrialResult?.battleId === action.battleId && !lastTrialResult.returned
        ? { ...finished, lastTrialResult: { ...lastTrialResult, returned: true as const } }
        : finished
      return action.type === 'retryTrial'
        ? { ...returned, battle: { id: action.nextBattleId, seed: TRIAL_SEED, snapshot: resetTwinTrial(snapshot) as T } }
        : returned
    }
    case 'begin':
      if (!founded || save.battle || !isBattle(action.battle) || hasBattleId(save, action.battle.id)) return save
      return { ...save, battle: action.battle }
    case 'snapshot':
      if (save.battle?.id !== action.battleId || action.snapshot == null || stageOf(action.snapshot) !== stageOf(save.battle.snapshot)) return save
      if (stageOf(action.snapshot) === TRIAL_STAGE_ID) {
        const previous = save.battle.snapshot
        const next = action.snapshot
        if (!isTwinTrialSnapshot(next) || (isTwinTrialSnapshot(previous)
          && (previous.phase === 'won' || previous.phase === 'lost'))) return save
        if ((next.phase === 'won' || next.phase === 'lost')
          && !isOutcome(isTwinTrialClear(next), next.completedWaves, next)) return save
      }
      return { ...save, battle: { ...save.battle, snapshot: action.snapshot } }
    case 'settle': {
      if (save.battle?.id !== action.battleId) return save
      const snapshot = save.battle.snapshot
      if (isTwinTrialSnapshot(snapshot)) {
        if ((snapshot.phase !== 'won' && snapshot.phase !== 'lost') || action.completedWaves !== snapshot.completedWaves
          || action.won !== (snapshot.phase === 'won')) return save
        return finishTrial(save, save.battle, snapshot)
      }
      const report = stageOf(snapshot) === undefined ? action.report ?? snapshot : snapshot
      if (stageOf(report) !== stageOf(snapshot) || !isOutcome(action.won, action.completedWaves, report)) return save
      const materials = battleMaterials(action.won, action.completedWaves, report)
      const artifactDrop = battleArtifactDrop(action.battleId, save.battle.seed, action.completedWaves)
      if (artifactDrop && (save.artifacts.some(artifact => artifact.id === artifactDrop.id)
        || save.market.some(offer => offer.id === artifactDrop.id))) return save
      return {
        ...save,
        materials: save.materials + materials,
        artifacts: artifactDrop ? [...save.artifacts, artifactDrop] : save.artifacts,
        battle: null,
        lastResult: {
          battleId: action.battleId,
          won: action.won,
          completedWaves: action.completedWaves,
          materials,
          report,
          ...(artifactDrop && { artifactDrop }),
        },
        settledBattleIds: [...save.settledBattleIds, action.battleId],
      }
    }
    case 'returnFromResult':
      return !save.battle && save.lastResult?.battleId === action.battleId && !save.lastResult.returned
        ? { ...save, lastResult: { ...save.lastResult, returned: true } }
        : save
    case 'dismissResult':
      return save.lastResult?.battleId === action.battleId ? { ...save, lastResult: null } : save
    default:
      return founded && !save.battle ? changeProgression(save, action) : save
  }
}

function withSectLock<T>(key: string, operation: () => T): Promise<T> {
  return navigator.locks.request(`${key}:write`, () => operation())
}

export function loadSect<T = unknown>(accountId?: string | null): Promise<SectSave<T>> {
  const key = sectStorageKey(accountId)
  return withSectLock(key, () => readOrCreate<T>(key))
}

export function applySectChange<T = unknown>(
  accountId: string | null | undefined,
  expectedRevision: number,
  action: SectAction<T>,
): Promise<{ save: SectSave<T>; accepted: boolean }> {
  const key = sectStorageKey(accountId)
  return withSectLock(key, () => {
    const save = readOrCreate<T>(key)
    if (save.revision !== expectedRevision) return { save, accepted: false }
    const changed = changeSect(save, action)
    if (changed === save) return { save, accepted: false }
    const next = { ...changed, revision: save.revision + 1 }
    localStorage.setItem(key, JSON.stringify(next))
    return { save: next, accepted: true }
  })
}

export async function applySect<T = unknown>(
  accountId: string | null | undefined,
  expectedRevision: number,
  action: SectAction<T>,
): Promise<SectSave<T>> {
  return (await applySectChange(accountId, expectedRevision, action)).save
}
