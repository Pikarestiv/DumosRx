<?php

namespace App\Services\Catalog;

final class FamilyMatch
{
    public const HIGH = 'high';

    public const POSSIBLE = 'possible';

    public const CONFLICT = 'conflict';

    public const NONE = 'none';

    /**
     * @param  list<string>  $differences
     * @param  array{derived_strength?: string, derived_form?: string}  $derived
     */
    public function __construct(
        public readonly string $confidence,
        public readonly array $differences,
        public readonly array $derived = [],
    ) {}
}
