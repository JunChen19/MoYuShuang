import { useState } from 'react'
import { Anchor, BookOpen, Coins, Fish, ShoppingBasket, Waves } from 'lucide-react'
import { useViewer } from '../../app/viewer'
import Angling from './Angling'
import Collection from './Collection'
import FishArt from './FishArt'
import { useCloudCollection } from './cloud-collection'
import { FISH, useFishery } from './model'
import './fishing.css'

const panels = [
  { id: 'dock', title: '码头', icon: Anchor },
  { id: 'tank', title: '鱼缸', icon: Waves },
  { id: 'shop', title: '商店', icon: ShoppingBasket },
  { id: 'catalog', title: '图鉴', icon: BookOpen },
] as const
type Panel = typeof panels[number]['id']

export default function FishingPage() {
  const {user, loading} = useViewer()
  if (loading && !user) return <p role="status">正在打开码头…</p>
  const owner = user?.id ?? 'guest'
  return <Fishery key={owner} owner={owner} />
}

function Fishery({owner}: {owner:string}) {
  const fishery = useFishery(owner)
  const {save, capacity, ready} = fishery
  const collection = useCloudCollection(owner === 'guest' ? undefined : owner, ready || fishery.loadError, save.seen)
  const [tab, setTab] = useState<Panel>('dock')
  const [working, setWorking] = useState(false)
  const [feedback, setFeedback] = useState('')
  const pending = FISH.find(fish => fish.id === save.pending)
  async function act(action:()=>Promise<boolean>, message:string) {
    setWorking(true)
    try { setFeedback(await action() ? message : '操作未完成，请检查鱼缸容量或当前渔获后重试。') }
    catch { setFeedback('本机存档暂时无法写入，请检查浏览器存储设置。') }
    finally { setWorking(false) }
  }
  return <section className="fishery">
    <header className="fishery-header">
      <div><h1>指尖钓鱼</h1><p>{FISH.length} 种鱼，等你收竿。</p></div>
      <div className="fishery-wallet"><Coins size={19}/><span>鱼币 <strong>{save.coins}</strong></span></div>
    </header>
    <nav className="fishery-nav" aria-label="渔场导航">{panels.map(({id,title,icon:Icon}) =>
      <button key={id} type="button" aria-pressed={tab===id} onClick={()=>{setTab(id);setFeedback('')}}><Icon size={17}/>{title}</button>)}</nav>
    {tab === 'catalog' ? <Collection fishery={fishery} tab={tab} collection={collection} />
      : !ready && fishery.loadError ? <div role="alert">无法读取本机存档，请检查浏览器存储设置。 <button className="secondary" onClick={fishery.retryLoad}>重新读取</button></div>
      : !ready ? <p role="status">正在读取本机鱼缸…</p> : tab === 'dock' ? <>
      {pending && <section className="fishery-catch" aria-label="本次渔获">
        <div className="fishery-specimen"><FishArt fish={pending}/></div>
        <div><small>本次渔获 · {pending.rarity}{save.pendingSpecimen && ` · ${save.pendingSpecimen.lengthCm.toFixed(1)} 厘米`}</small><h2>{pending.name}</h2><p>{pending.description}</p>
        <div className="fishery-actions">
          <button className="primary" disabled={working || save.tank.length>=capacity} onClick={()=>void act(fishery.keep,'新住客已游进鱼缸。')}><Fish size={17}/>{save.tank.length>=capacity?'鱼缸已满':'放进鱼缸'}</button>
          <button className="secondary" disabled={working} onClick={()=>void act(fishery.sell,'鱼币已到账。')}>兑换 {pending.value} 鱼币</button>
        </div></div>
      </section>}
      <Angling rod={save.rod} blocked={working || Boolean(pending)} onCatch={id=>void act(()=>fishery.catchFish(id),'渔获已保存。')}/>
    </> : <Collection fishery={fishery} tab={tab} collection={collection}/>}
    <p className="fishery-feedback" role="status">{feedback}</p>
    <small className="fishery-save">鱼币、鱼缸与钓获次数保存在当前浏览器。登录可跨设备同步发现的鱼种。</small>
  </section>
}
