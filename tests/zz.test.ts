import { it } from 'vitest';
import { scoreRecipe, seasonCounts } from '/home/user/kiepe/web/src/recipes/suggest';
import { makeIngredientImageMatcher } from '/home/user/kiepe/shared/recipe/ingredient-image';
import { INGREDIENT_TERMS } from '/home/user/kiepe/shared/recipe/ingredient-images.generated';
it('d', () => { const m = makeIngredientImageMatcher(INGREDIENT_TERMS);
 const r:any = (i:string[])=>({id:'x',title:'x',tags:[],ingredients:i,steps:['a'],prepMin:null,cookMin:null,totalMin:40,rating:0,favorite:false,lastCookedAt:null});
 for (const i of [['1 Hokkaido-Kürbis','1 Zwiebel'],['500 g Erdbeeren','1 Zwiebel']]) console.log(JSON.stringify(seasonCounts(r(i),m,12)), scoreRecipe(r(i),{day:'2026-12-04',now:Date.now(),planned:[],month:12,idOf:m}), scoreRecipe(r(i),{day:'2026-12-04',now:Date.now(),planned:[]}));
});
