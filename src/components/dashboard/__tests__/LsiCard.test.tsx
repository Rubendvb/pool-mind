// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LsiCard } from "../LsiCard";
import { calcLsi } from "@/lib/chemistry";

afterEach(cleanup);

describe("LsiCard", () => {
  it("asks for the missing data instead of a number", () => {
    render(<LsiCard result={calcLsi({ ph: 7.5, alkalinity: 100, hardness: null, temperature: null })} poolType="alvenaria" />);
    expect(screen.getByText(/meça também dureza cálcica e temperatura da água/)).toBeTruthy();
    expect(screen.queryByText(/índice [+-]/)).toBeNull();
  });

  it("shows the index, its meaning and the calculation", () => {
    render(<LsiCard result={calcLsi({ ph: 7.0, alkalinity: 60, hardness: 100, temperature: 20 })} poolType="alvenaria" />);
    expect(screen.getByText(/tende a corroer \(índice -1,31\)/)).toBeTruthy();
    expect(screen.getByText(/rejunte, reboco/)).toBeTruthy();
    expect(screen.getByText(/Subir pH, alcalinidade ou dureza cálcica aumenta o índice/)).toBeTruthy();
    expect(screen.getByText(/Sólidos dissolvidos \(TDS\)/)).toBeTruthy();
  });

  it("doesn't talk about grout on vinyl", () => {
    render(<LsiCard result={calcLsi({ ph: 7.0, alkalinity: 60, hardness: 100, temperature: 20 })} poolType="vinil" />);
    expect(screen.queryByText(/rejunte/)).toBeNull();
    expect(screen.getByText(/partes metálicas/)).toBeTruthy();
  });
});
