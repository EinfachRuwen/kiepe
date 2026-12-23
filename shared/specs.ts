/**
 * Vorschläge für „Menge oder Angabe“: für jeden Artikel gibt es typische Mengen (qty) und
 * typische Sorten/Angaben (opts). Die Regeln greifen über den Artikelnamen, danach über den Bereich,
 * so dass auch jeder freie oder neue Artikel Vorschläge bekommt.
 */
export interface SpecSuggestions { qty: string[]; opts: string[] }

const PCS = ['1', '2', '3', '4', '6', '10'];
const KG = ['250 g', '500 g', '1 kg', '2 kg', '5 kg'];
const GRAM = ['100 g', '200 g', '250 g', '500 g', '1 kg'];
const LITER = ['0,5 l', '1 l', '1,5 l', '2 l', '6 x 1,5 l'];
const PACK = ['1 Packung', '2 Packungen', '3 Packungen', '500 g', '1 kg'];
const BOTTLE = ['1 Flasche', '2 Flaschen', '6 Flaschen', '1 Kasten'];
const CAN = ['1 Dose', '2 Dosen', '4 Dosen', '6 Dosen'];
const ROLL = ['1 Rolle', '2 Rollen', '4 Rollen', '8 Rollen'];
const TUBE = ['1 Tube', '2 Tuben', '1 Flasche', '2 Flaschen', '1 Packung'];
const BUNCH = ['1 Bund', '2 Bund', '1 Topf'];
const SLICES = ['100 g', '150 g', '200 g', '300 g', '10 Scheiben'];
const BASE = ['bio', 'günstigste', 'Marke', 'klein', 'groß', 'dringend'];

type Rule = [string, RegExp, Partial<SpecSuggestions>];

