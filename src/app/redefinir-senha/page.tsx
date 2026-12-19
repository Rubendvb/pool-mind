import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/user";
import { hasRecoveryGrant, RECOVERY_COOKIE } from "@/lib/auth/recovery";
import { NewPasswordForm } from "./NewPasswordForm";
import { SendResetLinkButton } from "./SendResetLinkButton";

export const metadata: Metadata = { title: "Nova senha — Pool Mind" };

// Landing of the recovery e-mail (/auth/callback signs in and leaves the
// recovery cookie). From Configurações, without that cookie, the page only
// sends the link: a session alone never changes the password. The middleware
// already sends visitors without a session to /login.
export default async function RedefinirSenhaPage() {
  const [user, cookieStore] = await Promise.all([getCurrentUser(), cookies()]);
  if (!user) redirect("/login?erro=link_senha");
  const fromLink = hasRecoveryGrant(cookieStore.get(RECOVERY_COOKIE)?.value, user.id);

  return (
    <main className="min-h-dvh flex items-center justify-center px-6">
      <div className="w-full max-w-sm flex flex-col gap-8">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-white">{fromLink ? "Nova senha" : "Alterar senha"}</h1>
          <p className="text-ocean-400 mt-1 text-sm">
            {fromLink ? "Escolha a senha que você vai usar para entrar." : "Confirme pelo e-mail da conta."}
          </p>
        </div>
        <div className="glass-strong p-6">
          {fromLink ? <NewPasswordForm email={user.email} /> : <SendResetLinkButton email={user.email} />}
        </div>
        <Link href="/configuracoes" className="text-center text-sm text-ocean-400 hover:text-ocean-300 transition-colors">
          Voltar
        </Link>
      </div>
    </main>
  );
}
