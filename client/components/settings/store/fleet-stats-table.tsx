import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { FleetStore } from "@/lib/types/store";

export function FleetStatsTable({ stores }: { stores: FleetStore[] }) {
  if (stores.length === 0) {
    return (
      <p className="text-sm text-muted-foreground text-center py-6">No branches to show yet.</p>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Branch</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Last Sync</TableHead>
          <TableHead className="text-right">Total Sales</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {stores.map((store) => (
          <TableRow key={store.id}>
            <TableCell>
              <div className="font-medium">{store.name}</div>
            </TableCell>
            <TableCell>
              <div className="flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${store.status === "online" ? "bg-green-500" : "bg-slate-400"}`}
                />
                <span className="capitalize text-sm">{store.status ?? "unknown"}</span>
              </div>
            </TableCell>
            <TableCell className="text-sm text-muted-foreground">{store.lastSync ?? "—"}</TableCell>
            <TableCell className="text-right">
              {store.status === "online" ? (
                <span className="font-semibold">{store.sales ?? "—"}</span>
              ) : store.sales ? (
                <>
                  <span className="font-semibold">{store.sales}</span>
                  <span className="block text-xs text-muted-foreground">as of its last sync</span>
                </>
              ) : (
                <span className="text-sm text-muted-foreground">Not synced</span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
