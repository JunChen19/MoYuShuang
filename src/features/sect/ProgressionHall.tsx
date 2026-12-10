import { Anvil, Coins, Droplets, Gem, Hexagon, RefreshCw, Store, TreeDeciduous } from 'lucide-react'
import { useId, useState } from 'react'
import type { BattleState } from './combat'
import { ROLE_INFO, type SectAction, type SectSave } from './model'
import {
  ARTIFACTS, BUILDINGS, BUILDING_KEYS, MARKET_REFRESH_COST, MAX_ARTIFACT_LEVEL, MAX_BUILDING_LEVEL,
  RARITIES, RARITY_NAMES, artifactEffectText, artifactPurchaseCost, artifactUpgradeCost,
  buildingEffectText, buildingUpgradeCost, previewArtifactSale,
} from './progression'
import './progression.css'

const PANELS = [
  { id: 'buildings', name: '宗门建筑', icon: Anvil },
  { id: 'artifacts', name: '法宝', icon: Gem },
  { id: 'market', name: '黑市', icon: Store },
] as const

const BUILDING_ICONS = { spring: Droplets, tree: TreeDeciduous, array: Hexagon }

type Rarity = typeof RARITIES[number]

type HallProps = {
  save: SectSave<BattleState>
  busy: boolean
  onAction: (action: SectAction<BattleState>) => void
}

function RarityLabel({ rarity }: { rarity: Rarity }) {
  return <span className="sect-progression-rarity" data-rarity={rarity}>{RARITY_NAMES[rarity]}</span>
}

export function ProgressionHall(props: HallProps) {
  const [activePanel, setActivePanel] = useState<typeof PANELS[number]['id']>('buildings')
  const panelId = useId()
  const { save } = props

  return <section className="sect-panel sect-progression" aria-label="宗门养成">
    <div className="sect-progression-nav" role="group" aria-label="养成项目">
      {PANELS.map(({ id, name, icon: Icon }) => <button type="button" key={id}
        className="sect-button" aria-pressed={activePanel === id} aria-controls={panelId} onClick={() => setActivePanel(id)}>
        <Icon size={17} aria-hidden="true" /> {name}
        {id === 'artifacts' && <span className="sect-progression-count">{save.artifacts.length}</span>}
      </button>)}
    </div>
    <div id={panelId} className="sect-progression-panel">
      {activePanel === 'buildings' && <Buildings {...props} />}
      {activePanel === 'artifacts' && <ArtifactVault {...props} />}
      {activePanel === 'market' && <ArtifactMarket {...props} />}
    </div>
  </section>
}

function Buildings({ save, busy, onAction }: HallProps) {
  return <div className="sect-progression-grid">
    {BUILDING_KEYS.map(building => {
      const { name, description } = BUILDINGS[building]
      const Icon = BUILDING_ICONS[building]
      const level = save.buildings[building]
      const isMax = level >= MAX_BUILDING_LEVEL
      const cost = isMax ? 0 : buildingUpgradeCost(level)
      return <article className="sect-progression-card sect-progression-building" data-building={building} key={building}>
        <div className="sect-progression-card-title">
          <span className="sect-progression-mark"><Icon size={20} aria-hidden="true" /></span>
          <div><h3>{name}</h3><small>{level === 0 ? '未建造' : level + ' / ' + MAX_BUILDING_LEVEL + ' 级'}</small></div>
        </div>
        <p>{description}</p>
        <div className="sect-progression-effects">
          {level > 0 && <p>当前 · {buildingEffectText(building, level)}</p>}
          {!isMax && <p>升至 {level + 1} 级 · {buildingEffectText(building, level + 1)}</p>}
        </div>
        <button type="button" className="sect-button" aria-label={isMax ? name + '已满级' : name + (level === 0 ? '建造' : '升阶') + ' · ' + cost + ' 材料'}
          disabled={busy || isMax || save.materials < cost} onClick={() => onAction({ type: 'upgradeBuilding', building })}>
          {isMax ? '已满级' : (level === 0 ? '建造' : '升阶') + ' · ' + cost + ' 材料'}
        </button>
      </article>
    })}
  </div>
}

