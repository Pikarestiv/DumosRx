<?php

namespace App\Services\Admin\Filters;

use App\Services\Admin\AdminUserService;
use App\Services\Admin\Support\QueryInput;
use App\Services\Admin\Users\UserListQuery;
use Illuminate\Http\Request;

class UserListFilters
{
    public const MAX_PER_PAGE = 50;

    public function __construct(
        public readonly int $page = 1,
        public readonly ?string $search = null,
        public readonly ?string $role = null,
        public readonly ?string $accountType = null,
        public readonly ?string $storeId = null,
        public readonly mixed $sort = null,
        public readonly mixed $direction = null,
        public readonly int $perPage = 10,
        public readonly ?string $signedIn = null,
    ) {}

    /** @return array<string, array<int, string>> */
    public static function rules(): array
    {
        return [
            'account_type' => ['nullable', 'string', 'in:'.implode(',', AdminUserService::ACCOUNT_TYPES)],
            'store_id' => ['nullable', 'string'],
            'signed_in' => ['nullable', 'string', 'in:'.implode(',', UserListQuery::SIGNED_IN)],
            'per_page' => ['nullable', 'integer', 'min:1'],
        ];
    }

    /**
     * @param  array<string, mixed>  $validated
     */
    public static function fromRequest(Request $request, array $validated, int $perPage = 10): self
    {
        return new self(
            page: max(1, (int) $request->query('page', 1)),
            search: QueryInput::stringOrNull($request->query('search')),
            role: QueryInput::stringOrNull($request->query('role')),
            accountType: QueryInput::stringOrNull($validated['account_type'] ?? null),
            storeId: QueryInput::stringOrNull($validated['store_id'] ?? null),
            sort: $request->query('sort'),
            direction: $request->query('direction'),
            perPage: min(self::MAX_PER_PAGE, max(1, (int) ($validated['per_page'] ?? $perPage))),
            signedIn: QueryInput::stringOrNull($validated['signed_in'] ?? null),
        );
    }

    /**
     * @param  array<string, mixed>  $filters
     */
    public static function fromArray(array $filters): self
    {
        return new self(
            search: QueryInput::stringOrNull($filters['search'] ?? null) ?: null,
            role: QueryInput::stringOrNull($filters['role'] ?? null) ?: null,
            accountType: QueryInput::stringOrNull($filters['account_type'] ?? null) ?: null,
            storeId: QueryInput::stringOrNull($filters['store_id'] ?? null) ?: null,
            signedIn: QueryInput::stringOrNull($filters['signed_in'] ?? null) ?: null,
        );
    }
}
