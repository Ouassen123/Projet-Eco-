import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { gererErreurApi } from "@/lib/apiUtils";
import { verifierRole } from "@/lib/authApi";

export async function GET() {
  try {
    // Lecture publique pour tous les roles authentifies (middleware garantit l'auth)
    const deplacements = await prisma.deplacementDoyen.findMany({
      where: { actif: true },
      orderBy: { dateDebut: "asc" },
    });
    return NextResponse.json(deplacements);
  } catch (e) {
    return gererErreurApi(e);
  }
}

// Normalise toute saisie en jour calendaire a minuit UTC (convention projet
// "heure naive stockee en UTC" : T00:00:00.000Z).
const DateMinuitUtc = z
  .string()
  .refine((s) => !Number.isNaN(new Date(s).getTime()), "Date invalide.")
  .transform((s) => {
    const d = new Date(s);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  });

const CreerDeplacementSchema = z
  .object({
    dateDebut: DateMinuitUtc,
    dateFin: DateMinuitUtc,
    libelle: z.string().trim().min(1),
  })
  .refine((d) => d.dateDebut.getTime() <= d.dateFin.getTime(), {
    message: "La date de debut doit etre anterieure ou egale a la date de fin.",
  });

export async function POST(request: NextRequest) {
  try {
    const auth = verifierRole(request, "ADMIN");
    if ("erreur" in auth) return auth.erreur;
    const body = CreerDeplacementSchema.parse(await request.json());
    const deplacement = await prisma.deplacementDoyen.create({
      data: {
        dateDebut: body.dateDebut,
        dateFin: body.dateFin,
        libelle: body.libelle,
      },
    });
    return NextResponse.json(deplacement, { status: 201 });
  } catch (e) {
    return gererErreurApi(e);
  }
}
