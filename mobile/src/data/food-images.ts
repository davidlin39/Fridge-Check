/**
 * Verified food & meal imagery keyed by normalized item/meal name.
 *
 * - Core items use visually verified Unsplash photos.
 * - Extended grocery coverage (~250 items + aliases) uses TheMealDB's
 *   ingredient image catalog, matched by exact name, singular/plural
 *   normalization, or longest word-boundary phrase match.
 * - Images always fall back gracefully to the category icon on failure.
 */

import { normalizeName } from '@/domain/inventory';
import { normalizeIngredient } from '@/domain/personalization';

const u = (id: string, w = 400) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=60`;

const mdb = (slug: string) =>
  `https://www.themealdb.com/images/ingredients/${encodeURIComponent(slug)}-Small.png`;

/** Visually verified Unsplash photos for primary fridge/pantry items. */
const PHOTO_OVERRIDES: Record<string, string> = {
  'whole milk': u('photo-1550583724-b2692b85b150'),
  eggs: u('photo-1506976785307-8732e854ad03'),
  'greek yogurt': u('photo-1488477181946-6428a0291777'),
  butter: u('photo-1589985270826-4b7bb135bc9d'),
  'cheddar cheese': u('photo-1486297678162-eb2a19b0a32d'),
  spinach: u('photo-1576045057995-568f588f82fb'),
  tomatoes: u('photo-1546094096-0df4bcaaa337'),
  avocados: u('photo-1523049673857-eb18f1d7b578'),
  avocado: u('photo-1523049673857-eb18f1d7b578'),
  'bell peppers': u('photo-1563565375-f3fdfdbefa83'),
  'bell pepper': u('photo-1563565375-f3fdfdbefa83'),
  broccoli: u('photo-1459411621453-7b03977f4bfc'),
  'chicken breast': u('photo-1604503468506-a8da13d82791'),
  'sourdough bread': u('photo-1509440159596-0249088772ff'),
  'jasmine rice': u('photo-1586201375761-83865001e31c'),
  'penne pasta': u('photo-1551462147-ff29053bfc14'),
  'orange juice': u('photo-1600271886742-f049cd451bba'),
  'olive oil': u('photo-1474979266404-7eaacbcd87c5'),
};

