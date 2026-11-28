import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { AcceptTeamInviteButton } from "@/components/pro/TeamControls";
import { ROLE_HINT, ROLE_LABEL } from "@/lib/fieldService";
import { getTeamInvitationPreview } from "@/lib/supabase/queries";
import { formatDateTimeBR } from "@/lib/utils/date";

const STATUS_TEXT = {
  expired: { icon: "⌛", title: "Convite expirado", text: "Peça um novo link a quem administra a empresa." },
  used: { icon: "✓", title: "Convite já usado", text: "Cada link vale para uma pessoa." },
  revoked: { icon: "✕", title: "Convite cancelado", text: "Quem administra a empresa cancelou este link." },
  member: { icon: "👥", title: "Você já faz parte da equipe", text: "Abra a área profissional." },
} as const;

export default async function TeamInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await getTeamInvitationPreview(token);

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header title="Convite" subtitle="Equipe de uma empresa" />
      <div className="px-4 flex flex-col gap-4">
        {!invite ? (
          <div className="glass p-6 text-center flex flex-col gap-2" role="status">
            <span className="text-3xl" aria-hidden>🔗</span>
            <p className="text-sm font-semibold text-white">Convite não encontrado</p>
            <p className="text-xs text-ocean-400">Confira se o link foi copiado inteiro.</p>
          </div>
        ) : invite.status === "valid" ? (
          <div className="glass-strong p-5 flex flex-col gap-4">
            <div>
              <p className="text-xs text-ocean-400">{invite.inviter_email ?? "Alguém"} convidou você para a equipe de</p>
              <p className="text-xl font-bold text-white mt-1">{invite.organization_name}</p>
            </div>
            <div className="bg-white/5 rounded-xl p-3">
              <p className="text-sm text-white font-medium">{ROLE_LABEL[invite.role]}</p>
              <p className="text-xs text-ocean-400">{ROLE_HINT[invite.role]}</p>
            </div>
            <p className="text-[11px] text-ocean-400">
              Válido até {formatDateTimeBR(invite.expires_at)}. Suas piscinas pessoais continuam só suas.
            </p>
            <AcceptTeamInviteButton token={token} />
          </div>
        ) : (
          <div className="glass p-6 text-center flex flex-col gap-2" role="status">
            <span className="text-3xl" aria-hidden>{STATUS_TEXT[invite.status].icon}</span>
            <p className="text-sm font-semibold text-white">{STATUS_TEXT[invite.status].title}</p>
            <p className="text-xs text-ocean-400">{STATUS_TEXT[invite.status].text}</p>
          </div>
        )}
        <Link href="/pro" className="text-xs text-ocean-400 underline self-center">Área profissional</Link>
      </div>
    </main>
  );
}
