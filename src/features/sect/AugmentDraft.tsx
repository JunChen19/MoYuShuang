import { useId } from 'react';
import { AUGMENTS, augmentMultiplier, getCleaveMultiplier, getAugmentOffers } from './augments';
import type { AugmentOffer } from './augments';
import type { BattleState } from './combat';
import './augments.css';

interface AugmentDraftProps {
  state: BattleState;
  onChoose: (offer: AugmentOffer) => void;
}

export function AugmentDraft({ state, onChoose }: AugmentDraftProps) {
  const titleId = useId();
  const offers = getAugmentOffers(state);
  const choices = state.augmentChoices ?? [];
  const discipleName = (id: string) => state.units.find(unit => unit.disciple.id === id)?.disciple.name ?? id;
  const effectText = (choice: typeof choices[number]) => {
    if (!(choice.stacks && choice.stacks > 1)) return AUGMENTS[choice.id].description
    const multiplier = augmentMultiplier(state, choice.id)
    switch (choice.id) {
      case 'cleave': return '追加普攻伤害 ' + Math.round(getCleaveMultiplier(state, choice.discipleId ?? '') * 100) + '%'
      case 'spells': return '御剑基础威力提高 ' + Math.round((multiplier - 1) * 100) + '%'
      case 'slow': return '全场移速降低 ' + Math.round((1 - multiplier) * 100) + '%'
      case 'defense': return '全队承伤降低 ' + Math.round((1 - multiplier) * 100) + '%'
      default: return '本项累计提高 ' + Math.round((multiplier - 1) * 100) + '%'
    }
  }
  if (!offers.length && !choices.length) return null;

  return <section className="sect-augments sect-panel" aria-labelledby={titleId}>
    {offers.length > 0 && <>
      <h2 id={titleId}>选择守阵增幅</h2>
      <p>从三个增幅中选一个，然后开始下一波。</p>
      <div className="sect-augment-options">
        {offers.map(offer => {
          const augment = AUGMENTS[offer.id];
          return <button type="button" className="sect-button sect-augment-option" key={offer.id} onClick={() => onChoose(offer)}>
            <strong>{augment.name}{offer.discipleId ? ' · ' + discipleName(offer.discipleId) : ''}</strong>
            <span>{augment.description}</span>{choices.some(choice => choice.id === offer.id) && <small>再次选择，额外收益递减。</small>}
          </button>;
        })}
      </div>
    </>}
    {choices.length > 0 && <details className="sect-owned-augments">
      <summary id={offers.length ? undefined : titleId}>本局增幅 · {choices.map(choice => AUGMENTS[choice.id].name).join('、')}</summary>
      <ul className="sect-augment-choices" aria-label="已选增幅">
      {choices.map(choice => <li key={choice.wave + '-' + choice.id}>
        <strong>{AUGMENTS[choice.id].name}{choice.discipleId ? ' · ' + discipleName(choice.discipleId) : ''}</strong>
        <span>{effectText(choice)}{(choice.stacks ?? 1) > 1 && ' · 已选 ' + choice.stacks + ' 次'}</span>
      </li>)}
      </ul>
    </details>}
  </section>;
}
