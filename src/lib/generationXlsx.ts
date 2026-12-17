import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { BusinessError, ErrorCodes } from "@/lib/errors";
import { convertMontantEnLettres } from "@/lib/montantLettres";
import type { OrdreMission, Employe } from "@prisma/client";
import { formaterDateFr } from "@/lib/dateUtils";
import * as path from "path";
import * as fs from "fs";

function chargerModeleXlsx(nomFichier: string): string {
  const templatePath = path.join(process.cwd(), "templates", nomFichier);
  if (!fs.existsSync(templatePath)) {
    throw new BusinessError(
      "MODELE_INTROUVABLE",
      `Modèle de document introuvable: ${nomFichier}`
    );
  }
  return templatePath;
}

function formaterNomComplet(employe: Employe): string {
  return `M.${employe.nomFr} ${employe.prenomFr}`;
}

function formaterFonction(employe: Employe): string {
  const gradeStr = employe.grade ? ` ${employe.grade}` : "";
  return `${employe.cadre}${gradeStr}`;
}

function formaterPuissanceFiscale(pf: number | null | undefined): string {
  if (!pf) return "";
  return `${pf}CV`;
}

function formaterEchelle(echelle: number | null | undefined): string {
  if (!echelle) return "";
  const echelles: Record<number, string> = {
    1: "A", 2: "B", 3: "C", 4: "D", 5: "E",
    6: "F", 7: "G", 8: "H", 9: "I", 10: "J", 11: "K",
  };
  return echelles[echelle] ?? `Ech${echelle}`;
}

function excelDateSerial(date: Date): number {
  // Jour calendaire naif (convention : heure locale stockee en UTC).
  // Floor et non round : un retour a 20h00 doit afficher le meme jour.
  const jour = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate()
  );
  const epoch = Date.UTC(1899, 11, 30);
  return Math.round((jour - epoch) / (1000 * 60 * 60 * 24));
}

export interface DonneesEtatKilometrique {
  employe: Employe;
  ordres: OrdreMission[]; // missions VOITURE_PERSONNELLE, triees par date
}

export async function chargerDonneesOM(
  ordreMissionId: string
): Promise<DonneesEtatKilometrique> {
  const om = await prisma.ordreMission.findUnique({
    where: { id: ordreMissionId },
    include: { employe: true },
  });
  if (!om) {
    throw new BusinessError(
      ErrorCodes.EMPLOYE_INTROUVABLE,
      `Ordre de mission ${ordreMissionId} introuvable.`
    );
  }
  if (om.moyenTransport !== "VOITURE_PERSONNELLE") {
    throw new BusinessError(
      "TRANSPORT_INCOMPATIBLE",
      "L'état kilométrique n'est applicable qu'aux missions en voiture personnelle."
    );
  }
  return { employe: om.employe, ordres: [om] };
}

// Charge toutes les missions en voiture personnelle (VALIDE/PAYE) d'un agent
// pour l'etat kilometrique consolide (format officiel : une ligne par OM).
export async function chargerDonneesEtatKilometriqueEmploye(
  employeId: string,
  opts: { anneeEconomique?: number } = {}
): Promise<DonneesEtatKilometrique> {
  const employe = await prisma.employe.findUnique({
    where: { id: employeId },
  });
  if (!employe) {
    throw new BusinessError(
      ErrorCodes.EMPLOYE_INTROUVABLE,
      `Employe ${employeId} introuvable.`
    );
  }

  const ordres = await prisma.ordreMission.findMany({
    where: {
      employeId,
      moyenTransport: "VOITURE_PERSONNELLE",
      statut: { in: ["VALIDE", "PAYE"] },
      ...(opts.anneeEconomique
        ? { anneeEconomique: opts.anneeEconomique }
        : {}),
    },
    orderBy: { dateHeureDepart: "asc" },
  });

  if (ordres.length === 0) {
    throw new BusinessError(
      "TRANSPORT_INCOMPATIBLE",
      "Aucune mission en voiture personnelle validée ou payée pour cet agent."
    );
  }

  return { employe, ordres };
}

