import { describe, it, expect } from 'vitest';
import { INGREDIENT_TERMS } from '../shared/recipe/ingredient-images.generated';
import { makeIngredientImageMatcher } from '../shared/recipe/ingredient-image';
import { parseIngredient } from '../shared/recipe/ingredient';

const match = makeIngredientImageMatcher(INGREDIENT_TERMS);
const id = (line: string) => match(parseIngredient(line).name);

describe('Zutatenbilder: Erkennung', () => {
  it.each([
    ['2 Zwiebeln, fein gewürfelt', 'onion'],
    ['1 rote Zwiebel', 'red-onion'],
    ['3 Zehen Knoblauch', 'garlic'],
    ['2 Knoblauchzehen', 'garlic'],
    ['200 g rote Linsen', 'lentils-red'],
    ['1 Bund glatte Petersilie', 'parsley-flat'],
    ['500 g Erdäpfel, mehligkochend', 'potato'],
    ['250 g Kirschtomaten', 'cherry-tomato'],
    ['1 EL Olivenöl', 'olive-oil'],
    ['200 ml Schlagobers', 'cream'],
    ['1 Prise Salz', 'salt'],
    ['2 cups all purpose flour', 'flour'],
    ['3 ripe bananas', 'banana'],
    ['1 TL Paprikapulver edelsüß', 'paprika-sweet'],
  ])('%s → %s', (line, want) => expect(id(line)).toBe(want));
  it('liefert null für Unbekanntes', () => expect(id('1 Prise Liebe')).toBeNull());
});
