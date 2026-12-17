import { DatabaseSync } from "node:sqlite";
import * as XLSX from "xlsx";
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";

const BASE = "https://projet-eco.vercel.app";
const LOGIN = "Loubna";
const PASS = "Loubna@0102";

// 1) Lire les employes depuis la base SQLite locale
const db = new DatabaseSync("./prisma/dev.db", { readOnly: true });
const lignes = db.prepare("SELECT * FROM Employe ORDER BY type, nomFr").all();
db.close();
console.log(`${lignes.length} employes trouves dans dev.db`);

// 2) Construire un XLSX compatible avec l'importeur (2 feuilles)
function feuille(type) {
  const rows = lignes
    .filter((l) => l.type === type)
    .map((l) => ({
      DOTI: l.matricule,
      "NOM-FR": l.nomFr,
      "PRENOM-FR": l.prenomFr,
      "NOM-AR": l.nomAr ?? "",
      "PRENOM-AR": l.prenomAr ?? "",
      CADRE: l.cadre,
      grade: l.grade ?? "",
      ECHELON: l.echelon ?? "",
      INDICE: l.indice ?? "",
    }));
  return XLSX.utils.json_to_sheet(rows);
}

const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, feuille("ADMINISTRATIF"), "ADMINISTRATIF");
XLSX.utils.book_append_sheet(wb, feuille("ENSEIGNANT"), "ENSEIGNANT");
const chemin = "./_test-output/personnel-import.xlsx";
mkdirSync("./_test-output", { recursive: true });
writeFileSync(chemin, XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
console.log(`Excel genere: ${chemin}`);

// 3) Login sur la prod pour recuperer le cookie de session
const resLogin = await fetch(`${BASE}/api/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ login: LOGIN, motDePasse: PASS }),
});
if (!resLogin.ok) {
  console.error("Login echoue:", resLogin.status, await resLogin.text());
  process.exit(1);
}
const cookie = resLogin.headers.get("set-cookie")?.split(";")[0];
console.log("Login OK:", await resLogin.json());

// 4) Upload du fichier
const fd = new FormData();
const buf = readFileSync(chemin);
fd.append("fichier", new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "personnel-import.xlsx");

const res = await fetch(`${BASE}/api/personnel/import`, {
  method: "POST",
  headers: { cookie },
  body: fd,
});
console.log("Import:", res.status, JSON.stringify(await res.json(), null, 2));
