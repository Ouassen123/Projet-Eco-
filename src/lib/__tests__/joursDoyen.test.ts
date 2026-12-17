import { describe, it, expect, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  verifierAucunDeplacementDoyen,
  listerDeplacementsDoyenDansPeriode,
} from "@/lib/joursDoyen";
import { creerOrdreMission } from "@/lib/moteurMission";
import { validerOrdreMission } from "@/lib/statutOM";
import { BusinessError, ErrorCodes } from "@/lib/errors";
import {
  reinitialiserDb,
  seedReferentielsMinimal,
  creerEmployeTest,
} from "@/lib/__tests__/testUtils";

function d(iso: string): Date {
  return new Date(iso + "Z");
}

async function creerDeplacementDoyen(debut: string, fin: string, libelle = "Déplacement doyen") {
  return prisma.deplacementDoyen.create({
    data: {
      dateDebut: d(debut + "T00:00:00"),
      dateFin: d(fin + "T00:00:00"),
      libelle,
    },
  });
}

beforeEach(async () => {
  await reinitialiserDb();
  await seedReferentielsMinimal();
});

describe("verifierAucunDeplacementDoyen - recouvrement de période", () => {
  it("rejette un OM chevauchant partiellement une absence (OM 10->12/06, doyen 11->13/06)", async () => {
    await creerDeplacementDoyen("2026-06-11", "2026-06-13", "Conseil");

    await expect(
      verifierAucunDeplacementDoyen(d("2026-06-10T08:00:00"), d("2026-06-12T18:00:00"))
    ).rejects.toThrow(BusinessError);

    try {
      await verifierAucunDeplacementDoyen(d("2026-06-10T08:00:00"), d("2026-06-12T18:00:00"));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(BusinessError);
      expect((e as BusinessError).code).toBe(ErrorCodes.JOUR_DOYEN_ABSENT);
      // Le message/details listent les jours en recouvrement (11 et 12/06).
      const details = (e as BusinessError).details as { date: Date; libelle: string }[];
      expect(details.map((r) => r.date.toISOString().slice(0, 10))).toEqual([
        "2026-06-11",
        "2026-06-12",
      ]);
      expect((e as BusinessError).message).toContain("2026-06-11");
      expect((e as BusinessError).message).toContain("Conseil");
    }
  });

  it("rejette une période doyen d'un seul jour (dateDebut == dateFin)", async () => {
    await creerDeplacementDoyen("2026-06-15", "2026-06-15", "Audience");

    await expect(
      verifierAucunDeplacementDoyen(d("2026-06-14T08:00:00"), d("2026-06-16T18:00:00"))
    ).rejects.toMatchObject({ code: ErrorCodes.JOUR_DOYEN_ABSENT });
  });

  it("rejette le recouvrement sur les bornes (premier et dernier jour inclus)", async () => {
    await creerDeplacementDoyen("2026-06-11", "2026-06-13");

    // La mission finit exactement le premier jour de l'absence -> bloque.
    await expect(
      verifierAucunDeplacementDoyen(d("2026-06-09T08:00:00"), d("2026-06-11T18:00:00"))
    ).rejects.toMatchObject({ code: ErrorCodes.JOUR_DOYEN_ABSENT });

    // La mission commence exactement le dernier jour de l'absence -> bloque.
    await expect(
      verifierAucunDeplacementDoyen(d("2026-06-13T08:00:00"), d("2026-06-15T18:00:00"))
    ).rejects.toMatchObject({ code: ErrorCodes.JOUR_DOYEN_ABSENT });
  });

  it("autorise une mission entierement hors periode", async () => {
    await creerDeplacementDoyen("2026-06-11", "2026-06-13");

    await expect(
      verifierAucunDeplacementDoyen(d("2026-06-14T08:00:00"), d("2026-06-16T18:00:00"))
    ).resolves.toBeUndefined();
    await expect(
      verifierAucunDeplacementDoyen(d("2026-06-08T08:00:00"), d("2026-06-10T18:00:00"))
    ).resolves.toBeUndefined();
  });

  it("ignore une période desactivee", async () => {
    const dep = await creerDeplacementDoyen("2026-06-11", "2026-06-13");
    await prisma.deplacementDoyen.update({ where: { id: dep.id }, data: { actif: false } });

    await expect(
      verifierAucunDeplacementDoyen(d("2026-06-10T08:00:00"), d("2026-06-12T18:00:00"))
    ).resolves.toBeUndefined();
  });
});

describe("listerDeplacementsDoyenDansPeriode - precheck lecture seule", () => {
  it("retourne les jours en recouvrement sans lever d'erreur", async () => {
    await creerDeplacementDoyen("2026-06-11", "2026-06-13", "Conseil");

    const jours = await listerDeplacementsDoyenDansPeriode(
      d("2026-06-10T08:00:00"),
      d("2026-06-12T18:00:00")
    );
    expect(jours.map((r) => r.date.toISOString().slice(0, 10))).toEqual([
      "2026-06-11",
      "2026-06-12",
    ]);
  });

  it("retourne un tableau vide quand aucun recouvrement", async () => {
    await creerDeplacementDoyen("2026-06-11", "2026-06-13");
    const jours = await listerDeplacementsDoyenDansPeriode(
      d("2026-06-20T08:00:00"),
      d("2026-06-22T18:00:00")
    );
    expect(jours).toEqual([]);
  });
});

describe("Blocage bout-en-bout (creation + validation d'OM)", () => {
  it("creerOrdreMission rejette un OM chevauchant une absence du doyen", async () => {
    const employe = await creerEmployeTest();
    await creerDeplacementDoyen("2026-09-11", "2026-09-13", "Conseil");

    await expect(
      creerOrdreMission({
        employeId: employe.id,
        objetMission: "Mission test",
        villeDepart: "Tanger",
        villeArrivee: "Rabat",
        dateHeureDepart: d("2026-09-10T08:00:00"),
        dateHeureRetour: d("2026-09-12T18:00:00"),
        moyenTransport: "TRANSPORT_PUBLIC",
      })
    ).rejects.toMatchObject({ code: ErrorCodes.JOUR_DOYEN_ABSENT });
  });

  it("validerOrdreMission rejette un brouillon si le doyen est devenu absent entre-temps", async () => {
    const employe = await creerEmployeTest();

    const om = await creerOrdreMission({
      employeId: employe.id,
      objetMission: "Mission test",
      villeDepart: "Tanger",
      villeArrivee: "Rabat",
      dateHeureDepart: d("2026-09-10T08:00:00"),
      dateHeureRetour: d("2026-09-12T18:00:00"),
      moyenTransport: "TRANSPORT_PUBLIC",
    });

    // Absence du doyen saisie APRES la creation du brouillon.
    await creerDeplacementDoyen("2026-09-11", "2026-09-13", "Conseil");

    await expect(validerOrdreMission(om.id)).rejects.toMatchObject({
      code: ErrorCodes.JOUR_DOYEN_ABSENT,
    });
  });
});
