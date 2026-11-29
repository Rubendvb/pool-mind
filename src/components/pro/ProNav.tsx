"use client";
import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/pro", label: "Hoje" },
  { href: "/pro/agenda", label: "Agenda" },
  { href: "/pro/clientes", label: "Clientes" },
  { href: "/pro/estoque", label: "Estoque" },
  { href: "/pro/orcamentos", label: "Orçamentos", admin: true },
  { href: "/pro/financeiro", label: "Financeiro", admin: true },
  { href: "/pro/equipe", label: "Equipe" },
];

/**
 * Sections of the B2B area (the bottom nav stays the B2C one). Links, not ARIA
 * tabs: they change the page. The row scrolls sideways when they don't fit.
 */
export function ProNav({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname();
  const list = useRef<HTMLUListElement>(null);

  // Scrolls only the row (scrollIntoView could also move the page)
  useEffect(() => {
    const row = list.current;
    const active = row?.querySelector<HTMLElement>("[aria-current]");
    if (!row || !active) return;
    const a = active.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (a.left < r.left || a.right > r.right) row.scrollLeft += a.left - r.left - (r.width - a.width) / 2;
  }, [pathname]);

  return (
    <nav aria-label="Área profissional" className="px-4 mb-4">
      <ul ref={list} className="flex gap-1 glass p-1 rounded-xl overflow-x-auto overscroll-x-contain">
        {LINKS.filter((l) => isAdmin || !l.admin).map((l) => {
          const active = l.href === "/pro" ? pathname === "/pro" : pathname.startsWith(l.href);
          return (
            <li key={l.href} className="flex-auto shrink-0">
              <Link
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`block text-center text-xs font-semibold px-3 py-3 rounded-lg whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ocean-300 ${
                  active ? "bg-ocean-700 text-white underline underline-offset-4" : "text-ocean-300 hover:bg-white/5"
                }`}
              >
                {l.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
