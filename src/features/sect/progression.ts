import type { Disciple, SectSave } from './model.ts'

export const BUILDING_KEYS = ['spring', 'tree', 'array'] as const
export type Building = typeof BUILDING_KEYS[number]
export const MAX_BUILDING_LEVEL = 5
export const BUILDINGS = {
  spring: { name: '灵泉', description: '提高全体弟子的攻击。' },
  tree: { name: '灵树', description: '提高全体弟子的气血上限。' },
  array: { name: '护宗大阵', description: '提高山门耐久上限。' },
} satisfies Record<Building, { name: string; description: string }>

export function buildingUpgradeCost(level: number) {
  return 4 + level * 3
}

export function buildingEffectText(building: Building, level: number) {
  switch (building) {
    case 'spring': return `全体攻击 +${level * 5}%`
    case 'tree': return `全体气血 +${level * 8}%`
    case 'array': return `山门耐久 +${level}`
  }
}

export const RARITIES = ['common', 'rare', 'epic', 'legendary'] as const
export type Rarity = typeof RARITIES[number]
export const RARITY_NAMES = { common: '凡品', rare: '灵品', epic: '玄品', legendary: '仙品' } satisfies Record<Rarity, string>

export interface ArtifactStats {
  damage: number
  health: number
  lifesteal: number
  slow: number
}

type ArtifactEffect = keyof ArtifactStats

export const ARTIFACTS = {
  ironSword: { name: '青铁佩剑', rarity: 'common', effect: 'damage', description: '提高佩戴者的攻击。', base: 5, upgrade: 3 },
  jadePendant: { name: '青玉护符', rarity: 'common', effect: 'health', description: '提高佩戴者的气血上限。', base: 8, upgrade: 4 },
  flamePearl: { name: '赤焰灵珠', rarity: 'rare', effect: 'damage', description: '提高佩戴者的攻击。', base: 12, upgrade: 4 },
  cloudArmor: { name: '流云灵甲', rarity: 'rare', effect: 'health', description: '提高佩戴者的气血上限。', base: 18, upgrade: 5 },
  bloodBlade: { name: '饮血玄刃', rarity: 'epic', effect: 'lifesteal', description: '攻击命中时将部分伤害转为气血。', base: 10, upgrade: 3 },
  frostBell: { name: '玄霜铃', rarity: 'epic', effect: 'slow', description: '攻击命中时短暂减缓敌人。', base: 18, upgrade: 4 },
  immortalEdge: { name: '斩霞仙锋', rarity: 'legendary', effect: 'lifesteal', description: '攻击命中时将部分伤害转为气血。', base: 18, upgrade: 4 },
  moonSeal: { name: '太阴仙印', rarity: 'legendary', effect: 'slow', description: '攻击命中时短暂减缓敌人。', base: 26, upgrade: 4 },
} as const satisfies Record<string, { name: string; rarity: Rarity; effect: ArtifactEffect; description: string; base: number; upgrade: number }>

export type ArtifactDefinitionId = keyof typeof ARTIFACTS
export interface ArtifactOffer { id: string; definitionId: ArtifactDefinitionId }
export interface OwnedArtifact extends ArtifactOffer { level: number; equippedTo: string | null }
export interface Progression {
  buildings: Readonly<Record<Building, number>>
  artifacts: readonly OwnedArtifact[]
  market: readonly ArtifactOffer[]
}

export const MAX_ARTIFACT_LEVEL = 5
export const MARKET_REFRESH_COST = 2
const MARKET_SIZE = 3
const ARTIFACT_IDS = Object.keys(ARTIFACTS) as ArtifactDefinitionId[]
const PURCHASE_COSTS = [4, 7, 11, 17] as const

function artifactRarityRank(definitionId: ArtifactDefinitionId) {
  return RARITIES.indexOf(ARTIFACTS[definitionId].rarity)
}

export function artifactPurchaseCost(definitionId: ArtifactDefinitionId) {
  return PURCHASE_COSTS[artifactRarityRank(definitionId)]
}

export function artifactUpgradeCost(artifact: OwnedArtifact) {
  return 2 + artifactRarityRank(artifact.definitionId) + artifact.level * 2
}

export function artifactSellValue(artifact: OwnedArtifact) {
  return Math.floor(artifactPurchaseCost(artifact.definitionId) / 2) + artifact.level - 1
}