export const RULES: Rule[] = [
  // Gezielte Regeln für Artikel, die sonst nur den Bereichs-Fallback bekämen
  ["drugstore,pharmacy,baby", /creme|lotion|wundschutz|sonnenmilch|salbe/i, { qty: ['1 Tube', '1 Tiegel', '1 Flasche', '2'], opts: ['sensitiv', 'ohne Parfum', 'für trockene Haut', 'für normale Haut', 'für empfindliche Haut', 'LSF 30', 'LSF 50', 'Tag', 'Nacht', 'Feuchtigkeit', 'Bio'] }],
  ["baby", /brei|babybrei|obstbrei|gemüsebrei/i, { qty: ['1 Glas', '2 Gläser', '6 Gläser', '1 Packung'], opts: ['ab 4. Monat', 'ab 6. Monat', 'ab 8. Monat', 'ab 12. Monat', 'Karotte', 'Apfel', 'Banane', 'Getreide', 'Bio'] }],
  ["household", /beutel|folie|backpapier|alufolie|frischhalte|gefrier|müll/i, { qty: ['1 Rolle', '1 Packung', '2 Packungen', '1 Karton'], opts: ['klein', 'mittel', 'groß', '1 l', '3 l', '5 l', '20 l', '35 l', '60 l', 'reißfest', 'Bio'] }],
  ["household", /streichh|feuerzeug|kerze|teelicht/i, { qty: ['1 Packung', '2 Packungen', '1 Stück', '10 Stück'], opts: ['lang', 'Haushalt', 'Sturm', 'Stabkerzen', 'Teelichter', 'weiß', 'rot', 'Duft', 'unparfümiert'] }],
  ["household,kitchen_home", /bürste|besen|schaufel|eimer|wischer|mopp|lappen|tuch|schwamm|handschuh|wc/i, { qty: ['1', '2', '1 Stück', '1 Packung'], opts: ['Ersatzbürste', 'Set', 'Kunststoff', 'Holz', 'weiß', 'schwarz', 'groß', 'klein', 'Mikrofaser', 'Gummi', 'Größe M'] }],
  ["household", /motten|schuhcreme|schuhputz|imprägnier|insekt|ameisen|mücken|schädling/i, { qty: ['1', '2', '1 Packung', '1 Dose'], opts: ['schwarz', 'braun', 'farblos', 'Spray', 'Lavendel', 'Zeder', 'Köder', 'Stecker', 'Nachfüllung', 'Fallen'] }],
  ["diy", /schloss|schlüssel|riegel|scharnier/i, { qty: ['1', '2', '1 Stück'], opts: ['Vorhängeschloss', 'Zylinder', 'Fahrradschloss', 'Zahlenschloss', 'Schlüssel', 'groß', 'klein', 'Metall'] }],
  ["diy,electronics", /akkuschrauber|bohrmaschine|schrauber|säge|hammer/i, { qty: ['1', '1 Stück'], opts: ['12 V', '18 V', 'mit 2 Akkus', 'mit Koffer', 'Bit-Set', 'Bohrer', 'Ersatzakku', 'Holz', 'Metall'] }],
  ["kitchen_home", /kaffeemaschine|wasserkocher|toaster|mixer|pürierstab|maschine/i, { qty: ['1', '1 Stück'], opts: ['Filter', 'Kapsel', 'Vollautomat', 'Siebträger', 'Thermo', '1 l', '1,7 l', 'weiß', 'schwarz', 'Edelstahl'] }],
  ["kitchen_home", /besteck|geschirr|teller|tasse|becher|glas|gläser|vase|backform|topf|pfanne|schüssel/i, { qty: ['1', '2', '4', '6', '12', '1 Set'], opts: ['Edelstahl', 'Porzellan', 'Glas', 'weiß', 'schwarz', '4 Personen', '6 Personen', '12-teilig', 'spülmaschinenfest', 'klein', 'groß', '24 cm', '28 cm'] }],
  ["clothing,sport_travel", /koffer|trolley|reisetasche|rucksack|tasche/i, { qty: ['1', '1 Stück'], opts: ['Handgepäck', 'groß', 'mittel', 'klein', 'Hartschale', 'Weichschale', 'schwarz', 'blau', 'mit Rollen', '20 l', '30 l'] }],
  ["office", /stift|zirkel|lineal|radier|spitzer|kuli|marker|textmarker/i, { qty: ['1', '2', '5', '10', '12 Stück', '1 Packung'], opts: ['HB', '2B', 'schwarz', 'blau', 'rot', 'grün', 'bunt', '12er', 'Set', 'nachfüllbar', 'dünn', 'dick'] }],
  ["garden", /vogel|futterhaus|nistkasten|insektenhotel/i, { qty: ['1', '2', '1 Stück', '1 Packung'], opts: ['Holz', 'zum Aufhängen', 'mit Ständer', 'Meisenknödel', 'Futter', 'Sonnenblumenkerne', 'Fettfutter', 'für Meisen'] }],
  ["pharmacy", /pille|kondom|schwangerschaft|ovulation/i, { qty: ['1 Packung', '2 Packungen', '3 Packungen'], opts: ['laut Rezept', 'Monatspackung', '3-Monats-Packung', 'Notfall', 'Danach', 'Frühtest', 'extra dünn', 'XL'] }],
  ["pharmacy", /wärme|kälte|pflaster|verband|mullbinde|wundauflage|kompresse/i, { qty: ['1 Packung', '2 Packungen', '1 Stück', '10 Stück'], opts: ['Wärmepflaster', 'Wärmekissen', 'Kältepack', 'Blasenpflaster', 'wasserfest', 'Kinder', 'sensitiv', 'Rolle', 'Strips', 'Rücken', 'Nacken', 'Gelenk', 'Heftpflaster', 'Sprühpflaster'] }],
  ["baking_spices,breakfast,sweets,staples,fruit_veg", /nuss|nüsse|mandel|cashew|kerne|pistazie|erdnuss/i, { qty: ['100 g', '200 g', '250 g', '500 g', '1 Packung', '1 Beutel'], opts: ['geröstet', 'ungesalzen', 'gesalzen', 'ganz', 'gehackt', 'gemahlen', 'Bio', 'Natur', 'Mix', 'mit Schale'] }],
  ["frozen", /gnocchi|nudel|pasta|spätzle|tortellini|ravioli|maultaschen/i, { qty: ['500 g', '1 Packung', '2 Packungen', '1 kg'], opts: ['frisch', 'Vollkorn', 'gefüllt', 'Käse', 'Spinat', 'Kartoffel', 'Bio', 'glutenfrei', 'Ei', 'ohne Ei', 'TK'] }],
  // Getränke
  ["beverages,alcohol", /^(mineral)?wasser|sprudel|^wasser|medium|^stilles/i, { qty: ['1 Kasten', '6 Flaschen', '1 Flasche', '2 Flaschen', '1,5 l', '1 l', '0,5 l'], opts: ['still', 'Classic', 'Medium', 'spritzig', 'mit Kohlensäure', 'ohne Kohlensäure', 'Heilwasser', 'Glasflasche', 'Mehrweg', 'Einweg', 'Bio'] }],
  ["beverages,alcohol", /saft|schorle|nektar/i, { qty: ['1 Flasche', '2 Flaschen', '1 l', '6 Flaschen', '1 Kasten'], opts: ['Apfel', 'Orange', 'Multivitamin', 'Kirsch', 'Traube', 'Johannisbeere', 'Banane', 'Direktsaft', 'Saftschorle', 'ohne Zucker', 'naturtrüb', 'Mehrweg'] }],
  ["beverages,alcohol", /cola|limo|fanta|sprite|brause|eistee|energy|^tonic|ginger|mate$/i, { qty: ['1 Flasche', '2 Flaschen', '6 Flaschen', '1 Kasten', '1,5 l', '0,33 l Dosen'], opts: ['Zero', 'ohne Zucker', 'normal', 'Light', 'Zitrone', 'Orange', 'Pfirsich', 'Mehrweg', 'Dose', 'Glas'] }],
  ["beverages,alcohol", /kaffee|espresso|kapsel|^pads/i, { qty: ['250 g', '500 g', '1 kg', '1 Packung', '2 Packungen'], opts: ['ganze Bohne', 'gemahlen', 'entkoffeiniert', 'Filterkaffee', 'Espresso', 'Crema', 'Kapseln', 'Pads', 'löslich', 'Bio', 'Fairtrade'] }],
  ["beverages,alcohol", /^tee|tee$|kräutertee|schwarztee|grüntee/i, { qty: ['1 Packung', '2 Packungen', '20 Beutel', '50 Beutel'], opts: ['schwarz', 'grün', 'Kamille', 'Pfefferminz', 'Fenchel', 'Früchtetee', 'Rooibos', 'Ingwer', 'Earl Grey', 'Bio', 'lose', 'Beutel'] }],
  ["beverages,alcohol", /kakao|trinkschoko/i, { qty: ['1 Packung', '500 g', '1 Dose'], opts: ['stark entölt', 'Instant', 'zum Backen', 'Trinkschokolade', 'Bio'] }],
  ["beverages,alcohol", /^bier|pils|weizen|radler|kölsch|alt$|helles|craft/i, { qty: ['1 Kasten', '6 Flaschen', '6er', '10er', '20 Flaschen', '1 Flasche'], opts: ['Pils', 'Helles', 'Weizen', 'Radler', 'alkoholfrei', 'Export', 'Craft', 'Kasten', 'Mehrweg', 'Dose'] }],
  ["beverages,alcohol", /wein|sekt|prosecco|champagner|secco/i, { qty: ['1 Flasche', '2 Flaschen', '3 Flaschen', '6 Flaschen'], opts: ['rot', 'weiß', 'rosé', 'trocken', 'halbtrocken', 'lieblich', 'Riesling', 'Grauburgunder', 'Rotwein', 'Weißwein', 'Bio', '0,75 l'] }],
  ["beverages,alcohol", /whisk|vodka|gin|rum|likör|schnaps|spirituos|korn|tequila|obstler|weinbrand|aperol|campari/i, { qty: ['1 Flasche', '2 Flaschen', '0,7 l', '0,5 l', '1 l'], opts: ['0,7 l', '0,5 l', '1 l', 'günstig', 'Geschenk'] }],
  // Obst & Gemüse
  ["fruit_veg", /apfel|äpfel|birne|pfirsich|nektarine|pflaume|zwetsch|aprikose|kirsch|orange|mandarin|zitrone|limette|kiwi|banane|mango|grapefruit|melone|traube|beere|ananas|feige|granatapfel|obst/i, { qty: ['1', '2', '3', '6', '500 g', '1 kg', '2 kg', '1 Netz', '1 Schale'], opts: ['reif', 'noch fest', 'bio', 'süß', 'säuerlich', 'ohne Kerne', 'regional', 'unbehandelt', 'klein', 'groß'] }],
  ["fruit_veg", /kartoffel/i, { qty: ['1 kg', '2,5 kg', '5 kg', '10 kg'], opts: ['festkochend', 'vorwiegend festkochend', 'mehligkochend', 'Drillinge', 'Bio', 'für Ofenkartoffeln', 'für Püree', 'Süßkartoffeln'] }],
  ["fruit_veg", /tomate/i, { qty: ['250 g', '500 g', '1 kg', '1 Schale', '1 Dose', '2 Dosen'], opts: ['Cherry', 'Rispen', 'Strauch', 'Fleisch', 'Cocktail', 'passierte', 'gehackte', 'getrocknete', 'Dose', 'Mark', 'Bio'] }],
  ["fruit_veg", /zwiebel|knoblauch|lauch|schalotte|frühlingszwiebel/i, { qty: ['1', '3', '500 g', '1 kg', '1 Netz', '1 Knolle', '1 Bund'], opts: ['rot', 'gelb', 'weiß', 'Gemüsezwiebel', 'Bio', 'frisch', 'getrocknet'] }],
  ["fruit_veg", /gurke|paprika|zucchini|aubergine|möhre|karotte|rübe|kohl|brokkoli|blumenkohl|spargel|spinat|salat|rucola|fenchel|sellerie|kürbis|mais|erbsen|bohnen|pilz|champignon|radieschen|gemüse|rosenkohl|mangold|chicorée|ingwer/i, { qty: ['1', '2', '3', '500 g', '1 kg', '1 Bund', '1 Kopf', '1 Packung'], opts: ['frisch', 'bio', 'regional', 'Packung', 'tiefgekühlt', 'klein', 'groß', 'rot', 'gelb', 'grün', 'geputzt'] }],
  ["fruit_veg", /kräuter|petersilie|basilikum|schnittlauch|dill|koriander|minze|thymian|rosmarin|salbei|oregano/i, { qty: BUNCH, opts: ['frisch', 'im Topf', 'getrocknet', 'TK', 'Bio'] }],
  // Brot
  ["bread", /^brot|brötchen|semmel|schrippe|toast|baguette|brezel|croissant|laugen|ciabatta|fladenbrot|knäcke|zwieback|wrap|tortilla|kuchen|torte|gebäck|teilchen|berliner|kaiser/i, { qty: ['1', '2', '4', '6', '8', '10', '1 Laib', '1 Packung'], opts: ['Vollkorn', 'Mischbrot', 'Roggen', 'Dinkel', 'Weizen', 'Körner', 'Sesam', 'Mohn', 'geschnitten', 'ungeschnitten', 'halbiert', 'Aufbackbrötchen', 'frisch', 'Bio', 'glutenfrei', 'dunkel', 'hell'] }],
  // Milch
  ["dairy", /^milch|h-milch|vollmilch|hafermilch|sojamilch|mandelmilch|drink$/i, { qty: ['1 l', '2 l', '6 x 1 l', '1 Packung'], opts: ['3,5 %', '1,5 %', 'fettarm', 'laktosefrei', 'frisch', 'H-Milch', 'Hafer', 'Soja', 'Mandel', 'Barista', 'Bio', 'Weidemilch'] }],
  ["dairy", /käse|gouda|emmentaler|mozzarella|parmesan|feta|camembert|brie|schmelzkäse|frischkäse|hüttenkäse|halloumi|raclette|bergkäse|edamer|cheddar|quark/i, { qty: SLICES.concat(['1 Packung', '1 Stück']), opts: ['mild', 'mittelalt', 'alt', 'scharf', 'am Stück', 'Scheiben', 'gerieben', 'light', 'Doppelrahm', 'Bio', 'Laktosefrei', '45 %', 'Natur', 'Kräuter'] }],
  ["dairy", /joghurt|skyr|kefir|buttermilch|sauerrahm|schmand|saure sahne|crème fraîche|pudding|dessert/i, { qty: ['1 Becher', '2 Becher', '500 g', '1 kg', '4 Becher'], opts: ['Natur', 'Frucht', 'Vanille', 'Erdbeere', 'Griechisch', '3,8 %', '1,5 %', 'fettarm', 'laktosefrei', 'Bio', 'Soja', 'Hafer'] }],
  ["dairy", /^eier|^ei$|eier/i, { qty: ['6', '10', '12', '20', '30'], opts: ['Freiland', 'Bio', 'Bodenhaltung', 'M', 'L', 'XL', 'gekocht', 'Wachteleier'] }],
  ["dairy", /butter|margarine|sahne|schlagsahne|schmalz/i, { qty: ['1 Stück', '250 g', '500 g', '1 Becher', '2 Becher'], opts: ['mild gesäuert', 'Süßrahm', 'streichzart', 'gesalzen', 'ungesalzen', 'laktosefrei', 'pflanzlich', 'Kochsahne', 'Schlagsahne', '30 %', 'Bio', 'Sprühsahne'] }],
  // Fleisch / Fisch
  ["meat_fish", /hack|rind|schwein|hähnchen|huhn|pute|steak|schnitzel|gulasch|braten|lamm|bratwurst|würstchen|wurst|salami|schinken|speck|bacon|aufschnitt|leberwurst|fleisch|kotelett|filet|ente|gans|burger|frikadelle|nuggets/i, { qty: ['250 g', '300 g', '500 g', '1 kg', '2 Stück', '4 Stück', '6 Stück', '1 Packung', '100 g', '150 g'], opts: ['gemischt', 'Rind', 'Schwein', 'Pute', 'Hähnchen', 'frisch', 'Bio', 'Scheiben', 'am Stück', 'mager', 'Bio', 'Geflügel', 'mariniert', 'natur', 'Vorderschinken', 'Kochschinken'] }],
  ["meat_fish", /lachs|fisch|thunfisch|forelle|garnele|scampi|hering|makrele|kabeljau|seelachs|räucher|krabbe|matjes|sardine|schollen|fischstäbchen|muschel/i, { qty: ['1 Packung', '200 g', '300 g', '500 g', '2 Dosen', '1 Dose', '4 Stück'], opts: ['frisch', 'TK', 'geräuchert', 'in Öl', 'im eigenen Saft', 'Filet', 'Bio', 'MSC', 'Dose', 'ohne Haut', 'Räucherlachs'] }],
  // Tiefkühl
  ["frozen", /pizza|tiefkühl|pommes|eis$|^eis|speiseeis|lasagne|fertig|gemüsepfanne|rahmspinat|tk-/i, { qty: ['1 Packung', '2 Packungen', '1', '2', '4', '500 ml', '1 l'], opts: ['Margherita', 'Salami', 'Schinken', 'Thunfisch', 'Vanille', 'Schoko', 'Erdbeere', 'Becher', 'Stiel', 'Wellenschnitt', 'Ofen', 'Backofen', 'vegetarisch', 'vegan'] }],
  // Vorrat
  ["staples,baking_spices,breakfast,sweets", /nudel|spaghetti|penne|fusilli|pasta|makkaroni|tortellini|spätzle|gnocchi|lasagneplatten|farfalle|tagliatelle/i, { qty: ['500 g', '1 kg', '2 Packungen', '1 Packung', '250 g'], opts: ['Spaghetti', 'Penne', 'Fusilli', 'Farfalle', 'Spirelli', 'Hörnchen', 'Vollkorn', 'Dinkel', 'glutenfrei', 'Bandnudeln', 'Eier', 'Hartweizen', 'Bio', 'frisch'] }],
  ["staples,baking_spices,breakfast,sweets", /reis|couscous|bulgur|quinoa|hirse|polenta|graupen|linsen|kichererbsen|haferflocken|müsli|cornflakes|cerealien|grieß|mehl|zucker|salz|pfeffer|stärke|backpulver|hefe|nüsse|mandeln|rosinen|trockenfrüchte|samen|kerne|flocken/i, { qty: ['500 g', '1 kg', '2 kg', '1 Packung', '250 g', '1 Beutel', '100 g', '5 kg'], opts: ['Basmati', 'Langkorn', 'Jasmin', 'Vollkorn', 'Risotto', 'Milchreis', 'Type 405', 'Type 550', 'Dinkel', 'Vollkorn', 'Puder', 'Rohrzucker', 'Vanille', 'fein', 'grob', 'ganz', 'gemahlen', 'geröstet', 'ungesalzen', 'gesalzen', 'Bio'] }],
  ["staples,baking_spices,breakfast,sweets", /konserve|dose|passata|bohnen|mais|erbsen|suppe|eintopf|ravioli|sauerkraut|rotkohl|gläser|glas|oliven|gurken|essiggurken|pesto|sauce|soße|ketchup|senf|mayo|dressing|essig|öl|brühe|fond|gewürz|curry|paprikapulver|zimt|muskat|sambal|tabasco|sojasauce|tomatenmark/i, { qty: ['1 Dose', '2 Dosen', '4 Dosen', '1 Glas', '2 Gläser', '1 Flasche', '1 Tube', '1 Packung'], opts: ['mild', 'scharf', 'süß', 'Curry', 'Bio', 'Olivenöl', 'Rapsöl', 'Sonnenblumenöl', 'extra vergine', 'Balsamico', 'Apfelessig', 'Rotweinessig', 'Tube', 'Glas', 'Dose', 'XL', 'gemahlen', 'ganz', 'Bio'] }],
  // Aufstriche, Süßes
  ["breakfast,sweets,baking_spices", /marmelade|konfitüre|honig|nutella|nuss-nougat|erdnussbutter|aufstrich|sirup|müsli|ahornsirup|marzipan/i, { qty: ['1 Glas', '2 Gläser', '500 g', '1 Packung'], opts: ['Erdbeer', 'Himbeer', 'Aprikose', 'Kirsch', 'Pflaumenmus', 'Blüten', 'Akazie', 'Wald', 'crunchy', 'creamy', 'Bio', 'zuckerreduziert', 'ohne Palmöl'] }],
  ["breakfast,sweets,baking_spices", /schoko|keks|riegel|chips|gummi|bonbon|lakritz|praline|snack|salzstangen|cracker|popcorn|nüsschen|flips|waffel/i, { qty: ['1 Packung', '2 Packungen', '1 Tafel', '2 Tafeln', '1 Tüte', '3 Tafeln', '10 Stück'], opts: ['Vollmilch', 'Zartbitter', 'Weiß', 'Haselnuss', 'Salz', 'Paprika', 'Chili', 'ungesalzen', 'Fruchtgummi', 'ohne Zucker', 'XXL', 'Familienpackung', 'Mini', 'Kinder', 'vegan'] }],
  // Drogerie
  ["drugstore,pharmacy,baby", /zahnpasta|zahnbürste|zahnseide|mundspül|zahn|interdental/i, { qty: ['1 Tube', '2 Tuben', '1', '2', '1 Packung'], opts: ['sensitiv', 'Whitening', 'mit Fluorid', 'weich', 'mittel', 'hart', 'elektrisch', 'Aufsteck', 'Kinder', 'ohne Alkohol'] }],
  ["drugstore,pharmacy,baby", /shampoo|spülung|duschgel|seife|deo|creme|lotion|haarspray|haargel|rasier|bodylotion|gesichts|sonnencreme|shower|handcreme|lippen|parfum|nagel|haarfarbe|haarkur|kur$/i, { qty: ['1 Flasche', '2 Flaschen', '1 Tube', '1', '2', '1 Dose', '1 Packung'], opts: ['für trockenes Haar', 'für normales Haar', 'für fettiges Haar', 'Anti-Schuppen', 'sensitiv', 'ohne Parfum', 'Männer', 'Frauen', 'Kinder', 'LSF 30', 'LSF 50', 'Nachfüllpack', 'Pumpspender', 'Stift', 'Roll-on', 'Spray', 'XL'] }],
  ["drugstore,pharmacy,baby", /toilettenpapier|taschentuch|küchenrolle|haushaltstuch|kosmetiktuch|feuchttuch|watte|wattepads|wattestäbchen|tampons|binden|slipeinlagen|windel|hygiene/i, { qty: ['1 Packung', '2 Packungen', '8 Rollen', '16 Rollen', '32 Rollen', '1 Karton', '1'], opts: ['3-lagig', '4-lagig', 'extra weich', 'recycelt', 'mit Aloe', 'Kamille', 'Box', 'Taschentücher', 'Mini', 'Normal', 'Super', 'Plus', 'Nachtbinden', 'Größe 3', 'Größe 4', 'Größe 5', 'Größe 6'] }],
  ["drugstore,pharmacy,baby", /pflaster|tabletten|ibuprofen|paracetamol|aspirin|nasenspray|hustensaft|salbe|vitamin|magnesium|medikament|schmerz|fieber|erkältung|halstabletten|lutsch|thermometer|verband|desinfekt|test/i, { qty: ['1 Packung', '2 Packungen', '1', '1 Tube', '1 Flasche', '20 Stück'], opts: ['400 mg', '600 mg', '500 mg', 'Kinder', 'Erwachsene', 'Spray', 'Tropfen', 'Brause', 'Kapseln', 'Tabletten', 'Salbe', 'Gel', 'Sirup', 'groß', 'klein'] }],
  // Haushalt
  ["household,kitchen_home,electronics", /spülmittel|spülmaschine|tabs|waschmittel|weichspüler|reiniger|putz|entkalker|schwamm|müllbeutel|müllsack|geschirrspül|backpapier|alufolie|frischhaltefolie|gefrierbeutel|toilettenreiniger|wc|glasreiniger|essigreiniger|lappen|tuch|bürste|besen|handschuhe|waschpulver|fleckenentferner|vollwaschmittel/i, { qty: ['1 Flasche', '2 Flaschen', '1 Packung', '2 Packungen', '1 Rolle', '1', '2', '1 Karton', '30 Stück'], opts: ['Pulver', 'Flüssig', 'Pods', 'Color', 'Universal', 'Fein', 'Sensitiv', 'Zitrone', 'Nachfüllpack', 'XL', 'All-in-One', '35 l', '60 l', '120 l', 'mit Zugband', '30 m', '20 m', 'Größe M', 'Größe L', 'Latex'] }],
  ["household,kitchen_home,electronics", /batterie|akku|glühbirne|leuchtmittel|lampe|kerze|streichhölzer|feuerzeug|teelicht|duftkerze|ladekabel|kabel|adapter|stecker|usb|ladegerät/i, { qty: ['1 Packung', '2 Packungen', '4 Stück', '8 Stück', '1', '2'], opts: ['AA', 'AAA', 'C', 'D', '9 V', 'CR2032', 'E27', 'E14', 'GU10', 'LED', 'warmweiß', 'neutralweiß', '60 W', '40 W', 'USB-C', 'Micro-USB', 'Lightning', '1 m', '2 m'] }],
  // Baby / Tier
  ["baby,pets", /windel|babynahrung|brei|fläschchen|schnuller|feuchttücher|baby|kind|still|pre-nahrung|milchpulver|sauger|quetsch/i, { qty: ['1 Packung', '2 Packungen', '1', '2', '1 Glas', '6 Gläser'], opts: ['Größe 1', 'Größe 2', 'Größe 3', 'Größe 4', 'Größe 5', 'Pre', '1', '2', 'ab 4. Monat', 'ab 6. Monat', 'ab 8. Monat', 'ohne Zuckerzusatz', 'Bio', 'Gläschen', 'Quetschie', 'Pants'] }],
  ["baby,pets", /katze|hund|tierfutter|katzenstreu|nassfutter|trockenfutter|leckerli|kauknochen|vogel|fisch|hamster|kaninchen|pferd|streu/i, { qty: ['1 Packung', '2 Packungen', '1 Sack', '1 kg', '4 kg', '10 kg', '12 Dosen', '1 Dose', '24 Schalen'], opts: ['Nassfutter', 'Trockenfutter', 'Huhn', 'Rind', 'Lachs', 'Lamm', 'Pute', 'Thunfisch', 'Junior', 'Adult', 'Senior', 'klumpend', 'Leckerli', 'Kauknochen', 'getreidefrei', 'Schälchen', 'Pouch', 'Sterilisiert'] }],
  // Bau / Garten / Büro / Kleidung
  ["diy,garden,office,clothing,party,car_bike,sport_travel,electronics", /schraube|nagel|dübel|schleifpapier|farbe|lack|pinsel|kleber|klebeband|silikon|holz|brett|werkzeug|bohrer|zange|hammer|säge|schraubendreher|leiter|bit|kabelbinder|isolierband|spachtel|gewebeband|wandfarbe|tapete|rolle/i, { qty: ['1 Packung', '1', '2', '5', '10', '1 Stück', '1 l', '2,5 l', '5 l', '1 Rolle'], opts: ['3 mm', '4 mm', '5 mm', '6 mm', '8 mm', '10 mm', '30 mm', '50 mm', '60 mm', 'weiß', 'schwarz', 'transparent', 'matt', 'seidenmatt', 'glänzend', 'innen', 'außen', 'Holz', 'Metall', 'Beton'] }],
  ["diy,garden,office,clothing,party,car_bike,sport_travel,electronics", /blumen|erde|dünger|samen|pflanze|gießkanne|übertopf|rasen|kompost|rinde|mulch|topf|saatgut|zwiebeln|strauch|kräuter/i, { qty: ['1', '2', '3', '1 Sack', '20 l', '40 l', '50 l', '1 Packung', '1 kg'], opts: ['Blumenerde', 'Kräutererde', 'Tomatenerde', 'torffrei', 'Flüssigdünger', 'Langzeitdünger', 'Rasendünger', 'Streublumen', 'Topf 12 cm', 'Topf 14 cm', 'Bio', 'Sonne', 'Schatten'] }],
  ["diy,garden,office,clothing,party,car_bike,sport_travel,electronics", /papier|stift|heft|ordner|umschlag|briefmarke|kuli|filzstift|bleistift|buntstift|radiergummi|schere|locher|tacker|notiz|block|klebezettel|textmarker|marker|mappe|hefter|etikett|toner|patronen|schulranzen|lineal|spitzer|tinte|karton|heftpflaster/i, { qty: ['1 Packung', '1', '2', '5', '10', '1 Block', '500 Blatt', '100 Blatt', '1 Set', '1 Stück'], opts: ['A4', 'A5', 'A3', 'liniert', 'kariert', 'blanko', 'schwarz', 'blau', 'rot', 'grün', 'bunt', '0,5 mm', '0,7 mm', 'HB', '2B', 'weiß', 'selbstklebend', 'DIN lang', 'C4', 'C5'] }],
  ["diy,garden,office,clothing,party,car_bike,sport_travel,electronics", /socken|strumpf|unterhose|unterwäsche|shirt|t-shirt|pullover|hose|jacke|schuhe|mütze|handschuhe|schal|kleid|rock|bluse|hemd|bh|schlafanzug|jeans|stiefel|sneaker|badehose|leggings|strumpfhose/i, { qty: ['1', '2', '3', '5 Paar', '3 Paar', '1 Paar', '1 Packung'], opts: ['Größe S', 'Größe M', 'Größe L', 'Größe XL', 'Größe 36', 'Größe 38', 'Größe 40', 'Größe 42', 'Größe 44', 'schwarz', 'weiß', 'blau', 'grau', 'Baumwolle', 'Kinder', 'Herren', 'Damen', 'warm', 'dünn', 'Sport'] }],
  ["diy,garden,office,clothing,party,car_bike,sport_travel,electronics", /geschenk|karte|geburtstag|luftballon|deko|kerze|einladung|party|konfetti|geschenkpapier|schleife|tüte|becher|teller|servietten|strohhalme|gläser|besteck|girlande|gutschein|blumenstrauß|strauß/i, { qty: ['1', '1 Packung', '2 Packungen', '10', '20', '50 Stück', '1 Set', '1 Rolle'], opts: ['Geburtstag', 'Hochzeit', 'Weihnachten', 'Ostern', 'Kinder', 'bunt', 'weiß', 'gold', 'silber', 'rot', 'blau', 'Pappe', 'Papier', 'Plastik', 'kompostierbar', '20 cm', '25 cm', '33 cm'] }],
  ["diy,garden,office,clothing,party,car_bike,sport_travel,electronics", /fahrrad|reifen|schlauch|kette|öl|scheibenwischer|scheibenklar|frostschutz|motoröl|adblue|auto|reifen|bremse|glühlampe|sicherung|warnweste|werkzeug|pumpe|licht|lenker|sattel|helm|schloss|kfz/i, { qty: ['1', '2', '4', '1 Flasche', '1 l', '5 l', '1 Kanister', '1 Packung'], opts: ['5W-30', '5W-40', '10W-40', '28 Zoll', '26 Zoll', '27,5 Zoll', 'Sommer', 'Winter', 'Ganzjahr', 'vorne', 'hinten', 'Konzentrat', 'fertig gemischt', 'H7', 'H4', 'H1', 'rot', 'schwarz'] }],
  ["diy,garden,office,clothing,party,car_bike,sport_travel,electronics", /zelt|schlafsack|rucksack|koffer|ball|schläger|yoga|hantel|sonnen|badetuch|handtuch|fahrrad|wander|trinkflasche|isomatte|spiel|karten|puzzle|buch|zeitschrift|zeitung|magazin|lego|puppe/i, { qty: ['1', '2', '3', '1 Stück', '1 Set', '1 Packung'], opts: ['Größe S', 'Größe M', 'Größe L', 'Kinder', 'Erwachsene', 'schwarz', 'blau', 'rot', 'grün', '1 l', '0,75 l', 'faltbar', 'wasserdicht', 'leicht'] }],
];

