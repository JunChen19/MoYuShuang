import { getCampaignMaterials, getStage, isStageId } from './campaign.ts'
import { battleArtifactDrop, changeProgression, isOwnedArtifact, isProgression, MAX_BUILDING_LEVEL, openingProgression } from './progression.ts'
import type { ArtifactStats, OwnedArtifact, Progression, ProgressionAction } from './progression.ts'

export type Role = 'sword' | 'mage' | 'body' | 'array' | 'talisman' | 'alchemist'
export type Branch = 0 | 1

export interface Disciple {
  id: string
  name: string
  role: Role
  realm: number
  branch: Branch
  variant?: Branch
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
  returned?: true
}

export interface SectSave<T> extends Progression {
  version: typeof SAVE_VERSION
  revision: number
  materials: number
  seats: readonly Seat[]
  battle: SavedBattle<T> | null
  lastResult: BattleResult<T> | null
  settledBattleIds: readonly string[]
}

export type SectAction<T> =
  | { type: 'refresh'; seatId: number }
  | { type: 'recruit'; seatId: number; candidateId: string }
  | { type: 'expand' }
  | { type: 'breakthrough'; discipleId: string; branch?: Branch }
  | { type: 'configure'; discipleId: string; variant: Branch }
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
    && (value.variant === undefined || (value.realm >= 2 && isBranch(value.variant)))
}

function isBattle(value: unknown): boolean {
  return isRecord(value) && isId(value.id) && isInteger(value.seed, 0, 0xffffffff)
    && value.snapshot !== undefined && value.snapshot !== null
}

function stageOf(report: unknown) {
  return isRecord(report) ? report.stageId : undefined
}

function gateMaximum(report: Record<string, unknown>): number | null {
  if (report.gateMax === undefined) return 8
  return isInteger(report.gateMax, 8, 8 + MAX_BUILDING_LEVEL) ? report.gateMax : null
}

function isOutcome(won: unknown, completedWaves: unknown, report: unknown): completedWaves is number {
  const stageId = stageOf(report)
  if (stageId !== undefined) {
    if (!isStageId(stageId) || !isRecord(report) || report.completedWaves !== completedWaves) return false
    const gateMax = gateMaximum(report)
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
  if (isRecord(report) && isStageId(report.stageId)) {
    const gateMax = gateMaximum(report)
    if (gateMax !== null && isInteger(report.gate, 0, gateMax)) {
      return getCampaignMaterials(report.stageId, won, completedWaves, report.gate, gateMax)
    }
  }
  return won ? 6 : Math.min(3, Math.floor(completedWaves / 2))
}

function isResult(value: unknown): boolean {
  return isRecord(value) && isId(value.battleId) && isOutcome(value.won, value.completedWaves, value.report)
    && (value.returned === undefined || value.returned === true)
    && value.materials === battleMaterials(value.won === true, value.completedWaves, value.report)
    && (value.artifactDrop === undefined || (isOwnedArtifact(value.artifactDrop)
      && value.completedWaves > 0 && value.artifactDrop.id === `drop:${value.battleId}`
      && value.artifactDrop.level === 1 && value.artifactDrop.equippedTo === null))
    && value.report !== undefined && value.report !== null
}

function isSave<T>(value: unknown): value is SectSave<T> {
  if (!isRecord(value) || value.version !== SAVE_VERSION || !isInteger(value.revision, 0)
    || !isInteger(value.materials, 0) || !Array.isArray(value.seats)
    || !isInteger(value.seats.length, FOUNDING_SEATS, MAX_SEATS)
    || !Array.isArray(value.settledBattleIds) || !value.settledBattleIds.every(isId)
    || new Set(value.settledBattleIds).size !== value.settledBattleIds.length) return false

  let hasFoundingDraft = false
  const discipleIds = new Set<string>()
  const recruitedIds = new Set<string>()
  for (let index = 0; index < value.seats.length; index++) {
    const seat: unknown = value.seats[index]
    if (!isRecord(seat) || seat.id !== index + 1 || typeof seat.refreshed !== 'boolean'
      || !Array.isArray(seat.candidates)) return false
    if (isDisciple(seat.disciple)) {
      if (seat.candidates.length || discipleIds.has(seat.disciple.id)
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
      if (candidate.realm !== 0 || discipleIds.has(candidate.id)) return false
      discipleIds.add(candidate.id)
    }
    if (index < FOUNDING_SEATS) hasFoundingDraft = true
  }

  if (!isProgression(value, recruitedIds)) return false
  if (hasFoundingDraft && (value.seats.length !== FOUNDING_SEATS || value.materials !== 0
    || value.settledBattleIds.length || value.battle !== null || value.lastResult !== null)) return false
  if (value.battle !== null && (!isBattle(value.battle)
    || value.settledBattleIds.includes((value.battle as SavedBattle<T>).id))) return false
  return value.lastResult === null || (isResult(value.lastResult)
    && value.settledBattleIds.includes((value.lastResult as BattleResult<T>).battleId))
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
    case 'configure': {
      if (!founded || save.battle) return save
      const seat = save.seats.find((entry) => entry.disciple?.id === action.discipleId)
      const disciple = seat?.disciple
      if (!disciple) return save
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
    case 'begin':
      if (!founded || save.battle || !isBattle(action.battle) || save.settledBattleIds.includes(action.battle.id)) return save
      return { ...save, battle: action.battle }
    case 'snapshot':
      if (save.battle?.id !== action.battleId || action.snapshot == null || stageOf(action.snapshot) !== stageOf(save.battle.snapshot)) return save
      return { ...save, battle: { ...save.battle, snapshot: action.snapshot } }
    case 'settle': {
      if (save.battle?.id !== action.battleId) return save
      const snapshot = save.battle.snapshot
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
