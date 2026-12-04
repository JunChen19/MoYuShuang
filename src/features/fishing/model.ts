import { useCallback, useEffect, useState } from 'react'

export type Fish = {
  id: string
  name: string
  rarity: '普通' | '稀有' | '史诗' | '传说'
  color: string
  value: number
  description: string
  lengthRangeCm: readonly [number, number]
}

export const FISH: Fish[] = [
  { id: 'goldfish', lengthRangeCm: [6, 16], name: '小金鱼', rarity: '普通', color: '#fb9a56', value: 8, description: '胖乎乎的尾巴像一片橘子瓣。' },
  { id: 'minnow', lengthRangeCm: [3, 8], name: '银尾小鱼', rarity: '普通', color: '#afcbe0', value: 8, description: '转身时会留下一道银光。' },
  { id: 'guppy', lengthRangeCm: [2.5, 6], name: '孔雀鱼', rarity: '普通', color: '#a6d98d', value: 9, description: '扇子一样的尾鳍总在轻轻摆动。' },
  { id: 'bluegill', lengthRangeCm: [11, 26], name: '蓝鳃太阳鱼', rarity: '普通', color: '#72bded', value: 9, description: '蓝色的鳃盖在光线下格外醒目。' },
  { id: 'perch', lengthRangeCm: [15, 35], name: '条纹鲈', rarity: '普通', color: '#9bc583', value: 10, description: '一身竖条纹很适合藏在水草里。' },
  { id: 'carp', lengthRangeCm: [19, 45], name: '小鲤鱼', rarity: '普通', color: '#c99b84', value: 10, description: '在鱼缸底部四处寻找食物。' },
  { id: 'bubble', lengthRangeCm: [7, 13], name: '泡泡鱼', rarity: '普通', color: '#eda1c1', value: 11, description: '饿了就吐出一串小泡泡。' },
  { id: 'koi', lengthRangeCm: [26, 76], name: '锦鲤', rarity: '稀有', color: '#f78f87', value: 18, description: '背上有一块红色花斑。' },
  { id: 'betta', lengthRangeCm: [4, 8], name: '斗鱼', rarity: '稀有', color: '#bd83ed', value: 19, description: '展开长鳍时像披着一件礼服。' },
  { id: 'glass', lengthRangeCm: [4.5, 10], name: '玻璃鱼', rarity: '稀有', color: '#88dbed', value: 20, description: '半透明的身体把水光映了出来。' },
  { id: 'butterfly', lengthRangeCm: [10, 21], name: '蝴蝶鱼', rarity: '稀有', color: '#f5d75b', value: 21, description: '身上的眼斑能吓走靠近的鱼。' },
  { id: 'angelfish', lengthRangeCm: [9, 17], name: '神仙鱼', rarity: '稀有', color: '#c5c8f6', value: 22, description: '高高的背鳍缓缓划过水面。' },
  { id: 'cherry', lengthRangeCm: [3.5, 7.5], name: '樱花鱼', rarity: '稀有', color: '#fb9dc8', value: 24, description: '入水像一片迟到的樱花瓣。' },
  { id: 'moon', lengthRangeCm: [13, 24], name: '月光鱼', rarity: '史诗', color: '#b8b7fb', value: 38, description: '夜色越深，鱼鳞的光越柔和。' },
  { id: 'flame', lengthRangeCm: [11, 22], name: '火焰鱼', rarity: '史诗', color: '#ef7168', value: 42, description: '红尾扫过，像水里跃动的火苗。' },
  { id: 'phantom', lengthRangeCm: [19, 38], name: '幽灵鱼', rarity: '史诗', color: '#c2e7ed', value: 46, description: '游得很轻，几乎惊不起水波。' },
  { id: 'royal', lengthRangeCm: [25, 46], name: '紫皇冠鱼', rarity: '史诗', color: '#a274e6', value: 48, description: '竖起背鳍时，尖尖的形状像一顶王冠。' },
  { id: 'clown', lengthRangeCm: [6.5, 12], name: '珊瑚小丑鱼', rarity: '史诗', color: '#ff835f', value: 44, description: '鳞片泛着珊瑚的橙光。' },
  { id: 'mint', lengthRangeCm: [8, 19], name: '晶鳞薄荷鱼', rarity: '史诗', color: '#66d7c0', value: 50, description: '薄荷色鳞片透亮如结晶。' },
  { id: 'aurora', lengthRangeCm: [15, 34], name: '极光鱼', rarity: '史诗', color: '#67dec6', value: 52, description: '转弯时，鳞片从淡绿变成浅紫。' },
  { id: 'rainbow', lengthRangeCm: [20, 42], name: '彩虹鱼', rarity: '传说', color: '#f49fca', value: 92, description: '七色鱼鳞随着水光变化。' },
  { id: 'golden', lengthRangeCm: [30, 63], name: '黄金鱼', rarity: '传说', color: '#ffc65a', value: 105, description: '金色的鳞片照亮了鱼缸的一角。' },
  { id: 'cyber', lengthRangeCm: [17, 30], name: '赛博鱼', rarity: '传说', color: '#68e5ef', value: 118, description: '身上的蓝线像会发光的电路。' },
  { id: 'star', lengthRangeCm: [38, 88], name: '星河鱼', rarity: '传说', color: '#9f86fb', value: 135, description: '深紫色的鱼身布满星星般的亮点。' },
]

