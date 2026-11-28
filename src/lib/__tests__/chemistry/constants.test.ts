import { describe, it, expect } from "vitest";
import {
  CACL2_2H2O_PER_PPM_CH,
  CACL2_PER_PPM_CH,
  CALHYPO_CH_PER_PPM_CL,
  DICHLOR_CYA_PER_PPM_CL,
  NA2CO3_PER_PPM_TA,
  NAHCO3_PER_PPM_TA,
  TRICHLOR_CYA_PER_PPM_CL,
} from "../../chemistry/constants";

// Derivations documented in constants.ts — these pin the stoichiometry.
describe("fatores estequiométricos", () => {
  it("NaHCO₃: 84,01 ÷ 50,045 = 1,679 g/m³ por ppm de alcalinidade", () => {
    expect(NAHCO3_PER_PPM_TA).toBeCloseTo(1.679, 3);
  });
  it("Na₂CO₃: 105,99 ÷ 2 ÷ 50,045 = 1,059 g/m³ por ppm de alcalinidade", () => {
    expect(NA2CO3_PER_PPM_TA).toBeCloseTo(1.059, 3);
  });
  it("CaCl₂ anidro: 110,98 ÷ 100,09 = 1,109", () => {
    expect(CACL2_PER_PPM_CH).toBeCloseTo(1.109, 3);
  });
  it("CaCl₂·2H₂O: 147,01 ÷ 100,09 = 1,469", () => {
    expect(CACL2_2H2O_PER_PPM_CH).toBeCloseTo(1.469, 3);
  });
  it("tricloro: 129,07 ÷ (3 × 70,9) = 0,607 ppm CYA por ppm de cloro", () => {
    expect(TRICHLOR_CYA_PER_PPM_CL).toBeCloseTo(0.607, 3);
  });
  it("dicloro: 129,07 ÷ (2 × 70,9) = 0,910 ppm CYA por ppm de cloro", () => {
    expect(DICHLOR_CYA_PER_PPM_CL).toBeCloseTo(0.91, 3);
  });
  it("hipoclorito de cálcio: 100,09 ÷ (2 × 70,9) = 0,706 ppm de dureza por ppm de cloro", () => {
    expect(CALHYPO_CH_PER_PPM_CL).toBeCloseTo(0.706, 3);
  });
});
