import type { WavePreview } from './combat-data.ts'

/** Simulation times from the same groups consumed by startWave. */
export function getEnemySchedule(preview: WavePreview) {
  return preview.groups.map(group => ({
    lane: group.lane, kind: group.kind, count: group.count,
    firstSeconds: group.firstMs / 1000,
    lastSeconds: (group.firstMs + group.intervalMs * (group.count - 1)) / 1000,
  }))
}
