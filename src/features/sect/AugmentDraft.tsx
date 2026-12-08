import { useId } from 'react';
import { AUGMENTS, getAugmentOffers } from './augments';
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
            <span>{augment.description}</span>
          </button>;
        })}
      </div>
    </>}
    {choices.length > 0 && <details className="sect-owned-augments">
      <summary id={offers.length ? undefined : titleId}>本局增幅 · {choices.map(choice => AUGMENTS[choice.id].name).join('、')}</summary>
      <ul className="sect-augment-choices" aria-label="已选增幅">
      {choices.map(choice => <li key={choice.id}>
        <strong>{AUGMENTS[choice.id].name}{choice.discipleId ? ' · ' + discipleName(choice.discipleId) : ''}</strong>
        <span>{AUGMENTS[choice.id].description}</span>
      </li>)}
      </ul>
    </details>}
  </section>;
}