const CATEGORY: Record<string, SpecSuggestions> = {
  fruit_veg: { qty: ['1', '2', '3', '6', '500 g', '1 kg', '1 Bund', '1 Packung'], opts: ['bio', 'reif', 'regional', 'frisch', 'Packung', 'klein', 'groß', 'geputzt'] },
  bread: { qty: ['1', '2', '4', '6', '8', '10'], opts: ['Vollkorn', 'hell', 'dunkel', 'geschnitten', 'frisch', 'Bio', 'glutenfrei'] },
  dairy: { qty: ['1', '2', '1 Packung', '250 g', '500 g', '1 l'], opts: ['fettarm', 'laktosefrei', 'Bio', 'Natur', 'frisch', 'vegan', 'mild'] },
  meat_fish: { qty: ['100 g', '250 g', '500 g', '1 kg', '4 Stück', '1 Packung'], opts: ['frisch', 'Bio', 'mager', 'in Scheiben', 'am Stück', 'mariniert', 'TK'] },
  frozen: { qty: ['1 Packung', '2 Packungen', '1', '2', '500 g', '1 kg'], opts: ['vegetarisch', 'vegan', 'Familienpackung', 'für den Ofen', 'für die Pfanne', 'Bio'] },
  staples: { qty: ['500 g', '1 kg', '1 Packung', '2 Packungen', '1 Dose', '2 Dosen', '4 Dosen'], opts: ['Vollkorn', 'Bio', 'glutenfrei', 'groß', 'klein', 'Dose', 'Glas', 'Beutel'] },
  baking_spices: { qty: ['1 Packung', '2 Packungen', '1 Glas', '1 Beutel', '100 g', '250 g', '500 g', '1 kg'], opts: ['gemahlen', 'ganz', 'mild', 'scharf', 'Bio', 'fein', 'grob', 'Nachfüllpack'] },
  breakfast: { qty: ['1 Glas', '1 Packung', '500 g', '1 kg', '2 Packungen'], opts: ['Vollkorn', 'ohne Zucker', 'Bio', 'Honig', 'Schoko', 'Natur', 'crunchy', 'creamy'] },
  sweets: { qty: ['1 Packung', '2 Packungen', '1 Tafel', '1 Tüte', '10 Stück'], opts: ['Vollmilch', 'Zartbitter', 'vegan', 'ohne Zucker', 'salzig', 'süß', 'Familienpackung', 'Mini'] },
  beverages: { qty: ['1 Flasche', '2 Flaschen', '6 Flaschen', '1 Kasten', '1 l', '1,5 l', '1 Packung'], opts: ['ohne Zucker', 'Zero', 'still', 'spritzig', 'Mehrweg', 'Dose', 'Bio', 'kalt', 'Light'] },
  alcohol: { qty: ['1 Flasche', '2 Flaschen', '6 Flaschen', '1 Kasten', '0,7 l', '1 l'], opts: ['trocken', 'halbtrocken', 'rot', 'weiß', 'alkoholfrei', 'Geschenk', 'günstig', 'Mehrweg'] },
  drugstore: { qty: ['1', '2', '3', '1 Flasche', '1 Tube', '1 Packung'], opts: ['sensitiv', 'ohne Parfum', 'für Männer', 'für Frauen', 'Kinder', 'Nachfüllpack', 'XL', 'Reisegröße'] },
  pharmacy: { qty: ['1', '1 Packung', '2 Packungen', '1 Tube', '1 Flasche'], opts: ['Kinder', 'Erwachsene', 'Tabletten', 'Tropfen', 'Salbe', 'Spray', 'Brause', 'rezeptfrei'] },
  household: { qty: ['1', '2', '1 Flasche', '1 Packung', '2 Packungen', '1 Rolle', '1 Karton'], opts: ['Pulver', 'Flüssig', 'Nachfüllpack', 'Zitrone', 'sensitiv', 'XL', 'Universal', 'Öko'] },
  kitchen_home: { qty: ['1', '2', '4', '6', '1 Set', '1 Packung'], opts: ['groß', 'klein', 'Edelstahl', 'Glas', 'Holz', 'Kunststoff', 'weiß', 'schwarz', 'Set'] },
  baby: { qty: ['1', '2', '1 Packung', '2 Packungen', '1 Glas', '6 Gläser'], opts: ['Größe 1', 'Größe 2', 'Größe 3', 'Größe 4', 'Größe 5', 'ab 4. Monat', 'ab 8. Monat', 'ohne Zucker', 'Bio', 'sensitiv'] },
  pets: { qty: ['1', '1 Packung', '12 Dosen', '1 kg', '4 kg', '10 kg', '1 Sack'], opts: ['Huhn', 'Rind', 'Lachs', 'Lamm', 'Nassfutter', 'Trockenfutter', 'Junior', 'Adult', 'Senior', 'getreidefrei'] },
  diy: { qty: ['1', '2', '5', '10', '1 Packung', '1 Stück', '1 Rolle', '1 l'], opts: ['klein', 'groß', 'weiß', 'schwarz', 'innen', 'außen', 'Holz', 'Metall', '4 mm', '6 mm', '8 mm', '50 mm'] },
  garden: { qty: ['1', '2', '3', '1 Sack', '20 l', '40 l', '1 Packung', '1 kg'], opts: ['Sonne', 'Schatten', 'Bio', 'torffrei', 'mehrjährig', 'Flüssigdünger', 'Langzeitdünger', 'groß', 'klein'] },
  office: { qty: ['1', '2', '5', '10', '1 Packung', '1 Block', '500 Blatt', '1 Set'], opts: ['A4', 'A5', 'liniert', 'kariert', 'blanko', 'schwarz', 'blau', 'rot', 'bunt', 'weiß'] },
  electronics: { qty: ['1', '2', '4', '1 Packung', '1 Stück'], opts: ['USB-C', 'Micro-USB', 'Lightning', '1 m', '2 m', 'schwarz', 'weiß', 'kabellos', 'AA', 'AAA', 'LED'] },
  clothing: { qty: ['1', '2', '3', '1 Paar', '3 Paar', '5 Paar'], opts: ['Größe S', 'Größe M', 'Größe L', 'Größe XL', 'schwarz', 'weiß', 'blau', 'grau', 'Damen', 'Herren', 'Kinder', 'Baumwolle'] },
  party: { qty: ['1', '10', '20', '50', '1 Packung', '1 Set', '1 Rolle'], opts: ['Geburtstag', 'Hochzeit', 'Weihnachten', 'Ostern', 'Kinder', 'bunt', 'weiß', 'gold', 'rot', 'blau'] },
  car_bike: { qty: ['1', '2', '4', '1 l', '5 l', '1 Flasche', '1 Packung'], opts: ['Sommer', 'Winter', 'Ganzjahr', 'vorne', 'hinten', '26 Zoll', '28 Zoll', '5W-30', 'rot', 'schwarz'] },
  sport_travel: { qty: ['1', '2', '3', '1 Set', '1 Packung'], opts: ['Größe S', 'Größe M', 'Größe L', 'Kinder', 'Erwachsene', 'schwarz', 'blau', 'rot', 'wasserdicht', 'leicht'] },
  services: { qty: ['1', '2', 'heute', 'morgen', 'diese Woche'], opts: ['heute', 'morgen', 'bis Freitag', 'dringend', 'telefonisch', 'online', 'Termin', 'abholen'] },
};
const FALLBACK: SpecSuggestions = { qty: PCS.concat(['1 Packung', '500 g', '1 kg']), opts: BASE };

