// Migration one-off : copie integrale de prisma/dev.db (SQLite) vers la base
// PostgreSQL definie par DATABASE_URL. Preserve les IDs (cuid) pour garder
// les relations et l'historique intacts.
// Usage : node scripts/migrate_sqlite_to_pg.mjs
import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";

const sqlite = new DatabaseSync("./prisma/dev.db", { readOnly: true });
const prisma = new PrismaClient();

const BOOL_COLS = {
  Employe: ["actif", "echelonExceptionnel"],
  BaremeMission: ["actif"],
  BaremeKilometrique: ["actif"],
  Trajet: ["actif"],
  JourFerie: ["actif", "recurrentAnnuel"],
  CadreEchelleMapping: ["actif"],
  Utilisateur: ["actif"],
  ExerciceEconomique: ["actif", "archive"],
};
const DATE_COLS = {
  JourFerie: ["date"],
  ExerciceEconomique: ["dateDebut", "dateFin"],
  OrdreMission: ["dateHeureDepart", "dateHeureRetour"],
};

// Ordre d'insertion respectant les FK
const TABLES = [
  ["Utilisateur", "utilisateur"],
  ["Employe", "employe"],
  ["BaremeMission", "baremeMission"],
  ["BaremeKilometrique", "baremeKilometrique"],
  ["Trajet", "trajet"],
  ["JourFerie", "jourFerie"],
  ["ReferenceJuridique", "referenceJuridique"],
  ["CadreEchelleMapping", "cadreEchelleMapping"],
  ["ExerciceEconomique", "exerciceEconomique"],
  ["Sequence", "sequence"],
  ["OrdreMission", "ordreMission"],
  ["HistoriqueAction", "historiqueAction"],
];

function convert(table, row) {
  const out = {};
  const bools = new Set(BOOL_COLS[table] ?? []);
  const dates = new Set(DATE_COLS[table] ?? []);
  for (const [k, v] of Object.entries(row)) {
    if (v === null || v === undefined) {
      out[k] = null;
    } else if (bools.has(k)) {
      out[k] = Boolean(v);
    } else if (dates.has(k) || k.endsWith("At")) {
      out[k] = new Date(Number(v));
    } else {
      out[k] = v;
    }
  }
  return out;
}

async function main() {
  // Vider dans l'ordre inverse des FK
  for (const [, model] of [...TABLES].reverse()) {
    await prisma[model].deleteMany();
  }
  for (const [table, model] of TABLES) {
    const rows = sqlite.prepare(`SELECT * FROM "${table}"`).all();
    const data = rows.map((r) => convert(table, r));
    if (data.length) {
      await prisma[model].createMany({ data });
    }
    console.log(`${table}: ${data.length} lignes copiees`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    sqlite.close();
    await prisma.$disconnect();
  });
