import "./strip.css";

/**
 * THE THREE FACTS OF A SAVE — Paid in · Slice · Later. What landed, the share of it that was
 * saved (on the cut's own colour), and how long after it the stock arrived. Every figure is the
 * receipt's own; with no measured time the third cell is left out, never guessed.
 */
export function Strip({ paid, slice, later, laterNote }: { paid: string; slice: string; later?: string | null; laterNote?: string }) {
  return (
    <dl className={`sp-strip3${later ? "" : " is-two"}`}>
      <div>
        <dt className="sp-label">Paid in</dt>
        <dd>{paid}</dd>
      </div>
      <div className="is-slice">
        <dt className="sp-label">Slice</dt>
        <dd>{slice}</dd>
      </div>
      {later ? (
        <div>
          <dt className="sp-label">Later</dt>
          <dd>{later}</dd>
          {laterNote ? <dd className="note">{laterNote}</dd> : null}
        </div>
      ) : null}
    </dl>
  );
}
