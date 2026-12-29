<?php

namespace App\Services\Catalog;

final class VariantMatch
{
    public const SAME = 'same';

    public const NEW_VARIANT = 'new_variant';

    public const CONFLICT = 'conflict';

    /** @param list<string> $differences */
    public function __construct(
        public readonly string $outcome,
        public readonly array $differences,
    ) {}
}
