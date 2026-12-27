export type CanonicalDiet = 'veg' | 'nonveg' | 'jain' | 'eggetarian';

const CITY_ALIASES: Record<string, string> = {
  bengaluru: 'Bengaluru',
  bangalore: 'Bengaluru',
  blr: 'Bengaluru',
  mumbai: 'Mumbai',
  bombay: 'Mumbai',
  bom: 'Mumbai',
  delhi: 'Delhi',
  'new delhi': 'Delhi',
  ncr: 'Delhi',
  hyderabad: 'Hyderabad',
  hyd: 'Hyderabad',
  chennai: 'Chennai',
  madras: 'Chennai',
  pune: 'Pune',
};

export const SUPPORTED_CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const;

export function normalizeCity(input: string): string {
  const key = input.trim().toLowerCase().replace(/\s+/g, ' ');
  if (CITY_ALIASES[key]) return CITY_ALIASES[key];
  return input
    .trim()
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w))
    .join(' ');
}

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  tree_nut: 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  tree_nuts: 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  walnut: 'tree_nut',
  walnuts: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  cream: 'dairy',
  egg: 'egg',
  eggs: 'egg',
  gluten: 'gluten',
  wheat: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soybeans: 'soy',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  fish: 'fish',
  sesame: 'sesame',
};

export const KNOWN_ALLERGENS = [
  'peanut',
  'tree_nut',
  'dairy',
  'egg',
  'gluten',
  'soy',
  'shellfish',
] as const;

export function normalizeAllergen(input: string): string {
  const key = input.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return ALLERGEN_ALIASES[key] ?? key;
}

export function normalizeAllergens(list: string[]): string[] {
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const norm = normalizeAllergen(item);
    if (norm) seen.add(norm);
  }
  return [...seen].sort();
}

export function normalizeDiet(input: string): CanonicalDiet {
  const key = input.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (key === 'jain') return 'jain';
  if (key === 'egg' || key === 'eggetarian' || key === 'ovo' || key === 'ovo_vegetarian') {
    return 'eggetarian';
  }
  if (key === 'nonveg' || key === 'non_veg' || key === 'nonvegetarian' || key === 'non_vegetarian') {
    return 'nonveg';
  }
  return 'veg';
}
