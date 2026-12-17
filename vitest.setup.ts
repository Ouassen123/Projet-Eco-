// Base de donnees dediee aux tests (isolee de la base de dev). Doit etre
// definie AVANT l'import de src/lib/prisma dans les fichiers de test.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://postgres:postgres@localhost:5432/projet_eco_test?schema=public";
