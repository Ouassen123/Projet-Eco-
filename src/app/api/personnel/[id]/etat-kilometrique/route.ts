import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { gererErreurApi } from "@/lib/apiUtils";
import {
  chargerDonneesEtatKilometriqueEmploye,
  genererEtatKilometriqueXlsx,
  genererNomFichierEtatKmEmploye,
} from "@/lib/generationXlsx";
import { verifierRole } from "@/lib/authApi";

// Etat kilometrique CONSOLIDE par agent : une ligne par OM en voiture
// personnelle (VALIDE/PAYE), format officiel de l'etat des sommes dues.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = verifierRole(request, "ADMIN", "GESTIONNAIRE", "CONSULTATION");
    if ("erreur" in auth) return auth.erreur;
    const { id } = await params;

    const anneeParam = request.nextUrl.searchParams.get("anneeEconomique");
    const anneeEconomique = anneeParam ? Number(anneeParam) : undefined;
    if (anneeParam && Number.isNaN(anneeEconomique)) {
      return NextResponse.json(
        { message: "Paramètre anneeEconomique invalide." },
        { status: 400 }
      );
    }

    const donnees = await chargerDonneesEtatKilometriqueEmploye(id, {
      anneeEconomique,
    });
    const buffer = await genererEtatKilometriqueXlsx(donnees);
    const nomFichier = genererNomFichierEtatKmEmploye(
      donnees.employe,
      anneeEconomique
    );

    await prisma.historiqueAction.create({
      data: {
        action: "EXPORT",
        utilisateurId: auth.utilisateur.utilisateurId,
        auteur: auth.utilisateur.login,
        detail: `Génération Etat Kilométrique XLSX consolidé (${donnees.ordres.length} OM) pour ${donnees.employe.nomFr} ${donnees.employe.prenomFr}`,
      },
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${nomFichier}"`,
      },
    });
  } catch (e) {
    return gererErreurApi(e);
  }
}
