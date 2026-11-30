import type { AgentContextSnapshot } from '../../../shared/agent-context';
import './ContextViewer.css';

const colors = [
  '#668bd1',
  '#8d78bf',
  '#53a59b',
  '#c49b52',
  '#c47c8b',
  '#7893a6',
];
const number = (value: number) => Math.round(value).toLocaleString();

export default function ContextComposition({
  snapshot,
}: {
  snapshot: AgentContextSnapshot;
}) {
  const total = snapshot.estimatedTokens;
  const capacity = snapshot.reported?.contextWindow;
  const used = snapshot.reported?.tokens;
  const estimated = used == null || snapshot.reported?.estimated;
  const unknownCapacity = snapshot.reported?.contextWindowSource === 'fallback';
  const scale = Math.max(total, unknownCapacity ? 0 : (capacity ?? 0), 1);
  return (
    <>
      <div className="context-total">
        <strong>
          {estimated ? '≈ ' : ''}
          {number(used ?? total)} tokens
        </strong>
        {unknownCapacity
          ? ' · Model capacity unknown'
          : capacity
            ? ` / ${number(capacity)} configured capacity · ${estimated ? '≈ ' : ''}${(((used ?? total) * 100) / capacity).toFixed(1)}% used`
            : ''}
      </div>
      {snapshot.reported?.estimated && (
        <p>
          Usage is estimated from session messages and the latest available
          token counts. It can differ from the provider's current request.
        </p>
      )}
      {!unknownCapacity && capacity && (used ?? total) > capacity && (
        <p>
          This estimate exceeds the configured capacity. It does not confirm
          that the provider's context limit was exceeded; the configured
          capacity may differ and older history may be compacted before the next
          request.
        </p>
      )}
      <div
        className="context-usage-bar"
        aria-label="Estimated context composition"
      >
        {snapshot.categories.map((category, index) => (
          <span
            key={category.id}
            title={`${category.label}: ≈ ${number(category.tokens)} tokens`}
            style={{
              width: `${(category.tokens / scale) * 100}%`,
              background: colors[index % colors.length],
            }}
          />
        ))}
      </div>
      <div className="context-legend">
        {snapshot.categories.map((category, index) => (
          <span key={category.id}>
            <i style={{ background: colors[index % colors.length] }} />
            {category.label}
          </span>
        ))}
      </div>
    </>
  );
}