/** Doppelte weglassen, auch bei anderer Großschreibung („bio“ und „Bio“); die erste Schreibweise bleibt. */
function uniq(a: string[]): string[] {
  const seen = new Set<string>();
  return a.filter((x) => { const k = x.toLowerCase(); return !seen.has(k) && !!seen.add(k); });
}

/** Vorschläge für einen Artikel (Name + Bereich). Ergebnis ist nie leer. */
export function suggestSpecs(name: string, category?: string | null): SpecSuggestions {
  const n = (name ?? '').trim().toLowerCase();
  const cat = (category && CATEGORY[category]) || FALLBACK;
  let qty: string[] = [];
  let opts: string[] = [];
  for (const [cats, re, s] of RULES) {
    if ((!category || category === 'other' || cats.split(',').includes(category)) && re.test(n)) {
      qty = qty.concat(s.qty ?? []);
      opts = opts.concat(s.opts ?? []);
      break;
    }
  }
  const hit = qty.length > 0;
  return {
    qty: uniq(hit && qty.length >= 6 ? qty : qty.concat(cat.qty)).slice(0, 12),
    opts: uniq((hit && opts.length >= 8 ? opts : opts.concat(cat.opts)).concat(['Bio', 'günstigste', 'Marke egal'])).slice(0, 24),
  };
}

