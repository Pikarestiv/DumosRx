<?php

namespace App\Services\Catalog;

class RefreshStats
{
    public int $stores = 0;

    public int $upserted = 0;

    public int $tombstoned = 0;

    public int $failedStores = 0;

    /** @var list<string> */
    public array $changedObservationIds = [];
}
