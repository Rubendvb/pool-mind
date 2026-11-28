// Business organizations and their team (Fase 13). Pure helpers: the database
// decides who can do what (migration 018); these shape labels and links.

export type OrgRole = "owner" | "admin" | "technician" | "client";
/** Roles a team invitation can grant. 'client' is never invited into an org:
 * it would read every pool of the company — customers get a pool share. */
export type TeamInviteRole = "admin" | "technician";

export const TEAM_INVITE_ROLES = ["admin", "technician"] as const satisfies readonly TeamInviteRole[];

export const ROLE_LABEL: Record<OrgRole, string> = {
  owner: "Dono(a)",
  admin: "Administrador(a)",
  technician: "Técnico(a)",
  client: "Cliente",
};

export const ROLE_HINT: Record<TeamInviteRole, string> = {
  admin: "Cadastra clientes e piscinas, agenda atendimentos para qualquer pessoa e convida técnicos.",
  technician: "Vê clientes e piscinas da empresa e executa os atendimentos atribuídos a ele(a).",
};

/** Works for the company (sees the CRM and the agenda) */
export const isStaff = (role: OrgRole | null | undefined) =>
  role === "owner" || role === "admin" || role === "technician";

/** Manages the CRM, the agenda of everyone and the team */
export const isOrgAdmin = (role: OrgRole | null | undefined) => role === "owner" || role === "admin";

/** Team invitation link. `origin` without a trailing slash */
export function teamInviteUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/pro/convite/${token}`;
}

export function whatsappTeamInviteUrl(orgName: string, role: TeamInviteRole, url: string): string {
  const text = `Você foi convidado(a) para a equipe da ${orgName} no Pool Mind como ${ROLE_LABEL[role].toLowerCase()}: ${url}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * Digits for a wa.me link from a Brazilian phone as typed ("(11) 99999-0000",
 * "+55 11 ..."). 10–11 digits get the country code 55. Anything else that isn't
 * 12–13 digits is not a usable number → null.
 */
export function whatsappPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return digits;
  return null;
}

/** wa.me link with a message, to a phone when known (otherwise the user picks the contact) */
export function whatsappUrl(text: string, phone?: string | null): string {
  const number = whatsappPhone(phone);
  return `https://wa.me/${number ?? ""}?text=${encodeURIComponent(text)}`;
}
