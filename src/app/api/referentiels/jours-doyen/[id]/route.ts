import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { gererErreurApi } from "@/lib/apiUtils";
import { verifierRole } from "@/lib/authApi";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = verifierRole(request, "ADMIN");
    if ("erreur" in auth) return auth.erreur;
    const { id } = await params;
    // Suppression logique : meme comportement que api/referentiels/jours-feries/[id].
    // updateMany plutot que update : un id inconnu ou deja inactif renvoie
    // simplement { ok: true } au lieu d'une erreur Prisma P2025 -> 500.
    await prisma.deplacementDoyen.updateMany({ where: { id }, data: { actif: false } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return gererErreurApi(e);
  }
}
