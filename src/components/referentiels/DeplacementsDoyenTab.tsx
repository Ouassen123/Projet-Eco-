"use client";

import { useEffect, useState } from "react";
import { Trash2, Plane } from "lucide-react";
import { Card, CardBody } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { apiGet, apiPost, apiDelete, messageErreur } from "@/lib/apiClient";
import { formaterDateFr } from "@/lib/dateUtils";
import { useToast } from "@/components/toast/ToastProvider";
import type { DeplacementDoyen } from "@/lib/types";

export function DeplacementsDoyenTab() {
  const [deplacements, setDeplacements] = useState<DeplacementDoyen[] | null>(null);
  const [dateDebut, setDateDebut] = useState("");
  const [dateFin, setDateFin] = useState("");
  const [libelle, setLibelle] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const { succes, erreur } = useToast();

  const charger = () => apiGet<DeplacementDoyen[]>("/api/referentiels/jours-doyen").then(setDeplacements).catch(() => setDeplacements([]));

  useEffect(() => {
    charger();
  }, []);

  async function soumettre(e: React.FormEvent) {
    e.preventDefault();
    if (!dateDebut || !dateFin || !libelle.trim()) return;
    setEnvoi(true);
    try {
      await apiPost("/api/referentiels/jours-doyen", {
        dateDebut: `${dateDebut}T00:00:00.000Z`,
        dateFin: `${dateFin}T00:00:00.000Z`,
        libelle: libelle.trim(),
      });
      succes("Déplacement du doyen ajouté.");
      setDateDebut("");
      setDateFin("");
      setLibelle("");
      charger();
    } catch (e) {
      erreur(messageErreur(e));
    } finally {
      setEnvoi(false);
    }
  }

  async function supprimer(id: string) {
    try {
      await apiDelete(`/api/referentiels/jours-doyen/${id}`);
      succes("Déplacement du doyen supprimé.");
      charger();
    } catch (e) {
      erreur(messageErreur(e));
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardBody>
          <p className="mb-1 text-sm font-medium text-slate-700">Ajouter une période d&apos;absence du doyen</p>
          <p className="mb-3 text-xs text-slate-500">
            Tout Ordre de Mission chevauchant la période sera bloqué à la création comme à la validation
            (le doyen ne peut pas signer pendant son déplacement). Bornes incluses.
          </p>
          <form onSubmit={soumettre} className="flex flex-wrap items-end gap-3">
            <Field label="Date de début" enfant={<Input type="date" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)} className="w-44" />} />
            <Field label="Date de fin" enfant={<Input type="date" value={dateFin} onChange={(e) => setDateFin(e.target.value)} className="w-44" min={dateDebut || undefined} />} />
            <Field label="Libellé" enfant={<Input value={libelle} onChange={(e) => setLibelle(e.target.value)} className="w-64" placeholder="Ex : Conseil des ministres, déplacement Rabat" />} />
            <Button type="submit" chargement={envoi}>Ajouter</Button>
          </form>
        </CardBody>
      </Card>

      {deplacements === null ? null : deplacements.length === 0 ? (
        <EmptyState icone={Plane} titre="Aucun déplacement du doyen configuré" />
      ) : (
        <Card className="overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Période</th>
                <th className="px-4 py-3">Libellé</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {deplacements.map((d) => {
                const unSeulJour = formaterDateFr(d.dateDebut) === formaterDateFr(d.dateFin);
                return (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 text-slate-700">
                      {unSeulJour
                        ? `Le ${formaterDateFr(d.dateDebut)}`
                        : `Du ${formaterDateFr(d.dateDebut)} au ${formaterDateFr(d.dateFin)}`}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">{d.libelle}</td>
                    <td className="px-4 py-3">
                      <button onClick={() => supprimer(d.id)} className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Supprimer">
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
