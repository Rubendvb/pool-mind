import { Header } from "@/components/layout/Header";
import { ROLE_LABEL } from "@/lib/fieldService";
import type { ProContext } from "@/lib/supabase/proContext";
import { OrgSwitcher } from "./OrgSwitcher";
import { ProNav } from "./ProNav";
import { RememberActiveOrg } from "./RememberActiveOrg";

/** Page title + company (switchable) + B2B tabs */
export function ProHeader({ ctx, title, action }: { ctx: ProContext; title: string; action?: React.ReactNode }) {
  return (
    <>
      <Header
        title={title}
        subtitle={
          <span className="inline-flex items-center gap-1.5">
            {ctx.orgs.length > 1 ? <OrgSwitcher orgs={ctx.orgs} activeId={ctx.org.id} /> : <span>{ctx.org.name}</span>}
            <span className="text-ocean-400/60">· {ROLE_LABEL[ctx.org.role]}</span>
          </span>
        }
        action={action}
      />
      <ProNav isAdmin={ctx.isAdmin} />
      {ctx.rememberOrg && <RememberActiveOrg orgId={ctx.org.id} />}
    </>
  );
}
