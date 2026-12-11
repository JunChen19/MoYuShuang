import type { Lane } from './combat-data.ts';
import { TRIAL_STAGE_ID } from './twin-trial.ts';

export const DEFAULT_STAGE_ID = 'mountain';
export const ENDLESS_STAGE_ID = 'endless';
export type StageId = typeof DEFAULT_STAGE_ID | 'marsh' | 'citadel' | typeof ENDLESS_STAGE_ID | typeof TRIAL_STAGE_ID;

export interface Stage {
  id: StageId;
  name: string;
  description: string;
  routeRule: string;
  waveCount: number;
  clearMaterials: number;
  partialMaterials: number;
  startingStones: number;
}

export const STAGES: readonly Stage[] = [
  {
    id: 'mountain', name: '青岚山门', description: '游寇与拆防精英轮番试探，适合初立宗门。',
    routeRule: '三路等速，汇入归山道。', waveCount: 8, clearMaterials: 6, partialMaterials: 3, startingStones: 6,
  },
  {
    id: 'marsh', name: '暮潮泽', description: '哨探沿浅滩抢渡，镇符卫掩护后队。',
    routeRule: '北路深泥使敌人减速 20%，南路浅滩使敌人加速 15%。',
    waveCount: 12, clearMaterials: 9, partialMaterials: 5, startingStones: 8,
  },
  {
    id: 'citadel', name: '赤霄关', description: '破阵兽冲过防线，三路重兵在关前交锋。',
    routeRule: '归山道为下坡，敌人在归山道加速 18%。',
    waveCount: 15, clearMaterials: 12, partialMaterials: 7, startingStones: 9,
  },
];

export const ENDLESS_STAGE: Stage = {
  id: ENDLESS_STAGE_ID, name: '无尽守阵', description: '守过一波，下一波更强。可随时撤阵并按已守波数结算。',
  routeRule: '三路同速，敌群随种子变化，每五波有首领。', waveCount: Infinity,
  clearMaterials: 0, partialMaterials: 0, startingStones: 8,
};

export const TWIN_TRIAL_STAGE: Stage = {
  id: TRIAL_STAGE_ID, name: '双路试炼', description: '北路盾兵、南路敌群。任选三名以内弟子免费布阵。',
  routeRule: '中路无敌。清空来敌且两路均无漏敌即可通关。', waveCount: 1,
  clearMaterials: 0, partialMaterials: 0, startingStones: 0,
};

export function isStageId(value: unknown): value is StageId {
  return value === ENDLESS_STAGE_ID || value === TRIAL_STAGE_ID || STAGES.some(stage => stage.id === value);
}

export function getStage(stageId?: StageId): Stage {
  if (stageId === ENDLESS_STAGE_ID) return ENDLESS_STAGE;
  if (stageId === TRIAL_STAGE_ID) return TWIN_TRIAL_STAGE;
  return STAGES.find(stage => stage.id === stageId) ?? STAGES[0];
}

export function getStageSpeed(stageId: StageId | undefined, lane: Lane | 'trunk'): number {
  if (stageId === TRIAL_STAGE_ID && lane === 'north') return 0.8;
  if (stageId === TRIAL_STAGE_ID && lane === 'south') return 0.75;
  if (stageId === 'marsh' && lane === 'north') return 0.8;
  if (stageId === 'marsh' && lane === 'south') return 1.15;
  if (stageId === 'citadel' && lane === 'trunk') return 1.18;
  return 1;
}

export function getCampaignMaterials(stageId: StageId, won: boolean, completedWaves: number, gateHp: number, gateMax = 8): number {
  if (stageId === ENDLESS_STAGE_ID) return completedWaves + 2 * Math.floor(completedWaves / 5);
  if (stageId === TRIAL_STAGE_ID) return 0;
  const stage = getStage(stageId);
  if (won) return stage.clearMaterials + (gateHp === gateMax ? 2 : gateHp >= Math.ceil(gateMax * 5 / 8) ? 1 : 0);
  return Math.min(stage.partialMaterials, Math.floor(stage.partialMaterials * completedWaves / (stage.waveCount - 1)));
}