function artifactEffectValue(definitionId: ArtifactDefinitionId, level: number) {
  const definition = ARTIFACTS[definitionId]
  return definition.base + (level - 1) * definition.upgrade
}

export function artifactEffectText(definitionId: ArtifactDefinitionId, level: number) {
  const value = artifactEffectValue(definitionId, level)
  switch (ARTIFACTS[definitionId].effect) {
    case 'damage': return `攻击 +${value}%`
    case 'health': return `气血 +${value}%`
    case 'lifesteal': return `攻击吸血 ${value}%`
    case 'slow': return `攻击减速 ${value}%`
  }
}

export function getProgressionBonuses(save: Pick<Progression, 'buildings'>) {
  return {
    damage: 1 + save.buildings.spring * 0.05,
    health: 1 + save.buildings.tree * 0.08,
    gate: save.buildings.array,
  }
}

export function getExpeditionDisciples(save: Pick<SectSave<unknown>, 'seats' | 'artifacts'>): Disciple[] {
  return save.seats.flatMap(({ disciple }) => {
    if (!disciple) return []
    const equipped = save.artifacts.find(artifact => artifact.equippedTo === disciple.id)
    if (!equipped) return [disciple]
    const artifact = { damage: 1, health: 1, lifesteal: 0, slow: 0 }
    const { effect } = ARTIFACTS[equipped.definitionId]
    artifact[effect] += artifactEffectValue(equipped.definitionId, equipped.level) / 100
    return [{ ...disciple, artifact }]
  })
}

function drawDefinition(roll: number, rankRoll: number, thresholds: readonly number[]) {
  const rank = thresholds.findIndex(threshold => rankRoll < threshold)
  const choices = ARTIFACT_IDS.filter(id => artifactRarityRank(id) === rank)
  return choices[Math.floor(roll * choices.length)]
}

function drawMarket(revision: number): ArtifactOffer[] {
  return Array.from({ length: MARKET_SIZE }, (_, index) => ({
    id: `market:${revision}:${index}`,
    definitionId: drawDefinition(Math.random(), Math.random(), [0.60, 0.88, 0.98, 1]),
  }))
}

export function openingProgression(): Progression {
  return {
    buildings: { spring: 0, tree: 0, array: 0 },
    artifacts: [],
    market: [
      { id: 'market:0:0', definitionId: 'ironSword' },
      { id: 'market:0:1', definitionId: 'jadePendant' },
      { id: 'market:0:2', definitionId: 'flamePearl' },
    ],
  }
}

export function battleArtifactDrop(battleId: string, seed: number, completedWaves: number): OwnedArtifact | null {
  if (completedWaves === 0) return null
  let state = seed >>> 0
  const roll = () => {
    state = (state + 0x9e3779b9) >>> 0
    let mixed = Math.imul(state ^ (state >>> 16), 0x21f0aaad)
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97)
    return ((mixed ^ (mixed >>> 15)) >>> 0) / 0x100000000
  }
  if (roll() >= Math.min(0.9, completedWaves * 0.07)) return null
  const rare = Math.min(0.4, Math.max(0, completedWaves - 2) * 0.035)
  const epic = Math.min(0.25, Math.max(0, completedWaves - 5) * 0.021)
  const legendary = Math.min(0.15, Math.max(0, completedWaves - 9) * 0.015)
  const definitionId = drawDefinition(roll(), roll(), [1 - rare - epic - legendary, 1 - epic - legendary, 1 - legendary, 1])
  return { id: `drop:${battleId}`, definitionId, level: 1, equippedTo: null }
}

interface SalePreview { count: number; materials: number }

function isSellable(artifact: OwnedArtifact, belowRarity: Rarity) {
  return artifact.equippedTo === null && artifactRarityRank(artifact.definitionId) < RARITIES.indexOf(belowRarity)
}

export function previewArtifactSale(save: Pick<Progression, 'artifacts'>, belowRarity: Rarity): SalePreview {
  const artifacts = save.artifacts.filter(artifact => isSellable(artifact, belowRarity))
  return { count: artifacts.length, materials: artifacts.reduce((total, artifact) => total + artifactSellValue(artifact), 0) }
}

