import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Shell } from 'lucide-react'
import { FISH, type FishSpecimen } from './model'
import { aquariumFishScale, createAquariumStage } from './aquarium-stage'
import FishArt from './FishArt'
import './aquarium.css'

type Props = { specimens: FishSpecimen[]; decorations: string[]; level: number }
const species = new Map(FISH.map(fish => [fish.id, fish]))
const scenery = { '--aquarium-picture': `url(${import.meta.env.BASE_URL}fishing/aquascape.webp)` } as CSSProperties

function StillWater({ specimens, decorations }: Pick<Props, 'specimens' | 'decorations'>) {
  return <div className="live-aquarium-still" aria-hidden="true">
    {decorations.map(id => <i className="live-aquarium-ornament" data-decoration={id} key={id} />)}
    {specimens.map((specimen, index) => {
      const fish = species.get(specimen.id)
      if (!fish) return null
      const columns = Math.min(4, specimens.length)
      const row = Math.floor(index / columns)
      const rows = Math.ceil(specimens.length / columns)
      const column = index % columns
      return <span className="live-aquarium-still-fish" key={specimen.token} style={{
        '--x': `${(column + .5) / columns * 86 + 7}%`,
        '--y': `${(row + .5) / rows * 62 + 10}%`,
        '--length': aquariumFishScale(specimen.lengthCm),
        '--heading': index % 3 === 0 ? -1 : 1,
      } as CSSProperties}><FishArt fish={fish} /></span>
    })}
  </div>
}

export default function Aquarium({ specimens, decorations, level }: Props) {
  const element = useRef<HTMLCanvasElement>(null)
  const stage = useRef<ReturnType<typeof createAquariumStage> | null>(null)
  const latest = useRef({ specimens, decorations, level })
  const [fallback, setFallback] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    latest.current = { specimens, decorations, level }
    stage.current?.update(specimens, decorations, level)
  }, [specimens, decorations, level])

  useEffect(() => {
    const canvas = element.current
    if (!canvas) return
    function setup() {
      if (!canvas) return
      try {
        stage.current = createAquariumStage(canvas)
        const current = latest.current
        stage.current.update(current.specimens, current.decorations, current.level)
        setFallback(false)
      } catch {
        stage.current?.dispose()
        stage.current = null
        setFallback(true)
      }
    }
    function lost(event: Event) {
      event.preventDefault()
      stage.current?.dispose()
      stage.current = null
      setFallback(true)
    }
    setup()
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', setup)
    return () => {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', setup)
      stage.current?.dispose()
      stage.current = null
    }
  }, [attempt])

  return <div className="live-aquarium">
    <div className="live-aquarium-glass" data-flat={fallback} role="img" style={scenery}
      aria-label={specimens.length > 0 ? `水族馆中有 ${specimens.length} 条鱼` : '空鱼缸'}>
      <canvas key={attempt} ref={element} className="live-aquarium-canvas" aria-hidden="true" />
      {fallback && <StillWater specimens={specimens} decorations={decorations} />}
      {!specimens.length && <div className="live-aquarium-empty" aria-hidden="true"><Shell size={19} /> 鱼缸还没有鱼</div>}
    </div>
    {fallback && <div className="live-aquarium-fallback">
      <span role="status">正在显示静态水族馆。</span>
      <button type="button" className="fish-collection-button" onClick={() => setAttempt(current => current + 1)}>重试 3D</button>
    </div>}
  </div>
}
