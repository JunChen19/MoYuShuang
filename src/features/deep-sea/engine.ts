export type Skill = 'shield' | 'burst' | 'escape'
export type Equipment = { id: string; name: string; description: string }
export type Route = {
  id: string
  name: string
  description: string
  kind: 'combat' | 'repair' | 'treasure' | 'market' | 'boss'
}
type Combatant = { hp: number; maxHp: number; shield: number; attack: number }
type Enemy = Combatant & { name: string; id: string }
type EventOption = { id: string; name: string; description: string; cost: number }
type SeaEvent = { name: string; description: string; options: EventOption[]; equipmentId?: string }
export type Run = {
  phase: 'route' | 'combat' | 'reward' | 'event' | 'ended'
  depth: number
  player: Combatant
  enemy: Enemy | null
  routes: Route[]
  upgrades: Equipment[]
  event: SeaEvent | null
  equipment: string[]
  salvage: number
  banked: number
  result: 'returned' | 'lost' | 'cleared' | null
  log: string[]
  tick: number
  cooldowns: Record<Skill, number>
  seed: number
}

export const MAX_DEPTH = 15
export const TICK_MS = 600
export const EQUIPMENT: Equipment[] = [
  { id: 'cannon', name: '重型鱼雷', description: '普通攻击增加 5 点伤害。' },
  { id: 'hull', name: '加厚艇壳', description: '最大耐久提高 25，立即修复 25 点。' },
  { id: 'foam', name: '缓冲泡棉', description: '每次受到攻击时减免 2 点伤害。' },
  { id: 'capacitor', name: '预充电容', description: '每场战斗开始时获得 12 点护盾。' },
  { id: 'welder', name: '应急焊机', description: '赢得战斗后修复 8 点耐久。' },
  { id: 'hook', name: '磁力钩', description: '每场战斗胜利额外打捞 7 件货物。' },
  { id: 'prism', name: '偏振棱镜', description: '主动护盾额外提供 9 点护盾。' },
  { id: 'charge', name: '聚能弹头', description: '爆发技能额外造成 13 点伤害。' },
  { id: 'relay', name: '护盾继电器', description: '护盾冷却从 5 回合减至 3 回合。' },
  { id: 'igniter', name: '快速点火器', description: '爆发冷却从 6 回合减至 4 回合。' },
  { id: 'jet', name: '反推喷嘴', description: '紧急脱离损失的货物从三分之一降至六分之一。' },
  { id: 'ram', name: '船首撞角', description: '每场战斗的第一发普通攻击额外造成 14 点伤害。' },
  { id: 'drill', name: '高压钻头', description: '普通攻击穿过敌方护盾，直接伤及耐久。' },
  { id: 'scanner', name: '货仓增压机', description: '每持有 25 件未结算货物，普通攻击增加 2 点，最多增加 12 点。' },
  { id: 'bandage', name: '自修复涂层', description: '战斗内每完成 3 回合修复 4 点耐久。' },
  { id: 'reactor', name: '低压反应堆', description: '耐久低于一半时，普通攻击增加 9 点伤害。' },
  { id: 'core', name: '超导核心', description: '每场战斗开始时立即清空爆发冷却。' },
  { id: 'guard', name: '脉冲护卫', description: '敌方重击的伤害减半。护盾吸收伤害时反击 5 点。' },
  { id: 'sling', name: '回收网兜', description: '从宝箱打捞时额外获取 10 件货物。' },
  { id: 'extinguisher', name: '冷凝管路', description: '每次使用护盾时同时修复 6 点耐久。' },
]

