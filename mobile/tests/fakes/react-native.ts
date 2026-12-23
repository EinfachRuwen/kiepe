// Kleinster Ersatz für React Native, damit die Logik der App ohne Gerät läuft
export const Platform = { OS: 'ios', select: (o: Record<string, unknown>) => o.ios ?? o.default };
export const AppState = { currentState: 'active', addEventListener: () => ({ remove() {} }) };
export const Share = { share: async () => ({}) };
export const Appearance = { getColorScheme: () => 'light', addChangeListener: () => ({ remove() {} }), setColorScheme() {} };
export const useColorScheme = () => 'light';
