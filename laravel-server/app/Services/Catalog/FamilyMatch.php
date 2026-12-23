<?php

namespace App\Services\Catalog;

final class FamilyMatch
{
    public const HIGH = 'high';

    public const POSSIBLE = 'possible';

    public const CONFLICT = 'conflict';

    public const NONE = 'none';

    /** @param list<string> $differences */
    public function __construct(
        public readonly string $confidence,
        public readonly array $differences,
    ) {}
}