function ArtifactVault({ save, busy, onAction }: HallProps) {
  const [threshold, setThreshold] = useState<Rarity>('rare')
  const [pendingRevision, setPendingRevision] = useState<number | null>(null)
  const sale = previewArtifactSale(save, threshold)
  const confirming = pendingRevision === save.revision
  const maxSaleRarity = RARITIES[RARITIES.indexOf(threshold) - 1]
  const disciples = save.seats.flatMap(({ disciple }) => disciple ? [disciple] : [])
  if (save.artifacts.length === 0) return <p className="sect-progression-empty">法宝库暂无藏品。前往黑市购入，或在历练结算时获得法宝。</p>

  return <>
    <div className="sect-progression-sale">
      <div className="sect-progression-sale-options">
        <label className="sect-select">出售品阶
          <select value={threshold} disabled={busy} onChange={event => {
            const rarity = RARITIES.find(value => value === event.target.value)
            if (rarity) setThreshold(rarity)
            setPendingRevision(null)
          }}>
            {RARITIES.slice(1).map((rarity, index) => <option key={rarity} value={rarity}>{RARITY_NAMES[RARITIES[index]]}及以下</option>)}
          </select>
        </label>
        <p role="status">可出售 {sale.count} 件未装备法宝 · 得 {sale.materials} 材料</p>
        {!confirming && <button className="sect-button" type="button" disabled={busy || sale.count === 0}
          onClick={() => setPendingRevision(save.revision)}><Coins size={16} aria-hidden="true" /> 一键出售</button>}
      </div>
      {confirming && <div className="sect-progression-confirm" role="group" aria-label="确认出售法宝">
        <p>出售 {sale.count} 件{RARITY_NAMES[maxSaleRarity]}及以下的未装备法宝，获得 {sale.materials} 材料。出售后无法找回。</p>
        <button className="sect-button" type="button" autoFocus onClick={() => setPendingRevision(null)}>取消</button>
        <button className="sect-button sect-button-gold" type="button" disabled={busy || sale.count === 0}
          onClick={() => {
            setPendingRevision(null)
            onAction({ type: 'sellArtifacts', belowRarity: threshold, expected: sale })
          }}>确认出售</button>
      </div>}
    </div>
    <ul className="sect-progression-grid sect-progression-list">
      {save.artifacts.map(artifact => {
        const { name, rarity, description } = ARTIFACTS[artifact.definitionId]
        const isMax = artifact.level >= MAX_ARTIFACT_LEVEL
        const cost = isMax ? 0 : artifactUpgradeCost(artifact)
        return <li className="sect-progression-card" data-rarity={rarity} key={artifact.id}>
          <div className="sect-progression-card-title">
            <span className="sect-progression-mark"><Gem size={20} aria-hidden="true" /></span>
            <div><h3>{name}</h3><RarityLabel rarity={rarity} /> <small>{artifact.level} / {MAX_ARTIFACT_LEVEL} 级</small></div>
          </div>
          <p>{description}</p>
          <div className="sect-progression-effects">
            <p>当前 · {artifactEffectText(artifact.definitionId, artifact.level)}</p>
            {!isMax && <p>升阶 · {artifactEffectText(artifact.definitionId, artifact.level + 1)}</p>}
          </div>
          <label className="sect-select">装备弟子
            <select aria-label={name + '装备弟子'} disabled={busy} value={artifact.equippedTo ?? ''}
              onChange={event => onAction({ type: 'equipArtifact', artifactId: artifact.id, discipleId: event.target.value || null })}>
              <option value="">未装备</option>
              {disciples.map(disciple => {
                const equipped = save.artifacts.find(item => item.id !== artifact.id && item.equippedTo === disciple.id)
                const equippedName = equipped && ARTIFACTS[equipped.definitionId].name
                return <option key={disciple.id} value={disciple.id}>
                  {disciple.name} · {ROLE_INFO[disciple.role].name}{equippedName ? ' · 替换' + equippedName : ''}
                </option>
              })}
            </select>
          </label>
          <button className="sect-button" type="button" aria-label={isMax ? name + '已满级' : name + '升阶 · ' + cost + ' 材料'}
            disabled={busy || isMax || save.materials < cost} onClick={() => onAction({ type: 'upgradeArtifact', artifactId: artifact.id })}>
            {isMax ? '已满级' : '升阶 · ' + cost + ' 材料'}
          </button>
        </li>
      })}
    </ul>
  </>
}

function ArtifactMarket({ save, busy, onAction }: HallProps) {
  return <>
    <div className="sect-progression-market-head">
      <div className="sect-progression-rarities" aria-label="法宝品阶">
        {RARITIES.map(rarity => <RarityLabel key={rarity} rarity={rarity} />)}
      </div>
      <button className="sect-button" type="button" disabled={busy || save.materials < MARKET_REFRESH_COST}
        onClick={() => onAction({ type: 'refreshMarket' })}>
        <RefreshCw size={16} aria-hidden="true" /> 换货 · {MARKET_REFRESH_COST} 材料
      </button>
    </div>
    {save.market.length === 0 ? <p className="sect-progression-empty">本轮货品已售罄。</p> :
      <ul className="sect-progression-grid sect-progression-list">
        {save.market.map(offer => {
          const { name, rarity, description } = ARTIFACTS[offer.definitionId]
          const cost = artifactPurchaseCost(offer.definitionId)
          return <li className="sect-progression-card" data-rarity={rarity} key={offer.id}>
            <div className="sect-progression-card-title">
              <span className="sect-progression-mark"><Gem size={20} aria-hidden="true" /></span>
              <div><h3>{name}</h3><RarityLabel rarity={rarity} /></div>
            </div>
            <p>{description}</p>
            <div className="sect-progression-effects"><p>{artifactEffectText(offer.definitionId, 1)}</p></div>
            <button className="sect-button" type="button" aria-label={'购买' + name + ' · ' + cost + ' 材料'}
              disabled={busy || save.materials < cost} onClick={() => onAction({ type: 'buyArtifact', offerId: offer.id })}>
              购入 · {cost} 材料
            </button>
          </li>
        })}
      </ul>}
  </>
}