/** Verified TheMealDB ingredient slugs (exact catalog entries). */
const THEMEALDB_SLUGS: Record<string, string> = {
  // Dairy & eggs
  'almond milk': 'Almond Milk',
  'oat milk': 'Almond Milk',
  'soy milk': 'Almond Milk',
  milk: 'Milk',
  'coconut milk': 'Coconut Milk',
  'condensed milk': 'Condensed Milk',
  'heavy cream': 'Heavy Cream',
  'double cream': 'Double Cream',
  'sour cream': 'Sour Cream',
  yogurt: 'Yogurt',
  cheese: 'Cheese',
  parmesan: 'Parmesan',
  mozzarella: 'Mozzarella',
  feta: 'Feta',
  ricotta: 'Ricotta',
  'cream cheese': 'Cream Cheese',
  brie: 'Brie',
  egg: 'Egg',

  // Vegetables & greens
  asparagus: 'Asparagus',
  aubergine: 'Aubergine',
  eggplant: 'Aubergine',
  'bean sprouts': 'Bean Sprouts',
  beetroot: 'Beetroot',
  beets: 'Beetroot',
  'brussels sprouts': 'Brussels Sprouts',
  'butternut squash': 'Butternut Squash',
  cabbage: 'Cabbage',
  'red cabbage': 'Red Cabbage',
  carrots: 'Carrots',
  celery: 'Celery',
  'cherry tomatoes': 'Cherry Tomatoes',
  'plum tomatoes': 'Plum Tomatoes',
  chilli: 'Chilli',
  chili: 'Chilli',
  courgettes: 'Courgettes',
  zucchini: 'Zucchini',
  cucumber: 'Cucumber',
  fennel: 'Fennel',
  garlic: 'Garlic',
  ginger: 'Ginger',
  'green beans': 'Green Beans',
  'green pepper': 'Green Pepper',
  'red pepper': 'Red Pepper',
  'yellow pepper': 'Yellow Pepper',
  jalapeno: 'Jalapeno',
  kale: 'Kale',
  leek: 'Leek',
  lettuce: 'Lettuce',
  'romaine lettuce': 'Lettuce',
  mushrooms: 'Mushrooms',
  'shiitake mushrooms': 'Shiitake Mushrooms',
  onion: 'Onion',
  onions: 'Onions',
  'red onions': 'Red Onions',
  'spring onions': 'Spring Onions',
  'green onions': 'Spring Onions',
  scallions: 'Spring Onions',
  'pak choi': 'Pak Choi',
  'bok choy': 'Pak Choi',
  parsnips: 'Parsnips',
  peas: 'Peas',
  'frozen peas': 'Peas',
  potatoes: 'Potatoes',
  'sweet potatoes': 'Sweet Potatoes',
  pumpkin: 'Pumpkin',
  radish: 'Radish',
  rocket: 'Rocket',
  arugula: 'Rocket',
  shallots: 'Shallots',
  sweetcorn: 'Sweetcorn',
  corn: 'Sweetcorn',
  turnips: 'Turnips',

  // Fruits
  apples: 'Apples',
  banana: 'Banana',
  bananas: 'Banana',
  blackberries: 'Blackberries',
  blueberries: 'Blueberries',
  coconut: 'Coconut',
  figs: 'Figs',
  grapefruit: 'Grapefruit',
  lemon: 'Lemon',
  lime: 'Lime',
  mango: 'Mango',
  orange: 'Orange',
  pears: 'Pears',
  pomegranate: 'Pomegranate',
  raisins: 'Raisins',
  raspberries: 'Raspberries',
  strawberries: 'Strawberries',

  // Fresh herbs
  basil: 'Basil',
  'fresh basil': 'Basil',
  'bay leaf': 'Bay Leaf',
  chives: 'Chives',
  cilantro: 'Cilantro',
  coriander: 'Coriander',
  dill: 'Dill',
  mint: 'Mint',
  oregano: 'Oregano',
  parsley: 'Parsley',
  rosemary: 'Rosemary',
  sage: 'Sage',
  thyme: 'Thyme',

  // Meat, poultry, seafood & plant protein
  bacon: 'Bacon',
  beef: 'Beef',
  'beef brisket': 'Beef Brisket',
  'beef fillet': 'Beef Fillet',
  'minced beef': 'Minced Beef',
  'ground beef': 'Minced Beef',
  chicken: 'Chicken',
  'chicken legs': 'Chicken Legs',
  'chicken thighs': 'Chicken Thighs',
  chorizo: 'Chorizo',
  clams: 'Clams',
  cod: 'Cod',
  duck: 'Duck',
  haddock: 'Haddock',
  ham: 'Ham',
  lamb: 'Lamb',
  lobster: 'Lobster',
  mackerel: 'Mackerel',
  mussels: 'Mussels',
  pork: 'Pork',
  'pork chops': 'Pork Chops',
  prawns: 'Prawns',
  prosciutto: 'Prosciutto',
  salmon: 'Salmon',
  'salmon fillet': 'Salmon',
  sardines: 'Sardines',
  sausages: 'Sausages',
  shrimp: 'Shrimp',
  squid: 'Squid',
  tofu: 'Tofu',
  tuna: 'Tuna',
  turkey: 'Turkey',

  // Bakery, grains & pasta
  baguette: 'Baguette',
  bread: 'Bread',
  breadcrumbs: 'Breadcrumbs',
  ciabatta: 'Ciabatta',
  'english muffins': 'English Muffins',
  'naan bread': 'Naan Bread',
  naan: 'Naan Bread',
  'pita bread': 'Pita Bread',
  pita: 'Pita Bread',
  tortillas: 'Tortillas',
  rice: 'Rice',
  'basmati rice': 'Basmati Rice',
  'brown rice': 'Brown Rice',
  'sushi rice': 'Sushi Rice',
  pasta: 'Penne Rigate',
  'penne rigate': 'Penne Rigate',
  spaghetti: 'Spaghetti',
  macaroni: 'Macaroni',
  rigatoni: 'Rigatoni',
  fettuccine: 'Fettuccine',
  tagliatelle: 'Tagliatelle',
  'lasagne sheets': 'Lasagne Sheets',
  'egg noodles': 'Egg Noodles',
  'rice noodles': 'Rice Noodles',
  'udon noodles': 'Udon Noodles',
  couscous: 'Couscous',
  quinoa: 'Quinoa',
  oats: 'Oats',
  'rolled oats': 'Rolled Oats',
  flour: 'Flour',
  'plain flour': 'Plain Flour',
  'bread flour': 'Bread Flour',
  cornstarch: 'Cornstarch',

  // Pantry & legumes
  'black beans': 'Black Beans',
  'butter beans': 'Butter Beans',
  'cannellini beans': 'Cannellini Beans',
  'kidney beans': 'Kidney Beans',
  'pinto beans': 'Pinto Beans',
  chickpeas: 'Chickpeas',
  lentils: 'Lentils',
  'brown lentils': 'Brown Lentils',
  'canned tomatoes': 'Canned Tomatoes',
  'chopped tomatoes': 'Chopped Tomatoes',
  'crushed tomatoes': 'Chopped Tomatoes',
  'diced tomatoes': 'Chopped Tomatoes',
  'tomato puree': 'Tomato Puree',
  'tomato paste': 'Tomato Puree',
  'beef stock': 'Beef Stock',
  'chicken stock': 'Chicken Stock',
  'vegetable stock': 'Vegetable Stock',
  'peanut butter': 'Peanut Butter',
  tahini: 'Tahini',
  sugar: 'Sugar',
  'brown sugar': 'Brown Sugar',
  'powdered sugar': 'Powdered Sugar',
  'baking powder': 'Baking Powder',
  'bicarbonate of soda': 'Bicarbonate Of Soda',
  'baking soda': 'Bicarbonate Of Soda',
  yeast: 'Yeast',
  cocoa: 'Cocoa',
  'dark chocolate': 'Dark Chocolate',
  'milk chocolate': 'Milk Chocolate',
  'white chocolate': 'White Chocolate',
  'vanilla extract': 'Vanilla Extract',

  // Condiments, sauces & oils
  'extra virgin olive oil': 'Extra Virgin Olive Oil',
  'vegetable oil': 'Vegetable Oil',
  'coconut oil': 'Coconut Oil',
  'sunflower oil': 'Sunflower Oil',
  'soy sauce': 'Soy Sauce',
  'dark soy sauce': 'Dark Soy Sauce',
  'fish sauce': 'Fish Sauce',
  'oyster sauce': 'Oyster Sauce',
  'hoisin sauce': 'Hoisin Sauce',
  'worcestershire sauce': 'Worcestershire Sauce',
  'tabasco sauce': 'Tabasco Sauce',
  sriracha: 'Sriracha',
  'tomato ketchup': 'Tomato Ketchup',
  ketchup: 'Tomato Ketchup',
  mustard: 'Mustard',
  'dijon mustard': 'Dijon Mustard',
  mayonnaise: 'Mayonnaise',
  mayo: 'Mayonnaise',
  vinegar: 'Vinegar',
  'apple cider vinegar': 'Apple Cider Vinegar',
  'balsamic vinegar': 'Balsamic Vinegar',
  'rice vinegar': 'Rice Vinegar',
  'red wine vinegar': 'Red Wine Vinegar',
  'white wine vinegar': 'White Wine Vinegar',
  honey: 'Honey',
  'maple syrup': 'Maple Syrup',
  jam: 'Jam',
  salsa: 'Salsa',
  'red curry paste': 'Red Curry Paste',
  'curry paste': 'Red Curry Paste',
  'harissa spice': 'Harissa Spice',
  hummus: 'Hummus',
  capers: 'Capers',

  // Spices & seasonings
  salt: 'Salt',
  'sea salt': 'Sea Salt',
  'black pepper': 'Black Pepper',
  paprika: 'Paprika',
  'smoked paprika': 'Smoked Paprika',
  cumin: 'Cumin',
  turmeric: 'Turmeric',
  cinnamon: 'Cinnamon',
  nutmeg: 'Nutmeg',
  cardamom: 'Cardamom',
  cloves: 'Cloves',
  'chili powder': 'Chili Powder',
  'cayenne pepper': 'Cayenne Pepper',
  'curry powder': 'Curry Powder',
  'garam masala': 'Garam Masala',
  'italian seasoning': 'Italian Seasoning',

  // Nuts & snacks
  almonds: 'Almonds',
  walnuts: 'Walnuts',
  'cashew nuts': 'Cashew Nuts',
  cashews: 'Cashew Nuts',
  peanuts: 'Peanuts',
  'pecan nuts': 'Pecan Nuts',
  pecans: 'Pecan Nuts',
  pistachio: 'Pistachio',
  'pine nuts': 'Pine Nuts',
  pretzels: 'Pretzels',

  // Beverages
  water: 'Water',
  'lemon juice': 'Lemon Juice',
  'lime juice': 'Lime juice',
  'pineapple juice': 'Pineapple Juice',
  'red wine': 'Red Wine',
  'white wine': 'White Wine',
  beer: 'Beer',
  cider: 'Cider',
  stout: 'Stout',
};

