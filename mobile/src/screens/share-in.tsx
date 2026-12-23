// Aus anderen Apps geteilt: Links werden zum Rezept, Text zur Liste, bei Fotos und PDFs fragt Kiepe kurz nach.
import { useEffect } from 'react';
import { useShareIntent } from 'expo-share-intent';
import { setPendingShare } from '@/features/drafts';
import { go } from '@/features/nav';
import { typeOf, type Upload } from '@/platform/files';
import { closeSheets } from '@/ui/sheet';

export function ShareIn() {
  const { hasShareIntent, shareIntent, resetShareIntent, error } = useShareIntent({ resetOnBackground: false });
  useEffect(() => {
    if (error) { resetShareIntent(); go('/share?failed=1', true); return; }
    if (!hasShareIntent) return;
    const { webUrl, text, files, meta } = shareIntent;
    resetShareIntent();
    closeSheets();
    if (files?.length) {
      setPendingShare(files.map((f): Upload => ({ uri: f.path.startsWith('/') ? `file://${f.path}` : f.path, type: f.mimeType || typeOf(f.fileName || f.path), name: f.fileName || undefined })));
      go(`/share?files=${Date.now()}`, true);
    } else if (webUrl) go(`/recipes/import?url=${encodeURIComponent(webUrl)}`, true);
    else if (text) go(`/add?text=${encodeURIComponent([meta?.title, text].filter((x, i, a) => x && a.indexOf(x) === i).join('\n'))}`, true);
  }, [hasShareIntent, error]);
  return null;
}
