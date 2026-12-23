// Ohne Widgets (Browser-Vorschau). iPhone: native.ios.tsx, Android: native.android.tsx
export interface TripInfo { list: string; store: string; open: number; total: number; next: string; aisle: string }
export async function drawWidgets(): Promise<void> { /* nichts zu zeichnen */ }
export function drawTrip(_t: TripInfo | null): void { /* nichts zu zeichnen */ }
export function onTripCheck(_fn: () => void): () => void { return () => undefined; }
