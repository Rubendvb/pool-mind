import Link from "next/link";
import { Header } from "@/components/layout/Header";
import { AcceptInviteButton } from "@/components/sharing/AcceptInviteButton";
import { getInvitationPreview } from "@/lib/supabase/queries";
import { PERMISSION_HINT, PERMISSION_LABEL } from "@/lib/sharing";
import { formatDateTimeBR } from "@/lib/utils/date";

const STATUS_TEXT = {
  expired: { icon: "⌛", title: "Convite expirado", text: "Peça um novo link para quem administra a piscina." },
  used: { icon: "✓", title: "Convite já usado", text: "Cada link vale para uma pessoa. Peça um novo link se precisar." },
  revoked: { icon: "✕", title: "Convite cancelado", text: "Quem administra a piscina cancelou este link." },
  member: { icon: "👥", title: "Você já tem acesso", text: "Esta piscina já aparece na sua lista." },
} as const;

export default async function ConvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  // The page is behind the login (middleware keeps ?next= so the link survives sign-in)
  const invite = await getInvitationPreview(token);

  return (
    <main className="pb-24 max-w-lg mx-auto w-full">
      <Header title="Convite" subtitle="Piscina compartilhada" />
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
              <p className="text-xs text-ocean-400">{invite.inviter_email ?? "Alguém"} convidou você para acompanhar</p>
              <p className="text-xl font-bold text-white mt-1">{invite.pool_name}</p>
            </div>
            <div className="bg-white/5 rounded-xl p-3">
              <p className="text-sm text-white font-medium">{PERMISSION_LABEL[invite.permission]}</p>
              <p className="text-xs text-ocean-400">{PERMISSION_HINT[invite.permission]}</p>
            </div>
            <p className="text-[11px] text-ocean-400">
              Válido até {formatDateTimeBR(invite.expires_at)}. Seus produtos e tarefas continuam só seus.
            </p>
            <AcceptInviteButton token={token} />
          </div>
        ) : (
          <div className="glass p-6 text-center flex flex-col gap-2" role="status">
            <span className="text-3xl" aria-hidden>{STATUS_TEXT[invite.status].icon}</span>
            <p className="text-sm font-semibold text-white">{STATUS_TEXT[invite.status].title}</p>
            <p className="text-xs text-ocean-400">{STATUS_TEXT[invite.status].text}</p>
          </div>
        )}
        <Link href="/piscinas" className="text-xs text-ocean-400 underline self-center">
          Minhas piscinas
        </Link>
      </div>
    </main>
  );
}
