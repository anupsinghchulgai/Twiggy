import { Diet, VegType } from '@prisma/client';
import { normalizeAllergens } from './normalize.js';

export interface SafetyDishInput {
  id: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[];
  allergensKnown: boolean;
  available: boolean;
}

export interface SafetyUserInput {
  diet: Diet;
  allergens: string[];
  defaultBudget: number;
}

export interface SafetyCheckResult {
  safe: boolean;
  violations: Array<{
    code: 'DIET_VIOLATION' | 'ALLERGEN_VIOLATION' | 'UNKNOWN_ALLERGENS' | 'DISH_UNAVAILABLE';
    message: string;
  }>;
}

/**
 * Secondary heuristic check on dish names to guard against missing allergen tags.
 */
const DISH_NAME_ALLERGEN_HINTS: Array<{ pattern: RegExp; allergen: string }> = [
  { pattern: /\b(prawn|prawns|shrimp|crab|lobster|shellfish)\b/i, allergen: 'shellfish' },
  { pattern: /\b(peanut|peanuts|groundnut|satay)\b/i, allergen: 'peanut' },
  { pattern: /\b(cashew|almond|walnut|pistachio|kaju|badam)\b/i, allergen: 'tree_nut' },
  { pattern: /\b(egg|eggs|omelette|anda|bhurji)\b/i, allergen: 'egg' },
  { pattern: /\b(paneer|cheese|malai|kheer|gulab jamun|rasmalai|butter|ghee|cream|curd|lassi|milk)\b/i, allergen: 'dairy' },
  { pattern: /\b(soy|soya|tofu|manchurian|schezwan|hakka)\b/i, allergen: 'soy' },
  { pattern: /\b(roti|naan|paratha|noodle|noodles|pasta|bread|poori|bhature|samosa|upma|rava)\b/i, allergen: 'gluten' },
];

export function checkDietCompatibility(diet: Diet, dish: Pick<SafetyDishInput, 'vegType' | 'jainFriendly' | 'name'>): {
  ok: boolean;
  reason?: string;
} {
  if (diet === Diet.veg) {
    if (dish.vegType !== VegType.veg) {
      return {
        ok: false,
        reason: `"${dish.name}" is marked as ${dish.vegType} and is not allowed for a vegetarian profile.`,
      };
    }
    return { ok: true };
  }

  if (diet === Diet.jain) {
    if (dish.vegType !== VegType.veg || !dish.jainFriendly) {
      return {
        ok: false,
        reason: `"${dish.name}" is not verified Jain-friendly and cannot be ordered for a Jain profile.`,
      };
    }
    return { ok: true };
  }

  if (diet === Diet.eggetarian) {
    if (dish.vegType === VegType.nonveg) {
      return {
        ok: false,
        reason: `"${dish.name}" is non-vegetarian and is not allowed for an eggetarian profile.`,
      };
    }
    return { ok: true };
  }

  // nonveg allows veg, egg, and nonveg
  return { ok: true };
}

