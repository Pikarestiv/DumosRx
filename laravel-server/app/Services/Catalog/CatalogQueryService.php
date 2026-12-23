<?php

namespace App\Services\Catalog;

use Illuminate\Contracts\Pagination\LengthAwarePaginator;

class CatalogQueryService
{
    public function __construct(
        private readonly CatalogListQuery $list,
        private readonly CatalogDetailBuilder $detail,
        private readonly CatalogPossibleMatches $matches,
    ) {}

    public function list(array $filters, int $page): LengthAwarePaginator
    {
        return $this->list->paginate($filters, $page);
    }

    /** @return array{category: int, barcode: int, nafdac: int, details: int} */
    public function missingCounts(): array
    {
        return CatalogMissingCounts::get();
    }

    /** @return array<string, mixed> */
    public function detail(string $familyId): array
    {
        return $this->detail->build($familyId);
    }

    public function possibleMatches(int $page): LengthAwarePaginator
    {
        return $this->matches->paginate($page);
    }

    /** @return array{possible: int, conflict: int, unmatched: int} */
    public function possibleMatchCounts(): array
    {
        return $this->matches->counts();
    }
}