export const SHOP = [
  { id: 'rod1', name: '轻巧鱼竿', description: '加快收线、拓宽目标区，并提升稀有及更高级鱼种的概率。', price: 45 },
  { id: 'rod2', name: '星光鱼竿', description: '进一步加快收线和拓宽目标区，提升史诗和传说鱼种的概率。', price: 140 },
  { id: 'tank1', name: '加宽鱼缸', description: '鱼缸容量扩充到 10 条。', price: 50 },
  { id: 'tank2', name: '全景鱼缸', description: '鱼缸容量扩充到 16 条。', price: 125 },
  { id: 'coral', name: '珊瑚', description: '把一簇橙粉色珊瑚摆在鱼缸底部。', price: 30 },
  { id: 'castle', name: '小城堡', description: '给鱼缸添一座带拱门的小城堡。', price: 55 },
  { id: 'jelly-lamp', name: '水母灯', description: '给玻璃映上一点柔和的紫光。', price: 80 },
]

export type FishSpecimen = { id: string; token: number; lengthCm: number }

export type FisherySave = {
  coins: number
  tank: string[]
  pending: string | null
  specimens: FishSpecimen[]
  pendingSpecimen: FishSpecimen | null
  rod: number
  tankLevel: number
  decorations: string[]
  seen: Record<string, number>
}

const capacities = [5, 10, 16]
const fishById = new Map(FISH.map(fish => [fish.id, fish]))
const fishGroups = (['普通', '稀有', '史诗', '传说'] as const)
  .map(rarity => FISH.filter(fish => fish.rarity === rarity))

export function discoveredFish(seen: Record<string, number>, cloud: string[] = []) {
  const remote = new Set(cloud)
  return FISH.filter(fish => (seen[fish.id] ?? 0) > 0 || remote.has(fish.id)).map(fish => fish.id)
}

const rarityPoints: Record<Fish['rarity'], number> = { 普通: 1, 稀有: 3, 史诗: 5, 传说: 10 }

export function collectionScore(ids: string[]) {
  const found = new Set(ids)
  return FISH.reduce((score, fish) => score + (found.has(fish.id) ? rarityPoints[fish.rarity] : 0), 0)
}

export function drawFish(rod: number): Fish {
  const [rare, epic, legendary] = [[.72, .94, .99], [.56, .88, .97], [.41, .81, .95]][rod]
    ?? [.72, .94, .99]
  const roll = Math.random()
  const group = fishGroups[roll < rare ? 0 : roll < epic ? 1 : roll < legendary ? 2 : 3]
  return group[Math.floor(Math.random() * group.length)]
}

