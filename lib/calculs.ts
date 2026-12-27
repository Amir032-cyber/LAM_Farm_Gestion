// Calculs métier — jamais de flottants pour les montants (bigint côté base).
// Les fonctions pures sont testées dans tests/unit.

export function effectifPresent(
    initial: number,
    morts: number,
    sortis = 0
): number {
    return Math.max(0, initial - morts - sortis);
}

export function mortaliteCumulee(initial: number, morts: number): number | null {
    if (initial <= 0) return null;
    return (morts / initial) * 100;
}

/** Taux de ponte : oeufs ÷ somme des effectifs présents par jour × 100 */
export function tauxDePonte(oeufs: number, effectifsParJour: number[]): number | null {
    const poulesJours = effectifsParJour.reduce((a, b) => a + b, 0);
    return poulesJours > 0 ? (oeufs / poulesJours) * 100 : null;
}

export function plateaux(collectes: number, casses: number, taille = 30) {
    const intacts = Math.max(0, collectes - casses);
    return {
        pleins: Math.floor(intacts / taille),
        isoles: intacts % taille,
        intacts,
    };
}

export function autonomieJours(
    stockKg: number,
    consommationMoyenneKg: number
): number | null {
    return consommationMoyenneKg > 0 ? stockKg / consommationMoyenneKg : null;
}

export function joursDepuis(date: string, aujourdHui = new Date()): number {
    const d = new Date(date + "T00:00:00");
    const a = new Date(
        aujourdHui.getFullYear(),
        aujourdHui.getMonth(),
        aujourdHui.getDate()
    );
    return Math.floor((a.getTime() - d.getTime()) / 86400000);
}

export function ageEnSemaines(
    arrivalDate: string,
    ageDaysAtArrival: number,
    aujourdHui = new Date()
): number {
    const ageJours = ageDaysAtArrival + joursDepuis(arrivalDate, aujourdHui);
    return Math.floor(ageJours / 7);
}

const fmt = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });

/** Montant entier FCFA : 1600000 → « 1 600 000 » (le symbole F est ajouté par l'UI) */
export function formatMontant(n: number | null | undefined): string {
    if (n === null || n === undefined) return "—";
    return fmt.format(Math.round(n));
}

export function formatKg(n: number | null | undefined): string {
    if (n === null || n === undefined) return "—";
    return `${fmt.format(n)} kg`;
}

export function formatDate(iso: string | null | undefined): string {
    if (!iso) return "—";
    const d = new Date(iso.length === 10 ? iso + "T00:00:00" : iso);
    return d.toLocaleDateString("fr-FR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
    });
}

export function aujourdHuiISO(): string {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const j = String(d.getDate()).padStart(2, "0");
    return `${d.getFullYear()}-${m}-${j}`;
}

/** Neutralise les formules Excel ( Injection ) : préfixe ' si la cellule
 *  commence par =, +, -, @ (CSV/Excel). */
export function antiFormule(s: string): string {
    return /^[=+\-@]/.test(s) ? `'${s}` : s;
}