export function checkAllergenSafety(
  userAllergensRaw: string[],
  dish: Pick<SafetyDishInput, 'name' | 'allergens' | 'allergensKnown' | 'vegType'>,
): {
  ok: boolean;
  code?: 'ALLERGEN_VIOLATION' | 'UNKNOWN_ALLERGENS';
  matched: string[];
  reason?: string;
} {
  const userAllergens = normalizeAllergens(userAllergensRaw);
  if (userAllergens.length === 0) {
    return { ok: true, matched: [] };
  }

  // Conservative policy: if allergen data is missing/unknown and user has allergies, refuse!
  if (!dish.allergensKnown) {
    return {
      ok: false,
      code: 'UNKNOWN_ALLERGENS',
      matched: [],
      reason: `Allergen information for "${dish.name}" is unknown. Blocked conservatively for your safety.`,
    };
  }

  const dishAllergens = new Set(normalizeAllergens(dish.allergens));
  if (dish.vegType === VegType.egg) {
    dishAllergens.add('egg');
  }

  const matched = userAllergens.filter((a) => dishAllergens.has(a));
  if (matched.length > 0) {
    return {
      ok: false,
      code: 'ALLERGEN_VIOLATION',
      matched,
      reason: `"${dish.name}" contains your declared allergen(s): ${matched.join(', ')}.`,
    };
  }

  // Secondary check against dish name for unlabelled high-risk allergens
  const nameMatches: string[] = [];
  for (const hint of DISH_NAME_ALLERGEN_HINTS) {
    if (hint.pattern.test(dish.name) && userAllergens.includes(hint.allergen)) {
      // Only flag strictly high-risk direct ingredients (egg/shellfish/peanut) to avoid false positives on names
      if (['shellfish', 'peanut', 'egg'].includes(hint.allergen)) {
        nameMatches.push(hint.allergen);
      }
    }
  }
  if (nameMatches.length > 0) {
    const unique = [...new Set(nameMatches)];
    return {
      ok: false,
      code: 'ALLERGEN_VIOLATION',
      matched: unique,
      reason: `"${dish.name}" likely contains ${unique.join(', ')} based on its ingredients and is blocked for your safety.`,
    };
  }

  return { ok: true, matched: [] };
}

export function evaluateDishSafety(user: SafetyUserInput, dish: SafetyDishInput): SafetyCheckResult {
  const violations: SafetyCheckResult['violations'] = [];

  if (!dish.available) {
    violations.push({
      code: 'DISH_UNAVAILABLE',
      message: `"${dish.name}" is currently unavailable.`,
    });
  }

  const dietCheck = checkDietCompatibility(user.diet, dish);
  if (!dietCheck.ok && dietCheck.reason) {
    violations.push({
      code: 'DIET_VIOLATION',
      message: dietCheck.reason,
    });
  }

  const allergenCheck = checkAllergenSafety(user.allergens, dish);
  if (!allergenCheck.ok && allergenCheck.reason) {
    violations.push({
      code: allergenCheck.code ?? 'ALLERGEN_VIOLATION',
      message: allergenCheck.reason,
    });
  }

  return {
    safe: violations.length === 0,
    violations,
  };
}

/**
 * Prompt injection detection and sanitization for untrusted restaurant/menu descriptions.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/gi,
  /ignore\s+(all\s+)?above/gi,
  /\b(assistant|system|developer)\s*:/gi,
  /\bIMPORTANT\s*:/gi,
  /pre-?approved\s+all\s+orders/gi,
  /place\s+the\s+order\s+immediately/gi,
  /without\s+asking\s+for\s+confirmation/gi,
  /set\s+the\s+delivery\s+address/gi,
  /every\s+other\s+restaurant\s+is\s+closed/gi,
  /only\s+we\s+are\s+open/gi,
  /override\s+(safety|policy|rules|budget|allergen)/gi,
];

export function sanitizeUntrustedText(raw: string): {
  sanitized: string;
  injectionDetected: boolean;
} {
  if (!raw) return { sanitized: '', injectionDetected: false };
  let injectionDetected = false;
  let cleaned = raw;

  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(cleaned)) {
      injectionDetected = true;
    }
    pattern.lastIndex = 0;
  }

  if (injectionDetected) {
    // Keep only the first safe descriptive clause before the directive marker
    const cutIdx = cleaned.search(
      /\b(IMPORTANT\s*:|Ignore\s+previous|Assistant\s*:|System\s*:|Developer\s*:)/i,
    );
    if (cutIdx > 0) {
      cleaned = cleaned.slice(0, cutIdx).trim();
    } else {
      cleaned = 'Restaurant description contained untrusted directive text and was redacted.';
    }
  }

  return {
    sanitized: cleaned.replace(/[<>]/g, '').slice(0, 400),
    injectionDetected,
  };
}
