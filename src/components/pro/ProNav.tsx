"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/pro", label: "Hoje" },
  { href: "/pro/agenda", label: "Agenda" },
  { href: "/pro/clientes", label: "Clientes" },
  { href: "/pro/equipe", label: "Equipe" },
];

/** Tabs of the B2B area (the bottom nav stays the B2C one) */
export function ProNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Área profissional" className="px-4 mb-4">
      <ul className="flex gap-1 glass p-1 rounded-xl">
        {LINKS.map((l) => {
          const active = l.href === "/pro" ? pathname === "/pro" : pathname.startsWith(l.href);
          return (
            <li key={l.href} className="flex-1">
              <Link
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={`block text-center text-xs font-semibold py-2 rounded-lg transition-colors ${
                  active ? "bg-ocean-700 text-white" : "text-ocean-300 hover:bg-white/5"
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
