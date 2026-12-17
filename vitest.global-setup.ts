import { execSync } from "child_process";

// Base de test PostgreSQL dediee (schema = postgresql depuis la migration
// vers Neon/Vercel). Surchargeable via TEST_DATABASE_URL.
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://postgres:postgres@localhost:5432/projet_eco_test?schema=public";

export default async function setup() {
  // --force-reset : base de test propre a chaque run.
  execSync("npx prisma db push --skip-generate --force-reset --accept-data-loss", {
    cwd: __dirname,
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: "inherit",
  });
}
