<?php

use Illuminate\Support\Facades\Route;

Route::get('/online-orders/awaiting-sale', [\App\Http\Controllers\Api\OnlineOrderFulfilmentController::class, 'awaitingSale']);
Route::get('/online-orders/duplicate-sales', [\App\Http\Controllers\Api\OnlineOrderDuplicateSaleController::class, 'index']);
Route::post('/online-orders/duplicate-sales/{saleId}/verify', [\App\Http\Controllers\Api\OnlineOrderDuplicateSaleController::class, 'verify']);
Route::post('/online-orders/duplicate-sales/{saleId}/repaired', [\App\Http\Controllers\Api\OnlineOrderDuplicateSaleController::class, 'repaired']);
Route::post('/online-orders/{id}/claim', [\App\Http\Controllers\Api\OnlineOrderFulfilmentController::class, 'claim']);
Route::post('/online-orders/{id}/claim/renew', [\App\Http\Controllers\Api\OnlineOrderFulfilmentController::class, 'renew']);
Route::post('/online-orders/{id}/claim/allocate', [\App\Http\Controllers\Api\OnlineOrderFulfilmentController::class, 'allocate']);
Route::post('/online-orders/{id}/claim/release', [\App\Http\Controllers\Api\OnlineOrderFulfilmentController::class, 'release']);
Route::post('/online-orders/{id}/claim/takeover', [\App\Http\Controllers\Api\OnlineOrderFulfilmentController::class, 'takeover']);
Route::post('/online-orders/{id}/complete', [\App\Http\Controllers\Api\OnlineOrderFulfilmentController::class, 'complete']);
Route::post('/online-orders/{id}/cancel', [\App\Http\Controllers\Api\OnlineOrderFulfilmentController::class, 'cancel']);
Route::post('/online-orders/{id}/recover', [\App\Http\Controllers\Api\OnlineOrderFulfilmentController::class, 'recover']);
Route::post('/online-orders/{id}/resume', [\App\Http\Controllers\Api\OnlineOrderFulfilmentController::class, 'resume']);
Route::get('/inventory-units/conflicts', [\App\Http\Controllers\Api\InventoryUnitController::class, 'conflicts']);
Route::get('/inventory-units/lookup', [\App\Http\Controllers\Api\InventoryUnitController::class, 'lookup']);
Route::post('/inventory-units/conflicts/{id}/resolve', [\App\Http\Controllers\Api\InventoryUnitController::class, 'resolve']);
Route::post('/inventory-units/conflicts/{id}/acknowledge', [\App\Http\Controllers\Api\InventoryUnitController::class, 'acknowledge']);
Route::post('/inventory-units/conflicts/{id}/override', [\App\Http\Controllers\Api\InventoryUnitController::class, 'override']);
