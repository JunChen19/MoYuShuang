import type { CSSProperties } from 'react'
import type { Fish } from './model'
import './fish-art.css'

export default function FishArt({ fish }: { fish: Fish }) {
  return (
    <span className="fish-art" data-fish={fish.id} data-rarity={fish.rarity}
      style={{ '--fish-color': fish.color } as CSSProperties} aria-hidden="true">
      <span className="fish-art-tail" />
      <span className="fish-art-dorsal" />
      <span className="fish-art-body">
        <span className="fish-art-pattern" />
        <span className="fish-art-eye" />
      </span>
      <span className="fish-art-fin" />
    </span>
  )
}
