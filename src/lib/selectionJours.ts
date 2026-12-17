/**
 * Logique pure de selection multi-jours du calendrier (creation rapide d'OM).
 * Les jours sont identifies par leur cle UTC "YYYY-MM-DD" (cleJourUtc).
 */

export interface PlageJours {
  debut: string;
  fin: string;
}

/** Clic sur un jour : ajoute la cle si absente, la retire si presente. */
export function basculerSelectionJours(selection: Set<string>, cle: string): Set<string> {
  const suivante = new Set(selection);
  if (suivante.has(cle)) suivante.delete(cle);
  else suivante.add(cle);
  return suivante;
}

/**
 * Plage effective retenue pour l'OM : min -> max des jours coches.
 * Un clic sur un jour B < A apres A produit donc la plage B -> A, et des
 * jours non consecutifs couvrent toute la plage intermediaire.
 */
export function plageDepuisSelection(selection: Set<string>): PlageJours | null {
  if (selection.size === 0) return null;
  const tries = [...selection].sort();
  return { debut: tries[0], fin: tries[tries.length - 1] };
}
