"use client";
import { useTransition } from "react";
import { setActiveOrg } from "@/app/(app)/pro/actions";
import { useToast } from "@/components/ui/Toast";
import { selectOptionStyle } from "./styles";

/** Company selector (only rendered when the user works for more than one) */
export function OrgSwitcher({ orgs, activeId }: { orgs: { id: string; name: string }[]; activeId: string }) {
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();
  return (
    <span className="inline-flex items-center gap-2">
      <label htmlFor="org-switcher" className="sr-only">Empresa</label>
      <select
        id="org-switcher"
        value={activeId}
        disabled={pending}
        aria-busy={pending}
        onChange={(e) => {
          const id = e.target.value;
          startTransition(async () => {
            const result = await setActiveOrg(id);
            if (result?.error) toast(result.error, "error");
          });
        }}
        className="text-sm text-ocean-300 bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-ocean-500 rounded-md disabled:opacity-50"
      >
        {orgs.map((o) => (
          <option key={o.id} value={o.id} style={selectOptionStyle}>{o.name}</option>
        ))}
      </select>
    </span>
  );
}
