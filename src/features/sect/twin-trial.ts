import type { WavePreview } from './combat-data.ts';

export const TRIAL_STAGE_ID = 'twin-trial';
export const TRIAL_SEED = 0x53454354;
export const TRIAL_DEPLOY_LIMIT = 3;

export function makeTwinTrialWave(): WavePreview {
  return {
    wave: 1, title: '北盾南潮',
    description: '北路举盾精英分段推进，南路游寇成群涌入。优先击破北路护盾，留出范围火力应付南路。',
    hintPads: [1, 8, 11],
    groups: [
      { lane: 'north', kind: 'shield', count: 1, firstMs: 2500, intervalMs: 0, castCell: null },
      { lane: 'south', kind: 'mob', count: 3, firstMs: 6800, intervalMs: 1900, castCell: null },
      { lane: 'south', kind: 'mob', count: 3, firstMs: 19600, intervalMs: 1600, castCell: null },
      { lane: 'north', kind: 'shield', count: 1, firstMs: 24900, intervalMs: 0, castCell: null },
      { lane: 'south', kind: 'mob', count: 4, firstMs: 32400, intervalMs: 1600, castCell: null },
      { lane: 'north', kind: 'shield', count: 1, firstMs: 44900, intervalMs: 0, castCell: null },
      { lane: 'south', kind: 'mob', count: 3, firstMs: 48000, intervalMs: 1900, castCell: null },
    ],
  };
}

export function isTwinTrialClear(report: unknown): boolean {
  if (!report || typeof report !== 'object') return false;
  const { stageId, phase, completedWaves, gate, leaks } = report as Partial<{
    stageId: string;
    phase: string;
    completedWaves: number;
    gate: number;
    leaks: unknown[];
  }>;
  return stageId === TRIAL_STAGE_ID && phase === 'won' && completedWaves === 1 && typeof gate === 'number' &&
    Number.isSafeInteger(gate) && gate > 0 && Array.isArray(leaks) && leaks.length === 0;
}
