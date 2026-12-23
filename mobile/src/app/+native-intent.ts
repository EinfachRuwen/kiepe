import { toPath } from '@/features/nav';
import { closeSheets } from '@/ui/sheet';
/** Links von außen (Widgets, Kurzbefehle, Teilen-Menü) → Pfad in der App */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string {
  try {
    if (!initial && !path.includes('oauth')) closeSheets();
    if (path.includes('dataUrl=')) return '/share';
    if (!path || /^(file|content|about|data):/i.test(path)) return '/';
    return toPath(path) ?? path;
  } catch { return '/'; }
}
