import { PackageSearch } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatReportMoney } from "@/lib/utils/report-cell-format";
import { useUppercaseDisplayClass } from "@/lib/hooks/use-uppercase-display";

interface HighestSellingProductsCardProps {
  currencyCode?: string;
  topSellingMeds: Array<{
    name: string;
    quantity: number;
    revenue: number;
  }>;
}

export function HighestSellingProductsCard({
  currencyCode,
  topSellingMeds,
}: HighestSellingProductsCardProps) {
  const capsClass = useUppercaseDisplayClass();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-serif">Highest Selling Products</CardTitle>
        <CardDescription>By quantity sold today</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="text-right">Qty Sold</TableHead>
              <TableHead className="text-right">Revenue</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {topSellingMeds.length === 0 && <EmptyProductsRow />}
            {topSellingMeds.length > 0 && topSellingMeds.map((med, idx) => (
              <TableRow key={idx}>
                <TableCell className={`font-medium ${capsClass}`}>
                  {med.name}
                </TableCell>
                <TableCell className="text-right">{med.quantity}</TableCell>
                <TableCell className="text-right">
                  {formatReportMoney(med.revenue, currencyCode)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function EmptyProductsRow() {
  return (
    <TableRow>
      <TableCell colSpan={3}>
        <EmptyState icon={PackageSearch} title="No items sold today" className="py-6" />
      </TableCell>
    </TableRow>
  );
}
