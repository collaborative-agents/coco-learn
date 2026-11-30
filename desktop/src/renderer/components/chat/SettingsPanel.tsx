import { useRef, useState, type ReactNode } from 'react';
import './Settings.css';

const categories = [
  { id: 'general', label: 'General' },
  { id: 'connections', label: 'Connections' },
  { id: 'memory', label: 'Memory' },
  { id: 'usage', label: 'Usage' },
  { id: 'health', label: 'Health' },
] as const;
type Category = (typeof categories)[number]['id'];

export default function SettingsPanel({
  initialCategory = 'general',
  sections,
}: {
  initialCategory?: Category;
  sections: Record<Exclude<Category, 'usage' | 'connections'>, ReactNode> & {
    usage?: ReactNode;
    connections?: ReactNode;
  };
}) {
  const [active, setActive] = useState<Category>(initialCategory);
  const visibleCategories = categories.filter(
    ({ id }) => (id !== 'usage' && id !== 'connections') || sections[id],
  );
  const selected = visibleCategories.some(({ id }) => id === active)
    ? active
    : 'general';
  const content = useRef<HTMLDivElement>(null);
  return (
    <div className="workspace-settings">
      <h1>Settings</h1>
      <nav className="settings-navigation" aria-label="Settings categories">
        {visibleCategories.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-current={selected === id ? 'page' : undefined}
            aria-controls={`settings-page-${id}`}
            onClick={() => {
              setActive(id);
              if (content.current) content.current.scrollTop = 0;
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="settings-content" ref={content}>
        {visibleCategories.map(({ id, label }) => (
          <div
            key={id}
            id={`settings-page-${id}`}
            className="settings-category"
            role="region"
            aria-label={`${label} settings`}
            hidden={selected !== id}
          >
            {sections[id]}
          </div>
        ))}
      </div>
    </div>
  );
}
