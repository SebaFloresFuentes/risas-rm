import BrandLogo from "@/components/BrandLogo";
import MobileMenu, { MobileMenuPlaceholder } from "@/components/MobileMenu";
import NavLinks, { NavLinksView } from "@/components/NavLinks";
import ThemeToggle from "@/components/theme/ThemeToggle";
import Link from "next/link";
import { Suspense } from "react";

export default function Header() {
  return (
    <header className="sticky top-0 z-50 border-b border-line bg-header/90 backdrop-blur-xl">
      <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" aria-label="Radar Risas, inicio" className="shrink-0 rounded-lg">
          <BrandLogo variant="compact" />
        </Link>

        <Suspense fallback={<NavLinksView pathname="" />}>
          <NavLinks />
        </Suspense>

        <div className="flex items-center gap-2 sm:gap-3">
          <Link
            href="/#cartelera"
            className="rounded-xl bg-brand-strong px-3 py-3 text-xs font-bold text-white transition hover:bg-brand-deep sm:px-5 sm:text-sm"
          >
            Explorar shows
          </Link>

          <ThemeToggle />

          <Suspense fallback={<MobileMenuPlaceholder />}>
            <MobileMenu />
          </Suspense>
        </div>
      </div>
    </header>
  );
}
