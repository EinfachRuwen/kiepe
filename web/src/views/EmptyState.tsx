// Leerer Zustand nach DESIGN.md §7: ein freigestelltes Foto, ein Satz, eine Aktion. Keine Illustrationen.
import type { ComponentChildren } from 'preact';

export function EmptyState({ photo, title, children, action }: { photo: string; title: string; children?: ComponentChildren; action?: ComponentChildren }) {
  return (
    <div class="empty-state">
      <img class="empty-photo" src={`/ingredients/${photo}.webp`} width="120" height="120" alt="" decoding="async" draggable={false} />
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action && <div class="empty-act">{action}</div>}
    </div>
  );
}
