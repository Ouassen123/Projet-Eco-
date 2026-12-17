import { prisma } from "@/lib/prisma";
import { BusinessError, ErrorCodes } from "@/lib/errors";
import { listerJoursCalendaires } from "@/lib/joursFeries";

function jourCalendaire(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** true si `jour` (jour calendaire UTC) est dans [debut, fin], bornes incluses. */
function jourDansPeriode(jour: Date, debut: Date, fin: Date): boolean {
  const j = jourCalendaire(jour);
  return j >= jourCalendaire(debut) && j <= jourCalendaire(fin);
}

export interface DeplacementDoyenMatch {
  date: Date;
  libelle: string;
}

/**
 * Verifie si une periode de mission (bornes incluses, jour par jour) touche
 * une periode de deplacement du doyen active. Regle : le moindre jour de
 * recouvrement bloque la creation/validation de l'OM, comme pour les jours
 * feries (le doyen ne peut pas signer pendant son absence).
 */
export async function verifierAucunDeplacementDoyen(
  dateHeureDepart: Date,
  dateHeureRetour: Date
): Promise<void> {
  const deplacements = await prisma.deplacementDoyen.findMany({
    where: { actif: true },
  });
  const joursMission = listerJoursCalendaires(dateHeureDepart, dateHeureRetour);

  // Deduplique par jour calendaire : plusieurs periodes actives qui se
  // recouvrent ne doivent compter qu'une fois par jour (les libelles des
  // deplacements couvrant un meme jour sont joints).
  const parJour = new Map<string, DeplacementDoyenMatch>();

  for (const jourMission of joursMission) {
    const cle = jourMission.toISOString().slice(0, 10);
    for (const deplacement of deplacements) {
      if (
        jourDansPeriode(
          jourMission,
          deplacement.dateDebut,
          deplacement.dateFin
        )
      ) {
        const existant = parJour.get(cle);
        if (existant) {
          if (!existant.libelle.includes(deplacement.libelle)) {
            existant.libelle += `, ${deplacement.libelle}`;
          }
        } else {
          parJour.set(cle, { date: jourMission, libelle: deplacement.libelle });
        }
      }
    }
  }

  const rencontres = [...parJour.values()];

  if (rencontres.length > 0) {
    throw new BusinessError(
      ErrorCodes.JOUR_DOYEN_ABSENT,
      `La periode de mission chevauche ${rencontres.length} jour(s) d'absence du doyen: ` +
        rencontres
          .map(
            (r) => `${r.date.toISOString().slice(0, 10)} (${r.libelle})`
          )
          .join(", "),
      rencontres
    );
  }
}

/**
 * Variante NON bloquante de verifierAucunDeplacementDoyen, utilisee uniquement
 * pour un precheck en LECTURE SEULE cote frontend (retour immediat, sans
 * lever d'erreur). L'autorite finale reste verifierAucunDeplacementDoyen,
 * appelee dans la transaction de creation/validation.
 */
export async function listerDeplacementsDoyenDansPeriode(
  dateHeureDepart: Date,
  dateHeureRetour: Date
): Promise<DeplacementDoyenMatch[]> {
  try {
    await verifierAucunDeplacementDoyen(dateHeureDepart, dateHeureRetour);
    return [];
  } catch (e) {
    if (e instanceof BusinessError && e.code === ErrorCodes.JOUR_DOYEN_ABSENT) {
      return (e.details as DeplacementDoyenMatch[]) ?? [];
    }
    throw e;
  }
}
