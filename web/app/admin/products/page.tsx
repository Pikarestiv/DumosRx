"use client";

import { Suspense, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { useAdminCatalogPossibleMatches } from "@/lib/hooks/use-admin-catalog";
import { CatalogDataPanel } from "./catalog-data-panel";
import { CatalogSkeleton } from "./catalog-states";
import { CatalogTab } from "./catalog-tab";
import { PossibleMatches } from "./possible-matches";
import { ProductPanel } from "./product-panel";
import { RecentDecisions } from "./recent-decisions";
import { useCatalogFilters, type CatalogTab as TabId } from "./use-catalog-filters";

function CatalogView() {
  const { filters, family, tab, matchesPage, setMatchesPage, decisionsPage, setDecisionsPage, setTab, searchInput, setSearchInput, setFilters, openFamily } = useCatalogFilters();
  const [panelOpen, setPanelOpen] = useState(false);
  const matches = useAdminCatalogPossibleMatches(1, filters.perPage);
  const counts = matches.data?.counts;
  const reviewCount = counts ? counts.possible + counts.conflict + counts.unmatched : 0;

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-4xl font-extrabold tracking-tight font-serif text-slate-900 dark:text-white">Global Products</h1>
        <p className="mt-1 font-medium text-slate-500 dark:text-slate-400">The platform catalog of product families and their variants</p>
      </div>

      <CatalogDataPanel open={panelOpen} onOpenChange={setPanelOpen} />

      <Tabs value={tab} onValueChange={(value) => setTab(value as TabId)}>
        <TabsList>
          <TabsTrigger value="catalog">Catalog</TabsTrigger>
          <TabsTrigger value="matches">
            Possible matches
            {reviewCount > 0 && <Badge className="ml-2">{reviewCount}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="decisions">Recent decisions</TabsTrigger>
        </TabsList>
        <TabsContent value="catalog">
          <CatalogTab filters={filters} searchInput={searchInput} onSearchChange={setSearchInput} onFilters={setFilters} onOpen={openFamily} onOpenPanel={() => setPanelOpen(true)} />
        </TabsContent>
        <TabsContent value="matches">
          <PossibleMatches page={matchesPage} onPage={setMatchesPage} perPage={filters.perPage} onPerPage={(perPage) => setFilters({ perPage })} />
        </TabsContent>
        <TabsContent value="decisions">
          <RecentDecisions page={decisionsPage} onPage={setDecisionsPage} perPage={filters.perPage} onPerPage={(perPage) => setFilters({ perPage })} />
        </TabsContent>
      </Tabs>

      {family && <ProductPanel familyId={family} onClose={() => openFamily(null)} onOpenFamily={openFamily} />}
    </div>
  );
}

export default function GlobalProductsCatalogPage() {
  const user = useAdminAuthStore((state) => state.user);
  if (!checkIsSuperAdmin(user?.role)) return null;
  return (
    <Suspense fallback={<CatalogSkeleton />}>
      <CatalogView />
    </Suspense>
  );
}
