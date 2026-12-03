import { describe, it, expect } from 'vitest';
import { accountInitials, originalText, splitSource } from '../web/src/recipes/importview';

describe('Import-Ansicht', () => {
  it('trennt Plattform und Account', () => {
    expect(splitSource('Instagram · @kochmitlea')).toEqual({ platform: 'Instagram', account: '@kochmitlea' });
    expect(splitSource('chefkoch.de')).toEqual({ platform: 'chefkoch.de', account: '' });
    expect(splitSource('', 'https://www.example.org/x').platform).toBe('example.org');
  });
  it('findet den Originaltext in den Notizen', () => {
    const notes = 'Meine Notiz\n\nOriginaltext (Instagram, @kochmitlea):\nKürbissuppe\n1 Hokkaido …';
    expect(originalText(notes)).toBe('Kürbissuppe\n1 Hokkaido …');
    expect(originalText('Nur eine Notiz')).toBe('');
    expect(originalText('Originaltext:\nA')).toBe('A');
  });
  it('Initialen', () => { expect(accountInitials('@kochmitlea')).toBe('KO'); expect(accountInitials('')).toBe(''); });
});