const lootById = new Map(EQUIPMENT.map(item => [item.id, item]))
const bosses = [
  { id: 'angler', name: '拟光鮟鱇' },
  { id: 'kraken', name: '沉舰巨鱿' },
  { id: 'leviathan', name: '深渊守望者' },
]
const normalEnemies = [
  { id: 'crab', name: '铁甲蟹' }, { id: 'eel', name: '幽光鳗' }, { id: 'urchin', name: '尖刺海胆' },
  { id: 'jelly', name: '镜面水母' }, { id: 'mech', name: '锈壳潜航机' },
]
const combatRoutes: Route[] = [
  { id: 'reef', name: '珊瑚边缘', kind: 'combat', description: '避开主水流，遭遇较弱，货物较少。' },
  { id: 'wreck', name: '沉船腹地', kind: 'combat', description: '沉船附近有标准强度的守卫。' },
  { id: 'trench', name: '深水暗沟', kind: 'combat', description: '守卫更强，战利品也更丰厚。' },
]
const events: Route[] = [
  { id: 'repair', name: '维修舱', kind: 'repair', description: '修补艇壳，或用打捞物换一次彻底维修。' },
  { id: 'treasure', name: '漂流货柜', kind: 'treasure', description: '回收货物，可冒险从裂口拖出更多。' },
  { id: 'market', name: '流动黑市', kind: 'market', description: '用本航次的打捞物购买装备。' },
]
const bossRoutes: Route[] = [
  { id: 'boss-pass', name: '沿断层接近', kind: 'boss', description: '利用地形削弱首领，战利品较少。' },
  { id: 'boss-front', name: '正面接敌', kind: 'boss', description: '以常规强度迎战首领。' },
  { id: 'boss-core', name: '深入巢穴', kind: 'boss', description: '首领有额外护盾，战利品更多。' },
]

function random(seed: number) {
  return (Math.imul(seed, 1664525) + 1013904223) >>> 0
}

function optionsAt(depth: number, seed: number) {
  if (depth % 5 === 0) return bossRoutes
  if (depth === 1) return combatRoutes
  const first = seed % 3
  return [combatRoutes[first], combatRoutes[(first + 1) % 3], events[(depth - 2) % 3]]
}

function report(run: Run, message: string): Run {
  return { ...run, log: [...run.log.slice(-19), message] }
}

function equipped(run: Run, id: string) {
  return run.equipment.includes(id)
}

function repair(player: Combatant, amount: number): Combatant {
  return { ...player, hp: Math.min(player.maxHp, player.hp + amount) }
}

function damage(target: Combatant, amount: number, piercing = false): Combatant {
  const absorb = piercing ? 0 : Math.min(target.shield, amount)
  return { ...target, shield: target.shield - absorb, hp: Math.max(0, target.hp - (amount - absorb)) }
}

export function newRun(seed = Date.now() ^ Math.floor(Math.random() * 0xffffffff)): Run {
  return {
    phase: 'route', depth: 1, player: { hp: 120, maxHp: 120, shield: 0, attack: 17 },
    enemy: null, routes: optionsAt(1, seed >>> 0), upgrades: [], event: null, equipment: [],
    salvage: 0, banked: 0, result: null, log: ['潜航器下潜。'], tick: 0, seed: seed >>> 0,
    cooldowns: { shield: 0, burst: 0, escape: 0 },
  }
}

function finish(run: Run, result: NonNullable<Run['result']>): Run {
  const banked = result === 'lost' ? 0 : run.salvage
  const message = result === 'lost' ? '潜航器失去动力，未带回货物。' : `返航完成，带回 ${banked} 件货物。`
  return report({ ...run, phase: 'ended', routes: [], upgrades: [], event: null, salvage: 0, banked, result }, message)
}

export function returnHome(run: Run): Run {
  if (run.phase === 'reward' && run.depth === MAX_DEPTH) return finish(run, 'cleared')
  return run.phase === 'route' || run.phase === 'event' || run.phase === 'reward'
    ? finish(run, 'returned') : run
}