const QTY_RE = /^\s*(\d+(?:[.,]\d+)?\s*(?:x|×)?\s*(?:kg|g|gr|ml|l|stück|stk|packung(?:en)?|pck|flasche(?:n)?|dose(?:n)?|rolle(?:n)?|becher|bund|kasten|kästen|tube(?:n)?|glas|gläser|paar|netz|beutel|sack|schale|tafel(?:n)?|block|set|blatt|scheiben|kopf|laib|knolle|kanister|tüte|karton)?\b\.?)/i;

function parts(spec: string): { qty: string; rest: string[] } {
  const s = (spec ?? '').trim();
  const m = QTY_RE.exec(s);
  if (!m) return { qty: '', rest: s ? s.split(/\s*·\s*|,\s*/).filter(Boolean) : [] };
  const rest = s.slice(m[0].length).replace(/^\s*[·,]\s*/, '').trim();
  return { qty: m[1].trim(), rest: rest ? rest.split(/\s*·\s*|,\s*/).filter(Boolean) : [] };
}
/** Menge vorne (z. B. „2 kg“) und Angaben dahinter (z. B. „bio“, „Marke egal“), für Zeilen mit eigener Mengenspalte. */
export const splitSpec = parts;
const join = (qty: string, rest: string[]) => [qty, ...rest].filter(Boolean).join(' · ').slice(0, 200);

/** Menge-Chip antippen: setzt die Menge vorne, behält die Sorte. Nochmal antippen nimmt sie wieder weg. */
export function applyQty(spec: string, q: string): string {
  const p = parts(spec);
  return join(p.qty.toLowerCase() === q.toLowerCase() ? '' : q, p.rest);
}
/** Sorten-Chip antippen: fügt die Angabe hinzu oder nimmt sie wieder weg. */
export function toggleOpt(spec: string, o: string): string {
  const p = parts(spec);
  const has = p.rest.some((r) => r.toLowerCase() === o.toLowerCase());
  return join(p.qty, has ? p.rest.filter((r) => r.toLowerCase() !== o.toLowerCase()) : [...p.rest, o]);
}
export function hasQty(spec: string, q: string): boolean { return parts(spec).qty.toLowerCase() === q.toLowerCase(); }
export function hasOpt(spec: string, o: string): boolean { return parts(spec).rest.some((r) => r.toLowerCase() === o.toLowerCase()); }
