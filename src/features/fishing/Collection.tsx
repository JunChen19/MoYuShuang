import { useState, type CSSProperties } from 'react'
import { Castle, Check, Coins, FishSymbol, FishingRod, Lamp, Maximize2, Shell, Sprout } from 'lucide-react'
import { Link } from 'react-router-dom'
import { canBuy, collectionScore, FISH, SHOP } from './model'
import type { Fish, useFishery } from './model'
import type { useCloudCollection } from './cloud-collection'
import FishArt from './FishArt'
import './fishing-collection.css'

type Fishery = ReturnType<typeof useFishery>
type CloudCollection = ReturnType<typeof useCloudCollection>
type Tab = 'tank' | 'shop' | 'catalog'

const fishById = new Map(FISH.map(fish => [fish.id, fish]))
const decorationIcons = { coral: Sprout, castle: Castle, 'jelly-lamp': Lamp }
const upgrades = {
  rod1: { track: 'rod', level: 1 },
  rod2: { track: 'rod', level: 2 },
  tank1: { track: 'tankLevel', level: 1 },
  tank2: { track: 'tankLevel', level: 2 },
} as const

function useCollectionAction(failureMessage: string) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<boolean>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (!await action()) setError(failureMessage)
    } catch {
      setError(failureMessage)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

function Rarity({ rarity }: { rarity: Fish['rarity'] }) {
  return <span className="fish-rarity" data-rarity={rarity}>{rarity}</span>
}

function AquariumDecorations({ decorations }: { decorations: string[] }) {
  return (
    <div className="fish-aquarium-decorations" aria-hidden="true">
      <span className="fish-aquarium-reed fish-aquarium-reed-left"><i /><i /><i /></span>
      <span className="fish-aquarium-reed fish-aquarium-reed-right"><i /><i /><i /></span>
      {decorations.includes('coral') && <span className="fish-aquarium-coral"><i /><i /><i /></span>}
      {decorations.includes('castle') && <span className="fish-aquarium-castle"><i /><i /><i /></span>}
      {decorations.includes('jelly-lamp') && <span className="fish-aquarium-lamp"><i /><i /><i /></span>}
      <span className="fish-aquarium-pebble fish-aquarium-pebble-left" />
      <span className="fish-aquarium-pebble fish-aquarium-pebble-right" />
    </div>
  )
}

function Tank({ fishery }: { fishery: Fishery }) {
  const { save, capacity, sellFromTank } = fishery
  const { busy, error, run } = useCollectionAction('出售失败，请重试。')
  const fishInTank = save.tank.flatMap((id, index) => {
    const fish = fishById.get(id)
    return fish ? [{ fish, index }] : []
  })

  return (
    <section className="fishing-collection" aria-labelledby="fish-tank-title">
      <div className="fish-collection-heading">
        <div>
          <h2 id="fish-tank-title">我的鱼缸</h2>
          <p>钓到的鱼会在这里游动。</p>
        </div>
        <span className="fish-collection-count" aria-label={`鱼缸容量 ${save.tank.length} / ${capacity}`}>
          <FishSymbol size={17} aria-hidden="true" /> {save.tank.length} / {capacity}
        </span>
      </div>
      <div className="fish-aquarium" data-level={save.tankLevel} data-full={save.tank.length >= capacity}>
        <div className="fish-aquarium-sand" aria-hidden="true" />
        <AquariumDecorations decorations={save.decorations} />
        <span className="fish-aquarium-bubbles" aria-hidden="true"><i /><i /><i /></span>
        {fishInTank.map(({ fish, index }) => {
          const duration = 17 + (index % 5) * 2.1
          const style = {
            '--swim-depth': `${17 + (index * 13 % 49)}%`,
            '--swim-seconds': `${duration}s`,
            '--swim-delay': `-${(index * 4.1 + 2.3) % duration}s`,
            '--swim-size': `${60 + (index % 4) * 10}px`,
            '--swim-rest': `${11 + (index * 27 % 74)}%`,
          } as CSSProperties
          return <div className="fish-aquarium-swimmer" key={index} style={style}><FishArt fish={fish} /></div>
        })}
        {fishInTank.length === 0 && <div className="fish-aquarium-empty">
          <Shell size={30} aria-hidden="true" />
          <p>鱼缸空空，去钓一条鱼吧。</p>
        </div>}
      </div>
      {error && <p className="fish-collection-error" role="alert">{error}</p>}
      {fishInTank.length > 0 && (
        <ul className="fish-tank-list" aria-label="鱼缸里的鱼">
          {fishInTank.map(({ fish, index }) => <li className="fish-tank-item" key={index}>
            <div className="fish-tank-thumb"><FishArt fish={fish} /></div>
            <div className="fish-tank-info">
              <strong>{fish.name}</strong>
              <Rarity rarity={fish.rarity} />
            </div>
            <button type="button" className="fish-collection-button" aria-label={`出售${fish.name}，${fish.value} 鱼币`} disabled={busy} onClick={() => void run(() => sellFromTank(index))}>
              出售 <span>{fish.value} <Coins size={14} aria-hidden="true" /></span>
            </button>
          </li>)}
        </ul>
      )}
    </section>
  )
}

function Shop({ fishery }: { fishery: Fishery }) {
  const { save, buy, ready } = fishery
  const { busy, error, run } = useCollectionAction('购买失败，请重试。')
  return (
    <section className="fishing-collection" aria-labelledby="fish-shop-title">
      <div className="fish-collection-heading">
        <div><h2 id="fish-shop-title">钓鱼商店</h2><p>升级装备，装扮你的鱼缸。</p></div>
        <span className="fish-collection-count fish-collection-coins">
          <Coins size={18} aria-hidden="true" /> {save.coins} 鱼币
        </span>
      </div>
      {error && <p className="fish-collection-error" role="alert">{error}</p>}
      <ul className="fish-shop-grid">
        {SHOP.map(item => {
          const upgrade = upgrades[item.id as keyof typeof upgrades]
          const level = upgrade ? save[upgrade.track] : 0
          const Icon = decorationIcons[item.id as keyof typeof decorationIcons]
            ?? (upgrade?.track === 'rod' ? FishingRod : Maximize2)
          const available = canBuy(save, item.id)
          const owned = upgrade ? level >= upgrade.level : save.decorations.includes(item.id)
          let status = '购买'
          if (owned) status = upgrade ? '已升级' : '已拥有'
          else if (upgrade && level < upgrade.level - 1) status = '需先购买上一档'
          else if (!available) status = '鱼币不足'
          return (
            <li className="fish-shop-card" key={item.id}>
              <div className="fish-shop-icon" data-product={item.id}><Icon size={27} aria-hidden="true" /></div>
              <div className="fish-shop-info"><h3>{item.name}</h3><p>{item.description}</p></div>
              <div className="fish-shop-actions">
                <span><Coins size={17} aria-hidden="true" /> {item.price} <small>鱼币</small></span>
                <button type="button" className="fish-collection-button" disabled={busy || !ready || !available}
                  aria-label={`${item.name}，${status}`}
                  onClick={() => void run(() => buy(item.id))}>
                  {owned && <Check size={16} aria-hidden="true" />} {status}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

const syncLabel: Record<CloudCollection['status'], string> = {
  local: '登录后可跨设备同步发现的鱼种。',
  syncing: '正在同步云图鉴…',
  offline: '当前离线，联网后自动同步。',
  error: '云图鉴同步失败，发现记录已保存在本机。',
  synced: '云图鉴已同步。',
}

function Catalog({ fishery, collection }: { fishery: Fishery; collection: CloudCollection }) {
  const { seen } = fishery.save
  const discovered = new Set(collection.discoveries)
  return (
    <section className="fishing-collection" aria-labelledby="fish-catalog-title">
      <div className="fish-collection-heading">
        <div><h2 id="fish-catalog-title">鱼类图鉴</h2><p>钓到鱼后会点亮对应的图鉴。</p></div>
        <span className="fish-collection-count">已发现 {discovered.size} / {FISH.length}</span>
      </div>
      <div className="fish-catalog-sync">
        <span role="status">{syncLabel[collection.status]}</span>
        {collection.status === 'error' && <button type="button" className="fish-collection-button" onClick={collection.retry}>重试同步</button>}
        {collection.status !== 'local' && <strong>已同步积分 {collectionScore(collection.confirmed)}</strong>}
        <Link to="/rankings?board=fishing">钓鱼收藏榜</Link>
      </div>
      <ul className="fish-catalog-grid">
        {FISH.map(fish => {
          const catches = seen[fish.id] ?? 0
          const found = discovered.has(fish.id)
          return (
            <li className="fish-catalog-card" key={fish.id} data-discovered={found} data-rarity={fish.rarity}>
              <div className="fish-catalog-art"><FishArt fish={fish} /></div>
              <div className="fish-catalog-caption">
                <Rarity rarity={fish.rarity} />
                <h3>{found ? fish.name : '未发现'}</h3>
                {found && <><p>{fish.description}</p><small>{catches > 0 ? `本机钓获 ${catches} 次` : '云图鉴已发现'}</small></>}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default function Collection({ fishery, tab, collection }: { fishery: Fishery; tab: Tab; collection: CloudCollection }) {
  if (tab === 'tank') return <Tank fishery={fishery} />
  if (tab === 'shop') return <Shop fishery={fishery} />
  return <Catalog fishery={fishery} collection={collection} />
}