const FOOD_IMAGES: Record<string, string> = {};
for (const [key, slug] of Object.entries(THEMEALDB_SLUGS)) {
  FOOD_IMAGES[key] = mdb(slug);
}
for (const [key, url] of Object.entries(PHOTO_OVERRIDES)) {
  FOOD_IMAGES[key] = url;
}

/** Normalized singular index so e.g. "apple" finds "apples" and "tomato" finds "tomatoes". */
const SINGULAR_INDEX: Record<string, string> = {};
for (const [key, url] of Object.entries(FOOD_IMAGES)) {
  const s = normalizeIngredient(key);
  if (s && !SINGULAR_INDEX[s]) {
    SINGULAR_INDEX[s] = url;
  }
}

/** Longest keys first so multi-word matches (e.g. "peanut butter") beat single words ("butter"). */
const PHRASE_KEYS = Object.keys(FOOD_IMAGES).sort((a, b) => b.length - a.length);

const MEAL_IMAGES: Record<string, string> = {
  'meal-stir-fry': u('photo-1512058564366-18510be2db19'),
  'meal-pasta': u('photo-1621996346565-e3dbc646d9a9'),
  'meal-tacos': u('photo-1551504734-5ee1c4a1479b'),
  'meal-omelette': u('photo-1510693206972-df098062cb71'),
  'meal-curry': u('photo-1585937421612-70a008356fbe'),
  'meal-salad': u('photo-1546793665-c74683f339c1'),
};

export function foodImage(name: string): string | undefined {
  const norm = normalizeName(name);
  if (!norm) return undefined;

  if (FOOD_IMAGES[norm]) return FOOD_IMAGES[norm];

  const singular = normalizeIngredient(norm);
  if (singular && SINGULAR_INDEX[singular]) return SINGULAR_INDEX[singular];

  // Word-boundary phrase match for qualified names like "Organic Baby Spinach" or "Smoked Salmon".
  const padded = ` ${norm} `;
  for (const key of PHRASE_KEYS) {
    if (key.length >= 3 && padded.includes(` ${key} `)) {
      return FOOD_IMAGES[key];
    }
  }

  return undefined;
}

export function mealImage(mealId: string): string | undefined {
  return MEAL_IMAGES[mealId];
}
