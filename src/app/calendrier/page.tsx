"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarPlus, ChevronLeft, ChevronRight, Cloud, MapPin, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";
import { PageLoader } from "@/components/ui/Spinner";
import { EmployeSearchSelect } from "@/components/om/EmployeSearchSelect";
import { apiGet } from "@/lib/apiClient";
import { cleJourUtc, formaterDateFr, formaterHeureFr, moisEtAnneeFr } from "@/lib/dateUtils";
import { basculerSelectionJours, plageDepuisSelection } from "@/lib/selectionJours";
import { useExercice } from "@/components/layout/ExerciceContext";
import type { DeplacementDoyen, Employe, JourFerie, OrdreMissionAvecEmploye } from "@/lib/types";

type Vue = "mois" | "semaine" | "jour";

const JOURS_SEMAINE = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

function utc(annee: number, mois: number, jour: number): Date {
  return new Date(Date.UTC(annee, mois, jour));
}

function ajouterJours(date: Date, n: number): Date {
  return new Date(date.getTime() + n * 86400000);
}

/** Lundi = 0 ... Dimanche = 6 (convention francaise), a partir du getUTCDay() (Dimanche=0). */
function indexJourSemaineFr(date: Date): number {
  return (date.getUTCDay() + 6) % 7;
}

function debutSemaine(date: Date): Date {
  return ajouterJours(date, -indexJourSemaineFr(date));
}

function memeJour(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

function jourDansIntervalle(jour: Date, debut: Date, fin: Date): boolean {
  const j = utc(jour.getUTCFullYear(), jour.getUTCMonth(), jour.getUTCDate()).getTime();
  const d = utc(debut.getUTCFullYear(), debut.getUTCMonth(), debut.getUTCDate()).getTime();
  const f = utc(fin.getUTCFullYear(), fin.getUTCMonth(), fin.getUTCDate()).getTime();
  return j >= d && j <= f;
}

function estFerie(jour: Date, feries: JourFerie[]): JourFerie | undefined {
  return feries.find((f) => {
    const dateFerie = new Date(f.date);
    return f.recurrentAnnuel
      ? dateFerie.getUTCMonth() === jour.getUTCMonth() && dateFerie.getUTCDate() === jour.getUTCDate()
      : memeJour(dateFerie, jour);
  });
}

interface InfoDoyen {
  etiquette: string;
  libelle: string;
}

/**
 * Chip affichee dans une cellule du calendrier pour une absence du doyen :
 * premier jour = "Depart doyen", dernier = "Retour doyen", jours
 * intermediaires (ou periode d'un seul jour) = "Doyen absent".
 */
function infoDoyen(jour: Date, deplacements: DeplacementDoyen[]): InfoDoyen | null {
  const couvrant = deplacements.filter((d) =>
    jourDansIntervalle(jour, new Date(d.dateDebut), new Date(d.dateFin))
  );
  if (couvrant.length === 0) return null;
  // L'etiquette est calculee sur la premiere periode couvrante ; les libelles
  // de toutes les periodes couvrant le jour sont joints pour le tooltip.
  const debut = new Date(couvrant[0].dateDebut);
  const fin = new Date(couvrant[0].dateFin);
  const libelle = couvrant.map((d) => d.libelle).join(", ");
  if (memeJour(debut, fin)) return { etiquette: "Doyen absent", libelle };
  if (memeJour(jour, debut)) return { etiquette: "Départ doyen", libelle };
  if (memeJour(jour, fin)) return { etiquette: "Retour doyen", libelle };
  return { etiquette: "Doyen absent", libelle };
}

/**
 * Code couleur des OM : statut + paiement + temporalite.
 *  - PAYE                 : vert
 *  - VALIDE deja termine  : orange (valide passe, reste a payer)
 *  - VALIDE a venir       : bleu ciel
 *  - BROUILLON            : ambre pointille
 *  - ANNULE               : gris estompe, barre
 */
function classeMission(om: OrdreMissionAvecEmploye, aujourdhui: Date): string {
  const fin = new Date(om.dateHeureRetour);
  const finJour = utc(fin.getUTCFullYear(), fin.getUTCMonth(), fin.getUTCDate());
  const estPasse = finJour.getTime() < aujourdhui.getTime();
  switch (om.statut) {
    case "PAYE":
      return "border-emerald-200 bg-emerald-100 text-emerald-800 hover:bg-emerald-200";
    case "VALIDE":
      return estPasse
        ? "border-orange-200 bg-orange-100 text-orange-800 hover:bg-orange-200"
        : "border-sky-200 bg-sky-100 text-sky-800 hover:bg-sky-200";
    case "BROUILLON":
      return "border-dashed border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100";
    case "ANNULE":
      return "border-slate-200 bg-slate-100 text-slate-400 line-through opacity-60 hover:bg-slate-200";
    default:
      return "border-slate-200 bg-slate-100 text-slate-700";
  }
}

/** Nuage decoratif flottant (pure deco, non interactif). */
function Nuage({ className, delai = 0 }: { className?: string; delai?: number }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 64 40"
      className={`pointer-events-none absolute ${className ?? ""}`}
      style={{ animation: `nuage-flotte 6s ease-in-out ${delai}s infinite` }}
    >
      <path
        d="M18 34a10 10 0 0 1-1.6-19.9A14 14 0 0 1 43.5 11 11 11 0 0 1 56 21.5 8.5 8.5 0 0 1 50 34Z"
        fill="currentColor"
        opacity="0.55"
      />
    </svg>
  );
}