function descend(run: Run): Run {
  if (run.depth === MAX_DEPTH) return finish(run, 'cleared')
  const depth = run.depth + 1
  const seed = random(run.seed)
  return { ...run, phase: 'route', depth, seed, routes: optionsAt(depth, seed), event: null,
    upgrades: [], enemy: null, player: { ...run.player, shield: 0 } }
}

function drawEquipment(run: Run, count: number): { upgrades: Equipment[]; seed: number } {
  const pool = EQUIPMENT.filter(item => !equipped(run, item.id))
  const upgrades: Equipment[] = []
  let seed = run.seed
  while (pool.length > 0 && upgrades.length < count) {
    seed = random(seed)
    upgrades.push(...pool.splice(seed % pool.length, 1))
  }
  return { upgrades, seed }
}

function openEvent(run: Run, route: Route): Run {
  let event: SeaEvent
  let seed = run.seed
  if (route.kind === 'repair') {
    event = { name: route.name, description: route.description, options: [
      { id: 'patch', name: '局部修补', description: '免费修复 18 点耐久。', cost: 0 },
      { id: 'overhaul', name: '彻底维修', description: '花费 18 件货物恢复全部耐久。', cost: 18 },
    ] }
  } else if (route.kind === 'treasure') {
    const bonus = equipped(run, 'sling') ? 10 : 0
    event = { name: route.name, description: route.description, options: [
      { id: 'safe', name: '拖走外层货柜', description: `取得 ${12 + run.depth + bonus} 件货物。`, cost: 0 },
      { id: 'pry', name: '撬开密封夹层', description: `取得 ${24 + run.depth + bonus} 件货物，艇壳受损 14 点。`, cost: 0 },
    ] }
  } else {
    const drawn = drawEquipment(run, 1)
    seed = drawn.seed
    const item = drawn.upgrades[0]
    const price = 15 + run.depth
    event = { name: route.name, description: route.description, equipmentId: item?.id, options: [
      ...(item ? [{ id: 'trade', name: `购买${item.name}`, description: item.description, cost: price }] : []),
      { id: 'leave', name: '继续下潜', description: '保留货物，直接前往下一层。', cost: 0 },
    ] }
  }
  return report({ ...run, phase: 'event', routes: [], event, seed }, `抵达${route.name}。`)
}

function install(run: Run, item: Equipment): Run {
  let player = run.player
  if (item.id === 'hull') player = repair({ ...player, maxHp: player.maxHp + 25 }, 25)
  if (item.id === 'cannon') player = { ...player, attack: player.attack + 5 }
  return report({ ...run, player, equipment: [...run.equipment, item.id] }, `安装了${item.name}。`)
}

export function chooseEvent(run: Run, id: string): Run {
  const option = run.event?.options.find(choice => choice.id === id)
  if (run.phase !== 'event' || !option || run.salvage < option.cost) return run
  let next = { ...run, salvage: run.salvage - option.cost }
  switch (id) {
    case 'patch': next.player = repair(run.player, 18); break
    case 'overhaul': next.player = repair(run.player, run.player.maxHp); break
    case 'safe':
    case 'pry':
      next.salvage += (id === 'safe' ? 12 : 24) + run.depth + (equipped(run, 'sling') ? 10 : 0)
      if (id === 'pry') next.player = damage(run.player, 14)
      break
    case 'trade': {
      const item = lootById.get(run.event?.equipmentId ?? '')
      if (!item || equipped(run, item.id)) return run
      next = install(next, item)
      break
    }
    case 'leave': break
    default: return run
  }
  return next.player.hp === 0 ? finish(next, 'lost') : descend(report(next, option.name + '。'))
}

