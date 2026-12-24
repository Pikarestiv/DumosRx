<?php

namespace App\Http\Controllers\Api\Admin;

use App\Services\Catalog\CatalogSafeReport;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;

abstract class AdminCatalogBaseController extends AdminBaseController
{
    protected function catalogResponse(string $logLabel, callable $callback)
    {
        try {
            return $callback();
        } catch (ValidationException $e) {
            throw $e;
        } catch (ModelNotFoundException) {
            return response()->json(['message' => 'Catalog entry not found.'], 404);
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        } catch (\Exception $e) {
            Log::error("Admin {$logLabel} Error: ".CatalogSafeReport::sanitize($e)->getMessage());

            return response()->json(['error' => 'Catalog request failed.'], 500);
        }
    }
}
