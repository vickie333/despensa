import type { Unit } from './types';

/** Lowercase, trimmed and without accents, so "Feijão " matches "feijao". */
export function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Id of an automatic shopping item. It depends only on the unit and the name, so two devices
 * that both decide "rice is running low" write the same document instead of creating two
 * rows, while "Milk L" and "Milk un" stay separate items.
 * `encodeURIComponent` keeps it free of `/`, which a document id cannot contain.
 */
export const autoItemId = (name: string, unit: Unit) => 'auto-' + encodeURIComponent(`${unit}:${normalizeName(name)}`);