export async function genererEtatKilometriqueXlsx(
  donnees: DonneesEtatKilometrique
): Promise<Buffer> {
  const { employe, ordres } = donnees;

  if (
    ordres.length === 0 ||
    ordres.some((om) => om.moyenTransport !== "VOITURE_PERSONNELLE")
  ) {
    throw new BusinessError(
      "TRANSPORT_INCOMPATIBLE",
      "L'état kilométrique ne peut être généré que pour des missions en voiture personnelle."
    );
  }

  const templatePath = chargerModeleXlsx("etat-kilometrique.xlsx");

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(templatePath);

  const sheet = workbook.worksheets[0];
  if (!sheet) {
    throw new BusinessError(
      "MODELE_INVALIDE",
      "Structure du modèle XLSX invalide."
    );
  }

  // Snapshots de la mission la plus recente pour le bloc d'identification.
  const omRef = ordres[ordres.length - 1];
  const indice = omRef.indiceSnapshot ?? employe.indice ?? null;
  const montantTotal = ordres.reduce(
    (s, om) => s + (om.montantKilometriqueSnapshot ?? 0),
    0
  );
  const montantEnLettres = convertMontantEnLettres(montantTotal);

  sheet.getCell("F12").value = formaterNomComplet(employe);
  sheet.getCell("F13").value = formaterEchelle(omRef.echelleSnapshot);
  if (indice !== null) sheet.getCell("F14").value = indice;
  sheet.getCell("F15").value = formaterFonction(employe);
  // Document officiel : "N° Matricule" = immatriculation du VEHICULE (pas le
  // DOTI de l'agent). La ligne "Voiture Personnelle" reste vide.
  sheet.getCell("F16").value = "";
  sheet.getCell("F17").value = omRef.vehiculeMatriculeSnapshot ?? "";
  sheet.getCell("F18").value = formaterPuissanceFiscale(
    omRef.vehiculePuissanceFiscaleSnapshot
  );
  // Nettoie les valeurs residuelles "null" laissees dans le modele.
  for (let r = 12; r <= 18; r++) {
    sheet.getRow(r).eachCell({ includeEmpty: false }, (cell) => {
      if (String(cell.value) === "null") cell.value = null;
    });
  }

  // Tableau : une ligne par OM a partir de la ligne 23 (le modele en fournit
  // 8 : lignes 23-30). Au-dela, on duplique la derniere ligne de donnees pour
  // garder le style, ce qui decale le bloc Total/signatures.
  const ROW_DEBUT = 23;
  const NB_LIGNES_MODELE = 8;
  const lignesEnTrop = Math.max(0, ordres.length - NB_LIGNES_MODELE);
  if (lignesEnTrop > 0) {
    sheet.duplicateRow(
      ROW_DEBUT + NB_LIGNES_MODELE - 1,
      lignesEnTrop,
      true
    );
  }

  ordres.forEach((om, i) => {
    const row = sheet.getRow(ROW_DEBUT + i);
    row.getCell(1).value = om.numero ?? om.numeroSequence;
    row.getCell(2).value = excelDateSerial(om.dateHeureDepart);
    row.getCell(2).numFmt = "DD/MM/YYYY";
    row.getCell(3).value = excelDateSerial(om.dateHeureRetour);
    row.getCell(3).numFmt = "DD/MM/YYYY";
    row.getCell(4).value = `${om.villeDepart}-${om.villeArrivee} et Retour`;
    row.getCell(5).value = "Voiture Personnelle";
    row.getCell(6).value = om.kilometrageSnapshot ?? 0;
    row.getCell(7).value = om.tauxKmSnapshot ?? 0;
    row.getCell(7).numFmt = "0.00";
    row.getCell(8).value =
      Math.round((om.montantKilometriqueSnapshot ?? 0) * 100) / 100;
    row.getCell(8).numFmt = "#,##0.00";
  });

  const derniereLigne =
    ROW_DEBUT + Math.max(ordres.length, NB_LIGNES_MODELE) - 1;
  for (let r = ROW_DEBUT + ordres.length; r <= derniereLigne; r++) {
    const row = sheet.getRow(r);
    for (let c = 1; c <= 8; c++) {
      row.getCell(c).value = null;
    }
  }

  // Lignes Total / somme en lettres / date, decalees si des lignes ont ete
  // inserees. Le total officiel = somme des indemnites kilometriques.
  const rowTotal = 32 + lignesEnTrop;
  const cellTotal = sheet.getCell(`H${rowTotal}`);
  cellTotal.value = Math.round(montantTotal * 100) / 100;
  cellTotal.numFmt = "#,##0.00";

  sheet.getCell(`B${rowTotal + 3}`).value = `# ${montantEnLettres} #`;
  sheet.getCell(`G${rowTotal + 4}`).value =
    `Tanger le : ${formaterDateFr(new Date())}`;

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export function genererNomFichierXlsx(
  om: OrdreMission,
  employe: Employe
): string {
  const numSeq = String(om.numeroSequence).padStart(6, "0");
  const nom = employe.nomFr.replace(/[^a-zA-Z]/g, "").toUpperCase();
  const prenom = employe.prenomFr.replace(/[^a-zA-Z]/g, "").toUpperCase();
  return `ETAT-KM-${numSeq}-${nom}-${prenom}.xlsx`;
}

export function genererNomFichierEtatKmEmploye(
  employe: Employe,
  anneeEconomique?: number
): string {
  const scope = anneeEconomique ? String(anneeEconomique) : "GLOBAL";
  const nom = employe.nomFr.replace(/[^a-zA-Z]/g, "").toUpperCase();
  const prenom = employe.prenomFr.replace(/[^a-zA-Z]/g, "").toUpperCase();
  return `ETAT-KM-${scope}-${nom}-${prenom}.xlsx`;
}
