// Übergabe zwischen Ansichten: Rezeptentwurf für den Editor, Dateien und Text für den Import.
import type { RecipeData } from '@shared/recipe/model';
import type { Upload } from '@/platform/files';
export interface EditorDraft { data: Partial<RecipeData>; image?: Upload | string | null }
let draft: EditorDraft | null = null;
export const setEditorDraft = (d: EditorDraft | null) => { draft = d; };
export const takeEditorDraft = () => { const d = draft; draft = null; return d; };
let files: Upload[] = [];
export const setPendingFiles = (f: Upload[]) => { files = f; };
export const takePendingFiles = () => { const f = files; files = []; return f; };
let shared: Upload[] = [];
export const setPendingShare = (f: Upload[]) => { shared = f; };
export const takePendingShare = () => { const f = shared; shared = []; return f; };
