<?php

namespace App\Services\Catalog;

use InvalidArgumentException;

class CatalogBulkException extends InvalidArgumentException
{
    public function __construct(public readonly string $errorCode, string $message)
    {
        parent::__construct($message);
    }
}