export function chooseRoute(run: Run, id: string): Run {
  const route = run.routes.find(choice => choice.id === id)
  if (run.phase !== 'route' || !route) return run
  const boss = route.kind === 'boss' ? bosses[run.depth / 5 - 1] : undefined
  if (route.kind !== 'combat' && !boss) return openEvent(run, route)

  const risk = combatRoutes.findIndex(choice => choice.id === id) + 1
    || bossRoutes.findIndex(choice => choice.id === id) + 1
  const hp = boss ? 340 + run.depth * 15 + risk * 35 : 224 + run.depth * 12 + risk * 22
  const species = boss ?? normalEnemies[run.seed % normalEnemies.length]
  const enemy: Enemy = {
    ...species, hp, maxHp: hp, shield: risk === 3 ? (boss ? 40 : 20) : 0,
    attack: boss ? 3 + Math.floor(run.depth / 5) + risk : Math.ceil(run.depth / 5) - 1 + risk,
  }
  return report({ ...run, phase: 'combat', routes: [], enemy, tick: 0,
    player: { ...run.player, shield: equipped(run, 'capacitor') ? 12 : 0 },
    cooldowns: { ...run.cooldowns, burst: equipped(run, 'core') ? 0 : run.cooldowns.burst } },
    `${enemy.name}挡住了${route.name}。`)
}

function winCombat(run: Run): Run {
  const enemy = run.enemy!
  const base = 7 + run.depth * 2 + Math.floor(enemy.maxHp / 35)
  const amount = base + (equipped(run, 'hook') ? 7 : 0)
  const next = report({ ...run, salvage: run.salvage + amount,
    player: repair(run.player, equipped(run, 'welder') ? 8 : 0) },
    `击败${enemy.name}，打捞 ${amount} 件货物。`)
  const drawn = drawEquipment(next, 3)
  if (!drawn.upgrades.length) return descend(next)
  return { ...next, ...drawn, phase: 'reward' }
}

export function chooseUpgrade(run: Run, id: string): Run {
  const item = run.upgrades.find(option => option.id === id)
  if (run.phase !== 'reward' || !item || equipped(run, item.id)) return run
  return descend(install(run, item))
}

export function step(run: Run): Run {
  if (run.phase !== 'combat' || !run.enemy) return run
  const tick = run.tick + 1
  const cooldowns = {
    shield: Math.max(0, run.cooldowns.shield - 1),
    burst: Math.max(0, run.cooldowns.burst - 1),
    escape: Math.max(0, run.cooldowns.escape - 1),
  }
  const attack = run.player.attack + (tick === 1 && equipped(run, 'ram') ? 14 : 0)
    + (equipped(run, 'scanner') ? Math.min(12, Math.floor(run.salvage / 25) * 2) : 0)
    + (run.player.hp * 2 < run.player.maxHp && equipped(run, 'reactor') ? 9 : 0)
  const enemy = { ...run.enemy, ...damage(run.enemy, attack, equipped(run, 'drill')) }
  const next = { ...run, tick, cooldowns, enemy }
  const selfRepair = tick % 3 === 0 && equipped(run, 'bandage') ? 4 : 0
  if (enemy.hp === 0) return winCombat({ ...next, player: repair(run.player, selfRepair) })

  const heavy = tick % (run.depth % 5 === 0 ? 4 : 6) === 0
  const blow = heavy ? enemy.attack * (equipped(run, 'guard') ? 1 : 2) : enemy.attack
  const hit = damage(run.player, Math.max(1, blow - (equipped(run, 'foam') ? 2 : 0)))
  if (hit.hp === 0) return finish({ ...next, player: hit }, 'lost')
  const player = repair(hit, selfRepair)
  if (player.shield < run.player.shield && equipped(run, 'guard')) {
    next.enemy = { ...enemy, ...damage(enemy, 5) }
    if (next.enemy.hp === 0) return winCombat({ ...next, player })
  }
  return heavy
    ? report({ ...next, player }, `第 ${tick} 回合：${enemy.name}发动重击。`)
    : { ...next, player }
}