const LEGENDE: { classe: string; label: string }[] = [
  { classe: "bg-red-100 text-red-700", label: "Jour férié" },
  { classe: "bg-violet-100 text-violet-700", label: "Doyen absent" },
  { classe: "bg-emerald-100 text-emerald-800", label: "Payé" },
  { classe: "bg-orange-100 text-orange-800", label: "Validé passé (à payer)" },
  { classe: "bg-sky-100 text-sky-800", label: "Validé à venir" },
  { classe: "border border-dashed border-amber-300 bg-amber-50 text-amber-800", label: "Brouillon" },
  { classe: "bg-slate-100 text-slate-400 line-through", label: "Annulé" },
];

export default function CalendrierPage() {
  const router = useRouter();
  const [vue, setVue] = useState<Vue>("mois");
  const [curseur, setCurseur] = useState<Date>(() => {
    const n = new Date();
    return utc(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate());
  });

  const { annee } = useExercice();

  const [employe, setEmploye] = useState<Employe | null>(null);
  const [statut, setStatut] = useState("");
  const [transport, setTransport] = useState("");

  const [missions, setMissions] = useState<OrdreMissionAvecEmploye[] | null>(null);
  const [feries, setFeries] = useState<JourFerie[]>([]);
  const [deplacements, setDeplacements] = useState<DeplacementDoyen[]>([]);
  const [peutModifier, setPeutModifier] = useState(false);

  // Selection multi-jours (ADMIN / GESTIONNAIRE uniquement) : clic = toggle,
  // la plage effective retenue pour l'OM est min -> max des jours coches.
  const [selection, setSelection] = useState<Set<string>>(new Set());

  const aujourdhuiJour = useMemo(() => {
    const n = new Date();
    return utc(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate());
  }, []);

  const { debutPlage, finPlage } = useMemo(() => {
    if (vue === "jour") return { debutPlage: curseur, finPlage: curseur };
    if (vue === "semaine") {
      const d = debutSemaine(curseur);
      return { debutPlage: d, finPlage: ajouterJours(d, 6) };
    }
    const premierJourMois = utc(curseur.getUTCFullYear(), curseur.getUTCMonth(), 1);
    const dernierJourMois = utc(curseur.getUTCFullYear(), curseur.getUTCMonth() + 1, 0);
    return { debutPlage: debutSemaine(premierJourMois), finPlage: ajouterJours(debutSemaine(dernierJourMois), 6) };
  }, [vue, curseur]);

  useEffect(() => {
    apiGet<JourFerie[]>("/api/referentiels/jours-feries").then(setFeries).catch(() => {});
    apiGet<DeplacementDoyen[]>("/api/referentiels/jours-doyen").then(setDeplacements).catch(() => {});
    fetch("/api/auth/session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => setPeutModifier(s?.role === "ADMIN" || s?.role === "GESTIONNAIRE"))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!annee) return;
    const params = new URLSearchParams();
    params.set("anneeEconomique", String(annee));
    if (employe) params.set("employeId", employe.id);
    if (statut) params.set("statut", statut);
    if (transport) params.set("moyenTransport", transport);
    params.set("dateDebut", debutPlage.toISOString());
    params.set("dateFin", ajouterJours(finPlage, 1).toISOString());
    apiGet<OrdreMissionAvecEmploye[]>(`/api/ordres-mission?${params.toString()}`)
      .then(setMissions)
      .catch(() => setMissions([]));
  }, [annee, employe, statut, transport, debutPlage, finPlage]);

  const joursGrille = useMemo(() => {
    const jours: Date[] = [];
    let cursor = debutPlage;
    while (cursor.getTime() <= finPlage.getTime()) {
      jours.push(cursor);
      cursor = ajouterJours(cursor, 1);
    }
    return jours;
  }, [debutPlage, finPlage]);

  // Plage effective = min -> max des jours coches (le clic sur un jour B < A
  // apres un jour A produit la plage B -> A).
  const plageSelection = useMemo(() => plageDepuisSelection(selection), [selection]);

  function missionsDuJour(jour: Date): OrdreMissionAvecEmploye[] {
    if (!missions) return [];
    return missions.filter((om) =>
      jourDansIntervalle(jour, new Date(om.dateHeureDepart), new Date(om.dateHeureRetour))
    );
  }

  function naviguer(direction: 1 | -1) {
    if (vue === "jour") setCurseur((c) => ajouterJours(c, direction));
    else if (vue === "semaine") setCurseur((c) => ajouterJours(c, direction * 7));
    else setCurseur((c) => utc(c.getUTCFullYear(), c.getUTCMonth() + direction, 1));
  }

  function aujourdhui() {
    setCurseur(aujourdhuiJour);
  }

  function basculerJour(jour: Date) {
    if (!peutModifier) return;
    setSelection((prev) => basculerSelectionJours(prev, cleJourUtc(jour)));
  }

  function creerOmDepuisSelection() {
    if (!plageSelection) return;
    router.push(
      `/ordres-mission/nouveau?dateDepart=${plageSelection.debut}&dateRetour=${plageSelection.fin}`
    );
  }

  const titrePeriode =
    vue === "jour"
      ? `${JOURS_SEMAINE[indexJourSemaineFr(curseur)]} ${curseur.getUTCDate()} ${moisEtAnneeFr(curseur)}`
      : vue === "semaine"
      ? `${debutPlage.getUTCDate()} - ${finPlage.getUTCDate()} ${moisEtAnneeFr(finPlage)}`
      : moisEtAnneeFr(curseur);

  return (
    <div className="relative">
      {/* Nuages decoratifs flottants */}
      <Nuage className="-top-2 right-8 h-10 w-16 text-pink-200" delai={0} />
      <Nuage className="top-14 right-40 h-7 w-11 text-violet-200" delai={1.6} />
      <Nuage className="top-6 right-64 h-6 w-10 text-sky-200" delai={3.1} />

      <PageHeader
        titre={
          <span className="inline-flex items-center gap-2">
            <Sparkles size={22} className="text-pink-400" /> Calendrier
          </span>
        }
        description="Vue d'ensemble des missions, jours fériés et absences du doyen."
        actions={
          peutModifier ? (
            <Link href="/ordres-mission/nouveau">
              <Button variant="primary">+ Nouvel Ordre de Mission</Button>
            </Link>
          ) : undefined
        }
      />

      <div className="mb-4 rounded-2xl border border-pink-100 bg-white/70 p-4 shadow-sm shadow-pink-950/5 backdrop-blur">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-[240px] flex-1">
            <EmployeSearchSelect employeSelectionne={employe} onSelectionner={setEmploye} />
          </div>
          <Select value={statut} onChange={(e) => setStatut(e.target.value)} className="w-44 rounded-xl border-pink-200 bg-white/80">
            <option value="">Tous les statuts</option>
            <option value="BROUILLON">Brouillon</option>
            <option value="VALIDE">Validé</option>
            <option value="PAYE">Payé</option>
            <option value="ANNULE">Annulé</option>
          </Select>
          <Select value={transport} onChange={(e) => setTransport(e.target.value)} className="w-52 rounded-xl border-pink-200 bg-white/80">
            <option value="">Tous les transports</option>
            <option value="TRANSPORT_PUBLIC">Transport public</option>
            <option value="VOITURE_PERSONNELLE">Voiture personnelle</option>
            <option value="VOITURE_SERVICE">Voiture de service</option>
          </Select>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" taille="sm" onClick={() => naviguer(-1)}><ChevronLeft size={16} /></Button>
          <Button variant="outline" taille="sm" onClick={aujourdhui}>Aujourd&apos;hui</Button>
          <Button variant="outline" taille="sm" onClick={() => naviguer(1)}><ChevronRight size={16} /></Button>
          <p className="ml-2 text-base font-semibold capitalize text-slate-800">{titrePeriode}</p>
        </div>
        <div className="flex rounded-2xl border border-pink-100 bg-white/70 p-1 shadow-sm shadow-pink-950/5 backdrop-blur">
          {(["mois", "semaine", "jour"] as Vue[]).map((v) => (
            <button
              key={v}
              onClick={() => setVue(v)}
              className={`rounded-xl px-4 py-1.5 text-sm font-medium capitalize transition-all ${
                vue === v
                  ? "bg-gradient-to-r from-pink-500 to-violet-500 text-white shadow-md shadow-pink-950/15"
                  : "text-slate-500 hover:bg-pink-50 hover:text-pink-700"
              }`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      {/* Legende du code couleur */}
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-pink-100 bg-white/70 px-4 py-2.5 shadow-sm shadow-pink-950/5 backdrop-blur">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Légende</span>
        {LEGENDE.map((l) => (
          <span key={l.label} className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${l.classe}`}>
            {l.label}
          </span>
        ))}
        {peutModifier && (
          <span className="ml-auto hidden text-[11px] text-slate-400 sm:inline">
            Astuce : cliquez des jours pour pré-remplir un nouvel OM.
          </span>
        )}
      </div>

      {/* Barre d'action de selection multi-jours (ADMIN / GESTIONNAIRE) */}
      {peutModifier && plageSelection && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-200 bg-gradient-to-r from-pink-50 to-violet-50 px-4 py-3 shadow-sm shadow-pink-950/5">
          <p className="text-sm text-violet-900">
            <span className="font-semibold">{selection.size} jour(s) coché(s)</span>
            {" — plage retenue : "}
            {plageSelection.debut === plageSelection.fin
              ? `le ${formaterDateFr(plageSelection.debut)}`
              : `du ${formaterDateFr(plageSelection.debut)} au ${formaterDateFr(plageSelection.fin)}`}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="outline" taille="sm" onClick={() => setSelection(new Set())}>
              Effacer
            </Button>
            <Button variant="primary" taille="sm" onClick={creerOmDepuisSelection}>
              <CalendarPlus size={15} />
              {plageSelection.debut === plageSelection.fin
                ? `Créer un OM le ${formaterDateFr(plageSelection.debut)}`
                : `Créer un OM du ${formaterDateFr(plageSelection.debut)} au ${formaterDateFr(plageSelection.fin)}`}
            </Button>
          </div>
        </div>
      )}

      {missions === null ? (
        <PageLoader label="Chargement du calendrier..." />
      ) : vue === "mois" ? (
        <VueMois
          curseur={curseur}
          jours={joursGrille}
          missionsDuJour={missionsDuJour}
          feries={feries}
          deplacements={deplacements}
          aujourdhui={aujourdhuiJour}
          peutModifier={peutModifier}
          selection={selection}
          plageSelection={plageSelection}
          onClicJour={basculerJour}
          onClicMission={(id) => router.push(`/ordres-mission/${id}`)}
        />
      ) : (
        <VueSemaineOuJour
          jours={joursGrille}
          missionsDuJour={missionsDuJour}
          feries={feries}
          deplacements={deplacements}
          aujourdhui={aujourdhuiJour}
          peutModifier={peutModifier}
          selection={selection}
          plageSelection={plageSelection}
          onClicJour={basculerJour}
          onClicMission={(id) => router.push(`/ordres-mission/${id}`)}
        />
      )}
    </div>
  );
}

interface PropsGrille {
  jours: Date[];
  missionsDuJour: (jour: Date) => OrdreMissionAvecEmploye[];
  feries: JourFerie[];
  deplacements: DeplacementDoyen[];
  aujourdhui: Date;
  peutModifier: boolean;
  selection: Set<string>;
  plageSelection: { debut: string; fin: string } | null;
  onClicJour: (jour: Date) => void;
  onClicMission: (id: string) => void;
}

function VueMois(props: PropsGrille & { curseur: Date }) {
  const {
    curseur, jours, missionsDuJour, feries, deplacements,
    aujourdhui, peutModifier, selection, plageSelection, onClicJour, onClicMission,
  } = props;
  const moisCourant = curseur.getUTCMonth();
  return (
    <div className="overflow-hidden rounded-3xl border border-pink-100 bg-gradient-to-br from-white via-pink-50/40 to-violet-50/60 p-3 shadow-lg shadow-pink-950/5">
      <div className="mb-2 grid grid-cols-7 gap-1.5 text-xs font-semibold uppercase text-violet-900/70">
        {JOURS_SEMAINE.map((j) => (
          <div key={j} className="rounded-xl bg-gradient-to-r from-pink-500/10 to-violet-500/10 px-3 py-2 text-center">{j}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {jours.map((jour, index) => {
          const missions = missionsDuJour(jour);
          const ferie = estFerie(jour, feries);
          const doyen = infoDoyen(jour, deplacements);
          const horsMois = jour.getUTCMonth() !== moisCourant;
          const estAujourdhui = memeJour(jour, aujourdhui);
          const weekend = indexJourSemaineFr(jour) >= 5;
          const cle = cleJourUtc(jour);
          const selectionne = selection.has(cle);
          const dansPlage = !selectionne && !!plageSelection && cle >= plageSelection.debut && cle <= plageSelection.fin;
          return (
            <div
              key={jour.toISOString()}
              onClick={peutModifier ? () => onClicJour(jour) : undefined}
              role={peutModifier ? "button" : undefined}
              tabIndex={peutModifier ? 0 : undefined}
              onKeyDown={
                peutModifier
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onClicJour(jour);
                      }
                    }
                  : undefined
              }
              style={{ animation: `cellule-apparait 0.45s ease-out ${Math.min(index * 12, 500)}ms both` }}
              className={`min-h-[110px] rounded-2xl border p-2 transition-all duration-200 ${
                selectionne
                  ? "border-violet-300 bg-violet-100/80 shadow-md"
                  : dansPlage
                    ? "border-violet-200 bg-violet-50/70"
                    : horsMois
                      ? "border-transparent bg-slate-50/40"
                      : weekend
                        ? "border-pink-100 bg-pink-50/50"
                        : "border-pink-100/70 bg-white/80"
              } ${peutModifier ? "cursor-pointer hover:-translate-y-0.5 hover:border-pink-300 hover:shadow-lg hover:shadow-pink-200/60" : ""}`}
            >
              <div className="mb-1 flex items-center justify-between">
                <span
                  style={estAujourdhui ? { animation: "pulse-rose 2.4s ease-in-out infinite" } : undefined}
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                    estAujourdhui
                      ? "bg-gradient-to-r from-pink-500 to-violet-500 text-white shadow-md"
                      : selectionne
                        ? "bg-violet-500 text-white"
                        : horsMois ? "text-slate-300" : "text-slate-600"
                  }`}
                >
                  {jour.getUTCDate()}
                </span>
                <span className="flex flex-wrap justify-end gap-1">
                  {ferie && (
                    <span className="truncate rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-medium text-red-700" title={ferie.libelle}>
                      {ferie.libelle}
                    </span>
                  )}
                  {doyen && (
                    <span className="inline-flex items-center gap-1 truncate rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-medium text-violet-700" title={doyen.libelle}>
                      <Cloud size={10} /> {doyen.etiquette}
                    </span>
                  )}
                </span>
              </div>
              <div className="flex flex-col gap-1">
                {missions.slice(0, 3).map((om) => (
                  <button
                    key={om.id}
                    onClick={(e) => { e.stopPropagation(); onClicMission(om.id); }}
                    className={`truncate rounded-full border px-2 py-0.5 text-left text-[11px] shadow-sm transition-transform duration-150 hover:scale-[1.03] ${classeMission(om, aujourdhui)}`}
                    title={`${om.employe.nomFr} ${om.employe.prenomFr} · ${om.objetMission}`}
                  >
                    <span className="truncate">{om.employe.nomFr} {om.employe.prenomFr}</span>
                  </button>
                ))}
                {missions.length > 3 && (
                  <p className="text-[11px] text-slate-400">+{missions.length - 3} autre(s)</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function VueSemaineOuJour(props: PropsGrille) {
  const {
    jours, missionsDuJour, feries, deplacements,
    aujourdhui, peutModifier, selection, plageSelection, onClicJour, onClicMission,
  } = props;
  return (
    <div className={`grid gap-3 ${jours.length > 1 ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-7" : "grid-cols-1"}`}>
      {jours.map((jour, index) => {
        const missions = missionsDuJour(jour);
        const ferie = estFerie(jour, feries);
        const doyen = infoDoyen(jour, deplacements);
        const cle = cleJourUtc(jour);
        const selectionne = selection.has(cle);
        const dansPlage = !selectionne && !!plageSelection && cle >= plageSelection.debut && cle <= plageSelection.fin;
        const estAujourdhui = memeJour(jour, aujourdhui);
        return (
          <Card
            key={jour.toISOString()}
            onClick={peutModifier ? () => onClicJour(jour) : undefined}
            role={peutModifier ? "button" : undefined}
            tabIndex={peutModifier ? 0 : undefined}
            onKeyDown={
              peutModifier
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onClicJour(jour);
                    }
                  }
                : undefined
            }
            style={{ animation: `cellule-apparait 0.4s ease-out ${Math.min(index * 60, 420)}ms both` }}
            className={`rounded-3xl border-pink-100 transition-all duration-200 ${
              selectionne
                ? "border-violet-300 bg-violet-100/70 shadow-md"
                : dansPlage
                  ? "border-violet-200 bg-violet-50/70"
                  : "bg-white/80"
            } ${peutModifier ? "cursor-pointer hover:-translate-y-0.5 hover:border-pink-300 hover:shadow-lg hover:shadow-pink-200/60" : ""}`}
          >
            <div className="border-b border-pink-100/60 px-3 py-2">
              <p className="flex items-center gap-2 text-sm font-semibold capitalize text-slate-800">
                <span
                  style={estAujourdhui ? { animation: "pulse-rose 2.4s ease-in-out infinite" } : undefined}
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] ${
                    estAujourdhui ? "bg-gradient-to-r from-pink-500 to-violet-500 text-white" : ""
                  }`}
                >
                  {jour.getUTCDate()}
                </span>
                {JOURS_SEMAINE[indexJourSemaineFr(jour)]}
              </p>
              {ferie && <p className="mt-0.5 text-xs font-medium text-red-600">{ferie.libelle}</p>}
              {doyen && (
                <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-violet-600" title={doyen.libelle}>
                  <Cloud size={11} /> {doyen.etiquette}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2 p-3">
              {missions.length === 0 ? (
                <p className="text-xs text-slate-400">Aucune mission.</p>
              ) : (
                missions.map((om) => (
                  <button
                    key={om.id}
                    onClick={(e) => { e.stopPropagation(); onClicMission(om.id); }}
                    className={`rounded-2xl border p-2 text-left text-xs shadow-sm transition-transform duration-150 hover:scale-[1.02] ${classeMission(om, aujourdhui)}`}
                  >
                    <p className={`font-medium ${om.statut === "ANNULE" ? "line-through" : ""}`}>
                      {om.employe.nomFr} {om.employe.prenomFr}
                    </p>
                    <p className="mt-1 flex items-center gap-1 opacity-80">
                      <MapPin size={11} /> {om.villeDepart} → {om.villeArrivee}
                    </p>
                    <p className="mt-0.5 opacity-60">
                      {formaterHeureFr(om.dateHeureDepart)} - {formaterHeureFr(om.dateHeureRetour)}
                    </p>
                  </button>
                ))
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
