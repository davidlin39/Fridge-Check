/**
 * Remote food imagery keyed by normalized item/meal name. Images load over
 * the network and always fall back to the category icon — the UI never
 * depends on these resolving.
 */

import { normalizeName } from '@/domain/inventory';

const u = (id: string, w = 400) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=60`;

const FOOD_IMAGES: Record<string, string> = {
  'whole milk': u('photo-1550583724-b2692b85b150'),
  eggs: u('photo-1506976785307-8732e854ad03'),
  'greek yogurt': u('photo-1488477181946-6428a0291777'),
  butter: u('photo-1589985270826-4b7bb135bc9d'),
  'cheddar cheese': u('photo-1486297678162-eb2a19b0a32d'),
  spinach: u('photo-1576045057995-568f588f82fb'),
  tomatoes: u('photo-1546094096-0df4bcaaa337'),
  avocados: u('photo-1523049673857-eb18f1d7b578'),
  'bell peppers': u('photo-1563565375-f3fdfdbefa83'),
  broccoli: u('photo-1459411621453-7b03977f4bfc'),
  'chicken breast': u('photo-1604503468506-a8da13d82791'),
  'salmon fillet': u('photo-1592924357228-91a4daadcfea'),
  'frozen peas': u('photo-1587735243615-c03f25aaff15'),
  'sourdough bread': u('photo-1509440159596-0249088772ff'),
  'jasmine rice': u('photo-1586201375761-83865001e31c'),
  'penne pasta': u('photo-1551462147-ff29053bfc14'),
  'orange juice': u('photo-1600271886742-f049cd451bba'),
  'soy sauce': u('photo-1616009175293-b2be97c538ae'),
  hummus: u('photo-1577805947697-89e18249d767'),
  'olive oil': u('photo-1474979266404-7eaacbcd87c5'),
};

const MEAL_IMAGES: Record<string, string> = {
  'meal-stir-fry': u('photo-1512058564366-18510be2db19'),
  'meal-pasta': u('photo-1621996346565-e3dbc646d9a9'),
  'meal-tacos': u('photo-1551504734-5ee1c4a1479b'),
  'meal-omelette': u('photo-1510693206972-df098062cb71'),
  'meal-curry': u('photo-1585937421612-70a008356fbe'),
  'meal-salad': u('photo-1546793665-c74683f339c1'),
};

export function foodImage(name: string): string | undefined {
  return FOOD_IMAGES[normalizeName(name)];
}

export function mealImage(mealId: string): string | undefined {
  return MEAL_IMAGES[mealId];
}
