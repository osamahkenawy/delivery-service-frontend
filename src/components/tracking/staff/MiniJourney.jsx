/**
 * MiniJourney: an order's place in five dots on the Tracking list (Figma "Simplify · Tracking", Tracking/MiniJourney):
 * placed, driver assigned, picked up, out for delivery, delivered. Done dots are green, the current one coral with a
 * ring, the rest hollow; a failed, returned or cancelled order ends in a red dot.
 */
import { Fragment } from 'react';
import { miniStep } from './journey';

export default function MiniJourney({ status, label }) {
  const step = miniStep(status);
  const failed = step === 'failed';
  const cur = failed ? 5 : step;
  return (
    <span className={`trk-mini${failed ? ' is-failed' : ''}`} role="img" aria-label={label}>
      {[1, 2, 3, 4, 5].map(i => {
        let st = 'next';
        if (failed) st = i < 5 ? 'done' : 'failed';
        else if (i < cur) st = 'done';
        else if (i === cur) st = cur === 5 ? 'end' : 'current';
        return (
          <Fragment key={i}>
            <i className={`trk-mini-dot is-${st}`} />
            {i < 5 && <i className={`trk-mini-line${i < cur ? ' is-done' : ''}${failed && i === 4 ? ' is-failed' : ''}`} />}
          </Fragment>
        );
      })}
    </span>
  );
}