export function canBuy(
  save: Pick<FisherySave, 'coins' | 'rod' | 'tankLevel' | 'decorations'>, itemId: string,
): boolean {
  const item = SHOP.find(product => product.id === itemId)
  if (!item || save.coins < item.price) return false
  switch (item.id) {
    case 'rod1': return save.rod === 0
    case 'rod2': return save.rod === 1
    case 'tank1': return save.tankLevel === 0
    case 'tank2': return save.tankLevel === 1
    default: return !save.decorations.includes(item.id)
  }
}

// Revision IDs identify individual fish across tabs, even when their species match.
type StoredSave = Omit<FisherySave, 'pending' | 'tank' | 'specimens' | 'pendingSpecimen'> & {
  revision: number
  pending: FishSpecimen | null
  tank: FishSpecimen[]
}
type LegacyFish = Omit<FishSpecimen, 'lengthCm'> & { lengthCm?: number }
type LegacySave = Omit<StoredSave, 'tank' | 'pending'> & {
  tank: LegacyFish[]
  pending: LegacyFish | null
}

function measure(fish: Fish, roll: number): number {
  const [min, max] = fish.lengthRangeCm
  const choices = Math.round((max - min) * 10) + 1
  return (Math.round(min * 10) + Math.floor(roll * choices)) / 10
}

function restoreSpecimen(saved: LegacyFish): FishSpecimen {
  if (typeof saved.lengthCm === 'number' && Number.isFinite(saved.lengthCm) && saved.lengthCm > 0) {
    return { id: saved.id, token: saved.token, lengthCm: saved.lengthCm }
  }

  // Derive the same size on every read, even if another tab opens the old record first.
  let hash = 2166136261
  for (const character of `${saved.id}:${saved.token}`) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  }
  hash = Math.imul(hash ^ hash >>> 16, 0x85ebca6b)
  const roll = ((hash ^ hash >>> 13) >>> 0) / 0x100000000
  const fish = fishById.get(saved.id)
  return { id: saved.id, token: saved.token, lengthCm: fish ? measure(fish, roll) : 10 }
}

export function restoreFishery(saved: LegacySave): StoredSave {
  return { ...saved, tank: saved.tank.map(restoreSpecimen), pending: saved.pending && restoreSpecimen(saved.pending) }
}

type Action =
  | { type: 'catch'; id: string; revision: number }
  | { type: 'keep' | 'sell' | 'sellFromTank'; token: number | undefined }
  | { type: 'buy'; id: string }

export function newFishery(): StoredSave {
  return { revision: 0, coins: 0, tank: [], pending: null, rod: 0, tankLevel: 0, decorations: [], seen: {} }
}

function view(save: StoredSave): FisherySave {
  return { coins: save.coins, tank: save.tank.map(fish => fish.id), pending: save.pending?.id ?? null,
    specimens: save.tank, pendingSpecimen: save.pending, rod: save.rod, tankLevel: save.tankLevel, decorations: save.decorations, seen: save.seen }
}

export function applyFisheryAction(save: StoredSave, action: Action): StoredSave | null {
  const revision = save.revision + 1
  switch (action.type) {
    case 'catch': {
      const fish = fishById.get(action.id)
      if (save.pending || save.revision !== action.revision || !fish) return null
      const pending = { id: action.id, token: revision, lengthCm: measure(fish, Math.random()) }
      return { ...save, revision, pending, seen: {
        ...save.seen, [action.id]: (save.seen[action.id] ?? 0) + 1,
      } }
    }
    case 'keep': {
      if (!save.pending || save.pending.token !== action.token || save.tank.length >= capacities[save.tankLevel]) return null
      return { ...save, revision, tank: [...save.tank, save.pending], pending: null }
    }
    case 'sell': {
      if (!save.pending || save.pending.token !== action.token) return null
      const value = fishById.get(save.pending.id)!.value
      return { ...save, revision, coins: save.coins + value, pending: null }
    }
    case 'sellFromTank': {
      const fish = save.tank.find(fish => fish.token === action.token)
      if (!fish) return null
      return { ...save, revision, coins: save.coins + fishById.get(fish.id)!.value,
        tank: save.tank.filter(kept => kept.token !== fish.token) }
    }
    case 'buy': {
      if (!canBuy(save, action.id)) return null
      const item = SHOP.find(product => product.id === action.id)!
      const next = { ...save, revision, coins: save.coins - item.price }
      if (item.id === 'rod1' || item.id === 'rod2') return { ...next, rod: save.rod + 1 }
      if (item.id === 'tank1' || item.id === 'tank2') return { ...next, tankLevel: save.tankLevel + 1 }
      return { ...next, decorations: [...save.decorations, item.id] }
    }
  }
}

