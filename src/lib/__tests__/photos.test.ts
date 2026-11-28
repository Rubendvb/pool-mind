import { describe, it, expect } from "vitest";
import { isOwnPhotoPath, photoExtension } from "../photos";

const USER = "3f2b8c1e-5d4a-4e6b-9c7d-1a2b3c4d5e6f";
const OTHER = "11111111-2222-4333-8444-555555555555";
const FILE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

describe("isOwnPhotoPath", () => {
  it("caminho na pasta do próprio usuário → true", () => {
    expect(isOwnPhotoPath(`${USER}/${FILE}.jpg`, USER)).toBe(true);
  });
  it("pasta de outro usuário → false", () => {
    expect(isOwnPhotoPath(`${OTHER}/${FILE}.jpg`, USER)).toBe(false);
  });
  it("path traversal ou subpastas → false", () => {
    expect(isOwnPhotoPath(`${USER}/../${OTHER}/${FILE}.jpg`, USER)).toBe(false);
    expect(isOwnPhotoPath(`${USER}/x/${FILE}.jpg`, USER)).toBe(false);
  });
  it("extensão não permitida → false", () => {
    expect(isOwnPhotoPath(`${USER}/${FILE}.svg`, USER)).toBe(false);
    expect(isOwnPhotoPath(`${USER}/${FILE}.html`, USER)).toBe(false);
  });
  it("URL completa em vez de caminho → false", () => {
    expect(isOwnPhotoPath(`https://evil.example/${USER}/${FILE}.jpg`, USER)).toBe(false);
  });
});

describe("photoExtension", () => {
  it("mapeia tipos conhecidos e usa jpg por padrão", () => {
    expect(photoExtension("image/png")).toBe("png");
    expect(photoExtension("image/heic")).toBe("heic");
    expect(photoExtension("image/jpeg")).toBe("jpg");
    expect(photoExtension("")).toBe("jpg");
  });
});
