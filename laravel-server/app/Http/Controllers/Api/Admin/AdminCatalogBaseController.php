<?php

namespace App\Http\Controllers\Api\Admin;

use Illuminate\Database\Eloquent\ModelNotFoundException;
use InvalidArgumentException;

abstract class AdminCatalogBaseController extends AdminBaseController
{
    protected function catalogResponse(string $logLabel, callable $callback)
    {
        return $this->withErrorResponse($logLabel, 'Catalog request failed.', function () use ($callback) {
            try {
                return $callback();
            } catch (ModelNotFoundException) {
                return response()->json(['message' => 'Catalog entry not found.'], 404);
            } catch (InvalidArgumentException $e) {
                return response()->json(['message' => $e->getMessage()], 422);
            }
        });
    }
}