let database: Promise<IDBDatabase> | undefined
const store = 'fishery'
const syncKey = 'moyushuang:fishery:changed'

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('moyushuang-fishing', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(store)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close()
        database = undefined
      }
      resolve(request.result)
    }
  }).catch(error => {
    database = undefined
    throw error
  })
  return database
}

async function access(owner: string, action?: Action): Promise<{ snapshot: StoredSave; changed: boolean }> {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, action ? 'readwrite' : 'readonly')
    const data = tx.objectStore(store)
    const request = data.get(owner)
    let snapshot = newFishery()
    let changed = false
    request.onsuccess = () => {
      if (request.result) snapshot = restoreFishery(request.result as LegacySave)
      const next = action && applyFisheryAction(snapshot, action)
      if (next) {
        data.put(next, owner)
        snapshot = next
        changed = true
      }
    }
    tx.oncomplete = () => resolve({ snapshot, changed })
    tx.onabort = () => reject(tx.error)
  })
}

export function useFishery(owner: string) {
  const [current, setCurrent] = useState<{ owner: string; snapshot: StoredSave }>()
  const [unavailable, setUnavailable] = useState<string>()
  const [loadAttempt, setLoadAttempt] = useState(0)
  const active = current?.owner === owner ? current.snapshot : undefined
  const snapshot = active ?? newFishery()

  useEffect(() => {
    let mounted = true
    const refresh = () => {
      void access(owner).then(({ snapshot }) => {
        if (!mounted) return
        setUnavailable(previous => previous === owner ? undefined : previous)
        setCurrent(previous => previous?.owner === owner && previous.snapshot.revision > snapshot.revision
          ? previous : { owner, snapshot })
      }).catch(() => {
        if (mounted) setUnavailable(owner)
      })
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === syncKey && event.newValue?.startsWith(owner + ':')) refresh()
    }
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('storage', onStorage)
    return () => {
      mounted = false
      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', onStorage)
    }
  }, [owner, loadAttempt])

  const commit = useCallback(async (action: Action) => {
    try {
      const { snapshot, changed } = await access(owner, action)
      setCurrent(previous => previous?.owner === owner && previous.snapshot.revision <= snapshot.revision
        ? { owner, snapshot } : previous)
      if (changed) {
        try {
          localStorage.setItem(syncKey, owner + ':' + snapshot.revision)
        } catch {
          // Focus refresh remains available when the notification store is blocked.
        }
      }
      return changed
    } catch {
      return false
    }
  }, [owner])

  return {
    ready: Boolean(active),
    loadError: !active && unavailable === owner,
    retryLoad: () => {
      setUnavailable(undefined)
      setLoadAttempt(attempt => attempt + 1)
    },
    save: view(snapshot),
    capacity: capacities[snapshot.tankLevel],
    catchFish: (id: string) => active ? commit({ type: 'catch', id, revision: snapshot.revision }) : Promise.resolve(false),
    keep: () => commit({ type: 'keep', token: snapshot.pending?.token }),
    sell: () => commit({ type: 'sell', token: snapshot.pending?.token }),
    sellFromTank: (index: number) => commit({ type: 'sellFromTank', token: snapshot.tank[index]?.token }),
    buy: (id: string) => active ? commit({ type: 'buy', id }) : Promise.resolve(false),
  }
}