export function useSkill(run: Run, skill: Skill): Run {
  if (run.phase !== 'combat' || !run.enemy || run.cooldowns[skill] !== 0) return run
  switch (skill) {
    case 'shield': {
      const bonus = 12 + (equipped(run, 'prism') ? 9 : 0)
      const player = repair({ ...run.player, shield: run.player.shield + bonus },
        equipped(run, 'extinguisher') ? 6 : 0)
      return report({ ...run, player, cooldowns: { ...run.cooldowns, shield: equipped(run, 'relay') ? 3 : 5 } },
        `启动护盾，增加 ${bonus} 点护盾。`)
    }
    case 'burst': {
      const amount = 19 + (equipped(run, 'charge') ? 13 : 0)
      const enemy = { ...run.enemy, ...damage(run.enemy, amount) }
      const next = report({ ...run, enemy, cooldowns: { ...run.cooldowns, burst: equipped(run, 'igniter') ? 4 : 6 } },
        `爆发命中，造成 ${amount} 点伤害。`)
      return enemy.hp === 0 ? winCombat(next) : next
    }
    case 'escape': {
      if (run.depth % 5 === 0) return run
      const lost = Math.ceil(run.salvage / (equipped(run, 'jet') ? 6 : 3))
      return descend(report({ ...run, salvage: run.salvage - lost, cooldowns: { ...run.cooldowns, escape: 8 } },
        `紧急脱离，遗失 ${lost} 件货物。`))
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isWhole(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function isCombatant(value: unknown): value is Combatant {
  return isRecord(value) && isWhole(value.maxHp, 1) && isWhole(value.hp, 0, value.maxHp)
    && isWhole(value.shield) && isWhole(value.attack, 1)
}

function isNamed(value: unknown): value is Record<string, unknown> & Equipment {
  return isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string'
    && typeof value.description === 'string'
}

export function isRun(value: unknown): value is Run {
  if (!isRecord(value) || !isWhole(value.depth, 1, MAX_DEPTH) || !isCombatant(value.player)
    || !isWhole(value.seed, 0, 0xffffffff) || !isWhole(value.tick)
    || !isWhole(value.salvage) || !isWhole(value.banked) || !isRecord(value.cooldowns)) return false
  const cooldowns = value.cooldowns
  if (!isWhole(cooldowns.shield, 0, 5) || !isWhole(cooldowns.burst, 0, 6) || !isWhole(cooldowns.escape, 0, 8)) return false
  if (!Array.isArray(value.equipment) || !value.equipment.every(id => typeof id === 'string' && lootById.has(id))
    || !Array.isArray(value.log) || !value.log.every(entry => typeof entry === 'string')) return false
  if (!Array.isArray(value.routes) || !value.routes.every(route => isRecord(route) && isNamed(route)
    && [...combatRoutes, ...events, ...bossRoutes].some(option => option.id === route.id && option.kind === route.kind))) return false
  if (!Array.isArray(value.upgrades) || !value.upgrades.every(upgrade => isNamed(upgrade) && lootById.has(upgrade.id))) return false

  const enemy = value.enemy
  if (enemy !== null && !(isRecord(enemy) && typeof enemy.id === 'string' && typeof enemy.name === 'string'
    && isCombatant(enemy))) return false
  const event = value.event
  if (event !== null && !(isRecord(event) && typeof event.name === 'string' && typeof event.description === 'string'
    && (event.equipmentId === undefined || (typeof event.equipmentId === 'string' && lootById.has(event.equipmentId)))
    && Array.isArray(event.options) && event.options.every(option => isRecord(option) && isNamed(option)
      && isWhole(option.cost)))) return false

  if (value.phase === 'ended') return ['returned', 'lost', 'cleared'].some(result => result === value.result)
  if (value.result !== null || value.player.hp === 0 || value.banked > 0) return false

  switch (value.phase) {
    case 'route': return value.routes.length === 3
    case 'combat': return isCombatant(enemy) && enemy.hp > 0
    case 'reward': return value.upgrades.length > 0
    case 'event': return isRecord(event)
    default: return false
  }
}
