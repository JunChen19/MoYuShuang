import type { Fish } from './model'
import './fish-art.css'

export default function FishArt({ fish }: { fish: Fish }) {
  return <img className="fish-art" alt="" draggable={false} loading="lazy" decoding="async"
    width={512} height={320} src={`${import.meta.env.BASE_URL}fishing/species/${fish.id}.webp`} />
}
