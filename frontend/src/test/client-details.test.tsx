import { describe, expect, it } from "vitest";
import { visibleSections } from "@/pages/client/details";

const keys = (q: Record<string, number>, onlyYes = false) => visibleSections(q, onlyYes).map((s) => s.key);

describe("What the client told us follows the questionnaire", () => {
  it("staff view shows only the sections a Yes opened", () => {
    expect(keys({}, true)).toEqual([]);
    expect(keys({ has_salary: 1, has_profit_on_debt: 1, owns_property: 1, owns_vehicle: 1 }, true))
      .toEqual(["salary", "bank", "property", "vehicles"]);
    expect(keys({ has_capital_gains: 1 }, true)).toEqual(["other_income"]);
  });

  it("client portal still asks the general sections", () => {
    expect(keys({})).toEqual(["bank", "loans"]);
    expect(keys({ has_salary: 1 })).toEqual(["salary", "bank", "loans"]);
  });
});
