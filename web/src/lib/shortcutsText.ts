// Die fertigen Kurzbefehle und was sie tun (Web-Seite und App zeigen dieselbe Liste).
export interface Sc { name: string; icon: string; what: [string, string]; say?: [string, string]; how: [string, string] }
export const MAIN: Sc = {
  name: 'Kiepe', icon: 'basket',
  what: ['Kiepe wie eine App: Liste ansehen und abhaken, Neues eintragen, Rezepte suchen und planen, Essensplan, Kassenbon fotografieren, Einkauf melden.', 'Kiepe like an app: view and check off your list, add items, search and plan recipes, meal plan, snap a receipt, tell others you are shopping.'],
  say: ['„Kiepe“', '“Kiepe”'],
  how: ['Teilen: Text, Link, Foto oder PDF an „Kiepe“ – Kiepe erkennt selbst, ob es ein Rezept, ein Kassenbon oder Einkauf ist.', 'Share sheet: send text, a link, a photo or a PDF to “Kiepe” – it works out whether it is a recipe, a receipt or groceries.'],
};
export const MORE: Sc[] = [
  { name: 'Auf die Einkaufsliste', icon: 'mic', what: ['Fragt, was fehlt, und trägt es ein – auch mehrere Dinge auf einmal.', 'Asks what you need and adds it – several things at once work too.'], say: ['„Auf die Einkaufsliste“', '“Auf die Einkaufsliste”'], how: ['Ideal für Siri, die Action-Taste oder Zurücktippen.', 'Made for Siri, the Action button or Back Tap.'] },
  { name: 'Rezept an Kiepe', icon: 'book', what: ['Speichert ein Rezept aus Safari, Instagram, einem Foto, PDF oder der Zwischenablage.', 'Saves a recipe from Safari, Instagram, a photo, a PDF or the clipboard.'], how: ['Im Teilen-Menü; danach auf Wunsch gleich die Zutaten auf die Liste oder heute kochen.', 'From the share sheet; then put the ingredients on the list or cook it tonight.'] },
  { name: 'Bon an Kiepe', icon: 'camera', what: ['Legt einen Kassenbon ab: Foto aufnehmen oder PDF/Bild teilen.', 'Files a receipt: take a photo or share a PDF/image.'], how: ['Im Teilen-Menü oder als Symbol auf dem Home-Bildschirm.', 'From the share sheet or as a Home Screen icon.'] },
  { name: 'Was gibt es heute', icon: 'pot', what: ['Liest vor, was heute auf dem Essensplan steht.', 'Tells you what is on the meal plan today.'], say: ['„Was gibt es heute“', '“Was gibt es heute”'], how: ['Schön mit Siri, auf dem HomePod oder als Automation um 17 Uhr.', 'Nice with Siri, on a HomePod or as a 5 pm automation.'] },
  { name: 'Ich gehe einkaufen', icon: 'store', what: ['Sagt den anderen auf der Liste Bescheid und zeigt, was noch fehlt.', 'Lets the others on the list know and shows what is still missing.'], say: ['„Ich gehe einkaufen“', '“Ich gehe einkaufen”'], how: ['Passt als Automation „Wenn ich beim Supermarkt ankomme“.', 'Works well as an “When I arrive at the supermarket” automation.'] },
];
