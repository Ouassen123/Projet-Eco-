import { describe, expect, it } from "vitest";
import { basculerSelectionJours, plageDepuisSelection } from "@/lib/selectionJours";

describe("basculerSelectionJours", () => {
  it("ajoute un jour non selectionne", () => {
    const s = basculerSelectionJours(new Set(), "2026-06-10");
    expect([...s]).toEqual(["2026-06-10"]);
  });

  it("retire un jour deja selectionne (double clic = deselection)", () => {
    let s = basculerSelectionJours(new Set(), "2026-06-10");
    s = basculerSelectionJours(s, "2026-06-10");
    expect(s.size).toBe(0);
  });

  it("supporte plusieurs jours non consecutifs", () => {
    let s = basculerSelectionJours(new Set(), "2026-06-10");
    s = basculerSelectionJours(s, "2026-06-15");
    s = basculerSelectionJours(s, "2026-06-12");
    expect(s.size).toBe(3);
  });
});

describe("plageDepuisSelection", () => {
  it("retourne null sans selection", () => {
    expect(plageDepuisSelection(new Set())).toBeNull();
  });

  it("un seul jour donne debut == fin", () => {
    expect(plageDepuisSelection(new Set(["2026-06-10"]))).toEqual({
      debut: "2026-06-10",
      fin: "2026-06-10",
    });
  });

  it("clic sur B < A apres A produit la plage B -> A", () => {
    let s = basculerSelectionJours(new Set(), "2026-06-15");
    s = basculerSelectionJours(s, "2026-06-10");
    expect(plageDepuisSelection(s)).toEqual({ debut: "2026-06-10", fin: "2026-06-15" });
  });

  it("des jours non consecutifs couvrent toute la plage min -> max", () => {
    const s = new Set(["2026-06-10", "2026-06-20", "2026-06-13"]);
    expect(plageDepuisSelection(s)).toEqual({ debut: "2026-06-10", fin: "2026-06-20" });
  });
});
