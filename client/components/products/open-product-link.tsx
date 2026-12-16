import Link from "next/link";

export function OpenProductLink({ productId, onNavigate }: { productId: string; onNavigate: () => void }) {
  return (
    <Link
      href={`/inventory/catalog?productId=${encodeURIComponent(productId)}`}
      onClick={onNavigate}
      className="font-semibold text-primary underline underline-offset-2 hover:no-underline"
    >
      Open product
    </Link>
  );
}