export type ProgressionAction =
  | { type: 'upgradeBuilding'; building: Building }
  | { type: 'refreshMarket' }
  | { type: 'buyArtifact'; offerId: string }
  | { type: 'upgradeArtifact'; artifactId: string }
  | { type: 'equipArtifact'; artifactId: string; discipleId: string | null }
  | { type: 'sellArtifacts'; belowRarity: Rarity; expected?: SalePreview }

export function changeProgression<T>(save: SectSave<T>, action: ProgressionAction): SectSave<T> {
  switch (action.type) {
    case 'upgradeBuilding': {
      if (!BUILDING_KEYS.includes(action.building)) return save
      const level = save.buildings[action.building]
      const cost = buildingUpgradeCost(level)
      if (level >= MAX_BUILDING_LEVEL || save.materials < cost) return save
      return { ...save, materials: save.materials - cost, buildings: { ...save.buildings, [action.building]: level + 1 } }
    }
    case 'refreshMarket': {
      if (save.materials < MARKET_REFRESH_COST) return save
      return { ...save, materials: save.materials - MARKET_REFRESH_COST, market: drawMarket(save.revision + 1) }
    }
    case 'buyArtifact': {
      const offer = save.market.find(entry => entry.id === action.offerId)
      if (!offer) return save
      const cost = artifactPurchaseCost(offer.definitionId)
      if (save.materials < cost) return save
      return {
        ...save,
        materials: save.materials - cost,
        market: save.market.filter(entry => entry !== offer),
        artifacts: [...save.artifacts, { ...offer, level: 1, equippedTo: null }],
      }
    }
    case 'upgradeArtifact': {
      const artifact = save.artifacts.find(entry => entry.id === action.artifactId)
      if (!artifact || artifact.level >= MAX_ARTIFACT_LEVEL) return save
      const cost = artifactUpgradeCost(artifact)
      if (save.materials < cost) return save
      return {
        ...save,
        materials: save.materials - cost,
        artifacts: save.artifacts.map(entry => entry === artifact ? { ...entry, level: entry.level + 1 } : entry),
      }
    }
    case 'equipArtifact': {
      if (action.discipleId !== null && !save.seats.some(seat => seat.disciple?.id === action.discipleId)) return save
      const artifact = save.artifacts.find(entry => entry.id === action.artifactId)
      if (!artifact || artifact.equippedTo === action.discipleId) return save
      return {
        ...save,
        artifacts: save.artifacts.map(entry => {
          if (entry === artifact) return { ...entry, equippedTo: action.discipleId }
          if (action.discipleId !== null && entry.equippedTo === action.discipleId) return { ...entry, equippedTo: null }
          return entry
        }),
      }
    }
    case 'sellArtifacts': {
      const sale = previewArtifactSale(save, action.belowRarity)
      if (!sale.count || (action.expected && (action.expected.count !== sale.count || action.expected.materials !== sale.materials))) return save
      return {
        ...save,
        materials: save.materials + sale.materials,
        artifacts: save.artifacts.filter(artifact => !isSellable(artifact, action.belowRarity)),
      }
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isLevel(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function isOffer(value: unknown): value is ArtifactOffer {
  return isRecord(value) && typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.definitionId === 'string' && Object.hasOwn(ARTIFACTS, value.definitionId)
}

export function isOwnedArtifact(value: unknown): value is OwnedArtifact {
  return isRecord(value) && isLevel(value.level, 1, MAX_ARTIFACT_LEVEL) &&
    (value.equippedTo === null || (typeof value.equippedTo === 'string' && value.equippedTo.length > 0)) && isOffer(value)
}

export function isProgression(value: Record<string, unknown>, recruitedIds: ReadonlySet<string>) {
  const { buildings, artifacts, market } = value
  if (!isRecord(buildings) || Object.keys(buildings).length !== BUILDING_KEYS.length ||
    !BUILDING_KEYS.every(key => isLevel(buildings[key], 0, MAX_BUILDING_LEVEL))) return false
  if (!Array.isArray(artifacts) || !artifacts.every(isOwnedArtifact) ||
    !Array.isArray(market) || market.length > MARKET_SIZE || !market.every(isOffer)) return false
  const ids = [...artifacts, ...market].map(artifact => artifact.id)
  if (new Set(ids).size !== ids.length) return false
  const equipped = artifacts.flatMap(artifact => artifact.equippedTo === null ? [] : [artifact.equippedTo])
  return new Set(equipped).size === equipped.length && equipped.every(id => recruitedIds.has(id))
}
