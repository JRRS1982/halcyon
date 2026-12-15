import { categoryNamer } from "@/lib/categories/naming";

// The harm: two options both read "Insurance", and the user files spending
// under the wrong one.
describe("categoryNamer", () => {
  const fixed = { label: "Insurance", section: "Fixed" };
  const variable = { label: "insurance", section: "Variable" };
  const rent = { label: "Rent", section: "Fixed" };
  const name = categoryNamer([fixed, variable, rent]);

  it("adds the section to a name two categories share, whatever its case", () => {
    expect(name(fixed)).toBe("Insurance · Fixed");
    expect(name(variable)).toBe("insurance · Variable");
  });

  it("leaves a name only one category has", () => {
    expect(name(rent)).toBe("Rent");
  });
});
