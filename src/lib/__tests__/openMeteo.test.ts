import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchForecast } from "@/lib/weather/openMeteo";

const fetchMock = vi.fn();
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Open-Meteo", () => {
  it("a chave paga nunca vai para o endereço gratuito", async () => {
    vi.stubEnv("OPEN_METEO_API_KEY", "pago");
    vi.stubEnv("OPEN_METEO_FORECAST_URL", "");
    fetchMock.mockResolvedValue(reply({}, 500));
    await fetchForecast(-22.91, -47.06);
    expect(String(fetchMock.mock.calls[0][0])).not.toContain("pago");

    vi.stubEnv("OPEN_METEO_FORECAST_URL", "https://pago.example/v1/forecast");
    await fetchForecast(-22.91, -47.06);
    expect(String(fetchMock.mock.calls[1][0])).toMatch(/^https:\/\/pago\.example\/.*apikey=pago/);
  });

  it("indisponível ou URL mal configurada → null", async () => {
    fetchMock.mockRejectedValue(new Error("timeout"));
    expect(await fetchForecast(0, 0)).toBeNull();
    vi.stubEnv("OPEN_METEO_FORECAST_URL", "não é url");
    expect(await fetchForecast(0, 0)).toBeNull();
  });
});
